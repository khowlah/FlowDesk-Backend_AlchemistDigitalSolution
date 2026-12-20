import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../../src/config/env.js';
import { ROLES } from '../../src/constants/roles.js';

const TABLES_WITH_UPDATED_AT = new Set(['users', 'projects', 'tasks', 'invoices']);

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

/**
 * Splits a comma-separated projection string while ignoring commas inside parentheses.
 * Example: "id, author:users!author_id(id, full_name, email, role)"
 */
function splitTopLevelCommas(input) {
  const parts = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '(') {
      depth += 1;
      current += ch;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === ',' && depth === 0) {
      if (current.trim()) {
        parts.push(current.trim());
      }
      current = '';
    } else {
      current += ch;
    }
  }

  if (current.trim()) {
    parts.push(current.trim());
  }

  return parts;
}

/**
 * Converts a PostgreSQL ILIKE pattern (with `\` escapes for `%`, `_`, `\`) to a RegExp.
 */
function ilikePatternToRegex(pattern) {
  let regexStr = '^';
  const str = String(pattern);

  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === '\\' && i + 1 < str.length) {
      const next = str[i + 1];
      regexStr += next.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      i += 1;
    } else if (ch === '%') {
      regexStr += '.*';
    } else if (ch === '_') {
      regexStr += '.';
    } else {
      regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }

  regexStr += '$';
  return new RegExp(regexStr, 'is');
}

function compareValues(a, b, ascending = true) {
  if (a === b) return 0;
  if (a === null || a === undefined) return ascending ? 1 : -1;
  if (b === null || b === undefined) return ascending ? -1 : 1;

  let cmp = 0;
  if (typeof a === 'number' && typeof b === 'number') {
    cmp = a < b ? -1 : 1;
  } else {
    const sa = String(a);
    const sb = String(b);
    cmp = sa < sb ? -1 : sa > sb ? 1 : 0;
  }

  return ascending ? cmp : -cmp;
}

/**
 * Evaluates a PostgREST-style filter condition (eq, neq, lt, gt, ilike) against a row.
 */
function matchesCondition(row, op, column, value) {
  const rowVal = row[column];

  switch (op) {
    case 'eq':
      return rowVal === value;
    case 'neq':
      return rowVal !== value;
    case 'lt':
      if (rowVal === null || rowVal === undefined) return false;
      return rowVal < value;
    case 'gt':
      if (rowVal === null || rowVal === undefined) return false;
      return rowVal > value;
    case 'ilike': {
      if (rowVal === null || rowVal === undefined) return false;
      const regex = ilikePatternToRegex(value);
      return regex.test(String(rowVal));
    }
    default:
      throw new Error(`Unsupported mockSupabase filter operator: ${op}`);
  }
}

/**
 * Parses a PostgREST `.or(...)` expression such as
 * `title.ilike.%foo%,description.ilike.%foo%`
 */
function parseOrExpression(expr) {
  const clauses = splitTopLevelCommas(expr);
  return clauses.map((clause) => {
    const firstDot = clause.indexOf('.');
    const secondDot = clause.indexOf('.', firstDot + 1);
    if (firstDot === -1 || secondDot === -1) {
      throw new Error(`Invalid .or() clause in mockSupabase: ${clause}`);
    }
    const column = clause.slice(0, firstDot).trim();
    const op = clause.slice(firstDot + 1, secondDot).trim();
    const value = clause.slice(secondDot + 1);
    return { column, op, value };
  });
}

/**
 * Creates a stateful in-memory Supabase client mock supporting the query builder,
 * count queries, joins, RPC fallback/mocking, unique constraints, and timestamps.
 */
export function createMockSupabase() {
  const tables = {
    users: [],
    projects: [],
    tasks: [],
    task_comments: [],
    invoices: [],
    invoice_items: []
  };

  const tableErrors = new Map();
  const rpcHandlers = new Map();

  let timestampCounter = 0;
  const baseTimeMs = Date.now() - 120_000;

  function nextTimestamp() {
    timestampCounter += 1;
    return new Date(baseTimeMs + timestampCounter * 10).toISOString();
  }

  function getTable(tableName) {
    if (!tables[tableName]) {
      tables[tableName] = [];
    }
    return tables[tableName];
  }

  function projectRow(row, selectCols) {
    if (!selectCols || selectCols.trim() === '*') {
      return clone(row);
    }

    const parts = splitTopLevelCommas(selectCols);
    const out = {};

    for (const part of parts) {
      if (part === '*') {
        Object.assign(out, clone(row));
        continue;
      }

      // Join syntax: alias:foreign_table!fk_column(col1, col2, ...)
      const joinMatch = /^([a-zA-Z0-9_]+):([a-zA-Z0-9_]+)!([a-zA-Z0-9_]+)\((.+)\)$/.exec(part);
      if (joinMatch) {
        const [, alias, foreignTable, fkColumn, nestedCols] = joinMatch;
        const fkValue = row[fkColumn];
        const relatedRow = getTable(foreignTable).find((r) => r.id === fkValue) || null;
        out[alias] = relatedRow ? projectRow(relatedRow, nestedCols) : null;
        continue;
      }

      if (part in row) {
        out[part] = clone(row[part]);
      } else {
        out[part] = null;
      }
    }

    return out;
  }

  function enforceConstraintsOnInsert(tableName, row) {
    const existingRows = getTable(tableName);

    if (tableName === 'users') {
      const email = String(row.email || '').trim().toLowerCase();
      if (existingRows.some((u) => String(u.email || '').trim().toLowerCase() === email)) {
        const err = new Error('duplicate key value violates unique constraint "users_email_key"');
        err.code = '23505';
        throw err;
      }
    }

    if (tableName === 'invoices') {
      if (existingRows.some((inv) => inv.invoice_number === row.invoice_number)) {
        const err = new Error('duplicate key value violates unique constraint "invoices_invoice_number_key"');
        err.code = '23505';
        throw err;
      }
    }
  }

  function cascadeDelete(tableName, deletedRows) {
    if (deletedRows.length === 0) return;

    if (tableName === 'projects') {
      const deletedProjectIds = new Set(deletedRows.map((p) => p.id));
      const deletedTasks = tables.tasks.filter((t) => deletedProjectIds.has(t.project_id));
      tables.tasks = tables.tasks.filter((t) => !deletedProjectIds.has(t.project_id));
      cascadeDelete('tasks', deletedTasks);

      for (const inv of tables.invoices) {
        if (deletedProjectIds.has(inv.project_id)) {
          inv.project_id = null;
        }
      }
    } else if (tableName === 'tasks') {
      const deletedTaskIds = new Set(deletedRows.map((t) => t.id));
      tables.task_comments = tables.task_comments.filter((c) => !deletedTaskIds.has(c.task_id));
    } else if (tableName === 'invoices') {
      const deletedInvoiceIds = new Set(deletedRows.map((i) => i.id));
      tables.invoice_items = tables.invoice_items.filter(
        (item) => !deletedInvoiceIds.has(item.invoice_id)
      );
    }
  }

  function createQueryBuilder(tableName) {
    const state = {
      operation: 'select',
      selectCols: '*',
      selectOpts: {},
      hasSelect: false,
      insertPayload: null,
      updatePatch: null,
      filters: [],
      orFilters: [],
      orders: [],
      rangeBounds: null,
      limitCount: null,
      singleMode: null // null | 'single' | 'maybeSingle'
    };

    function matchesAllFilters(row) {
      for (const f of state.filters) {
        if (!matchesCondition(row, f.op, f.column, f.value)) {
          return false;
        }
      }
      for (const orGroup of state.orFilters) {
        const anyMatch = orGroup.some((cond) =>
          matchesCondition(row, cond.op, cond.column, cond.value)
        );
        if (!anyMatch) {
          return false;
        }
      }
      return true;
    }

    function applyOrderingAndPagination(rows) {
      let result = [...rows];

      if (state.orders.length > 0) {
        result.sort((a, b) => {
          for (const ord of state.orders) {
            const cmp = compareValues(a[ord.column], b[ord.column], ord.ascending);
            if (cmp !== 0) return cmp;
          }
          return 0;
        });
      }

      const totalCount = result.length;

      if (state.rangeBounds) {
        const { from, to } = state.rangeBounds;
        result = result.slice(from, to + 1);
      } else if (state.limitCount !== null) {
        result = result.slice(0, state.limitCount);
      }

      return { rows: result, totalCount };
    }

    function finalizeResult(rows, totalCount) {
      if (state.selectOpts?.head) {
        return {
          data: null,
          count: state.selectOpts.count === 'exact' ? totalCount : null,
          error: null
        };
      }

      const projected = rows.map((row) => projectRow(row, state.selectCols));

      if (state.singleMode === 'single') {
        if (projected.length !== 1) {
          return {
            data: null,
            count: null,
            error: {
              code: 'PGRST116',
              message:
                projected.length === 0
                  ? 'JSON object requested, multiple (or no) rows returned'
                  : 'Results contain more than 1 row'
            }
          };
        }
        return { data: projected[0], count: null, error: null };
      }

      if (state.singleMode === 'maybeSingle') {
        if (projected.length > 1) {
          return {
            data: null,
            count: null,
            error: {
              code: 'PGRST116',
              message: 'Results contain more than 1 row'
            }
          };
        }
        return { data: projected[0] ?? null, count: null, error: null };
      }

      return {
        data: projected,
        count: state.selectOpts?.count === 'exact' ? totalCount : null,
        error: null
      };
    }

    function execute() {
      const injectedError = tableErrors.get(tableName);
      if (injectedError) {
        return {
          data: null,
          count: null,
          error:
            injectedError instanceof Error
              ? { message: injectedError.message, code: injectedError.code }
              : injectedError
        };
      }

      try {
        const table = getTable(tableName);

        if (state.operation === 'select') {
          const matching = table.filter(matchesAllFilters);
          const { rows, totalCount } = applyOrderingAndPagination(matching);
          return finalizeResult(rows, totalCount);
        }

        if (state.operation === 'insert') {
          const rawItems = Array.isArray(state.insertPayload)
            ? state.insertPayload
            : [state.insertPayload];
          const inserted = [];

          for (const rawItem of rawItems) {
            const now = nextTimestamp();
            const record = {
              id: rawItem.id || crypto.randomUUID(),
              ...clone(rawItem),
              created_at: rawItem.created_at || now
            };
            if (TABLES_WITH_UPDATED_AT.has(tableName)) {
              record.updated_at = rawItem.updated_at || now;
            }
            enforceConstraintsOnInsert(tableName, record);
            table.push(record);
            inserted.push(record);
          }

          if (!state.hasSelect) {
            return { data: null, count: null, error: null };
          }
          return finalizeResult(inserted, inserted.length);
        }

        if (state.operation === 'update') {
          const updated = [];
          const now = nextTimestamp();

          for (let i = 0; i < table.length; i += 1) {
            if (matchesAllFilters(table[i])) {
              const nextRow = {
                ...table[i],
                ...clone(state.updatePatch)
              };
              if (TABLES_WITH_UPDATED_AT.has(tableName)) {
                nextRow.updated_at = now;
              }
              table[i] = nextRow;
              updated.push(nextRow);
            }
          }

          if (!state.hasSelect) {
            return { data: null, count: null, error: null };
          }
          const { rows, totalCount } = applyOrderingAndPagination(updated);
          return finalizeResult(rows, totalCount);
        }

        if (state.operation === 'delete') {
          const deleted = [];
          const remaining = [];

          for (const row of table) {
            if (matchesAllFilters(row)) {
              deleted.push(row);
            } else {
              remaining.push(row);
            }
          }

          tables[tableName] = remaining;
          cascadeDelete(tableName, deleted);

          if (!state.hasSelect) {
            return { data: null, count: null, error: null };
          }
          const { rows, totalCount } = applyOrderingAndPagination(deleted);
          return finalizeResult(rows, totalCount);
        }

        return { data: null, count: null, error: { message: 'Unknown operation' } };
      } catch (err) {
        return {
          data: null,
          count: null,
          error: {
            code: err.code || 'MOCK_DB_ERROR',
            message: err.message || 'Mock database error'
          }
        };
      }
    }

    const builder = {
      select(cols = '*', opts = {}) {
        state.selectCols = cols;
        state.selectOpts = opts || {};
        state.hasSelect = true;
        return builder;
      },
      insert(rows) {
        state.operation = 'insert';
        state.insertPayload = rows;
        return builder;
      },
      update(patch) {
        state.operation = 'update';
        state.updatePatch = patch;
        return builder;
      },
      delete() {
        state.operation = 'delete';
        return builder;
      },
      eq(column, value) {
        state.filters.push({ op: 'eq', column, value });
        return builder;
      },
      neq(column, value) {
        state.filters.push({ op: 'neq', column, value });
        return builder;
      },
      lt(column, value) {
        state.filters.push({ op: 'lt', column, value });
        return builder;
      },
      gt(column, value) {
        state.filters.push({ op: 'gt', column, value });
        return builder;
      },
      ilike(column, value) {
        state.filters.push({ op: 'ilike', column, value });
        return builder;
      },
      or(expr) {
        state.orFilters.push(parseOrExpression(expr));
        return builder;
      },
      order(column, { ascending = true } = {}) {
        state.orders.push({ column, ascending });
        return builder;
      },
      range(from, to) {
        state.rangeBounds = { from, to };
        return builder;
      },
      limit(count) {
        state.limitCount = count;
        return builder;
      },
      single() {
        state.singleMode = 'single';
        return builder;
      },
      maybeSingle() {
        state.singleMode = 'maybeSingle';
        return builder;
      },
      then(resolve, reject) {
        return Promise.resolve(execute()).then(resolve, reject);
      }
    };

    return builder;
  }

  return {
    from(tableName) {
      return createQueryBuilder(tableName);
    },

    async rpc(fnName, params = {}) {
      const handler = rpcHandlers.get(fnName);
      if (typeof handler === 'function') {
        return handler(params, tables);
      }
      return {
        data: null,
        error: { message: `RPC function '${fnName}' is not mocked` }
      };
    },

    /**
     * Test helper: directly inspect or seed table rows.
     */
    tables,

    /**
     * Test helper: reset all tables, injected errors, and RPC handlers.
     */
    reset() {
      tables.users = [];
      tables.projects = [];
      tables.tasks = [];
      tables.task_comments = [];
      tables.invoices = [];
      tables.invoice_items = [];
      tableErrors.clear();
      rpcHandlers.clear();
    },

    /**
     * Test helper: simulate a database error for a specific table.
     */
    setTableError(tableName, error) {
      if (error === null || error === undefined) {
        tableErrors.delete(tableName);
      } else {
        tableErrors.set(tableName, error);
      }
    },

    /**
     * Test helper: register a mock handler for an RPC function.
     */
    setRpcHandler(fnName, handler) {
      if (!handler) {
        rpcHandlers.delete(fnName);
      } else {
        rpcHandlers.set(fnName, handler);
      }
    },

    /**
     * Test helper: seed a user with bcrypt password hash and return safe user + JWT token.
     */
    async seedUser({
      id = crypto.randomUUID(),
      full_name = 'Test User',
      email = 'user@flowdesk.test',
      password = 'Password123!',
      role = ROLES.CLIENT
    } = {}) {
      const now = nextTimestamp();
      const passwordHash = await bcrypt.hash(password, env.BCRYPT_SALT_ROUNDS);
      const user = {
        id,
        full_name,
        email: email.trim().toLowerCase(),
        password_hash: passwordHash,
        role,
        created_at: now,
        updated_at: now
      };
      tables.users.push(user);

      const token = jwt.sign(
        { sub: user.id, email: user.email, role: user.role },
        env.JWT_SECRET,
        { expiresIn: env.JWT_EXPIRES_IN }
      );

      const { password_hash: _removed, ...safeUser } = user;
      return { user: safeUser, token, password };
    }
  };
}

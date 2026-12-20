# FlowDesk Backend – Final Engineering Report

**Project:** FlowDesk – Client Portal, Project Tracker & Invoice Management Platform (REST API)  
**Target Repository Name:** `FlowDesk-Backend_AlchemistDigitalSolution`  
**Stack:** Node.js (v24.13.0, ES Modules), Express.js, Supabase PostgreSQL (`@supabase/supabase-js`), JWT, bcrypt (`bcryptjs`), Zod, Helmet, CORS, `express-rate-limit`, Swagger UI (`swagger-ui-express`), Node.js Test Runner + Supertest.

---

## 1. Project Architecture

FlowDesk follows a strict layered modular architecture separating HTTP transport, validation, business rules, and database persistence:

- **Config (`src/config/`)**: Startup Zod environment validation (`env.js`) and Supabase service-role client wrapper (`supabase.js`) with test-injection support.
- **Constants (`src/constants/`)**: Centralized roles (`admin`, `client`), entity statuses, and allowed state transitions (`TASK_STATUS_TRANSITIONS`, `INVOICE_STATUS_TRANSITIONS`).
- **Middleware (`src/middleware/`)**: JWT Bearer authentication (`authenticate.js`), RBAC (`authorize.js`), Zod request validation (`validate.js`), structured logging (`requestLogger.js`), 404 fallback (`notFound.js`), and centralized error mapping (`errorHandler.js`).
- **Utilities (`src/utils/`)**: `ApiError`, `ApiResponse`, `asyncHandler`, `pagination`, and scaled-integer decimal-safe arithmetic (`money.js`).
- **Validators (`src/validators/`)**: Strict Zod schemas (`.strict()`) rejecting mass-assignment fields (`role`, `progress_percentage`, `subtotal`, `tax_amount`, `total_amount`, `line_total`, `invoice_number`, `author_id`).
- **Repositories (`src/repositories/`)**: Ownership-aware, minimal-column Supabase queries for `users`, `projects`, `tasks`, `task_comments`, `invoices`, `invoice_items`, and `dashboard` (RPC + 3-query parallel fallback).
- **Services (`src/services/`)**: Business logic, RBAC ownership verification, server-side progress recalculation, server-side financial calculations, overdue invoice synchronization, and dashboard aggregation.
- **Controllers & Routes (`src/controllers/`, `src/routes/`)**: Thin async controllers and Express routers wired in `src/app.js`.
- **Database (`supabase/`)**: Consolidated `schema.sql`, 3 versioned migrations (`supabase/migrations/202612200001..0003`), and idempotent `seed.sql` with verified `bcryptjs` hashes.

---

## 2. Completed Features

| Area | Status | Details |
|------|--------|---------|
| Database Schema, Triggers, RLS & Seed | **COMPLETED** | 6 tables, constraints, 15 indexes, `updated_at` & `recalculate_project_progress` triggers, transactional invoice RPCs, `get_dashboard_stats` RPC, RLS policies, idempotent seed data |
| Infrastructure & Security | **VERIFIED** | Startup env validation, Helmet, env-driven CORS, global & auth rate limiting, centralized error handler, `/health` check |
| Authentication & RBAC | **VERIFIED** | Public client-only registration (blocks role escalation), bcrypt password hashing, JWT auth, `/api/auth/me`, strict admin/client RBAC |
| Projects, Tasks & Comments | **VERIFIED** | Full CRUD, pagination, search, status/priority/assignee filtering, sorting, valid task transitions, automatic `progress_percentage` recalculation, task comments with ownership checks |
| Invoices & Financial Engine | **VERIFIED** | CRUD, line items management, unique `INV-YYYY-XXXX` generation, scaled-integer server-side `subtotal`/`tax_amount`/`total_amount` (`TAX_RATE` default `0.10`), `paid` immutability, status transitions, automatic `sent` -> `overdue` detection |
| Dashboard & Reporting | **VERIFIED** | Admin-only `GET /api/dashboard/stats` returning all 11 metrics; excludes `draft` invoices from `unpaid_invoices` and `total_unpaid_revenue` |
| Interactive API Documentation | **VERIFIED** | OpenAPI 3.0.3 (`docs/openapi.yaml`) served via Swagger UI at `/docs` and JSON at `/docs/openapi.json` |

---

## 3. Database Migration Status

- **SQL Files & Migrations:** **COMPLETED** (`supabase/schema.sql`, `supabase/migrations/202612200001_initial_schema.sql`, `202612200002_triggers_and_functions.sql`, `202612200003_rls_and_security.sql`, `supabase/seed.sql`).
- **Live Supabase Deployment:** **NEEDS CONFIGURATION** — No Supabase CLI (`supabase`), Supabase MCP integration, or `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` credentials exist in this environment. Schema and seed SQL have been validated for syntax/structure and hash correctness locally, but have not yet been executed against a live Supabase project.

---

## 4. Number of API Endpoints

**24 API operations** (plus interactive Swagger UI `/docs` and `/docs/openapi.json`):
- **System (1):** `GET /health`
- **Auth (3):** `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- **Projects (5):** `GET /api/projects`, `POST /api/projects`, `GET /api/projects/:id`, `PUT /api/projects/:id`, `DELETE /api/projects/:id`
- **Tasks (6):** `GET /api/projects/:id/tasks`, `POST /api/projects/:id/tasks`, `GET /api/tasks/:id`, `PUT /api/tasks/:id`, `DELETE /api/tasks/:id`, `PATCH /api/tasks/:id/status`
- **Comments (2):** `GET /api/tasks/:id/comments`, `POST /api/tasks/:id/comments`
- **Invoices (6):** `GET /api/invoices`, `POST /api/invoices`, `GET /api/invoices/:id`, `PUT /api/invoices/:id`, `DELETE /api/invoices/:id`, `PATCH /api/invoices/:id/status`
- **Dashboard (1):** `GET /api/dashboard/stats`

---

## 5. Test Execution Summary

Executed via `npm test` (`node --import ./tests/helpers/testEnv.js --test tests/**/*.test.js`) using Node.js Test Runner + Supertest against the full Express application and a stateful in-memory Supabase mock (`tests/helpers/mockSupabase.js`):

- **Total Tests:** 34
- **Suites:** 9
- **Passed:** 34
- **Failed:** 0
- **Skipped / Cancelled:** 0

**Important Distinction:** All 34 automated HTTP/integration/security tests verified the real Express router, middleware, Zod schemas, JWT/bcrypt auth, RBAC, financial math, progress calculation, and error handling against the **in-memory Supabase mock**. Live end-to-end tests against an actual remote Supabase PostgreSQL database are **NOT EXECUTED / NEEDS CONFIGURATION** until Supabase credentials are provided.

---

## 6. Security Verification

- **VERIFIED:** `bcryptjs` password hashing (cost 12 in production/seed) and `password_hash` stripped from all API responses and comment author joins.
- **VERIFIED:** Public registration strictly creates `client` accounts and returns `403` on explicit `role` escalation attempts.
- **VERIFIED:** Strict Zod `.strict()` schemas reject mass assignment (`role`, `progress_percentage`, `subtotal`, `tax_amount`, `total_amount`, `line_total`, `invoice_number`, `author_id`).
- **VERIFIED:** Ownership-aware queries block cross-client project, task, comment, and invoice access with `403`.
- **VERIFIED:** PostgREST / SQL injection characters in search queries are safely escaped.
- **VERIFIED:** Helmet headers, environment-driven CORS (`403` on disallowed origin), and `express-rate-limit` (`429`) verified in integration tests.
- **VERIFIED:** Secret scan performed; `.env` excluded via `.gitignore`; no `service_role` keys or live secrets committed.

---

## 7. Known Limitations

1. Live Supabase PostgreSQL triggers (`recalculate_project_progress`, `update_updated_at_column`), RLS policies, and RPCs (`create_invoice_with_items`, `replace_invoice_items`, `get_dashboard_stats`) have not been executed against a live Supabase instance yet due to missing credentials.
2. GitHub remote push (`FlowDesk-Backend_AlchemistDigitalSolution`) and Render cloud deployment have not been executed because `gh` / `render` CLIs and account credentials are not configured in this workspace.
3. Minor status-code difference between services when an admin references a nonexistent `client_id`: `projectsService` returns `400 CLIENT_NOT_FOUND` while `invoicesService` returns `404 CLIENT_NOT_FOUND`.

---

## 8. Remaining Manual Configuration

1. **Supabase:** Create/select a Supabase project, run `supabase/migrations/*.sql` (or `supabase/schema.sql`) followed by `supabase/seed.sql` in the Supabase SQL Editor (or via `supabase db push`), and copy `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
2. **GitHub:** Create public repository `FlowDesk-Backend_AlchemistDigitalSolution`, add remote `origin`, and push `main`.
3. **Render:** Connect the GitHub repository using `render.yaml` (Blueprint) or a Web Service (`npm ci` / `npm start`, health check `/health`), configure `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `CORS_ORIGIN`, and `TAX_RATE`, then verify `GET /health` and `GET /docs`.

---

## 9. URLs & Deployment Status

- **GitHub Repository URL:** `NEEDS CONFIGURATION` — Local Git repository initialized and committed cleanly; awaiting GitHub CLI/token or manual `git remote add origin` + `git push`.
- **Live API URL:** `NEEDS CONFIGURATION` — Not yet deployed to Render.
- **Swagger Documentation URL:** `http://localhost:5000/docs` locally (verified functional in app); live URL `NEEDS CONFIGURATION` pending Render deployment.

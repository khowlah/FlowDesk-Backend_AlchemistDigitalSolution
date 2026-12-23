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

- **SQL Files & Migrations:** **COMPLETED** (`supabase/schema.sql`, `supabase/migrations/202612200001_initial_schema.sql`, `202612200002_triggers_and_functions.sql`, `202612200003_rls_and_security.sql`, `202612200004_harden_security_definer.sql`, `202612200005_grant_service_role_privileges.sql`, `supabase/seed.sql`).
- **Live Supabase Deployment:** **VERIFIED** — All 5 migrations (`initial_schema`, `triggers_and_functions`, `rls_and_security`, `harden_security_definer`, `grant_service_role_privileges`) and `seed.sql` were executed against Supabase project **`ohpprmjpigcjejdpinwx`** (`https://ohpprmjpigcjejdpinwx.supabase.co`, PostgreSQL 17, `eu-west-1`).
  - Verified all 6 tables (`users`: 3 rows, `projects`: 4 rows, `tasks`: 10 rows, `task_comments`: 6 rows, `invoices`: 4 rows, `invoice_items`: 9 rows), 24 indexes, automatic `progress_percentage` trigger (`25.00%` / `100.00%`), `get_dashboard_stats()` RPC (`total_paid_revenue: 4400`, `total_unpaid_revenue: 8811`), and **0 Security Advisor lints**.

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

- **Total Tests:** 35
- **Suites:** 9
- **Passed:** 35
- **Failed:** 0
- **Skipped / Cancelled:** 0

**Live Production Smoke Verification (`https://flowdesk-backend-o9jp.onrender.com`):**
- `GET /` -> `200` (with `Access-Control-Allow-Origin: http://localhost:3000`)
- `GET /health` -> `200` (`database.status: "connected"`)
- `GET /docs/` & `GET /docs/openapi.json` -> `200`
- `GET /api/auth/me` (unauthenticated) -> `401 MISSING_TOKEN`
- `POST /api/auth/login` (Admin `admin@flowdesk.io`) -> `200`
- `GET /api/auth/me`, `GET /api/projects`, `GET /api/invoices`, `GET /api/dashboard/stats` (Admin) -> `200`
- `POST /api/auth/login` (Client `sarah.chen@acmecorp.com`) -> `200`
- `GET /api/dashboard/stats` (Client) -> `403 INSUFFICIENT_ROLE`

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

1. Local `.env` still uses the `PASTE_YOUR_SERVICE_ROLE_KEY_HERE` placeholder until populated locally if running on `localhost:5000`; production on Render is configured and verified live.
2. Minor status-code difference between services when an admin references a nonexistent `client_id`: `projectsService` returns `400 CLIENT_NOT_FOUND` while `invoicesService` returns `404 CLIENT_NOT_FOUND`.

---

## 8. Remaining Manual Configuration

1. **Security Hygiene (Recommended):** Because a `sb_secret_...` key was pasted in chat during troubleshooting, rotate/generate a fresh Secret key in Supabase Dashboard -> Project Settings -> API and update `SUPABASE_SERVICE_ROLE_KEY` in Render Environment.
2. **CORS Production Origin:** Update `CORS_ORIGIN` in Render Environment to include your deployed FlowDesk frontend production URL once ready.

---

## 9. URLs & Deployment Status

- **GitHub Repository URL:** **VERIFIED** — `https://github.com/khowlah/FlowDesk-Backend_AlchemistDigitalSolution`
- **Live API URL:** **VERIFIED** — `https://flowdesk-backend-o9jp.onrender.com` (`GET /health` -> `200`, `database.status: "connected"`)
- **Swagger Documentation URL:** **VERIFIED** — `https://flowdesk-backend-o9jp.onrender.com/docs` (`GET /docs/openapi.json` -> `200`)

# FlowDesk Backend API

**FlowDesk** is a RESTful backend platform for client portals, project and task tracking, collaborative comments, invoice management, and executive dashboard analytics. Built with **Node.js (ES Modules)**, **Express**, **Supabase (PostgreSQL)**, **Zod**, and **JWT** authentication, it enforces strict Role-Based Access Control (RBAC), server-side financial/progress calculations, and database-level Row Level Security (RLS).

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Features](#2-features)
3. [Technology Stack](#3-technology-stack)
4. [Architecture](#4-architecture)
5. [Database Schema Overview](#5-database-schema-overview)
6. [Table Relationships](#6-table-relationships)
7. [Installation Instructions](#7-installation-instructions)
8. [Environment Variables](#8-environment-variables)
9. [Supabase Setup](#9-supabase-setup)
10. [Migration Instructions](#10-migration-instructions)
11. [Seed Instructions](#11-seed-instructions)
12. [Authentication & Authorization](#12-authentication--authorization)
13. [Complete API Endpoint Reference](#13-complete-api-endpoint-reference)
14. [Admin Demo Credentials](#14-admin-demo-credentials)
15. [Client Demo Credentials](#15-client-demo-credentials)
16. [Running Tests](#16-running-tests)
17. [Deployment Instructions (Render)](#17-deployment-instructions-render)
18. [Live API URL Status](#18-live-api-url-status)
19. [Swagger / OpenAPI Documentation URL](#19-swagger--openapi-documentation-url)

---

## 1. Project Overview

FlowDesk powers agency/freelancer-to-client delivery workflows by providing:
- A secure **Client Portal** where clients track only their own projects, inspect tasks, post comments, and view their invoices.
- An **Admin Control Plane** where administrators manage client projects, assign and transition tasks, generate tax-calculated invoices with line items, and monitor revenue and delivery KPIs.
- **Zero-trust client inputs**: Client-supplied `progress_percentage`, `invoice_number`, `line_total`, `subtotal`, `tax_amount`, `total_amount`, and privilege-escalation `role` fields are either rejected by strict Zod schemas or recalculated server-side.

---

## 2. Features

- **JWT Authentication & Registration Hardening**:
  - `bcryptjs` password hashing (`BCRYPT_SALT_ROUNDS`, default `12`).
  - Public registration (`POST /api/auth/register`) strictly creates `client` accounts and rejects any `role` field with `403 ROLE_ESCALATION_FORBIDDEN`.
  - `password_hash` is never returned in API responses or database queries exposed to clients.
- **Role-Based Access Control (RBAC)**:
  - `admin`: Full CRUD across projects, tasks, comments, invoices, and admin dashboard metrics.
  - `client`: Scoped exclusively to resources they own (`projects.client_id`, `invoices.client_id`, and tasks/comments belonging to their projects).
- **Automated Project Progress Tracking**:
  - Creating, updating, transitioning, or deleting tasks automatically recalculates `projects.progress_percentage` (`completed_tasks / total_tasks * 100`, rounded to 2 decimal places) via both service-layer recalculation and PostgreSQL triggers.
- **Task Status Workflow & Collaboration**:
  - Enforces valid task status transitions (`todo`, `in_progress`, `in_review`, `completed`; `completed` cannot transition directly back to `todo`).
  - Threaded chronological task comments (`task_comments`) with sanitized author details.
- **Server-Side Invoice Engine**:
  - Sequential yearly invoice numbers (`INV-YYYY-0001`, etc.) with collision retry handling.
  - Integer-cent arithmetic (`src/utils/money.js`) for `line_total`, `subtotal`, `tax_amount`, and `total_amount`.
  - Automatic synchronization of stale `sent` invoices (`due_date < today UTC`) to `overdue`.
  - Immutability protection: `paid` invoices cannot be edited (`409 INVOICE_PAID_IMMUTABLE`) or deleted (`409 INVOICE_PAID_CANNOT_DELETE`).
  - Validated invoice state machine (`draft`, `sent`, `overdue`, `paid`).
- **Executive Dashboard Metrics**:
  - Single-endpoint aggregation (`GET /api/dashboard/stats`) via PostgreSQL RPC `get_dashboard_stats()` with an application-layer fallback.
- **Security & Observability**:
  - `helmet`, configurable `cors`, JSON payload size limit (`1mb`), IP-based rate limiting (`express-rate-limit`), structured request logging, and standardized `ApiResponse` / `ApiError` envelopes.
- **Interactive OpenAPI 3.0.3 Documentation**:
  - Served at `/docs` via `swagger-ui-express` and `/docs/openapi.json` from `docs/openapi.yaml`.

---

## 3. Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Runtime** | Node.js `>=20.0.0` (ES Modules) |
| **Web Framework** | Express `^4.21.2` |
| **Database & BaaS** | Supabase (`@supabase/supabase-js` `^2.49.1`) / PostgreSQL |
| **Validation** | Zod `^3.24.2` |
| **Authentication** | `jsonwebtoken` `^9.0.2`, `bcryptjs` `^2.4.3` |
| **Security Middleware** | `helmet` `^8.0.0`, `cors` `^2.8.5`, `express-rate-limit` `^7.5.0` |
| **API Documentation** | OpenAPI 3.0.3 (`yaml` `^2.7.0`, `swagger-ui-express` `^5.0.1`) |
| **Testing** | Node.js built-in test runner (`node --test`), `supertest` `^7.0.0` |
| **Deployment** | Render (`render.yaml`) |

---

## 4. Architecture

FlowDesk follows a strict layered architecture with clear separation of concerns:

```text
HTTP Request
   │
   ▼
Routes (src/routes/*.routes.js)
   │  authenticate -> authorize -> validate (Zod)
   ▼
Controllers (src/controllers/*.controller.js)
   │  Thin HTTP handlers, ApiResponse formatting
   ▼
Services (src/services/*.service.js)
   │  Business rules, RBAC ownership checks, state transitions, financial math
   ▼
Repositories (src/repositories/*.repository.js)
   │  Supabase query builder & PostgreSQL RPC calls
   ▼
Supabase PostgreSQL (Tables, Triggers, RPC Functions, RLS Policies)
```

### Directory Tree

```text
f:\task5
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
├── render.yaml
├── README.md
├── docs/
│   ├── openapi.yaml
│   └── REQUIREMENTS.md
├── src/
│   ├── app.js
│   ├── server.js
│   ├── config/
│   │   ├── env.js
│   │   └── supabase.js
│   ├── constants/
│   │   ├── roles.js
│   │   └── statuses.js
│   ├── controllers/
│   │   ├── auth.controller.js
│   │   ├── comments.controller.js
│   │   ├── dashboard.controller.js
│   │   ├── invoices.controller.js
│   │   ├── projects.controller.js
│   │   └── tasks.controller.js
│   ├── middleware/
│   │   ├── authenticate.js
│   │   ├── authorize.js
│   │   ├── errorHandler.js
│   │   ├── notFound.js
│   │   ├── requestLogger.js
│   │   └── validate.js
│   ├── repositories/
│   │   ├── dashboard.repository.js
│   │   ├── invoices.repository.js
│   │   ├── projects.repository.js
│   │   ├── tasks.repository.js
│   │   └── users.repository.js
│   ├── routes/
│   │   ├── auth.routes.js
│   │   ├── dashboard.routes.js
│   │   ├── invoices.routes.js
│   │   ├── projects.routes.js
│   │   └── tasks.routes.js
│   ├── services/
│   │   ├── auth.service.js
│   │   ├── comments.service.js
│   │   ├── dashboard.service.js
│   │   ├── invoices.service.js
│   │   ├── projects.service.js
│   │   └── tasks.service.js
│   ├── utils/
│   │   ├── ApiError.js
│   │   ├── ApiResponse.js
│   │   ├── asyncHandler.js
│   │   ├── money.js
│   │   └── pagination.js
│   └── validators/
│       ├── auth.schemas.js
│       ├── invoices.schemas.js
│       ├── projects.schemas.js
│       └── tasks.schemas.js
├── supabase/
│   ├── schema.sql
│   ├── seed.sql
│   └── migrations/
│       ├── 202612200001_initial_schema.sql
│       ├── 202612200002_triggers_and_functions.sql
│       └── 202612200003_rls_and_security.sql
└── tests/
    ├── auth/
    │   └── auth.test.js
    ├── helpers/
    │   └── mockSupabase.js
    └── projects/
        └── projects.test.js
```

---

## 5. Database Schema Overview

All 6 PostgreSQL tables reside in the `public` schema with Row Level Security (RLS) enabled:

| Table | Purpose | Key Columns & Constraints |
| :--- | :--- | :--- |
| **`users`** | Platform accounts (`admin` & `client`) | `id` (UUID PK), `full_name`, `email` (UNIQUE + case-insensitive index `idx_users_email_lower`), `password_hash`, `role` (`'admin' \| 'client'`), `created_at`, `updated_at` |
| **`projects`** | Client delivery engagements | `id` (UUID PK), `title`, `description`, `client_id` (FK -> `users.id` ON DELETE RESTRICT), `status` (`planning`, `active`, `on_hold`, `completed`, `cancelled`), `start_date`, `due_date` (`due_date >= start_date`), `progress_percentage` (`0.00`–`100.00`), `created_at`, `updated_at` |
| **`tasks`** | Actionable work items inside projects | `id` (UUID PK), `project_id` (FK -> `projects.id` ON DELETE CASCADE), `title`, `description`, `status` (`todo`, `in_progress`, `in_review`, `completed`), `priority` (`low`, `medium`, `high`, `urgent`), `assignee_id` (FK -> `users.id` ON DELETE SET NULL), `due_date`, `created_at`, `updated_at` |
| **`task_comments`** | Chronological comments on tasks | `id` (UUID PK), `task_id` (FK -> `tasks.id` ON DELETE CASCADE), `author_id` (FK -> `users.id` ON DELETE CASCADE), `content` (non-empty trimmed text), `created_at` |
| **`invoices`** | Client billing headers | `id` (UUID PK), `invoice_number` (UNIQUE), `client_id` (FK -> `users.id` ON DELETE RESTRICT), `project_id` (FK -> `projects.id` ON DELETE SET NULL), `issue_date`, `due_date` (`due_date >= issue_date`), `status` (`draft`, `sent`, `paid`, `overdue`), `subtotal`, `tax_amount`, `total_amount`, `created_at`, `updated_at` |
| **`invoice_items`** | Line items belonging to an invoice | `id` (UUID PK), `invoice_id` (FK -> `invoices.id` ON DELETE CASCADE), `description`, `quantity` (`> 0`), `unit_price` (`>= 0`), `line_total` (`>= 0`), `created_at` |

### Database Triggers & RPC Functions

- `trg_*_updated_at`: Automatically updates `updated_at` on `users`, `projects`, `tasks`, and `invoices`.
- `trg_tasks_recalculate_project_progress`: Automatically invokes `recalculate_project_progress_for_project(project_id)` after `INSERT`, `UPDATE`, or `DELETE` on `tasks`.
- `create_invoice_with_items(...)` & `replace_invoice_items(...)`: Transactional `SECURITY DEFINER` PostgreSQL functions for server-side invoice item calculation.
- `get_dashboard_stats()`: `SECURITY DEFINER` PostgreSQL RPC aggregating project, task, and invoice KPIs.

---

## 6. Table Relationships

```text
+------------------+
|      users       |
|------------------|
| PK id            |
|    full_name     |
|    email         |
|    password_hash |
|    role          |
+--------+---------+
         |
         +-----------------------------------------+-----------------------------------------+
         | 1                                       | 1                                       | 1
         | (client_id, ON DELETE RESTRICT)         | (assignee_id, ON DELETE SET NULL)       | (client_id, ON DELETE RESTRICT)
         v N                                       v N                                       v N
+--------+---------+     1     +----------+-----+  |                        +----------------+--------+
|     projects     +---------->|     tasks      |<-+                        |        invoices         |
|------------------|     N     |----------------|                           |-------------------------|
| PK id            |  CASCADE  | PK id          |                           | PK id                   |
| FK client_id     |           | FK project_id  |                           |    invoice_number       |
|    title         |           | FK assignee_id |                           | FK client_id            |
|    status        |           |    title       |                           | FK project_id (SET NULL)|
|    progress_pct  |           |    status      |                           |    status / dates       |
+--------+---------+           |    priority    |                           |    subtotal/tax/total   |
         |                     +-------+--------+                           +------------+------------+
         |                             | 1                                               | 1
         |                             | (task_id, ON DELETE CASCADE)                    | (invoice_id, ON DELETE CASCADE)
         |                             v N                                               v N
         |                     +-------+--------+                           +------------+------------+
         |                     | task_comments  |                           |      invoice_items      |
         |                     |----------------|                           |-------------------------|
         |                     | PK id          |                           | PK id                   |
         |                     | FK task_id     |                           | FK invoice_id           |
         |                     | FK author_id   |<-- users.id (CASCADE)     |    description          |
         |                     |    content     |                           |    quantity / unit_price|
         |                     +----------------+                           |    line_total           |
         |                                                                  +-------------------------+
         +------------------------------------------------------------------^
                         optional link: invoices.project_id (0..1)
```

---

## 7. Installation Instructions

1. **Prerequisites**:
   - **Node.js** `>= 20.0.0` (`node -v`)
   - **npm** `>= 10.x`
   - A **Supabase** project (free or paid tier)

2. **Clone and install dependencies**:
   ```bash
   git clone <your-repository-url>
   cd task5
   npm install
   ```

3. **Create your local `.env` file**:
   ```bash
   cp .env.example .env
   ```
   Populate the Supabase credentials and JWT secret in `.env` (see [Environment Variables](#8-environment-variables)).

4. **Start the server**:
   ```bash
   # Development mode with auto-reload
   npm run dev

   # Production mode
   npm start
   ```
   The API listens on `http://localhost:5000` by default.

---

## 8. Environment Variables

All environment variables are validated at startup via Zod in `src/config/env.js`.

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `5000` | HTTP server port (`1`–`65535`). Set to `10000` on Render. |
| `NODE_ENV` | No | `development` | One of `development`, `production`, `test`. |
| `SUPABASE_URL` | Yes (non-test) | — | Your Supabase project URL (`https://<project-ref>.supabase.co`). |
| `SUPABASE_ANON_KEY` | Recommended | — | Supabase anonymous public key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes (non-test) | — | Supabase `service_role` key used by the backend client. Keep secret; never expose to browsers. |
| `JWT_SECRET` | Yes (non-test) | — | Secret key for signing JWTs (minimum 16 chars; recommend 32+ random characters). |
| `JWT_EXPIRES_IN` | No | `7d` | JWT expiration duration passed to `jsonwebtoken`. |
| `BCRYPT_SALT_ROUNDS` | No | `12` | Cost factor for `bcryptjs` (`4`–`15`; `test` defaults to `4` for speed). |
| `CORS_ORIGIN` | No | `http://localhost:3000,http://localhost:5173` | Comma-separated list of allowed CORS origins (or `*`). |
| `RATE_LIMIT_WINDOW_MS` | No | `900000` | Rate limit window in milliseconds (`900000` = 15 minutes). |
| `RATE_LIMIT_MAX_REQUESTS` | No | `100` | Max requests per IP per window across `/api/*`. |
| `AUTH_RATE_LIMIT_MAX_REQUESTS` | No | `20` | Max requests per IP per window for `/api/auth/register` and `/api/auth/login`. |
| `TAX_RATE` | No | `0.10` | Default invoice tax rate as a decimal fraction (`0`–`1`). |

### Financial Calculation & Reporting Rules

- **Tax Rate Rule (`TAX_RATE`)**:
  - `TAX_RATE` defines the default tax rate as a decimal fraction between `0` and `1` (e.g., `0.00` = 0%, `0.10` = 10%, `0.15` = 15%).
  - When creating or updating an invoice (`POST /api/invoices`, `PUT /api/invoices/:id`), the server computes `line_total = round(quantity * unit_price, 2)`, `subtotal = sum(line_total)`, `tax_amount = round(subtotal * tax_rate, 2)`, and `total_amount = subtotal + tax_amount` using integer-cent math (`src/utils/money.js`).
  - `tax_rate` defaults to `env.TAX_RATE` unless an admin explicitly supplies a valid `tax_rate` (`0`–`1`) in the request body. Client-supplied `line_total`, `subtotal`, `tax_amount`, `total_amount`, or `invoice_number` are always rejected with `400 Bad Request`.
- **Unpaid Revenue Calculation Rule (`draft` exclusion)**:
  - In `GET /api/dashboard/stats` (both `get_dashboard_stats()` RPC and `aggregateDashboardStats()` in `src/services/dashboard.service.js`), **`draft` invoices are intentionally excluded** from `unpaid_invoices` and `total_unpaid_revenue`.
  - Only **`sent`** and **`overdue`** invoices (including `sent` invoices whose `due_date < today UTC`, which are effectively treated as `overdue`) represent billed unpaid receivables and count toward `unpaid_invoices` and `total_unpaid_revenue`.

---

## 9. Supabase Setup

1. Create a new project in the [Supabase Dashboard](https://supabase.com/).
2. Navigate to **Project Settings -> API** and copy:
   - **Project URL** -> `SUPABASE_URL`
   - **anon public key** -> `SUPABASE_ANON_KEY`
   - **service_role secret key** -> `SUPABASE_SERVICE_ROLE_KEY`
3. Navigate to **SQL Editor** in the Supabase Dashboard to apply the database schema and seed data (or use the Supabase CLI as shown below).

---

## 10. Migration Instructions

You can initialize the database either using the consolidated schema file or the ordered migration files:

### Option A: Consolidated Schema (`supabase/schema.sql`)
1. Open the **Supabase SQL Editor**.
2. Paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.

### Option B: Incremental Migrations (`supabase/migrations/`)
Run the migration files in strict chronological order (via Supabase CLI `supabase db push` or SQL Editor):
1. `supabase/migrations/202612200001_initial_schema.sql` — Creates `pgcrypto`, all 6 tables, constraints, and indexes.
2. `supabase/migrations/202612200002_triggers_and_functions.sql` — Creates `update_updated_at_column`, `recalculate_project_progress`, `create_invoice_with_items`, `replace_invoice_items`, and `get_dashboard_stats`.
3. `supabase/migrations/202612200003_rls_and_security.sql` — Enables RLS on all 6 tables, revokes `password_hash` column privileges from `anon`/`authenticated`, creates RLS policies, and restricts RPC execution to `service_role`.

---

## 11. Seed Instructions

`supabase/seed.sql` is idempotent (`ON CONFLICT DO NOTHING`) and populates:
- 3 demo users (1 admin, 2 clients)
- 4 projects across `active`, `completed`, `planning`, and `on_hold` statuses
- Tasks across all statuses (`todo`, `in_progress`, `in_review`, `completed`) and priorities (`low`, `medium`, `high`, `urgent`)
- Task comments from both admin and clients
- Invoices across `paid`, `sent`, `overdue`, and `draft` statuses with line items

To seed the database:
1. Ensure migrations have been applied first.
2. Open the **Supabase SQL Editor**, paste the contents of [`supabase/seed.sql`](supabase/seed.sql), and click **Run** (or run via `psql "$DATABASE_URL" -f supabase/seed.sql`).

---

## 12. Authentication & Authorization

### JWT Bearer Flow
1. Call `POST /api/auth/login` (or `POST /api/auth/register`) with valid credentials.
2. Extract `data.token` from the response.
3. Send the token on every protected request:
   ```http
   Authorization: Bearer <your-jwt-token>
   ```
4. The `authenticate` middleware verifies the JWT signature (`JWT_SECRET`), checks expiration (`JWT_EXPIRES_IN`), and loads the current user (`id`, `full_name`, `email`, `role`, `created_at`, `updated_at`) into `req.user`.

### RBAC & Registration Security Rules
- **Public Registration Hardening**: `POST /api/auth/register` always creates users with `role: "client"`. Passing any `role` field in the JSON body is rejected with `403 Forbidden` (`ROLE_ESCALATION_FORBIDDEN`). Admin accounts must be provisioned via database seed or privileged administrative SQL.
- **Role Enforcement**: Admin-only routes use `authorize('admin')` and return `403 Forbidden` (`INSUFFICIENT_ROLE`) if accessed by a `client`.
- **Ownership Scoping**:
  - `GET /api/projects` and `GET /api/invoices` automatically scope results to `req.user.id` when `req.user.role === 'client'`.
  - `GET /api/projects/:id`, `GET /api/projects/:id/tasks`, `GET /api/tasks/:id`, `GET /api/tasks/:id/comments`, `POST /api/tasks/:id/comments`, and `GET /api/invoices/:id` return `403 Forbidden` (`FORBIDDEN`) if a `client` attempts to access another client's project, task, or invoice.

---

## 13. Complete API Endpoint Reference

| Method | Endpoint | Auth | Allowed Roles | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/health` | No | Public | Health check & Supabase connectivity probe (`200` / `503`) |
| `GET` | `/docs` | No | Public | Interactive Swagger UI documentation |
| `GET` | `/docs/openapi.json` | No | Public | Raw OpenAPI 3.0.3 JSON specification |
| `POST` | `/api/auth/register` | No | Public (`client` only) | Register a new client account; rejects `role` field (`403`) |
| `POST` | `/api/auth/login` | No | Public | Authenticate with email/password and receive JWT |
| `GET` | `/api/auth/me` | JWT | `admin`, `client` | Retrieve authenticated user profile |
| `GET` | `/api/projects` | JWT | `admin`, `client` | List paginated projects (clients see only their own) |
| `POST` | `/api/projects` | JWT | `admin` | Create a project (`progress_percentage` initialized to `0`) |
| `GET` | `/api/projects/:id` | JWT | `admin`, `client` (owner) | Get project details by UUID |
| `PUT` | `/api/projects/:id` | JWT | `admin` | Update project metadata, status, or dates |
| `DELETE` | `/api/projects/:id` | JWT | `admin` | Delete a project (cascades to tasks & comments) |
| `GET` | `/api/projects/:id/tasks` | JWT | `admin`, `client` (owner) | List paginated tasks for a project |
| `POST` | `/api/projects/:id/tasks` | JWT | `admin` | Create a task and recalculate project progress |
| `GET` | `/api/tasks/:id` | JWT | `admin`, `client` (owner) | Get task details by UUID |
| `PUT` | `/api/tasks/:id` | JWT | `admin` | Update task fields, validate transition, recalculate progress |
| `DELETE` | `/api/tasks/:id` | JWT | `admin` | Delete task and recalculate project progress |
| `PATCH` | `/api/tasks/:id/status` | JWT | `admin` | Update task status and recalculate project progress |
| `GET` | `/api/tasks/:id/comments` | JWT | `admin`, `client` (owner) | List chronological comments with author metadata |
| `POST` | `/api/tasks/:id/comments` | JWT | `admin`, `client` (owner) | Add a comment (`author_id` derived from JWT) |
| `GET` | `/api/invoices` | JWT | `admin`, `client` | List paginated invoices & sync overdue status |
| `POST` | `/api/invoices` | JWT | `admin` | Create invoice with server-computed totals & invoice number |
| `GET` | `/api/invoices/:id` | JWT | `admin`, `client` (owner) | Get invoice with `invoice_items` & sync overdue status |
| `PUT` | `/api/invoices/:id` | JWT | `admin` | Update unpaid invoice & recalculate totals (`409` if `paid`) |
| `DELETE` | `/api/invoices/:id` | JWT | `admin` | Delete unpaid invoice (`409` if `paid`) |
| `PATCH` | `/api/invoices/:id/status` | JWT | `admin` | Transition invoice status via `INVOICE_STATUS_TRANSITIONS` |
| `GET` | `/api/dashboard/stats` | JWT | `admin` | Get aggregated project, task, and revenue KPIs |

---

## 14. Admin Demo Credentials

Seeded by `supabase/seed.sql`:

| Name | Role | Email | Password |
| :--- | :--- | :--- | :--- |
| Alex Rivera | `admin` | `admin@flowdesk.io` | `Admin@FlowDesk2026!` |

---

## 15. Client Demo Credentials

Seeded by `supabase/seed.sql`:

| Name | Role | Email | Password |
| :--- | :--- | :--- | :--- |
| Sarah Chen | `client` | `sarah.chen@acmecorp.com` | `Client@FlowDesk2026!` |
| Marcus Wright | `client` | `marcus.wright@novatech.io` | `Client@FlowDesk2026!` |

---

## 16. Running Tests

Tests use Node's native test runner (`node --test`) with `supertest` and mocked Supabase adapters in unit tests so they run offline without external database calls:

```bash
# Run all test suites
npm test

# Run unit tests only
npm run test:unit

# Run integration tests (requires test/live Supabase config when integration suites are present)
npm run test:integration
```

---

## 17. Deployment Instructions (Render)

FlowDesk includes a [`render.yaml`](render.yaml) Blueprint specification for Render Web Services:

- **Runtime**: `node` (`>=20.0.0`)
- **Build Command**: `npm ci`
- **Start Command**: `npm start`
- **Health Check Path**: `/health`
- **Region / Plan**: `oregon` / `free`

### Steps to Deploy on Render
1. Push this repository to GitHub/GitLab.
2. In the [Render Dashboard](https://dashboard.render.com/), choose **New + -> Blueprint** and select your repository.
3. Render will detect `render.yaml` (`flowdesk-backend`) and prompt for the `sync: false` secrets:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `CORS_ORIGIN` (comma-separated frontend URLs, e.g., `https://your-frontend.vercel.app`)
4. `JWT_SECRET` is auto-generated by Render (`generateValue: true`), and `NODE_ENV=production`, `PORT=10000`, `JWT_EXPIRES_IN=7d`, `BCRYPT_SALT_ROUNDS=12`, rate limits, and `TAX_RATE=0.10` are preconfigured in `render.yaml`.
5. Once deployed, Render polls `GET /health` and expects HTTP `200` with `database.status: "connected"`.

---

## 18. Live API URL Status

- **Status**: **Pending Render deployment (not yet deployed)**.
- **Local Development URL**: `http://localhost:5000`
- **Expected Render URL (once deployed via Blueprint)**: `https://flowdesk-backend.onrender.com`

---

## 19. Swagger / OpenAPI Documentation URL

Interactive Swagger UI and the raw OpenAPI 3.0.3 JSON spec are served directly by Express (`src/app.js`) from `docs/openapi.yaml`:

- **Local Swagger UI**: `http://localhost:5000/docs`
- **Local OpenAPI JSON**: `http://localhost:5000/docs/openapi.json`
- **Deployed Swagger UI (pending Render deployment)**: `https://flowdesk-backend.onrender.com/docs`
- **Deployed OpenAPI JSON (pending Render deployment)**: `https://flowdesk-backend.onrender.com/docs/openapi.json`

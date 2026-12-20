-- ============================================================================
-- FlowDesk Idempotent Seed Script
-- Demo Credentials (bcryptjs cost 12):
--   Admin:    admin@flowdesk.io          / Admin@FlowDesk2026!
--   Client 1: sarah.chen@acmecorp.com    / Client@FlowDesk2026!
--   Client 2: marcus.wright@novatech.io  / Client@FlowDesk2026!
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Users (1 Admin, 2 Clients)
-- ----------------------------------------------------------------------------
INSERT INTO public.users (id, full_name, email, password_hash, role)
VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    'Alex Rivera',
    'admin@flowdesk.io',
    '$2a$12$Jo.rFN/43z.kJ5ZfrW/Op./P/NRzOANTXDraTXUyVdeDwsaELhSy2',
    'admin'
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'Sarah Chen',
    'sarah.chen@acmecorp.com',
    '$2a$12$gxDSXDSUfdQd1ZXavebaD./34hbHE9sLxNNeQ3S1vdgUy70XEdu2i',
    'client'
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    'Marcus Wright',
    'marcus.wright@novatech.io',
    '$2a$12$AGzzIyUmxrX7x/MSXPvC5.LzEJaA7PnxZFNAJZmssaXT7sD79VSy2',
    'client'
  )
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Projects (4 projects across active, completed, planning, on_hold)
--    Note: progress_percentage is automatically recalculated by task triggers.
-- ----------------------------------------------------------------------------
INSERT INTO public.projects (id, title, description, client_id, status, start_date, due_date, progress_percentage)
VALUES
  (
    '22222222-2222-4222-8222-222222222201',
    'Acme E-Commerce Platform Redesign',
    'Full storefront UX overhaul, checkout optimization, and Stripe webhook integration.',
    '11111111-1111-4111-8111-111111111102',
    'active',
    '2026-10-01',
    '2027-01-31',
    0.00
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    'Acme Brand Guidelines & Design System',
    'Unified typography, accessible color palette, and reusable Figma component library.',
    '11111111-1111-4111-8111-111111111102',
    'completed',
    '2026-08-01',
    '2026-10-15',
    0.00
  ),
  (
    '22222222-2222-4222-8222-222222222203',
    'NovaTech Cloud Telemetry Dashboard',
    'Real-time WebSocket metrics ingestion and time-series visualization portal.',
    '11111111-1111-4111-8111-111111111103',
    'planning',
    '2026-12-01',
    '2027-03-15',
    0.00
  ),
  (
    '22222222-2222-4222-8222-222222222204',
    'NovaTech Mobile Companion App',
    'Cross-platform React Native companion app for field engineers.',
    '11111111-1111-4111-8111-111111111103',
    'on_hold',
    '2026-09-15',
    '2027-02-28',
    0.00
  )
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Tasks (10 tasks covering all 4 statuses & all 4 priorities)
-- ----------------------------------------------------------------------------
INSERT INTO public.tasks (id, project_id, title, description, status, priority, assignee_id, due_date)
VALUES
  (
    '33333333-3333-4333-8333-333333333301',
    '22222222-2222-4222-8222-222222222201',
    'Design checkout wireframes',
    'Create responsive low- and high-fidelity checkout wireframes with address validation.',
    'completed',
    'high',
    '11111111-1111-4111-8111-111111111101',
    '2026-10-20'
  ),
  (
    '33333333-3333-4333-8333-333333333302',
    '22222222-2222-4222-8222-222222222201',
    'Implement Stripe payment webhook',
    'Verify Stripe webhook signatures and handle payment_intent.succeeded idempotently.',
    'in_review',
    'urgent',
    '11111111-1111-4111-8111-111111111101',
    '2026-12-28'
  ),
  (
    '33333333-3333-4333-8333-333333333303',
    '22222222-2222-4222-8222-222222222201',
    'Build responsive product catalog',
    'Implement faceted search filters, sorting, and lazy-loaded product cards.',
    'in_progress',
    'high',
    '11111111-1111-4111-8111-111111111101',
    '2027-01-10'
  ),
  (
    '33333333-3333-4333-8333-333333333304',
    '22222222-2222-4222-8222-222222222201',
    'Run accessibility & Lighthouse audit',
    'Verify WCAG 2.1 AA compliance and 95+ Lighthouse performance score.',
    'todo',
    'medium',
    NULL,
    '2027-01-22'
  ),
  (
    '33333333-3333-4333-8333-333333333305',
    '22222222-2222-4222-8222-222222222202',
    'Finalize typography & color tokens',
    'Publish semantic design tokens for light and dark themes.',
    'completed',
    'medium',
    '11111111-1111-4111-8111-111111111101',
    '2026-09-10'
  ),
  (
    '33333333-3333-4333-8333-333333333306',
    '22222222-2222-4222-8222-222222222202',
    'Deliver Figma component library',
    'Export documented Figma UI kit with interactive variants.',
    'completed',
    'low',
    '11111111-1111-4111-8111-111111111101',
    '2026-10-10'
  ),
  (
    '33333333-3333-4333-8333-333333333307',
    '22222222-2222-4222-8222-222222222203',
    'Define WebSocket telemetry schema',
    'Specify JSON payload contracts and heartbeat intervals for edge sensors.',
    'in_progress',
    'high',
    '11111111-1111-4111-8111-111111111101',
    '2027-01-15'
  ),
  (
    '33333333-3333-4333-8333-333333333308',
    '22222222-2222-4222-8222-222222222203',
    'Draft onboarding documentation',
    'Prepare client onboarding checklist and API credential provisioning guide.',
    'todo',
    'low',
    '11111111-1111-4111-8111-111111111103',
    '2027-02-20'
  ),
  (
    '33333333-3333-4333-8333-333333333309',
    '22222222-2222-4222-8222-222222222204',
    'Evaluate React Native push notifications',
    'Benchmark FCM/APNs delivery latency for critical field alerts.',
    'in_review',
    'medium',
    '11111111-1111-4111-8111-111111111101',
    '2026-11-30'
  ),
  (
    '33333333-3333-4333-8333-333333333310',
    '22222222-2222-4222-8222-222222222204',
    'Provision iOS TestFlight certificates',
    'Configure App Store Connect signing profiles and CI distribution.',
    'todo',
    'urgent',
    '11111111-1111-4111-8111-111111111103',
    '2027-01-25'
  )
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. Task Comments (6 comments from both admin and clients)
-- ----------------------------------------------------------------------------
INSERT INTO public.task_comments (id, task_id, author_id, content, created_at)
VALUES
  (
    '44444444-4444-4444-8444-444444444401',
    '33333333-3333-4333-8333-333333333301',
    '11111111-1111-4111-8111-111111111101',
    'Updated checkout wireframes with single-page address validation.',
    '2026-10-18T10:15:00Z'
  ),
  (
    '44444444-4444-4444-8444-444444444402',
    '33333333-3333-4333-8333-333333333301',
    '11111111-1111-4111-8111-111111111102',
    'Looks great! Approved for engineering handoff.',
    '2026-10-19T14:30:00Z'
  ),
  (
    '44444444-4444-4444-8444-444444444403',
    '33333333-3333-4333-8333-333333333302',
    '11111111-1111-4111-8111-111111111101',
    'Webhook signature verification is deployed to staging and ready for review.',
    '2026-12-15T09:00:00Z'
  ),
  (
    '44444444-4444-4444-8444-444444444404',
    '33333333-3333-4333-8333-333333333302',
    '11111111-1111-4111-8111-111111111102',
    'Our QA team is running test transactions this afternoon.',
    '2026-12-15T16:45:00Z'
  ),
  (
    '44444444-4444-4444-8444-444444444405',
    '33333333-3333-4333-8333-333333333307',
    '11111111-1111-4111-8111-111111111103',
    'Please ensure sensor payload timestamps use UTC ISO-8601 format.',
    '2026-12-12T11:20:00Z'
  ),
  (
    '44444444-4444-4444-8444-444444444406',
    '33333333-3333-4333-8333-333333333309',
    '11111111-1111-4111-8111-111111111101',
    'Paused push notification setup while waiting for Apple Developer org approval.',
    '2026-11-28T13:10:00Z'
  )
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. Invoices (4 invoices: paid, sent, overdue, draft; 10% tax rate)
-- ----------------------------------------------------------------------------
INSERT INTO public.invoices (id, invoice_number, client_id, project_id, issue_date, due_date, status, subtotal, tax_amount, total_amount)
VALUES
  (
    '55555555-5555-4555-8555-555555555501',
    'INV-2026-001',
    '11111111-1111-4111-8111-111111111102',
    '22222222-2222-4222-8222-222222222202',
    '2026-10-16',
    '2026-11-15',
    'paid',
    4000.00,
    400.00,
    4400.00
  ),
  (
    '55555555-5555-4555-8555-555555555502',
    'INV-2026-002',
    '11111111-1111-4111-8111-111111111102',
    '22222222-2222-4222-8222-222222222201',
    '2026-12-10',
    '2027-01-10',
    'sent',
    5400.00,
    540.00,
    5940.00
  ),
  (
    '55555555-5555-4555-8555-555555555503',
    'INV-2026-003',
    '11111111-1111-4111-8111-111111111103',
    '22222222-2222-4222-8222-222222222204',
    '2026-10-01',
    '2026-10-31',
    'overdue',
    2610.00,
    261.00,
    2871.00
  ),
  (
    '55555555-5555-4555-8555-555555555504',
    'INV-2026-004',
    '11111111-1111-4111-8111-111111111103',
    '22222222-2222-4222-8222-222222222203',
    '2026-12-18',
    '2027-01-18',
    'draft',
    2400.00,
    240.00,
    2640.00
  )
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 6. Invoice Items (9 items; quantity * unit_price = line_total)
-- ----------------------------------------------------------------------------
INSERT INTO public.invoice_items (id, invoice_id, description, quantity, unit_price, line_total)
VALUES
  (
    '66666666-6666-4666-8666-666666666601',
    '55555555-5555-4555-8555-555555555501',
    'Brand Discovery & Audit',
    10.00,
    150.00,
    1500.00
  ),
  (
    '66666666-6666-4666-8666-666666666602',
    '55555555-5555-4555-8555-555555555501',
    'Figma Design System & Tokens',
    20.00,
    125.00,
    2500.00
  ),
  (
    '66666666-6666-4666-8666-666666666603',
    '55555555-5555-4555-8555-555555555502',
    'UX Wireframes & Checkout Flow',
    16.00,
    140.00,
    2240.00
  ),
  (
    '66666666-6666-4666-8666-666666666604',
    '55555555-5555-4555-8555-555555555502',
    'Stripe Payment Integration',
    12.50,
    160.00,
    2000.00
  ),
  (
    '66666666-6666-4666-8666-666666666605',
    '55555555-5555-4555-8555-555555555502',
    'Catalog Frontend Components',
    8.00,
    145.00,
    1160.00
  ),
  (
    '66666666-6666-4666-8666-666666666606',
    '55555555-5555-4555-8555-555555555503',
    'Mobile Architecture Spike',
    12.00,
    150.00,
    1800.00
  ),
  (
    '66666666-6666-4666-8666-666666666607',
    '55555555-5555-4555-8555-555555555503',
    'Push Notification Prototype',
    6.00,
    135.00,
    810.00
  ),
  (
    '66666666-6666-4666-8666-666666666608',
    '55555555-5555-4555-8555-555555555504',
    'Telemetry Data Modeling',
    10.00,
    165.00,
    1650.00
  ),
  (
    '66666666-6666-4666-8666-666666666609',
    '55555555-5555-4555-8555-555555555504',
    'Real-Time Charting Setup',
    5.00,
    150.00,
    750.00
  )
ON CONFLICT DO NOTHING;

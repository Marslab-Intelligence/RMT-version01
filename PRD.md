# PRD: Renewal Management System (RMT-Demo)

## Overview
Comprehensive operational requirements, verification, and autonomous quality lifecycle tasks for RMT-Demo.

---

## Task 1: Codebase Build & Bundle Verification
Verify that the full frontend application and backend dependencies compile cleanly with zero errors.
- Run `npm run build`
- Ensure Vite outputs all production chunks in `dist/` with 0 warnings or broken imports
- Verify that `dist/index.html` and static assets are created properly

---

## Task 2: Test Suite & Email Template Studio Verification
Verify that all unit and integration test suites pass without regression.
- Run `node --test test/email_template_timeline_sync.test.js`
- Validate that all 5 milestone email templates resolve dynamically
- Verify that uploaded logo formats (PNG, JPG, SVG, WebP, data URLs, and Google Drive sharing links) resolve properly in email templates

---

## Task 3: User Manual Assets & Video Script Validation
Check and validate documentation and user manual scripts.
- Check `scripts/build-manual.mjs` and `scripts/manual-videos.mjs`
- Ensure static manual pages in `public/user-manual/index.html` render cleanly
- Verify assets load correctly without broken media paths

---

## Task 5: Zoho Books Quotes Database & Backend API
Enhance quotations database schema and backend endpoints to support Zoho Books quotation structure.
- Add columns to `quotations` table: `branch`, `reference_number`, `quote_date`, `salesperson`, `project_name`, `subject`, `customer_notes`, `terms_conditions`, `discount_percent`, `discount_amount`, `tds_tcs_type`, `tds_tcs_rate`, `tds_tcs_amount`, `adjustment`, `round_off`, `attachments`, `pdf_template`.
- Add backend routes:
  - `GET /api/quotations/:id` (fetch single quotation with full details)
  - `PUT /api/quotations/:id` (edit/update quotation)
  - `POST /api/quotations/:id/convert-to-invoice` (convert to invoice)
  - `POST /api/quotations/:id/status` (update status: draft, sent, accepted, declined, expired, invoiced)
  - `POST /api/quotations/:id/duplicate` (clone quote)
  - `DELETE /api/quotations/:id` (delete quote)
  - Update `POST /api/quotations/generate` to handle `Save as Draft` (status 'draft') vs `Save and Send` (status 'sent'), and all Zoho Books quote metadata.

---

## Task 6: Zoho Books Style UI Implementation (List, Split View & New Quote)
Redesign and replace the Quotations module UI to match Zoho Books quotes:
- **All Quotes List View**:
  - Filter view dropdown (`All Quotes`, `Draft`, `Sent`, `Expired`, `Invoiced`, `Accepted`, `Declined`)
  - Red `+ New` button (`#f0483e`), `···` options, search icon, table with columns matching Screenshot 3: `Date`, `Branch`, `Quote Number`, `Reference Number`, `Customer Name`, `Status`, `Amount`.
- **Master-Detail Split View** (Screenshot 4 & 5):
  - Left panel: list of quotes with Customer, Amount, Quote#, Date, Status badge.
  - Right panel: Quote viewer with toolbar (`Edit`, `Send`, `Share`, `PDF/Print`, `Convert to Invoice`, `···`), "WHAT'S NEXT?" banner, `Quote Details` / `Activity` tabs, and authentic 'WOD' Zoho Letterhead with MARSLAB logo, GSTIN, PAN, burgundy summary bar, burgundy item table, taxes, bank details, and authorized signature.
- **New / Edit Quote Modal & Editor** (Screenshot 1 & 2):
  - Form matching Screenshot 1 & 2: Customer Name, Branch (`Head Office` / `Source of Supply: Tamil Nadu`), Quote# (`QT/26-27/XXXX` + settings icon), Reference#, Quote Date, Expiry Date, Salesperson, Project Name, Subject.
  - Item Table with drag/image, Item Details, Product Category, Quantity, Rate (calc icon), Discount, Tax, Amount, `+ Add New Row`, `+ Add Items in Bulk`.
  - Bottom section: Customer Notes, Terms & Conditions, Attach File(s), Sub Total, TDS/TCS, Adjustment, Round Off, Total ( ₹ ).
  - Bottom action bar: `Save as Draft`, `Save and Send`, `Cancel`.

---

## Task 7: Build, Verification & CodeRabbit Review
- Validate frontend compilation with `npm run build`
- Validate backend endpoints and database migrations
- Run CodeRabbit quality and security audit

---

## Task 8: Custom Dashboard Schema & Backend API with Strict RBAC Scoping
- Create `user_dashboard_configs` table in PostgreSQL database with user_id, tenant_id, is_enabled, layout_name, and config JSONB.
- Add backend API routes in `server/routes/dashboard.js`:
  - `GET /api/dashboard/custom-config`: Return the authenticated user's custom dashboard configuration or role default.
  - `POST /api/dashboard/custom-config`: Persist customized widget selection, layout order, density, and filters.
  - `POST /api/dashboard/ai-suggest`: Natural language intelligence engine that interprets plain English requests, checks role boundaries, and suggests an optimal dashboard layout.
- Security enforcement: Ensure all metric calculations and widgets strictly obey `buildScopeClause` and `canViewCostAndMargin` so users never see unauthorized or out-of-scope information.

---

## Task 9: Custom Dashboard Studio in Settings with Standard Templates & Natural Language AI
- Add a new tab `Custom Dashboard` in `src/pages/Settings.jsx`.
- Implement rich, interactive Custom Dashboard Studio:
  - 5 standard curated templates:
    1. Executive Velocity
    2. Sales Quota & Pipeline Closer
    3. Risk Guardian & Operations
    4. Cash Flow & Collections
    5. Minimalist Focus Deck
  - Intelligence Layer: Natural Language prompt interface where user can describe any need in conversational English and receive instant AI dashboard configurations.
  - Widget library with toggle controls, layout styling, density, and live preview.
  - Save, Reset, and Enable Custom Dashboard toggles.

---

## Task 10: Dynamic Custom Dashboard View Integration & Header Switcher
- Create `src/components/dashboard/CustomDashboardView.jsx` to render the user's bespoke dashboard layout with full live data, animations, and responsive widgets.
- Update `src/pages/Dashboard.jsx` to support loading the custom dashboard when enabled or toggled.
- Add an interactive view switch header so users can seamlessly swap between their "Role Standard View" and "My Custom View".
- Ensure strict client-side & server-side RBAC safeguards.

---

## Task 11: Production Build, Testing & CodeRabbit Review
- Execute `npm run build` to ensure 0 errors.
- Test endpoints with role scoping.
- Run CodeRabbit review CLI to ensure code health and security.


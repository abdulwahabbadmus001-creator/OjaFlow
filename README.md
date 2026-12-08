<div align="center">
  <img src="https://raw.githubusercontent.com/abdulwahabbadmus001-creator/OjaFlow/main/public/ojaflow-of.svg" alt="OjaFlow Logo" width="120" height="120" />
  <h1>OjaFlow</h1>
  <p><strong>The Ultimate PWA Business Management & Financial Companion for Market Traders & SMEs</strong></p>
  
  <p>
    <img src="https://img.shields.io/badge/Status-Production%20Ready-success?style=for-the-badge" alt="Status" />
    <img src="https://img.shields.io/badge/Frontend-React%20%2B%20Vite%20PWA-blue?style=for-the-badge" alt="Frontend" />
    <img src="https://img.shields.io/badge/Backend-FastAPI%20%2B%20PostgreSQL-green?style=for-the-badge" alt="Backend" />
    <img src="https://img.shields.io/badge/Security-4--Digit%20PIN%20%2B%20Bcrypt-orange?style=for-the-badge" alt="Security" />
  </p>
</div>

---

## 🚀 About OjaFlow

**OjaFlow** is an installable, mobile-first business management app for market traders, micro-merchants, and SMEs. It brings sales, expenses, inventory, customer debts, tax guidance, business intelligence, and multi-store operations together, with AI-assisted, manual, and speech-to-text ways to record everyday activity.

---

## ✨ Key Features & Capabilities

- 🧾 **AI-Assisted Record Entry:** Describe a sale, expense, stock purchase/restock/adjustment, or debt payment in plain language. Review and edit the prepared details before saving; AI parsing requires an internet connection.
- ✍️ **Manual and Speech-to-Text Entry:** Enter records with standard forms or use voice input and form-filling assistance where the browser supports speech recognition. Voice input is available across sales, expenses, inventory, and debt workflows.
- 📊 **Sales, Expenses, Stock, and Debt Tracking:** Keep day-to-day transactions and inventory together, review low-stock and expiry alerts, and track customer balances and payments.
- 📈 **Business Intelligence (BI):** Explore business summaries over selectable time periods, including sales, expenses, cash received, outstanding debts, and inventory value. Compare performance across stores.
- 🧮 **Tax Guidance and Estimation:** Review tax guidance and threshold checks, use the rule-based estimate tools, and save estimates with their rule version and assumptions. AI explanations are informational and non-authoritative.
- 🏬 **Multi-Store Management:** Create and manage stores, switch between branches or use a consolidated view, compare branch performance, and assign store managers with permissions.
- 🕵️ **Auditor Workspace:** Invite auditors with scoped access to the business or selected stores, control export permissions, and review access activity.
- 💬 **OjaChat Assistant:** Ask business questions and get help with calculations, records, stock, and general business insights.
- 🔐 **Account Security and Recovery:** Sign in with a 4-digit PIN and use security-question recovery. The interface supports English, Nigerian Pidgin, Yorùbá, Hausa, and Igbo.
- 🛟 **Support and Administration:** Submit support requests in the app; administrators can manage accounts and respond to support tickets.
- 📱 **Installable PWA and Offline Access:** Add OjaFlow to a mobile home screen for an app-like experience. Available records remain accessible on the device and sync when a connection is available.
- 🎨 **Consistent App Icon:** The supplied OjaFlow SVG is used for the browser/app icon and PWA icon. Matching 192px, 512px, and Apple touch PNG fallbacks are generated from that SVG for mobile platforms that require raster icons.

---

## 🛠️ Tech Stack

- **Frontend:** React, TypeScript, Vite, PWA Service Workers, Lucide Icons, Modern CSS.
- **Backend:** Python FastAPI, SQLAlchemy, PostgreSQL / SQLite, Pydantic.
- **Security:** HTTP-only JWT Sessions, Bcrypt, Rate Limiting.
- **Deployment:** Netlify (Frontend) & Render (Backend API).

---

## 📦 Running Locally

1. **Clone the repository:**
   ```bash
   git clone https://github.com/abdulwahabbadmus001-creator/OjaFlow.git
   cd OjaFlow
   ```

---

## 🧾 OjaProof Module (`/api/proof`)

OjaProof is the digital receipt proof-of-transaction module built on top of OjaFlow (`backend/app/modules/proof/`). It reuses OjaFlow's existing 4-digit PIN authentication, SQLAlchemy session management, and security infrastructure while storing all data in `proof_`-prefixed tables (`proof_businesses`, `proof_customers`, `proof_receipts`, `proof_receipt_items`, `proof_deliveries`, `proof_audit_log`).

### Run & Test Commands

```powershell
cd backend
pip install -r requirements.txt
pytest
uvicorn app.main:app --reload
```

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `SESSION_SECRET` | *(empty)* | Required in production (`APP_ENV=production`) with at least **32 characters**. The backend refuses to start in production if missing or shorter than 32 characters. |
| `ADMIN_EMAIL` | *(empty)* | Dedicated system administrator email address for `/api/admin/*`. |
| `ADMIN_PASSWORD` | *(empty)* | System administrator password (**minimum 12 characters**). |
| `PROOF_ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated list of allowed CORS origins for the OjaProof frontend (merged with `FRONTEND_ORIGINS` and `http://localhost:5173`). |
| `PROOF_PUBLIC_BASE_URL` | `http://localhost:5173` | Public base URL of the deployed OjaProof frontend used for receipt verification links and QR codes. |

### System Administrator Setup (`/api/admin`)

- **Required Environment Variables:** Set both `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your backend environment.
- **12-Character Minimum:** `ADMIN_PASSWORD` must be at least **12 characters** long (and within Bcrypt's 72-byte UTF-8 limit). On startup, `_seed_system_admin` hashes `ADMIN_PASSWORD` with 12-round Bcrypt and keeps the stored `admin_users` hash synchronized with the environment variable.
- **Disabled by Default When Missing:** There is no built-in or default administrator account. When `ADMIN_EMAIL` or `ADMIN_PASSWORD` is missing (or `ADMIN_PASSWORD` is shorter than 12 characters), the system administrator account stays **disabled**, any existing `AdminUser` rows are deactivated, and all `/api/admin/*` endpoints remain closed.

### Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/proof/receipts` | Required | Idempotently create a single receipt, assign sequential number (`PREFIX-YYYY-NNNNNN`), 8-char public code, and SHA-256 content hash. |
| `POST` | `/api/proof/receipts/sync` | Required | Batch sync up to 50 receipts using per-item savepoints. Returns `created`, `existing`, or `rejected` per item. |
| `GET` | `/api/proof/receipts` | Required | Paginated receipt list (`q`, `status`, `from`, `to`, `page`, `pageSize` max 50), newest first. |
| `GET` | `/api/proof/receipts/{id}` | Required | Get full receipt with line items and delivery history (`404` for unknown or foreign IDs). |
| `POST` | `/api/proof/receipts/{id}/void` | Required | Void a `valid` receipt with a reason (3–300 chars) and write an audit log entry (`409` on second void). |
| `POST` | `/api/proof/receipts/{id}/deliveries` | Required | Record a receipt delivery/share action (`whatsapp`, `gmail`, `call`, `copy`). |
| `GET` | `/api/proof/customers` | Required | Paginated customer search (`q`, `page`, `pageSize`). |
| `POST` | `/api/proof/customers` | Required | Create or upsert a customer for the current business. |
| `PUT` | `/api/proof/customers/{id}` | Required | Update an existing customer owned by the current business. |
| `GET` | `/api/proof/business` | Required | Get (or auto-create) the current user's OjaProof business profile. |
| `PUT` | `/api/proof/business` | Required | Update business details (`name`, `phone`, `email`, `address`, `logoData` max 200 KB, `receiptPrefix` 2–6 uppercase chars/digits). |
| `GET` | `/api/proof/reports/summary` | Required | Financial summary (`period` = `day`, `week`, or `month`, optional `date`) with per-day series, excluding voided receipts from totals. |
| `GET` | `/api/proof/verify/{code}` | Public | Public verification endpoint (rate-limited to 60 req/min/IP). Recomputes SHA-256 content hash, omits private contact details/notes/internal IDs, and returns `404` with `found: false` for unknown codes. |

### Render Deployment Notes

1. Open your OjaFlow backend service in the **Render Dashboard** -> **Environment**.
2. Add the new environment variables:
   - `PROOF_ALLOWED_ORIGINS`: Set to your deployed OjaProof Netlify URL (e.g. `https://ojaproof.netlify.app`).
   - `PROOF_PUBLIC_BASE_URL`: Set to your deployed OjaProof Netlify URL (e.g. `https://ojaproof.netlify.app`).
   - Ensure `APP_ENV=production` and `COOKIE_SECURE=true` so the HTTP-only session cookie is issued with `SameSite=None; Secure` for cross-domain requests between Netlify and Render.
3. Trigger a redeploy on Render and verify `/docs` on the live URL.

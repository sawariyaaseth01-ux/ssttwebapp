# Sanwariya Seth Trust Wallets (S$TW)

A production-structured referral trading desk platform built with **React (Vite)** on the frontend, **Python (Flask)** on the backend, and **Supabase (PostgreSQL + Private Storage)** for persistence and media vaults.

## Project Structure

```text
sswt/
├── backend/
│   ├── app.py                     # WSGI/CLI entrypoint (create-admin, migrate, server)
│   ├── requirements.txt           # Python dependencies
│   ├── .env.example               # Supabase & origin configuration template
│   ├── data/
│   │   └── reference_products.json
│   ├── migrations/
│   │   └── 001_trading_desk.sql   # Supabase Postgres wallet_private schema
│   ├── tests/
│   │   └── test_api.py            # Integration & security test suite
│   └── wallet/
│       ├── __init__.py            # App factory, session security, CSRF, CSP, SPA hosting
│       ├── config.py              # Environment & desk constants
│       ├── database.py            # Supabase Postgres + SQLite fallback adapter
│       ├── security.py            # Password/PIN hashing, rate limits, TRON & QR validation
│       ├── services.py            # Market hours, slab pricing, 8-step order state machine
│       ├── storage.py             # Supabase Storage private bucket + local fallback
│       └── routes/                # REST API blueprints (auth, markets, orders, support, notices, admin)
└── frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js
    ├── public/                    # Brand assets & PWA manifest
    └── src/
        ├── api/client.js          # CSRF-aware fetch client
        ├── context/AuthContext.jsx
        ├── components/            # AppShell, OrderStepper, TokenCard, ProofViewerModal, etc.
        ├── pages/                 # Markets, Workbench, Orders, Transfers, Statement, Admin, etc.
        └── styles/index.css       # Sovereign Bullion design system
```

## Supabase Configuration (Production)

1. Copy `backend/.env.example` to `backend/.env`.
2. Set `DATABASE_URL` to your Supabase PostgreSQL connection string (`wallet_private` schema is created automatically with `REVOKE ALL ON SCHEMA wallet_private FROM PUBLIC`).
3. Create a **private** Storage bucket in Supabase (default: `sstw-private-proofs`, or let the backend create it on startup) and set:
   - `SUPABASE_URL=https://<project-ref>.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY=<service-role-key>`
   - `SUPABASE_STORAGE_BUCKET=sstw-private-proofs`
4. Set `SSTW_ORIGIN=https://your-domain.com` before creating accounts to enable `__Host-` Secure cookies and HSTS.

## Local Development

### 1. Backend (Python 3.11+)

```powershell
cd backend
python -m pip install -r requirements.txt
python app.py migrate
python app.py create-admin
python app.py
```

When `DATABASE_URL` and `SUPABASE_URL` are omitted in local development, the backend uses `backend/instance/wallet.sqlite3` and an authenticated local private storage folder automatically.

### 2. Frontend (React + Vite)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api/*` requests directly to `http://127.0.0.1:8000`.

### 3. Production Build & Single-Host Serving

```powershell
cd frontend
npm run build
cd ..\backend
waitress-serve --listen=127.0.0.1:8000 app:app
```

When `frontend/dist` exists, the Python backend serves the compiled React SPA alongside `/api/*`.

## Security Highlights

- **Session & CSRF Protection**: SHA-256 hashed opaque session tokens in `HttpOnly`, `SameSite=Strict` cookies (`__Host-sstw` in HTTPS), per-session CSRF tokens (`X-CSRF-Token`), origin verification, 30-minute idle / 8-hour max session expiry, and 5-minute inactivity 4-digit PIN lock.
- **First-Login Rotation**: Admin-issued temporary passwords force immediate rotation and 4-digit Quick PIN creation before trading access.
- **Image & QR Verification**: Uploaded proofs are size-checked, EXIF-stripped, decoded, resized, and re-encoded via Pillow before upload to private Supabase Storage, and served solely through owner-verified `/api/proofs/<id>` endpoints. USDT delivery validates Base58Check TRON addresses and matches the decoded QR payload via OpenCV.
- **Rate Limiting & Concurrency**: IP and email login throttling, idempotent order `nonce`, and atomic open-token reservation (`FOR UPDATE SKIP LOCKED` on Postgres / `BEGIN IMMEDIATE` on SQLite).

## Verification

```powershell
python -m unittest -v backend/tests/test_api.py
cd frontend; npm run build
```

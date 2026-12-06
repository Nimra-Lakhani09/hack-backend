# Sahulat Backend API (Matched to `sahulat/API_CONTRACT.md`)

Complete Node.js + Express + MongoDB + Socket.IO backend built strictly according to your `sahulat-frontend.zip` API contract.

## Setup in VS Code
1. Place this `backend/` folder inside your `sahulat/` directory (next to `frontend/`).
2. Open terminal in `backend/`:
```bash
npm install
cp .env.example .env
npm run seed
npm run dev
```

## Demo Credentials (created by `npm run seed`)
- **Admin:** `admin@sahulat.pk` / `Admin1234` (Admin Invite Code for new signups: `SAHULAT-ADMIN-2026`)
- **Customer:** `ali@sahulat.pk` / `User1234`
- **Provider (Approved):** `usman@sahulat.pk` / `User1234`
- **Provider (Pending):** `bilal@sahulat.pk` / `User1234`

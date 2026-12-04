# DELIVERYLOG / WorkTrack Pro

React + Vite + Clerk + Supabase. Το browser μιλάει στο Supabase με Clerk JWT· το `/api/clerk-sync` δημιουργεί `users` / `workspaces` / `workspace_members`. Το `/api/import-map` (Clerk-authenticated) χρησιμοποιεί Gemini για hybrid column mapping σε CSV/Excel import.

## Γρήγορο setup (τοπικά)

1. Αντίγραψε το `.env.example` → `.env.local` και συμπλήρωσε:

| Μεταβλητή | Πού | Σκοπός |
|---|---|---|
| `VITE_CLERK_PUBLISHABLE_KEY` | Clerk Dashboard | Login στο browser |
| `VITE_SUPABASE_URL` | Supabase → Settings → API | Client URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase → Settings → API | Anon key |
| `CLERK_SECRET_KEY` | Clerk Dashboard | Verify session στο sync API |
| `CLERK_AUTHORIZED_PARTIES` | Τα origins της εφαρμογής | `azp` allowlist για `verifyToken` (π.χ. `http://localhost:5173,https://app.example.com`) |
| `SUPABASE_URL` | Ίδιο με το project URL | Service client στο sync |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → API (service_role) | Upsert χωρίς RLS |
| `GEMINI_API_KEY` | Google AI Studio | AI column mapping στο `/api/import-map` |
| `VITE_CLERK_JWT_TEMPLATE` | Προαιρετικό | Μόνο αν χρησιμοποιείς Clerk JWT template (π.χ. `supabase`) αντί για Third-Party Auth |

2. Στο Supabase SQL Editor εφάρμοσε το `supabase/migrations/001_init.sql` (πίνακες + RLS).

3. Clerk ↔ Supabase JWT trust (Dashboard, όχι κώδικας):
   - **Προτεινόμενο:** Supabase Authentication → Third-party Auth → Clerk (το session JWT `sub` = Clerk user id).
   - **Εναλλακτικά:** Clerk JWT template `supabase` + βάλε `VITE_CLERK_JWT_TEMPLATE=supabase` στο `.env.local`.

4. Εγκατάσταση & dev:

```bash
npm install
npm run dev
```

Το `npm run dev` τρέχει Vite **και** τοπικά `POST /api/clerk-sync` + `POST /api/import-map` (ίδιοι handlers με το Vercel).

5. Smoke test: Sign in → sync 200 / χωρίς banner → Dashboard/Work Log φορτώνουν (όχι «Workspace not ready») → Add entry ή Import (CSV/Excel).

## Import (CSV / Excel + AI)

- Accepts `.csv`, `.xlsx`, `.xls`. Excel: first non-empty sheet, header-row detection, serial dates via `XLSX.SSF.parse_date_code`.
- Hybrid mapping: rule aliases first · Gemini (`gemini-3.5-flash`) when coverage is weak · manual **Map with AI** button.
- `/api/import-map` requires a valid Clerk Bearer token (όχι public). Στέλνει μόνο headers + έως 5 sample rows.

## Production (Vercel)

- Deploy το repo· τα `api/clerk-sync.ts` και `api/import-map.ts` γίνονται serverless functions.
- Στο Vercel Project → Environment Variables βάλε τα server secrets (`CLERK_SECRET_KEY`, `CLERK_AUTHORIZED_PARTIES`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`) **και** τα `VITE_*`.
- Το `vercel.json` κάνει SPA rewrite χωρίς να σπάει το `/api/*`.

## Scripts

- `npm run dev` — Vite + local `/api/clerk-sync` + `/api/import-map`
- `npm run build` — typecheck + production build
- `npm run preview` — preview του build (χωρίς local API· για API χρησιμοποίησε Vercel)

## Σημαντικό

Μην κάνεις commit το `.env.local`. Τα `SUPABASE_SERVICE_ROLE_KEY` / `GEMINI_API_KEY` δεν μπαίνουν ποτέ στο browser — μόνο στα server API routes.

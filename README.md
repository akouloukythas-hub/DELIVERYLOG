# DELIVERYLOG / WorkTrack Pro

React + Vite + Clerk + Supabase. Το browser μιλάει στο Supabase με Clerk JWT· το `/api/clerk-sync` δημιουργεί `users` / `workspaces` / `workspace_members`.

## Γρήγορο setup (τοπικά)

1. Αντίγραψε το `.env.example` → `.env.local` και συμπλήρωσε:

| Μεταβλητή | Πού | Σκοπός |
|---|---|---|
| `VITE_CLERK_PUBLISHABLE_KEY` | Clerk Dashboard | Login στο browser |
| `VITE_SUPABASE_URL` | Supabase → Settings → API | Client URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase → Settings → API | Anon key |
| `CLERK_SECRET_KEY` | Clerk Dashboard | Verify session στο sync API |
| `SUPABASE_URL` | Ίδιο με το project URL | Service client στο sync |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → API (service_role) | Upsert χωρίς RLS |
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

Το `npm run dev` τρέχει Vite **και** τοπικό `POST /api/clerk-sync` (ίδιο handler με το Vercel).

5. Smoke test: Sign in → sync 200 / χωρίς banner → Dashboard/Work Log φορτώνουν (όχι «Workspace not ready») → Add entry ή Import.

## Production (Vercel)

- Deploy το repo· το `api/clerk-sync.ts` γίνεται serverless function.
- Στο Vercel Project → Environment Variables βάλε τα ίδια server secrets (`CLERK_SECRET_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) **και** τα `VITE_*`.
- Το `vercel.json` κάνει SPA rewrite χωρίς να σπάει το `/api/*`.

## Scripts

- `npm run dev` — Vite + local clerk-sync
- `npm run build` — typecheck + production build
- `npm run preview` — preview του build (χωρίς local API· για API χρησιμοποίησε Vercel)

## Σημαντικό

Μην κάνεις commit το `.env.local`. Το service role key δεν μπαίνει ποτέ στο browser — μόνο στο sync API.

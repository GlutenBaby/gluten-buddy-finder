# Gluten Baby — iOS app

Vite + React + TypeScript + Tailwind, wrapped in Capacitor for iOS.
Developed solo by Riccardo Cook. Camilla Andreolli is admin. Sette pending admin.

## Where things live
- GitHub: https://github.com/GlutenBaby/gluten-buddy-finder (main branch)
- Web preview (always-latest): https://glutenbb-web.vercel.app
- iOS app: TestFlight (Build 5 currently live on the pre-redesign codebase)
- Supabase backend: project `yntqzzlbzzhrcrlkzisa` ("GlutenBaby's Org")
- Admin dashboard (sister repo): `../mission-control` → missioncontrol.glutenbaby.com

## Stack
- React + Vite + TypeScript + Tailwind + shadcn/ui
- React Router, TanStack Query, sonner toasts
- Supabase JS client (`src/integrations/supabase/client.ts`)
- Capacitor 8 wraps `dist/` into a native iOS shell

## Key files
- `src/App.tsx` — routes + AuthGateProvider
- `src/pages/Scan.tsx` — home (route `/`). Apple-style hero + dark pill camera CTA + recent-scans rail.
- `src/pages/Confirm.tsx` — after a scan. Has clearable dish name input, ingredient pills (X to remove), inline product preview carousel.
- `src/pages/Results.tsx` — alternatives grid after Conferma.
- `src/pages/ProductDetail.tsx` (`/prodotto/:id`) — product plus other products from the same vendor. `src/pages/Cart.tsx` + `src/hooks/useCart.tsx` — cart grouped by vendor, stored in localStorage. Paused via `CART_ENABLED = false` until there are deals with the vendors: button shows "Coming soon", no tab, `/carrello` redirects. Vendor = `product_url` domain (`src/lib/vendor.ts`).
- `src/pages/Sfoglia.tsx` — catalog browser. Search, smart category filter (matches enum + name patterns), paginated grid.
- `src/pages/Favorites.tsx`, `Account.tsx`, `Auth.tsx`, `Admin.tsx`
- `public/scopri/index.html` — static landing page, live at glutenbaby.com/scopri (plain HTML, not React). On the web `/` redirects there (`vercel.json`); it has a sticky "Apri Gluten Baby" CTA to `/scatta`, which `src/main.tsx` shows as the scan screen at `/`. Auth links that land on it with tokens are bounced to `/scatta`. Tutorial videos go in `public/scopri/assets/` (`home.mp4`, `tutorial-trova.mp4`, `tutorial-sfoglia.mp4`) and replace the animated mocks automatically.
- `src/pages/Terms.tsx` (route `/termini`) and `docs/index.html` (privacy policy, on GitHub Pages) — legal pages. Links via `src/components/LegalNotice.tsx` and the `AppLayout` footer.
- `src/components/AppLayout.tsx` — sticky header w/ optional `topbar` slot, bottom nav, cream wheat bg.
- `src/components/BottomNav.tsx` — 4 tabs: Home / Sfoglia / Salvati / Account (+ Admin).
- `src/components/AuthDialog.tsx` — modal sign-up + sign-in.
- `src/hooks/useAuthGate.tsx` — `useAuthGate().requestAuth(action, reason)` opens the modal when guest, runs the action after success.
- `supabase/functions/recognize-image/index.ts` — Gemini call (direct via OpenAI-compat endpoint). Uses `GEMINI_API_KEY` Supabase secret.
- `supabase/functions/match-products/index.ts` — finds catalog matches for an ingredient list.
- `supabase/functions/check-stock/index.ts` — stock check, run every 10 min by pg_cron (job `check-stock`). Each run checks ~80 products not checked in 44h; out of stock / 404 → `out_of_stock = true` (hidden from the app), back in stock → visible again. Shops that block it (403) are left unchanged. Needs the `CHECK_STOCK_SECRET` function secret plus the same value in Vault as `check_stock_secret`. `hidden` is the manual flag and the check never touches it.
- `supabase/migrations/` — full schema. Most recent are health/rules/categories helpers.

## Schema (products table)
Columns: id, name, brand, description, image_url, product_url, category (`product_category` enum), ingredient_tags (text[]), hidden (manual), out_of_stock + stock_status/stock_detail/stock_checked_at/stock_changed_at (set by check-stock), created_by, created_at, updated_at. Public SELECT only returns rows with `NOT hidden AND NOT out_of_stock` (admins see all); service-role queries (match-products) must filter both themselves.

`product_category` enum values:
`pasta, biscotti, pane, farina, dolci, snack, cereali, pizza, bevande, altro` plus anything admin added via Mission Control / Categories.

14,358 products imported from the old hosted catalog on 13 Jun 2026.

## Common workflow

### Web-only design tweak (most common)
1. Edit a file under `src/`.
2. Deploy:
   ```
   git add -A && git commit -m "..." && git push
   vercel deploy --prod
   ```
3. Open https://glutenbb-web.vercel.app to verify.
**User has opted out of GitHub auto-deploy on Vercel — always remind them to run the deploy command after editing.**

### Backend / AI prompt tweak
1. Edit `supabase/functions/recognize-image/index.ts`.
2. Deploy:
   ```
   npx supabase functions deploy recognize-image --project-ref yntqzzlbzzhrcrlkzisa
   ```
3. Live for users in ~10 sec. No App Store cycle.

### iOS release
1. After verifying changes on web preview:
   ```
   npm run build && npx cap sync ios && npx cap open ios
   ```
2. Xcode → bump Build #, Product → Archive, Distribute → Upload.
3. App Store Connect → swap to new build → resubmit if a public release.

## Conventions
- Italian copy throughout the UI.
- Tailwind colors driven by `src/index.css` HSL variables. Editing `--primary` etc. re-themes the whole app.
- Bottom nav uses `lucide-react` icons.
- Toasts via `toast()` from sonner.
- Server logic only inside Supabase Edge Functions, never on the client.

## Gotchas
- `.env` is committed (contains `VITE_SUPABASE_*` — anon keys are public by design). Service role key is NOT in this repo — it lives only in Supabase Dashboard + Mission Control's Vercel env vars.
- Capacitor `contentInset` is NOT set — we use CSS `env(safe-area-inset-*)` in `src/index.css` for status-bar handling.
- Sfoglia category pills are loaded at runtime from `list_product_categories()` (empty categories hidden). A category added via Mission Control shows up automatically, with a label derived from its enum value and a 🏷️ emoji; add it to `KNOWN_CATEGORIES` in `src/pages/Sfoglia.tsx` for a nicer label/emoji and its position. The iOS app only picks up this behaviour after a new build.
- New `SECURITY DEFINER` functions are callable by anyone with the public anon key unless you `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` and grant `service_role` (see `20261030170000_restrict_admin_functions.sql`).

## Recent migrations applied to the live Supabase
- `20260614180721_product_health_helpers.sql`
- `20260616094321_category_rule_helpers.sql`
- `20260616140045_category_rule_exclusions.sql`
- `20260617124552_categories_management.sql`
- Plus a one-line: `ALTER TYPE public.product_category ADD VALUE IF NOT EXISTS 'bevande';`

## Don't do
- Don't reintroduce the old hosted app-builder's dependencies: no third-party AI gateway or its API-key secret (AI calls go straight to Gemini with `GEMINI_API_KEY`), no builder dev plugin in `vite.config.ts`, no `server.url` in capacitor.config. User migrated AWAY from these and wants them gone.
- Don't set up GitHub → Vercel auto-deploy. User explicitly opted out — they prefer manual deploys.
- Don't store secrets in the repo. Only public `VITE_*` keys belong in `.env`.

# Developing StylerBox

**Stack:** React 18 + TypeScript, Vite, lucide-react icons. Data lives in the browser (IndexedDB for wardrobe, outfits, diary and the style board; localStorage for settings and trips). The live site also has a free Supabase project behind it for accounts, cloud sync and bug reports; without one, the app works on the device alone, or syncs to a project the user connects in Settings. Optional AI calls go straight from the browser to Gemini or OpenAI with the user's own key. Link import and store photos use only free, keyless services.

## Quick start

You need Node 22 or newer (`.nvmrc`; `nvm use` picks it).

```sh
npm install
npm run lint && npm test && npm run build
npm run dev
```

The first three are exactly what CI runs.

## Scripts

- `npm run dev` — local dev server (also reachable from your phone on the same Wi-Fi).
- `npm run build` — typecheck (`tsc -b`) then production build to `dist/`.
- `npm run lint` — oxlint.
- `npm run preview` — serve the production build locally.
- `npm test` — run the test suite once (Vitest).
- `npm run test:watch` — run tests in watch mode while you work.
- `npm run test:coverage` — tests with a coverage report in `coverage/`.
- `npm run icons` — regenerate the PNG app icons in `public/`.

## How changes go live

Small fixes go straight to `main` once lint, tests and the build pass. For anything big:

1. Make a branch from `main`, named for the change, like `fix/diary-dates` or `feature/backup-reminder`.
2. Push it and open a pull request into `main`. `.github/workflows/ci.yml` runs lint, tests and a build.
3. Merge when CI is green, and delete the branch.

Pushing to `main` runs `.github/workflows/deploy.yml`, which runs the same checks and then publishes `dist/` to GitHub Pages. A failing check blocks the deploy, so the live site never breaks.

The site is served from a subfolder (`/StylerBox/`), which is why `vite.config.ts` uses `base: './'` and every path in `index.html`, the manifest and the service worker is relative.

## Project structure

- `src/App.tsx` — app shell, tabs and the shared state for items, outfits and diary.
- `src/components/` — one file per screen, modal or card (Wardrobe, Stats, Check, Outfits, Trips, Style board, Trainer, Diary, Settings, Add item, Add from link, Import order, Item detail, Camera, Cloud sync, Accounts, Members, Report a bug).
- `src/lib/` — no React here:
  - storage and backups (`db.ts`), photo processing (`vision.ts`), the "do I own this" check (`ownedCheck.ts`), outfit suggestions (`outfits.ts`), AI calls (`ai.ts`), constants;
  - product links and codes (`linkImport.ts`, `productCodes.ts`), with text helpers and the brand list in `catalogSearch.ts`;
  - order screenshots and PDFs: reading the text (`orderOcr.ts`), PDF pages (`orderPdf.ts`), turning it into pieces (`orderParse.ts`), spotting pieces you already own (`orderMatch.ts`);
  - photo fixes (`photoRepair.ts`), background removal (`backgroundRemoval.ts`), weather, trips and packing (`weather.ts`, `weatherStyle.ts`, `trips.ts`, `packing.ts`), cloud sync (`cloudSync.ts`, `supabaseSync.ts`, `syncPlan.ts`);
  - `CLAUDE.md` has a table of what every main module does.
- `src/hooks/` — reusable hooks: modal behaviour, cloud sync, photo matching, and paste listening.
- `src/test/` — test setup and helpers (`factories.ts` makes test wardrobe items).
- `public/` — icons, web manifest, and the offline service worker (`sw.js`).
- `design/` — the icon generator script.
- `supabase/` — the database setup (`schema.sql`) and the bug report function (`functions/report-bug`).
- `docs/` — setup guides for cloud sync, accounts and bug reports.
- `scripts/copy-bg-assets.mjs` — downloads the three on-device models once (background remover 4.6 MB, look-alike model 87 MB, outfit piece finder 29 MB), checks their checksums, caches them in `node_modules/.cache` and copies them into `public/bg` before `dev` and `build`. The runtime (onnxruntime-web) is bundled by Vite.
- `scripts/copy-ocr-assets.mjs` — copies the free text reader (Tesseract.js) into `public/ocr` before `dev` and `build`.

## Tests

Tests sit next to the file they check, as `*.test.ts`. They run in jsdom with an in-memory IndexedDB (`fake-indexeddb`), so storage code can be tested too. Use `makeItem()` from `src/test/factories.ts` to build wardrobe items. When you fix a bug, add a test that would have caught it.

## Service worker

`public/sw.js` keeps the app working offline. When you change which files it pre-caches, bump `CACHE_VERSION` so old caches are cleared. That also clears the models, which each device then downloads again, so don't bump it for anything else. Files from earlier builds are dropped on their own as new ones arrive.

## Secrets

Never commit API keys. Users enter their own keys in Settings and they stay in their browser.

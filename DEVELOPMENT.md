# Developing StylerBox

**Stack:** React 18 + TypeScript, Vite, lucide-react icons. No backend: data lives in the browser (IndexedDB for wardrobe, outfits and diary; localStorage for settings). Optional AI calls go straight from the browser to Gemini or OpenAI with the user's own key, and product search can use Serper.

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

1. Make a branch from `main`, named for the change, like `fix/diary-dates` or `feature/backup-reminder`.
2. Push it and open a pull request into `main`. `.github/workflows/ci.yml` runs lint, tests and a build.
3. Merge when CI is green. Pushing to `main` runs `.github/workflows/deploy.yml`, which runs the same checks and then publishes `dist/` to GitHub Pages. A failing check blocks the deploy, so the live site never breaks.

The site is served from a subfolder (`/StylerBox/`), which is why `vite.config.ts` uses `base: './'` and every path in `index.html`, the manifest and the service worker is relative.

## Project structure

- `src/App.tsx` — app shell, tabs and the shared state for items, outfits and diary.
- `src/components/` — one file per screen or modal (Wardrobe, Check, Outfits, Diary, Settings, Add item, Find online, Item detail, Camera).
- `src/lib/` — no React here: storage (`db.ts`), photo processing and duplicate matching (`vision.ts`), outfit suggestions (`outfits.ts`), AI calls (`ai.ts`), product search (`catalogSearch.ts`), constants.
- `src/hooks/` — reusable hooks (modal behaviour).
- `src/test/` — test setup and helpers (`factories.ts` makes test wardrobe items).
- `public/` — icons, web manifest, and the offline service worker (`sw.js`).
- `design/` — the icon generator script.

## Tests

Tests sit next to the file they check, as `*.test.ts`. They run in jsdom with an in-memory IndexedDB (`fake-indexeddb`), so storage code can be tested too. Use `makeItem()` from `src/test/factories.ts` to build wardrobe items. When you fix a bug, add a test that would have caught it.

## Service worker

`public/sw.js` keeps the app working offline. When you change which files it pre-caches, bump `CACHE_VERSION` so old caches are cleared.

## Secrets

Never commit API keys. Users enter their own keys in Settings and they stay in their browser.

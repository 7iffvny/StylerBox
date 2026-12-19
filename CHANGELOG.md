# Changelog

All notable changes to StylerBox are documented here. Format loosely follows
[Keep a Changelog](https://keepachangelog.com/en/1.0.0/); dates are `YYYY-MM-DD`.

## [Unreleased]

### Added

- Automatic checks: lint (oxlint) and tests (Vitest) for outfit suggestions,
  photo matching, product parsing, AI settings, and backup import and export.
- A CI workflow that runs lint, tests and a build on every pull request.
- The app version now shows at the bottom of Settings.
- README, development guide and this changelog.

### Changed

- Deploys to GitHub Pages now run lint and tests first, and a failure stops the
  deploy.
- Node 22 for builds (Node 20 is no longer supported); Vite 8.

### Removed

- `tsconfig.tsbuildinfo`, a build cache file, from the repository.

## [1.0.0] - 2026-12-19

### Added

- Wardrobe, duplicate checker, outfit studio, outfit diary, settings with
  backup and restore, offline support and app icons.

# Changelog

## 2026.12.25-01 — Source-only Git edition

Adapted the dated local application into a Git-friendly source distribution.

- Separated HTML, CSS and JavaScript.
- Removed embedded third-party catalog tables, game thumbnails, portrait signatures, screenshot-derived models, and player-specific default preservation rules.
- Disabled automatic remote catalog retrieval. Added an explicitly opt-in local resource build path; public builds contain no resource pack.
- Preserved manual inventory handling, exact-number recommendations, local screenshot reconciliation, upgrade tracking, audit history, undo, backups, and ODS export.
- Preserved the compact and detailed power-up views, top and bottom pagination, bulk verification, and French/English plus Japanese/Simplified Chinese beta locales.
- Added English documentation, rights notices, privacy and security guidance, Git exclusion rules, source checks, and basic synthetic build tests.

The earlier fully bundled local application remains a separate private artifact. Automatic visual features of this source-only edition depend on separately supplied, authorized resources.

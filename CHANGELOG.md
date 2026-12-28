# Changelog

## 2026.12.28-02

- Detect visible rainbow frames on original box crops, on import and in a local bulk scan.
- Keep visual evidence distinct from manually entered Potential Abilities and LLB; show inferred sale candidates only in the additional-review tier.
- Explain automatic reserves for missing alternative evolutions and allow their explicit post-power-up recording without relaxing protection or changing form policy.
- Retain unscanned/uncertain original box crops with unknown Potential Abilities in lightweight backups.

## 2026.12.28-01

- Added mosaic power-up layout and visual sales dashboard with filters and sorting.
- Added first-choice bulk identification review and assumed level 1 for pulls, preserving entered values.
- Added explicit Supporter potential-ability N/A control; LLB is independent.
- Preserved distinct copies for each missing alternative; released forms no longer trigger automatic reservation.
- Existing inventory and journal formats are backward-readable by this release.

## 2026.12.25-01 — Source-only Git edition

Adapted the dated local application into a Git-friendly source distribution.

- Separated HTML, CSS and JavaScript.
- Removed embedded third-party catalog tables, game thumbnails, portrait signatures, screenshot-derived models, and player-specific default preservation rules.
- Disabled automatic remote catalog retrieval. Added an explicitly opt-in local resource build path; public builds contain no resource pack.
- Preserved manual inventory handling, exact-number recommendations, local screenshot reconciliation, upgrade tracking, audit history, undo, backups, and ODS export.
- Preserved the compact and detailed power-up views, top and bottom pagination, bulk verification, and French/English plus Japanese/Simplified Chinese beta locales.
- Added English documentation, rights notices, privacy and security guidance, Git exclusion rules, source checks, and basic synthetic build tests.

The earlier fully bundled local application remains a separate private artifact. Automatic visual features of this source-only edition depend on separately supplied, authorized resources.

# Contributing to Grand Large

Contributions to the source code, usability, localization, and tests are welcome.

- Work on a branch and describe the behavior change and how you tested it.
- Run python scripts/audit_repo.py, python -m unittest discover -s tests, and node --check src/app.js before opening a pull request.
- Use only original synthetic fixtures. Do not add images of OPTC characters, screenshots of the game, real inventory saves, third-party databases, screenshot-derived models, or generated private builds.
- Never commit the contents of private/, dist/, assets/, exports/ or local backup directories.
- Keep instance IDs stable. Never infer a deletion merely because a character is absent from a partial screenshot. Distinguish an inferred LLB stage from a value verified by a player. Never present a copy as automatically safe to consume.
- Keep French source strings and English translations in sync. Japanese and Simplified Chinese are beta locales.
- Prefer readable source diffs to embedded binary literals.
- When preparing a release, use YYYY.MM.DD-NN (increment NN within the day), update the version in the app, builder and changelog, and test the public source-only build.

By contributing code you represent that you have the right to contribute it under the project's GPL-3.0-only license. This does not grant any rights to third-party game content.

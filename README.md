# Grand Large

An independent, local-first inventory and maintenance helper for players of **ONE PIECE TREASURE CRUISE** (OPTC).

**Version:** 2026.12.28-03 · Date-based release numbering: YYYY.MM.DD-NN.

Grand Large helps maintain an inventory of individual character copies, review duplicates, plan power-ups, and record actions already performed in the game. It does not connect to a game account, control the game, automate gameplay, sell characters, or execute a power-up.

> **Source-only edition:** no game artwork, roster database, image signatures, trained visual models, personal inventory, screenshots, save files, or player-specific default policies are distributed in this repository. The public edition starts in manual mode. For automatic visual matching and catalog-based evolution recommendations, you may build locally with a resource pack you are authorized to use. See [Third-party notices](THIRD_PARTY_NOTICES.md).

## Features

- Local inventory with separate instance IDs (such as P0001) and manually recorded OPTC numbers.
- Screenshot grid cropping, visual comparison, favorite sorting, and manual level and upgrade tracking.
- Exact-number duplicate review. With an authorized local catalog, evolution-line recommendations and alternative-form preservation are available as well.
- Mosaic, compact and detailed power-up views, page-size selection, top and bottom pagination, and bulk review of level limit break (LLB) and Potential Abilities.
- Conservative overlap proposals for contiguous rows within the same ordered screenshot batch. Repeated or visually ambiguous patterns remain selected; compare the source portraits and explicitly include/exclude cells. Previously accepted overlap cells remain available for the next comparison, and no previous import session is treated as contiguous.
- Screenshot reconciliation proposes unique compatible matches and new, unowned evolution families for explicit review. Existing copies remain individually selectable; shared IDs alone do not prove the same physical copy. No unit is deleted based on absence from a screenshot.
- User-controlled reservations, completed power-up and sale records, and a journal with guarded undo and slot counts.
- Visual sales dashboard with type/ID, import-order and level sorting. Select exact copies only after selling them in OPTC; archive in one reversible journal operation.
- Bulk identification uses the same ranked candidates as the individual review, preselects the first match, and offers verified acceptance or explicitly marked automatic proposals. Existing IDs are preserved.
- Newly imported pulls default to an assumed level 1; manually entered levels remain intact. A command also fills previously blank pull levels.
- Local rainbow-frame gradient detection on original box crops, with a bulk scan for existing screenshots. A clearly detected frame is visual evidence that unlocked Potential Abilities are maxed, not a confirmed LLB or a guarantee of safe sale. Unknown or ambiguous frames remain unknown, and manual upgrade entries take precedence.
- Automatic reserves for missing alternative evolutions can be explicitly recorded after an in-game power-up; favorites, locally protected copies, and manually reserved alternative forms remain excluded.
- Supporter units can explicitly mark Potential Abilities not applicable without implying LLB completion.
- JSON and ZIP backups, optional lightweight backups, and ODS spreadsheet export.
- French and English interface, with Japanese and Simplified Chinese beta locales. Some advanced strings may fall back to English or French. Locally provided catalog names are displayed as supplied.

**Important:** in manual mode, enter the character ID and level yourself. Automatic catalog identification, favorite recognition and numeric OCR require compatible local resources. LLB estimates never establish Potential Abilities or prove that a copy may be consumed. Always verify in-game compatibility and keep useful alternative forms.

## Getting started

### Open the source-only app

Open index.html in a recent browser. If your browser restricts local-file script loading, run this from the repository directory (Python 3 required):

~~~sh
python -m http.server 8000 --bind 127.0.0.1
~~~

Open http://127.0.0.1:8000. The app runs in the browser; this local web server only serves the static files. No package installation is required.

### Build a standalone file

~~~sh
python scripts/build.py
~~~

Open dist/Grand-Large-2026.12.28-03.html. This default build also contains no catalog or game imagery. The generated dist/ directory is ignored by Git.

### Optional private resource pack

If you have a resource pack that you are authorized to use, put it in the ignored private/ directory and explicitly supply it:

~~~sh
python scripts/build.py --resources private/resources.json
~~~

The output is dist/Grand-Large-2026.12.28-03-local.html. It is a **private build**, not a public release. The build process does not fetch files or evaluate external resource code.

If you already hold an earlier standalone Grand Large HTML containing compatible resource literals, and are authorized to use that material, the local migration helper can separate only its resource tables and models without bringing inventory records into the source repository:

~~~sh
python scripts/prepare_local_pack.py /path/to/your-local-copy.html --authorized
python scripts/build.py --resources private/resources.json
~~~

Do not commit either the resulting resource pack or the local HTML. The helper is an offline format converter, not a license grant. See [local resource format](RESOURCE_PACK.md).

## Maintaining a box

1. Open a full backup and restore the most recent inventory. Back up before switching versions or browser origins.
2. Add screenshots of new copies or use **Update from screenshots** for a review against existing local IDs. Select successive box screenshots together, in capture order, with at least one complete common row and the same sort/filter. Check the grid and the comparison panel (a likely overlap is deselected by default, while an ambiguous overlap stays selected). Use the inclusion/exclusion controls or individual portrait chips to correct it. An identical sequence can represent different physical copies, so only confirm exclusions you have actually checked. A new import session never assumes continuity with the last historical import. At reconciliation, review proposed updates and new additions; changes only apply when you confirm. For new gacha recruits, use **+ Recruit** (blank levels default to an assumed level 1).
3. Use **Detect rainbow frames** to analyze existing original box portraits. Save the visual evidence; inspect the additional-review sale candidates before acting. In **Power-up**, select a target and confirm which copies and upgrades really apply in the game.
4. After completing a power-up or sale in OPTC, record the exact copies in Grand Large. The journal tracks local changes; it cannot reverse an action in the real game.
5. Export a full JSON or ZIP backup regularly. A lightweight JSON omits some source portraits only when the required information is present, and requires a version supporting that format. Keep a separate full backup.

A source-only build can restore previous Grand Large backups, including the maintenance journal. A backup may contain private screenshots and character data: **never upload it to a public repository**.

## Privacy and security

- No account login, tokens, analytics, tracking scripts or server-side inventory storage.
- The app processes user-selected screenshots and stores inventory data in local browser storage.
- The public build sets a Content Security Policy with network requests disabled. External documentation links only open if a user chooses to follow them.
- Full backups and ODS files can include screenshots and detailed collection records. The private/, dist/, exports/ and other sensitive output paths are ignored by Git.

Read [Privacy](PRIVACY.md) and [Security](SECURITY.md).

## Repository layout

~~~text
index.html             App shell
src/
  app.js               Browser logic and offline UI translations
  styles.css           Interface styling
scripts/
  build.py             Standalone HTML builder
  prepare_local_pack.py  Offline local resource converter
  audit_repo.py        Conservative pre-publication scan
tests/                 Synthetic, asset-free build tests
private/               Optional local resources (ignored)
dist/                  Generated builds (ignored)
~~~

## Verification

~~~sh
python scripts/audit_repo.py
python -m unittest discover -s tests
node --check src/app.js
node --test tests/*.test.cjs
python scripts/build.py
~~~

The check script flags common accidental image, inventory, secret and large-payload inclusions. It is not a substitute for reviewing changes or obtaining the necessary rights.

## Publishing to Git

For a new project, initialize Git from this source-only tree; never initialize from a personal HTML, backup, or unrelated directory. If you already have a Grand Large repository, copy the changed source files into the existing checkout and commit normally; do not reinitialize or overwrite its Git history. Before committing, review staged files and use a GitHub-provided noreply email if desired.

~~~sh
git init -b main
git add index.html src scripts tests .github .gitignore .gitattributes README.md LICENSE THIRD_PARTY_NOTICES.md PRIVACY.md SECURITY.md CONTRIBUTING.md CHANGELOG.md RESOURCE_PACK.md
python scripts/audit_repo.py --staged
git diff --cached --stat
git status
~~~

Review the staged content yourself before committing or pushing to a remote. If personal material has already been committed in another repository, removing it in a later commit does not erase the old history. See [GitHub email privacy](https://docs.github.com/en/account-and-profile/concepts/email-addresses) and [Removing sensitive data](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).

## License and independence

The Grand Large source is offered under **GNU General Public License v3.0 only**; see [LICENSE](LICENSE). It does not grant any rights to OPTC artwork, characters, game data, trademarks, third-party catalog contents, or locally supplied resources. All such rights remain with their respective holders.

Grand Large is an unofficial fan-maintained tool. It is not affiliated with, endorsed by, sponsored by, or operated by Bandai Namco Entertainment, Toei Animation, Shueisha, Eiichiro Oda, or the game developer. The game and franchise names are used solely to identify the intended compatibility.

See [Third-party notices](THIRD_PARTY_NOTICES.md) for attribution and licensing boundaries.

#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Build standalone HTML. Default build contains no local resources."""
import argparse
import html
import json
from pathlib import Path
import re
import sys
ROOT = Path(__file__).resolve().parents[1]
VERSION = "2026.12.28-03"
ALLOWED_FIELDS = {"catalogue", "evolutionGraph", "indexPortraits", "atlas", "levelModel", "favoriteModel", "revision"}


def load_resources(path):
    if path is None:
        return {}
    if path.stat().st_size > 64 * 1024 * 1024:
        raise ValueError("Resource pack too large")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or set(data) - ALLOWED_FIELDS:
        raise ValueError("Expected an object containing only documented resource keys")
    if "catalogue" in data and (
        not isinstance(data["catalogue"], dict)
        or any(not re.fullmatch(r"[1-9][0-9]*", k)
               or not isinstance(row, list) or len(row) != 4
               or not all(isinstance(row[j], str) for j in (0, 2, 3))
               or not (row[1] is None or isinstance(row[1], str))
               for k, row in data["catalogue"].items())
    ):
        raise ValueError("Invalid catalogue table")
    if "evolutionGraph" in data and (
        not isinstance(data["evolutionGraph"], dict)
        or any(not re.fullmatch(r"[1-9][0-9]*", k)
               or not isinstance(v, list)
               or not all(isinstance(n, str) and re.fullmatch(r"[1-9][0-9]*", n) for n in v)
               for k, v in data["evolutionGraph"].items())
    ):
        raise ValueError("Invalid evolution graph")
    return data


def build(resources=None, output=None):
    template = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "src/styles.css").read_text(encoding="utf-8")
    js = (ROOT / "src/app.js").read_text(encoding="utf-8")
    license_text = (ROOT / "LICENSE").read_text(encoding="utf-8")
    pack = load_resources(resources)
    # Literal JSON only, escape '<' to prevent closing the script element.
    payload = json.dumps(pack, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    if re.search(r"</script", js, re.I) or re.search(r"</style", css, re.I):
        raise ValueError("Unsafe closing tag in source")
    template = template.replace('<link rel="stylesheet" href="src/styles.css">', "<style>\n" + css + "\n</style>")
    template = template.replace("script-src 'self';", "script-src 'unsafe-inline';")
    template = template.replace('<script defer src="src/app.js"></script>',
                                "<script>\nglobalThis.GRAND_LARGE_RESOURCES=" + payload + ";\n" + js + "\n</script>")
    template = template.replace("<!-- LICENSE_INLINE -->", '<details><summary>Full GPL v3 license</summary><pre style="white-space:pre-wrap">' + html.escape(license_text) + "</pre></details>")
    if pack:
        template = template.replace("No game resources are distributed.", "This private build contains locally supplied resources. Do not redistribute resources unless you have permission.")
    target = output or ROOT / "dist" / f"Grand-Large-{VERSION}{'-local' if pack else ''}.html"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(template, encoding="utf-8")
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--resources", type=Path, help="Optional authorized local JSON resources. Never commit this file.")
    parser.add_argument("--output", type=Path, help="Output HTML path (default: ignored dist directory).")
    args = parser.parse_args()
    if args.resources:
        print("PRIVATE BUILD: do not upload the output or resource pack.", file=sys.stderr)
    print(build(args.resources, args.output))


if __name__ == "__main__":
    main()

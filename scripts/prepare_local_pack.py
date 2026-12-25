#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Separate an existing local Grand Large HTML's JSON resources into a private pack.

Only use material you are authorized to use. No network or game access.
Never distribute generated resources or a build containing them without permission.
"""
import argparse
import json
from pathlib import Path
import re
FIELDS = {
    "catalogue": "catalogue", "evolutionGraph": "BASE_EVOLUTION_GRAPH",
    "indexPortraits": "indexPortraits", "atlas": "atlas",
    "levelModel": "LEVEL_MODEL", "favoriteModel": "FAVORITE_MODEL",
}


def separate(path):
    if path.stat().st_size > 64 * 1024 * 1024:
        raise ValueError("HTML too large")
    text = path.read_text(encoding="utf-8")
    decoder = json.JSONDecoder()
    pack = {}
    for key, name in FIELDS.items():
        match = re.search(r"^(?:const|let)\s+" + re.escape(name) + r"\s*=\s*", text, re.M)
        if not match:
            continue
        try:
            value, _ = decoder.raw_decode(text[match.end():])
        except json.JSONDecodeError:
            continue
        if isinstance(value, (dict, list)):
            pack[key] = value
    rev = re.search(r"\bbaseRev=['\"]([a-f0-9]{40})['\"]", text)
    if rev:
        pack["revision"] = rev.group(1)
    if not pack:
        raise ValueError("No compatible JSON resource literals found.")
    return pack


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html_file", type=Path)
    parser.add_argument("--output", type=Path, default=Path("private/resources.json"))
    parser.add_argument("--authorized", action="store_true", help="Confirm authorization to use local resources.")
    args = parser.parse_args()
    if not args.authorized:
        parser.error("Use --authorized only if you have the right to use the resources.")
    pack = separate(args.html_file)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"PRIVATE resource pack created: {args.output}. Do not publish it.")


if __name__ == "__main__":
    main()

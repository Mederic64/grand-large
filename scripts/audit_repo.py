#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Conservative source-tree scan, not a legal review or comprehensive secret scanner."""
import argparse
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IGNORED = {".git", "private", "dist", "build", "exports", "screenshots", "assets", "local", "__pycache__", "node_modules"}
BINARY_SUFFIXES = {".zip", ".ods", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".mp3", ".mp4", ".wav", ".pdf", ".sqlite", ".db", ".har"}
PATTERNS = {
    "embedded base64 image": re.compile(rb"data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]{80,}"),
    "large opaque payload": re.compile(rb"['\"][A-Za-z0-9+/=]{1024,}['\"]"),
    "possible access token": re.compile(rb"(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16})"),
    "possible private key": re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    "possible inventory save": re.compile(rb"\"items\"\s*:\s*\[\s*\{[^\n]{0,800}\"(?:pic|batch|sig)\"\s*:"),
    "possible personal email": re.compile(rb"[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,80}\.[A-Za-z]{2,20}"),
}
SCAN_EXCEPTIONS = {"LICENSE", "scripts/audit_repo.py"}
SIZE_LIMIT = 600_000


def files(staged=False):
    git = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=ROOT, capture_output=True, text=True)
    if git.returncode == 0 and Path(git.stdout.strip()).resolve() == ROOT:
        result = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT)
        for name in result.decode("utf-8").split("\0"):
            if not name:
                continue
            if staged:
                yield name, subprocess.check_output(["git", "show", ":" + name], cwd=ROOT)
            else:
                p = ROOT / name
                if p.is_file():
                    yield name, p.read_bytes()
    elif staged:
        raise SystemExit("--staged requires a Git repository at the project root.")
    else:
        for p in ROOT.rglob("*"):
            if p.is_file() and not (set(p.relative_to(ROOT).parts) & IGNORED):
                yield p.relative_to(ROOT).as_posix(), p.read_bytes()


def audit(staged=False):
    issues = []
    count = 0
    for name, data in files(staged):
        count += 1
        path = Path(name)
        if set(path.parts) & IGNORED:
            issues.append((name, "private/generated directory is tracked"))
        if path.suffix.lower() in BINARY_SUFFIXES or (
            path.suffix.lower() == ".json" and name not in ("package.json", "package-lock.json")
        ):
            issues.append((name, "binary, archive or JSON data file should not be tracked"))
        if len(data) > SIZE_LIMIT:
            issues.append((name, "unexpectedly large tracked file"))
        if name not in SCAN_EXCEPTIONS:
            for label, pattern in PATTERNS.items():
                if pattern.search(data):
                    issues.append((name, label))
    return count, issues


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--staged", action="store_true", help="Scan actual staged contents before committing.")
    args = parser.parse_args()
    count, issues = audit(args.staged)
    print(f"Checked {count} source files; {len(issues)} flagged item(s).")
    for name, label in issues:
        print(f"{name}: {label}")
    if issues:
        raise SystemExit(1)


if __name__ == "__main__":
    main()

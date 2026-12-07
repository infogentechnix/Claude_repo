#!/usr/bin/env python3
"""PostToolUse Write|Edit|MultiEdit: check content files Claude writes for
invisible characters and private metadata (content-hygiene/clean.py).

Findings go back to Claude (exit 2) so it can run `clean.py --fix`.
Vendored trees are skipped. Modes, via CONTENT_HYGIENE_HOOK:
  check (default)  report only
  fix              clean the file in place and report what changed
  off              do nothing
AI-provenance data (C2PA, XMP, watermarks) is never touched.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CLEANER = ROOT / "content-hygiene" / "clean.py"
SKIP_PREFIXES = (".claude/", "free-for-dev/", "graphify-out/", "node_modules/", ".git/", ".planning/")
SKIP_PARTS = {"node_modules", ".git", "__pycache__"}


def target_from_stdin() -> Path | None:
    try:
        payload = json.load(sys.stdin)
    except (json.JSONDecodeError, ValueError):
        return None
    path = (payload.get("tool_input") or {}).get("file_path")
    return Path(path) if path else None


def should_check(path: Path) -> bool:
    sys.path.insert(0, str(CLEANER.parent))
    from clean import supported  # imported after sys.path setup

    if not path.is_file() or not supported(path) or SKIP_PARTS & set(path.parts):
        return False
    try:
        rel = path.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return True  # outside the repo, e.g. the scratchpad: still check
    return not rel.startswith(SKIP_PREFIXES)


def main() -> int:
    mode = os.environ.get("CONTENT_HYGIENE_HOOK", "check").lower()
    if mode == "off" or not CLEANER.is_file():
        return 0
    path = target_from_stdin()
    if path is None or not should_check(path):
        return 0
    args = [sys.executable, str(CLEANER), "--quiet", str(path)]
    if mode == "fix":
        args.insert(2, "--fix")
    result = subprocess.run(args, capture_output=True, text=True, timeout=60, check=False)
    output = (result.stdout + result.stderr).strip()
    if result.returncode == 1:
        print(f"content-hygiene: {output}\nRun: python3 content-hygiene/clean.py --fix {path}", file=sys.stderr)
        return 2
    if mode == "fix" and output:
        print(f"content-hygiene: {output} (file on disk changed)", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Content hygiene: invisible characters and private metadata.

    python3 content-hygiene/clean.py PATH...         # check, exit 1 if anything found
    python3 content-hygiene/clean.py --fix PATH...   # clean in place

Directories are walked for supported files. Stdlib only, no network.
AI-provenance data (C2PA content credentials, XMP, watermarks) is never
touched: this tool is for privacy and tidiness, not for hiding AI origin.
"""
from __future__ import annotations

import argparse
import os
import sys
from dataclasses import dataclass, field
from pathlib import Path

from media_clean import clean_jpeg, clean_png
from office_clean import clean_office
from text_clean import clean_text

TEXT_EXTS = {
    ".md", ".markdown", ".txt", ".html", ".htm", ".rst", ".csv", ".tsv", ".tex",
    ".adoc", ".xml", ".json", ".yaml", ".yml", ".srt", ".vtt", ".svg",
}
BINARY_CLEANERS = {
    ".jpg": clean_jpeg, ".jpeg": clean_jpeg, ".png": clean_png,
    ".docx": clean_office, ".xlsx": clean_office, ".pptx": clean_office,
}
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv"}


@dataclass
class Report:
    path: Path
    found: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    error: str | None = None


def supported(path: Path) -> bool:
    ext = path.suffix.lower()
    return ext in TEXT_EXTS or ext in BINARY_CLEANERS


def _write_atomic(path: Path, data: bytes) -> None:
    tmp = path.with_name(path.name + ".hygiene-tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def process(path: Path, fix: bool) -> Report:
    report = Report(path)
    ext = path.suffix.lower()
    try:
        raw = path.read_bytes()
        if ext in TEXT_EXTS:
            try:
                text = raw.decode("utf-8")
            except UnicodeDecodeError:
                report.notes.append("not UTF-8; skipped")
                return report
            cleaned, counts = clean_text(text, keep_leading_bom=ext in {".csv", ".tsv"})
            report.found = [f"{name} x{n}" for name, n in sorted(counts.items())]
            new = cleaned.encode("utf-8")
        else:
            new, report.found, report.notes = BINARY_CLEANERS[ext](raw, fix)
        if fix and report.found and new != raw:
            _write_atomic(path, new)
    except OSError as exc:
        report.error = str(exc)
    return report


def iter_files(targets: list[str]):
    for target in targets:
        p = Path(target)
        if p.is_dir():
            for root, dirs, files in os.walk(p):
                dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
                for name in sorted(files):
                    f = Path(root) / name
                    if supported(f):
                        yield f
        elif p.is_file() and supported(p):
            yield p
        elif not p.exists():
            yield p  # reported as an error by process()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("paths", nargs="+")
    parser.add_argument("--fix", action="store_true", help="clean files in place")
    parser.add_argument("--quiet", action="store_true", help="print only files with findings")
    args = parser.parse_args(argv)

    dirty = errors = 0
    for path in iter_files(args.paths):
        r = process(path, args.fix)
        if r.error:
            errors += 1
            print(f"ERROR {r.path}: {r.error}", file=sys.stderr)
            continue
        if r.found:
            dirty += 1
            verb = "cleaned" if args.fix else "found"
            print(f"{r.path}: {verb} " + "; ".join(r.found))
        elif not args.quiet:
            print(f"{r.path}: clean")
        if r.found or not args.quiet:
            for note in r.notes:
                print(f"  note: {note}")
    if errors:
        return 2
    return 1 if dirty and not args.fix else 0


if __name__ == "__main__":
    sys.exit(main())

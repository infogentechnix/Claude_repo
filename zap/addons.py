#!/usr/bin/env python3
"""Install ZAP add-ons (scan rules, spider, automation, reports) from GitHub releases.

ZAP's built-in updater reads cfu.zaproxy.org, which this environment's network
blocks. This script reads the same add-on catalogue from raw.githubusercontent.com,
resolves dependencies, downloads each .zap file from GitHub releases, checks its
SHA-256 against the catalogue and drops it into ZAP's plugin directory.

    python3 -I zap/addons.py <zap-version> <plugin-dir> [addon-id ...]
"""
from __future__ import annotations

import hashlib
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

CATALOGUE = "https://raw.githubusercontent.com/zaproxy/zap-admin/master/ZapVersions-{major_minor}.xml"
# What the scan plans in zap/scan.sh need; dependencies are added automatically.
DEFAULT_ADDONS = [
    "automation", "reports", "spider", "pscan", "pscanrules", "pscanrulesBeta",
    "ascanrules", "ascanrulesBeta", "openapi", "graphql", "soap", "commonlib", "network",
]


def fetch(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=120) as r:  # noqa: S310 (fixed https hosts)
        return r.read()


def load_catalogue(version: str) -> dict[str, ET.Element]:
    major_minor = ".".join(version.split(".")[:2])
    root = ET.fromstring(fetch(CATALOGUE.format(major_minor=major_minor)))
    return {el.tag[len("addon_"):]: el for el in root if el.tag.startswith("addon_")}


def deps(el: ET.Element) -> list[str]:
    return [a.findtext("id") for a in el.findall("./dependencies/addons/addon") if a.findtext("id")]


def resolve(wanted: list[str], cat: dict[str, ET.Element]) -> list[str]:
    order: list[str] = []
    seen: set[str] = set()

    def visit(aid: str) -> None:
        if aid in seen:
            return
        seen.add(aid)
        if aid not in cat:
            print(f"  ! {aid}: not in the catalogue, skipped", file=sys.stderr)
            return
        for d in deps(cat[aid]):
            visit(d)
        order.append(aid)

    for w in wanted:
        visit(w)
    return order


def install(aid: str, el: ET.Element, plugin_dir: Path) -> None:
    url, file, hashv = el.findtext("url"), el.findtext("file"), el.findtext("hash") or ""
    if not url or not file or not url.startswith("https://github.com/zaproxy/"):
        raise SystemExit(f"{aid}: unexpected download URL {url!r}")
    target = plugin_dir / file
    if target.exists():
        print(f"  = {file}")
        return
    for old in plugin_dir.glob(f"{aid}-*.zap"):
        old.unlink()
    data = fetch(url)
    algo, _, expected = hashv.partition(":")
    if algo.upper() != "SHA-256" or hashlib.sha256(data).hexdigest().lower() != expected.lower():
        raise SystemExit(f"{aid}: SHA-256 mismatch, not installed")
    target.write_bytes(data)
    print(f"  + {file}")


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    version, plugin_dir = sys.argv[1], Path(sys.argv[2])
    wanted = sys.argv[3:] or DEFAULT_ADDONS
    plugin_dir.mkdir(parents=True, exist_ok=True)
    cat = load_catalogue(version)
    for aid in resolve(wanted, cat):
        install(aid, cat[aid], plugin_dir)


if __name__ == "__main__":
    main()

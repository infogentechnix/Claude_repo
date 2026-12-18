#!/usr/bin/env python3
"""Build a ZAP Automation Framework plan, and summarise the JSON report it writes.

    python3 -I zap/zap_plan.py plan <mode> <url> <report-dir> [--api SPEC] [--minutes N] > plan.yaml
    python3 -I zap/zap_plan.py summary <report.json> [--fail-on high|medium|low|none]

Modes: baseline (spider + passive rules, no attacks), full (adds the active scan),
api (imports an OpenAPI spec, then passive + active scan of its endpoints).
Called by zap/scan.sh.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

RISKS = {3: "High", 2: "Medium", 1: "Low", 0: "Informational"}
FAIL_LEVEL = {"high": 3, "medium": 2, "low": 1, "none": 99}


def q(value: str) -> str:
    """Quote a value for YAML (JSON strings are valid YAML scalars)."""
    return json.dumps(value)


def build_plan(mode: str, url: str, report_dir: str, api: str | None, minutes: int) -> str:
    base = re.escape(url.rstrip("/"))
    lines = [
        "env:",
        "  contexts:",
        "    - name: target",
        f"      urls: [{q(url)}]",
        f"      includePaths: [{q(base + '.*')}]",
        "  parameters:",
        "    failOnError: true",
        "    failOnWarning: false",
        "    progressToStdout: true",
        "jobs:",
        "  - type: passiveScan-config",
        "    parameters:",
        "      maxAlertsPerRule: 10",
    ]
    if mode == "api":
        if not api:
            raise SystemExit("api mode needs --api <openapi url or file>")
        key = "apiUrl" if api.startswith(("http://", "https://")) else "apiFile"
        spec = api if key == "apiUrl" else str(Path(api).resolve())
        lines += ["  - type: openapi", "    parameters:", f"      {key}: {q(spec)}",
                  f"      targetUrl: {q(url)}", "      context: target"]
    else:
        lines += ["  - type: spider", "    parameters:", "      context: target",
                  f"      maxDuration: {max(1, minutes // 3)}"]
    lines += ["  - type: passiveScan-wait", "    parameters:", "      maxDuration: 5"]
    if mode in ("full", "api"):
        lines += ["  - type: activeScan", "    parameters:", "      context: target",
                  f"      maxScanDurationInMins: {minutes}"]
    for template, name in (("traditional-html", "zap-report"), ("traditional-json", "zap-report")):
        lines += ["  - type: report", "    parameters:", f"      template: {template}",
                  f"      reportDir: {q(report_dir)}", f"      reportFile: {name}",
                  f"      reportTitle: {q('ZAP ' + mode + ' scan of ' + url)}"]
    return "\n".join(lines) + "\n"


def summary(report: Path, fail_on: str) -> int:
    data = json.loads(report.read_text())
    alerts = [a for site in data.get("site", []) for a in site.get("alerts", [])]
    alerts.sort(key=lambda a: -int(a.get("riskcode", 0)))
    counts = {name: 0 for name in RISKS.values()}
    print(f"| Risk | Alert | Instances | CWE |\n|---|---|---|---|")
    for a in alerts:
        risk = RISKS.get(int(a.get("riskcode", 0)), "?")
        counts[risk] = counts.get(risk, 0) + 1
        print(f"| {risk} | {a.get('alert') or a.get('name')} | {a.get('count', len(a.get('instances', [])))}"
              f" | {a.get('cweid', '')} |")
    print("\nTotals: " + ", ".join(f"{k} {v}" for k, v in counts.items()))
    worst = max((int(a.get("riskcode", 0)) for a in alerts), default=-1)
    return 1 if worst >= FAIL_LEVEL[fail_on] else 0


def main() -> None:
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    pl = sub.add_parser("plan")
    pl.add_argument("mode", choices=["baseline", "full", "api"])
    pl.add_argument("url")
    pl.add_argument("report_dir")
    pl.add_argument("--api")
    pl.add_argument("--minutes", type=int, default=10)
    sm = sub.add_parser("summary")
    sm.add_argument("report", type=Path)
    sm.add_argument("--fail-on", choices=list(FAIL_LEVEL), default="high")
    a = p.parse_args()
    if a.cmd == "plan":
        if not re.match(r"^https?://[^\s]+$", a.url):
            raise SystemExit(f"not an http(s) URL: {a.url!r}")
        sys.stdout.write(build_plan(a.mode, a.url, a.report_dir, a.api, a.minutes))
    else:
        sys.exit(summary(a.report, a.fail_on))


if __name__ == "__main__":
    main()

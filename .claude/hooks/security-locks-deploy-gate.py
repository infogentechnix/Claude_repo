#!/usr/bin/env python3
"""PreToolUse gate: no deploy or publish until the 18 security locks are cleared.

Bash: blocks deploy/publish commands (vercel, netlify deploy, firebase deploy, wrangler
deploy, fly deploy, railway up, supabase db push / functions deploy, npm publish,
`npm run deploy`, git push to heroku/production remotes, gcloud/eb/amplify deploys...)
unless `locks_audit.py record` stored PASS or ACCEPTED for the project's *current* code
state (HEAD + uncommitted diff). Any code change after the audit needs a new audit.

MCP: blocks Vercel deployment/promotion/domain tools and Supabase edge-function deploys
and branch merges unless a PASS/ACCEPTED record was made in the last 12 hours.

Set SECURITY_LOCKS_GATE=off to disable (tell the user if you do).
"""
from __future__ import annotations

import importlib.util
import json
import os
import re
import shlex
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AUDIT = ROOT / ".claude" / "skills" / "launch-security-locks" / "scripts" / "locks_audit.py"
MCP_WINDOW_SECONDS = 12 * 3600

MCP_TOOLS = re.compile(r"(?i)vercel.*__(create_deployment|request_promote|assign_alias|add_project_domain|"
                       r"approve_rolling_release_stage|complete_rolling_release|start_rolling_release)$|"
                       r"supabase.*__(deploy_edge_function|merge_branch)$")
RUNNERS = {"npx", "bunx", "pnpx"}
DEPLOY_REMOTES = re.compile(r"^(heroku|dokku|production|prod|live|deploy|cpanel)$", re.I)
RUN_SCRIPTS = re.compile(r"^(deploy|release|publish|ship)([:-].*)?$", re.I)
VERCEL_SAFE = {"env", "link", "login", "logout", "whoami", "ls", "list", "inspect", "logs", "dev", "pull",
               "build", "domains", "dns", "project", "projects", "teams", "switch", "help", "certs",
               "secrets", "remove", "rm", "rollback", "bisect", "init", "git", "integration", "telemetry"}


def load_audit():
    spec = importlib.util.spec_from_file_location("locks_audit", AUDIT)
    mod = importlib.util.module_from_spec(spec)
    sys.modules["locks_audit"] = mod  # dataclasses need the module registered
    spec.loader.exec_module(mod)
    return mod


def segments(cmd: str) -> list[list[str]]:
    """Split a shell command into simple commands (by ; && || | and newlines) as token lists."""
    out = []
    for part in re.split(r"&&|\|\||[;|\n]", cmd):
        try:
            toks = shlex.split(part)
        except ValueError:
            toks = part.split()
        while toks and re.match(r"^\w+=", toks[0]):  # leading VAR=value
            toks = toks[1:]
        if toks:
            out.append(toks)
    return out


def _args(toks: list[str]) -> list[str]:
    return [t for t in toks[1:] if not t.startswith("-")]


def is_deploy(toks: list[str]) -> bool:
    if toks[0] in RUNNERS or toks[:2] in (["pnpm", "dlx"], ["pnpm", "exec"], ["yarn", "dlx"]):
        toks = toks[2:] if toks[0] in ("pnpm", "yarn") else toks[1:]
        if not toks:
            return False
    prog, args = os.path.basename(toks[0]), _args(toks)
    first = args[0] if args else ""
    second = args[1] if len(args) > 1 else ""
    if prog == "vercel":
        return "--prod" in toks or first not in VERCEL_SAFE
    if prog == "netlify":
        return first == "deploy"
    if prog == "firebase":
        return first == "deploy" or first.startswith("hosting:channel:deploy")
    if prog in ("wrangler", "flyctl", "fly"):
        return first in ("deploy", "publish") or (first == "pages" and second in ("deploy", "publish"))
    if prog == "railway":
        return first in ("up", "deploy", "redeploy")
    if prog == "supabase":
        return (first, second) in (("db", "push"), ("functions", "deploy"))
    if prog in ("npm", "pnpm", "yarn", "bun"):
        if first == "publish" or (first == "npm" and second == "publish"):
            return True
        script = second if first in ("run", "run-script") else (first if prog in ("yarn", "pnpm", "bun") else "")
        return bool(RUN_SCRIPTS.match(script))
    if prog == "git" and first == "push":
        return bool(second and DEPLOY_REMOTES.match(second))
    if prog in ("surge", "gh-pages", "amplify"):
        return prog != "amplify" or first == "publish"
    if prog == "gcloud":
        return "deploy" in args and ("app" in args or "run" in args or "functions" in args)
    if prog == "eb":
        return first == "deploy"
    if prog == "az":
        return (first, second) in (("webapp", "up"), ("staticwebapp", "deploy")) or "deploy" in args[:3]
    return False


def target_dir(cmd: str, cwd: str) -> str:
    """Where the deploy runs: the session cwd, moved by a leading `cd X` or vercel --cwd."""
    d = Path(cwd or os.getcwd())
    for toks in segments(cmd):
        if toks[0] == "cd" and len(toks) > 1:
            d = (d / os.path.expanduser(toks[1])).resolve()
        elif is_deploy(toks):
            for flag in ("--cwd", "--prefix", "-C", "--dir"):
                if flag in toks and toks.index(flag) + 1 < len(toks):
                    return str((d / toks[toks.index(flag) + 1]).resolve())
            return str(d)
    return str(d)


def deny(reason: str) -> None:
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": reason,
    }}))


HOWTO = ("Follow the launch-security-locks skill: `python3 .claude/skills/launch-security-locks/scripts/"
         "locks_audit.py scan <project> [--url <live-url>]`, review every WARN/MANUAL lock in the code, fix "
         "FAILs, show the user the 18-lock table with the top 3 fixes, then `locks_audit.py record <project> "
         "PASS` (or ACCEPTED --note \"...\" only if the user explicitly accepts the remaining risk). Retry after.")


def check_bash(data: dict) -> None:
    cmd = (data.get("tool_input") or {}).get("command", "")
    try:
        deploying = bool(cmd) and "locks_audit.py" not in cmd and any(is_deploy(t) for t in segments(cmd))
    except Exception:  # a parser bug must never block ordinary commands
        return
    if not deploying:
        return
    audit = load_audit()
    root = audit.project_root(target_dir(cmd, data.get("cwd", "")))
    ok, msg = audit.is_cleared(root)
    if not ok:
        deny(f"Security-locks gate: deploy/publish blocked. {msg}. " + HOWTO)


def check_mcp(data: dict) -> None:
    if not MCP_TOOLS.search(data.get("tool_name", "")):
        return
    audit = load_audit()
    now = time.time()
    recent = [p for p in audit.read_log()
              if p[2] in ("PASS", "ACCEPTED") and now - int(p[3]) < MCP_WINDOW_SECONDS]
    if not recent:
        deny("Security-locks gate: no project has a PASS/ACCEPTED 18-lock audit in the last 12 hours, so "
             f"{data.get('tool_name')} is blocked. Audit the project being deployed first. " + HOWTO)


def main() -> int:
    if os.environ.get("SECURITY_LOCKS_GATE", "").lower() == "off":
        return 0
    try:
        data = json.load(sys.stdin)
    except (json.JSONDecodeError, ValueError):
        return 0
    try:
        if data.get("tool_name") == "Bash":
            check_bash(data)
        else:
            check_mcp(data)
    except Exception as exc:  # fail closed: a deploy that cannot be verified is blocked
        deny(f"Security-locks gate could not verify the audit ({exc}). " + HOWTO)
    return 0


if __name__ == "__main__":
    sys.exit(main())

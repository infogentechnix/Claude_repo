"""Tests for locks_audit.py and the deploy gate hook.

Run: python3 -m pytest .claude/skills/launch-security-locks/tests -q
Fake secrets are assembled at runtime so no secret-shaped literal is committed.
"""
from __future__ import annotations

import importlib.util
import io
import json
import subprocess
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
SCRIPT = HERE.parent / "scripts" / "locks_audit.py"
HOOK = HERE.parents[2] / "hooks" / "security-locks-deploy-gate.py"
FAKE_AWS = "AKIA" + "QZ7X2LMN4PRT8WVY"
FAKE_DB = "postgres://app" + ":S3cr3tPw9@db.prod-host.io:5432/main"


def load(path: Path, name: str):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture()
def audit(tmp_path, monkeypatch):
    mod = load(SCRIPT, "locks_audit_t")
    state = tmp_path / "state"
    monkeypatch.setattr(mod, "STATE_DIR", state)
    monkeypatch.setattr(mod, "REPORTS", state / "reports")
    monkeypatch.setattr(mod, "LOG", state / "audited.log")
    return mod


def git(repo: Path, *args: str) -> None:
    subprocess.run(["git", "-C", str(repo), "-c", "user.email=t@t", "-c", "user.name=t",
                    "-c", "commit.gpgsign=false", *args], check=True, capture_output=True)


def make_repo(root: Path, files: dict[str, str]) -> Path:
    root.mkdir()
    git(root, "init", "-q")
    for rel, text in files.items():
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
    git(root, "add", "-A")
    git(root, "commit", "-qm", "init")
    return root


VULNERABLE = {
    "server.js": (
        "const cors = require('cors');\n"
        "app.use(cors({ origin: '*', credentials: true }));\n"
        f"const AWS_KEY = '{FAKE_AWS}';\n"
        "app.get('/api/items/:id', async (req, res) => {\n"
        "  const r = await db.query(`SELECT * FROM items WHERE id = ${req.params.id}`);\n"
        "  res.json(r);\n"
        "});\n"
        "app.post('/login', (req, res) => { const h = md5(req.body.password); });\n"
    ),
    ".env": f"DATABASE_URL={FAKE_DB}\n",
    "supabase/migrations/001.sql": "create table public.notes (id uuid primary key, body text);\n",
    "firestore.rules": "match /{d=**} { allow read, write: if true; }\n",
}

CLEAN = {
    ".gitignore": ".env\n.env.*\n!.env.example\n",
    ".env.example": "DATABASE_URL=postgres://user:password@localhost/db\n",
    "index.html": "<h1>Hello</h1>\n",
    "vercel.json": json.dumps({"headers": [{"source": "/(.*)", "headers": [
        {"key": "Content-Security-Policy", "value": "default-src 'self'; frame-ancestors 'none'"},
        {"key": "Strict-Transport-Security", "value": "max-age=31536000"},
        {"key": "X-Content-Type-Options", "value": "nosniff"}]}]}),
}


def test_vulnerable_project_fails_expected_locks(audit, tmp_path):
    repo = make_repo(tmp_path / "vuln", VULNERABLE)
    locks = audit.run_checks(repo, [], None, history=True)
    for n in (1, 2, 5, 6, 8, 10, 16, 17):
        assert locks[n].status == audit.FAIL, (n, locks[n].findings)
    assert locks[9].status == audit.WARN
    assert locks[4].status == audit.WARN
    report = audit.render(repo, "x", locks, None)
    assert FAKE_AWS not in report and "S3cr3tPw9" not in report  # secrets redacted
    assert "Top 3 fixes" in report and "| 18 |" in report


def test_rls_check_reads_schema_qualified_tables(audit, tmp_path):
    sql = ("create table if not exists private.hits (k text);\n"
           "alter table private.hits enable row level security;\n"
           "create table app.open_table (k text);\n")
    repo = make_repo(tmp_path / "rls", {"supabase/migrations/001.sql": sql})
    lock = audit.run_checks(repo, [], None, history=False)[16]
    text = " ".join(map(str, lock.findings))
    assert "`open_table`" in text  # missing RLS still caught in a non-public schema
    assert "`private`" not in text and "`hits`" not in text  # schema name is not a table


def test_clean_static_site_passes_automated_locks(audit, tmp_path):
    repo = make_repo(tmp_path / "clean", CLEAN)
    locks = audit.run_checks(repo, [], None, history=True)
    for n in (1, 2, 7, 12, 17):
        assert locks[n].status == audit.PASS, (n, locks[n].findings)
    for n in (6, 8, 13, 15):
        assert locks[n].status == audit.NA, n
    assert locks[11].status != audit.WARN


def test_secret_removed_from_head_still_found_in_history(audit, tmp_path):
    repo = make_repo(tmp_path / "hist", {**CLEAN, "config.js": f"export const k = '{FAKE_AWS}';\n"})
    (repo / "config.js").write_text("export const k = process.env.KEY;\n")
    git(repo, "commit", "-qam", "remove key")
    locks = audit.run_checks(repo, [], None, history=True)
    assert locks[1].status == audit.PASS
    assert locks[17].status == audit.FAIL
    assert any("REVOKED" in n for n in locks[17].notes)


def test_record_requires_scan_and_refuses_pass_with_fails(audit, tmp_path, capsys):
    repo = make_repo(tmp_path / "rec", VULNERABLE)
    assert audit.main(["record", str(repo), "PASS"]) == 2  # no scan yet
    assert audit.main(["scan", str(repo)]) == 1
    assert audit.main(["record", str(repo), "PASS"]) == 2
    assert audit.main(["record", str(repo), "ACCEPTED"]) == 2  # needs --note
    assert audit.main(["record", str(repo), "ACCEPTED", "--note", "user accepted for test"]) == 0
    assert audit.main(["status", str(repo)]) == 0
    (repo / "new.js").write_text("x = 1\n")  # code changed after audit
    assert audit.main(["status", str(repo)]) == 1


def run_hook(hook, audit, monkeypatch, capsys, payload: dict) -> dict | None:
    monkeypatch.setattr(hook, "load_audit", lambda: audit)
    monkeypatch.setattr("sys.stdin", io.StringIO(json.dumps(payload)))
    capsys.readouterr()
    hook.main()
    out = capsys.readouterr().out.strip()
    return json.loads(out) if out else None


@pytest.mark.parametrize("cmd,blocked", [
    ("vercel --prod", True), ("npx vercel deploy", True), ("vercel", True),
    ("vercel env pull .env.local", False), ("vercel logs", False),
    ("netlify deploy --prod --dir dist", True), ("firebase deploy --only hosting", True),
    ("npx wrangler pages deploy dist", True), ("fly deploy", True), ("railway up", True),
    ("supabase db push", True), ("supabase start", False),
    ("npm publish", True), ("npm run deploy", True), ("pnpm deploy:prod", True), ("npm run build", False),
    ("git push heroku main", True), ("git push -u origin feature", False),
    ("gcloud run deploy web --source .", True), ("ls -la", False),
    ("npm test && vercel --prod", True),
])
def test_gate_detects_deploys(audit, tmp_path, monkeypatch, capsys, cmd, blocked):
    hook = load(HOOK, "gate_t")
    repo = make_repo(tmp_path / "g", CLEAN)
    res = run_hook(hook, audit, monkeypatch, capsys, {"tool_name": "Bash", "cwd": str(repo),
                                                      "tool_input": {"command": cmd}})
    assert (res is not None) == blocked, res


def test_gate_allows_deploy_after_pass_record(audit, tmp_path, monkeypatch, capsys):
    hook = load(HOOK, "gate_t2")
    repo = make_repo(tmp_path / "ok", CLEAN)
    assert audit.main(["scan", str(repo)]) == 0
    assert audit.main(["record", str(repo), "PASS"]) == 0
    payload = {"tool_name": "Bash", "cwd": str(tmp_path), "tool_input": {"command": "cd ok && vercel --prod"}}
    assert run_hook(hook, audit, monkeypatch, capsys, payload) is None


def test_gate_blocks_mcp_deploy_without_recent_audit(audit, monkeypatch, capsys):
    hook = load(HOOK, "gate_t3")
    res = run_hook(hook, audit, monkeypatch, capsys,
                   {"tool_name": "mcp__Vercel__create_deployment", "tool_input": {}})
    assert res and res["hookSpecificOutput"]["permissionDecision"] == "deny"
    assert run_hook(hook, audit, monkeypatch, capsys,
                    {"tool_name": "mcp__Vercel__list_projects", "tool_input": {}}) is None

#!/usr/bin/env python3
"""Automated pass of the 18 pre-launch security locks.

    locks_audit.py scan   <project> [--url https://site] [--no-history] [--exclude GLOB ...]
    locks_audit.py record <project> PASS|ACCEPTED [--note "who accepted what"]
    locks_audit.py status <project>

`scan` checks what a script can check, marks the rest MANUAL, and writes a draft
report to .claude/security-locks/reports/. Claude then reviews the code for every
WARN/MANUAL lock (see SKILL.md) before `record`. `record` stores the verdict for the
project's exact code state (HEAD + uncommitted diff); the deploy gate hook
(.claude/hooks/security-locks-deploy-gate.py) only lets a deploy through when that
record matches the code being deployed. Secrets are always shown redacted.
"""
from __future__ import annotations

import argparse
import base64
import fnmatch
import hashlib
import json
import re
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

CLAUDE_DIR = Path(__file__).resolve().parents[3]
STATE_DIR = CLAUDE_DIR / "security-locks"
REPORTS = STATE_DIR / "reports"
LOG = STATE_DIR / "audited.log"
SELF_DIR = Path(__file__).resolve().parents[1]

PASS, WARN, FAIL, MANUAL, NA = "PASS", "WARN", "FAIL", "MANUAL", "N/A"
STATUS_ORDER = {FAIL: 0, WARN: 1, MANUAL: 2, NA: 3, PASS: 4}
MAX_FILE_BYTES = 1_000_000
MAX_FINDINGS = 15

LOCK_NAMES = {
    1: "API keys and secrets", 2: ".env files", 3: "Admin pages and routes",
    4: "Own data only", 5: "Forms and inputs / SQL", 6: "Passwords",
    7: "XSS", 8: "Login rate limit", 9: "Every endpoint checks auth",
    10: "CORS", 11: "Security headers", 12: "Debug / stack traces / test routes",
    13: "Dependencies", 14: "Dead code", 15: "File uploads",
    16: "Database exposure / RLS", 17: "Git history", 18: "Full audit",
}
# Order used to rank the top 3 fixes: highest-impact locks first.
RISK_RANK = [1, 17, 16, 4, 9, 3, 5, 6, 2, 15, 7, 10, 8, 12, 11, 13, 14]

SKIP_DIRS = {"node_modules", ".git", "vendor", ".venv", "venv", "__pycache__", "site-packages",
             ".next", ".nuxt", ".svelte-kit", ".turbo", ".cache", "coverage", ".pytest_cache"}
BUILD_DIRS = ["dist", "build", "out", ".next/static", ".output/public", ".vercel/output/static", "public"]
CODE_EXT = {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".vue", ".svelte", ".astro", ".py", ".rb",
            ".php", ".go", ".java", ".kt", ".cs", ".rs", ".html", ".erb", ".ejs", ".hbs", ".jinja",
            ".j2", ".sql", ".json", ".yml", ".yaml", ".toml", ".env", ".rules", ".conf", ".ini", ".sh"}
PLACEHOLDER = re.compile(r"(?i)your|xxx|example|changeme|placeholder|dummy|sample|redacted|fake|"
                         r"<|\$\{|process\.env|os\.environ|getenv|\*\*\*|\.\.\.|test")

# ---------------------------------------------------------------- secret patterns
DB_URL = "DB URL with password"
HARD_SECRETS = [
    ("AWS access key", re.compile(r"\b(AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("private key", re.compile(r"-----BEGIN (RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY-----")),
    ("GitHub token", re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b")),
    ("Slack token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}")),
    ("Stripe live key", re.compile(r"\b[rs]k_live_[0-9a-zA-Z]{20,}")),
    ("Anthropic key", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{30,}")),
    ("OpenAI/OpenRouter-style key", re.compile(r"\bsk-(proj-|or-v1-|svcacct-)?[A-Za-z0-9_-]{32,}")),
    ("NVIDIA key", re.compile(r"\bnvapi-[A-Za-z0-9_-]{40,}")),
    ("SendGrid key", re.compile(r"\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}")),
    ("Twilio key", re.compile(r"\bSK[0-9a-f]{32}\b")),
    (DB_URL, re.compile(
        r"\b(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp)://[^:\s/'\"]+:([^@\s/'\"]{3,})@([^\s/'\":]+)")),
]
SOFT_SECRETS = [
    ("Google/Firebase API key (public only if restricted)", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("hard-coded credential", re.compile(
        r"(?i)\b(api[_-]?key|secret|token|passwd|password|client[_-]?secret|private[_-]?key|auth[_-]?key)"
        r"[\"']?\s*[:=]\s*[\"']([^\"'\s]{12,})[\"']")),
]
JWT = re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}")
PUBLIC_ENV_SECRET = re.compile(
    r"\b(NEXT_PUBLIC|VITE|REACT_APP|EXPO_PUBLIC|NUXT_PUBLIC|GATSBY|PUBLIC)_[A-Z0-9_]*"
    r"(SECRET|SERVICE_ROLE|SERVICE_KEY|PRIVATE|PASSWORD|ADMIN)[A-Z0-9_]*")
LOCAL_HOSTS = ("localhost", "127.0.0.1", "db", "postgres", "mysql", "redis", "mongo")


@dataclass
class Lock:
    num: int
    status: str = MANUAL
    findings: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def add(self, status: str, finding: str) -> None:
        if len(self.findings) < MAX_FINDINGS:
            self.findings.append(finding)
        elif len(self.findings) == MAX_FINDINGS:
            self.findings.append("... more findings truncated")
        if self.status in (MANUAL, NA, PASS) or STATUS_ORDER[status] < STATUS_ORDER[self.status]:
            self.status = status


def redact(value: str) -> str:
    return value[:4] + "***" if len(value) > 6 else "***"


# ---------------------------------------------------------------- git / files
def git(root: Path, *args: str, binary: bool = False, timeout: int = 120):
    try:
        out = subprocess.run(["git", "-C", str(root), *args], capture_output=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if out.returncode != 0:
        return None
    return out.stdout if binary else out.stdout.decode("utf-8", "replace")


def project_root(path: str) -> Path:
    p = Path(path).expanduser().resolve()
    top = git(p, "rev-parse", "--show-toplevel") if p.is_dir() else None
    return Path(top.strip()) if top else p


def project_state(root: Path) -> str:
    """Identify the exact code being audited: HEAD plus any uncommitted change."""
    head = git(root, "rev-parse", "HEAD")
    if head is None:
        h = hashlib.sha1()
        for f in sorted(list_files(root, [])):
            st = f.stat()
            h.update(f"{f}:{st.st_size}:{int(st.st_mtime)}".encode())
        return "nogit-" + h.hexdigest()[:10]
    diff = git(root, "diff", "HEAD", binary=True) or b""
    untracked = git(root, "ls-files", "-o", "--exclude-standard", binary=True) or b""
    state = head.strip()[:12]
    if diff or untracked:
        state += "-" + hashlib.sha1(diff + untracked).hexdigest()[:8]
    return state


def _excluded(rel: str, excludes: list[str]) -> bool:
    if any(p in SKIP_DIRS for p in rel.split("/")[:-1]):
        return True
    return any(fnmatch.fnmatch(rel, g) or fnmatch.fnmatch(rel, g.rstrip("/") + "/*") for g in excludes)


def list_files(root: Path, excludes: list[str]) -> list[Path]:
    listed = git(root, "ls-files", "-co", "--exclude-standard")
    if listed is not None:
        rels = [r for r in listed.splitlines() if r]
    else:
        rels = [str(p.relative_to(root)) for p in root.rglob("*") if p.is_file()]
    try:
        self_rel = str(SELF_DIR.relative_to(root))
    except ValueError:
        self_rel = None
    out = []
    for rel in rels:
        if _excluded(rel, excludes) or (self_rel and rel.startswith(self_rel + "/")):
            continue
        p = root / rel
        if p.is_file() and not p.is_symlink():
            out.append(p)
    return out


def read_text(p: Path) -> str | None:
    try:
        if p.stat().st_size > MAX_FILE_BYTES:
            return None
        data = p.read_bytes()
    except OSError:
        return None
    if b"\0" in data[:8192]:
        return None
    return data.decode("utf-8", "replace")


class Corpus:
    """Text of the project's code files, loaded once."""

    def __init__(self, root: Path, excludes: list[str]):
        self.root = root
        self.files: dict[str, str] = {}
        for p in list_files(root, excludes):
            if p.suffix.lower() in CODE_EXT or p.name.startswith(".env") or p.name in (
                    "Dockerfile", "Procfile", "_headers", "firestore.rules", "storage.rules"):
                text = read_text(p)
                if text is not None:
                    self.files[str(p.relative_to(root))] = text

    def grep(self, pattern: re.Pattern, paths=None):
        for rel, text in self.files.items():
            if paths and not paths(rel):
                continue
            for i, line in enumerate(text.splitlines(), 1):
                m = pattern.search(line)
                if m:
                    yield rel, i, line.strip()[:160], m

    def any(self, pattern: re.Pattern, paths=None) -> bool:
        return any(True for _ in self.grep(pattern, paths))


def is_code(rel: str) -> bool:
    return not re.search(r"(^|/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|[^/]*\.min\.js)$", rel)


def is_test(rel: str) -> bool:
    return bool(re.search(r"(^|/)(tests?|__tests__|spec|e2e|fixtures?)/|\.(test|spec)\.\w+$|(^|/)test_\w+\.py$", rel))


def is_app_code(rel: str) -> bool:
    return is_code(rel) and not is_test(rel)


def is_env_example(rel: str) -> bool:
    return bool(re.search(r"\.env\.(example|sample|template|dist|defaults)$", rel))


# ---------------------------------------------------------------- secret scanning
def _hard_hits(line: str):
    for label, pat in HARD_SECRETS:
        for m in pat.finditer(line):
            value = m.group(2) if label == DB_URL else m.group(0)
            if PLACEHOLDER.search(value) or value.lower() in ("password", "pass", "postgres", "root"):
                continue
            if label == DB_URL and m.group(3) in LOCAL_HOSTS:
                yield WARN, label + " (local host)", value
            else:
                yield FAIL, label, value


def _jwt_hits(line: str):
    for m in JWT.finditer(line):
        try:
            payload = base64.urlsafe_b64decode(m.group(1) + "=" * (-len(m.group(1)) % 4)).decode()
        except (ValueError, UnicodeDecodeError):
            continue
        if '"service_role"' in payload:
            yield FAIL, "Supabase service_role key", m.group(0)
        elif '"anon"' not in payload:
            yield WARN, "JWT", m.group(0)


def scan_line_for_secrets(line: str):
    """Yield (severity, label, redacted value) for secrets in one line, each value once."""
    seen = set()
    soft = ((WARN, label, m.group(m.lastindex or 0)) for label, pat in SOFT_SECRETS for m in pat.finditer(line))
    for sev, label, value in [*_hard_hits(line), *_jwt_hits(line), *soft]:
        if sev == WARN and label == "hard-coded credential" and PLACEHOLDER.search(value):
            continue
        if any(value in s or s in value for s in seen):
            continue
        seen.add(value)
        yield sev, label, redact(value)


def check_secrets(c: Corpus, lock: Lock) -> None:
    for rel, text in c.files.items():
        if not is_code(rel) or is_env_example(rel) or Path(rel).name.startswith(".env"):
            continue
        for i, line in enumerate(text.splitlines(), 1):
            for sev, label, red in scan_line_for_secrets(line):
                lock.add(WARN if is_test(rel) and sev == FAIL else sev, f"{rel}:{i} {label} {red}")
    for rel, i, _line, m in c.grep(PUBLIC_ENV_SECRET):
        lock.add(FAIL, f"{rel}:{i} public (browser-exposed) env var holds a secret: {m.group(0)}")
    for bdir in BUILD_DIRS:
        d = c.root / bdir
        if not d.is_dir():
            continue
        for p in d.rglob("*"):
            if p.suffix in (".js", ".mjs", ".map", ".html", ".json") and (text := read_text(p)):
                for line in text.splitlines():
                    for sev, label, red in scan_line_for_secrets(line):
                        lock.add(sev, f"bundle {p.relative_to(c.root)}: {label} {red}")
    if lock.status == MANUAL:
        lock.status = PASS
        lock.notes.append("No secret patterns in source or built bundle. Also confirm server-only keys are "
                          "set in the host's secret store, not in client env vars.")


# ---------------------------------------------------------------- lock 2 / 17
ENV_FILE = re.compile(r"(^|/)\.env(\.[\w.-]+)?$")


def check_env_files(c: Corpus, lock: Lock) -> None:
    tracked = git(c.root, "ls-files")
    if tracked is None:
        lock.notes.append("Not a git repo: make sure .env is excluded from whatever ships the code.")
        return
    for rel in tracked.splitlines():
        if ENV_FILE.search(rel) and not is_env_example(rel):
            lock.add(FAIL, f"{rel} is committed (remove with `git rm --cached`, rotate its keys)")
    if git(c.root, "check-ignore", "-q", "--no-index", ".env") is None:
        lock.add(FAIL, ".env is not covered by .gitignore (add `.env` and `.env.*` with `!.env.example`)")
    added = git(c.root, "log", "--all", "--diff-filter=A", "--name-only", "--format=") or ""
    for rel in sorted({r for r in added.splitlines() if ENV_FILE.search(r) and not is_env_example(r)}):
        lock.add(FAIL, f"{rel} was committed in the past (see lock 17: rotate every key it held)")
    if lock.status == MANUAL:
        lock.status = PASS


def check_history(c: Corpus, lock: Lock) -> None:
    if git(c.root, "rev-parse", "HEAD") is None:
        lock.status = NA
        lock.notes.append("No git history.")
        return
    try:
        proc = subprocess.Popen(["git", "-C", str(c.root), "log", "-p", "--all", "--no-color",
                                 "--format=commit %H"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    except OSError as exc:
        lock.notes.append(f"git log failed: {exc}")
        return
    commit, path, seen = "", "", set()
    for raw in proc.stdout:
        line = raw.decode("utf-8", "replace").rstrip("\n")
        if line.startswith("commit "):
            commit = line[7:19]
        elif line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else line[4:]
        elif line.startswith("+") and not is_env_example(path) and "launch-security-locks" not in path:
            for sev, label, red in scan_line_for_secrets(line[1:]):
                key = (label, red, path)
                if sev == FAIL and key not in seen:
                    seen.add(key)
                    lock.add(FAIL, f"commit {commit} {path}: {label} {red}")
    proc.wait()
    if lock.status == MANUAL:
        lock.status = PASS
        count = (git(c.root, "rev-list", "--all", "--count") or "?").strip()
        lock.notes.append(f"Scanned every commit on all branches ({count} commits).")
    else:
        lock.notes.append("Every key listed here must be REVOKED and replaced at the provider first; "
                          "rewriting history alone does not help, clones and caches keep it.")


# ---------------------------------------------------------------- code-pattern locks
def pattern_lock(c: Corpus, lock: Lock, rules, paths=is_code) -> None:
    """rules: list of (status, regex, message)."""
    for status, pat, msg in rules:
        for rel, i, line, _m in c.grep(pat, paths):
            lock.add(WARN if is_test(rel) and status == FAIL else status, f"{rel}:{i} {msg}: `{line[:90]}`")


AUTH_MARK = re.compile(r"(?i)getServerSession|auth\(\)|currentUser|getUser\(|requireAuth|isAuthenticated|"
                       r"verifyToken|jwt\.verify|Depends\(|login_required|@UseGuards|@PreAuthorize|"
                       r"authorize|withAuth|clerk|supabase\.auth|firebase-admin|session\.user|req\.user|"
                       r"request\.user|authenticate")
ROLE_MARK = re.compile(r"(?i)\brole\b|isAdmin|is_admin|is_staff|is_superuser|permission|hasRole|admin_required")
ROUTE_DEF = re.compile(r"(?i)\b(app|router|api|bp|blueprint)\.(get|post|put|patch|delete|route|all)\s*\(|"
                       r"@(app|router|\w+)\.(get|post|put|patch|delete|route)\(|export\s+(async\s+)?function\s+"
                       r"(GET|POST|PUT|PATCH|DELETE)\b")
ID_FROM_REQUEST = re.compile(r"(?i)params\.\w*id|req\.params|\[id\]|\{id\}|<int:\w+>|query\.\w*id|searchParams")
RECORD_LOOKUP = re.compile(r"(?i)findUnique|findOne|findById|findFirst|\.eq\(|\bwhere\b|\bselect\b|objects\.get")
USER_SCOPE = re.compile(r"(?i)user_?id|owner|auth\.uid|session\.user|req\.user|request\.user|tenant")


def route_files(c: Corpus) -> list[str]:
    return sorted(rel for rel, text in c.files.items() if is_app_code(rel) and (
        ROUTE_DEF.search(text) or re.search(r"(^|/)(pages/api|app/api)/", rel) or rel.endswith("urls.py")))


def check_endpoints(c: Corpus, l3: Lock, l9: Lock, l4: Lock) -> None:
    files = route_files(c)
    if not files:
        for lock in (l3, l4, l9):
            lock.notes.append("No server route handlers found. If this is a static site with no backend, "
                              "mark N/A; if the backend lives elsewhere, audit that repo.")
        return
    global_mw = [r for r in c.files if re.search(r"(^|/)middleware\.(ts|js)$", r)]
    if global_mw:
        l9.notes.append("Global middleware: " + ", ".join(global_mw) + " (check its matcher covers every API route).")
    for rel in files:
        text = c.files[rel]
        has_auth = bool(AUTH_MARK.search(text))
        if not has_auth:
            l9.add(WARN, f"{rel}: route handler with no visible auth check")
        if re.search(r"(?i)admin", rel) or re.search(r"(?i)['\"/]admin", text):
            if not (has_auth and ROLE_MARK.search(text)):
                l3.add(WARN, f"{rel}: admin route without a visible server-side role check")
        if ID_FROM_REQUEST.search(text) and RECORD_LOOKUP.search(text) and not USER_SCOPE.search(text):
            l4.add(WARN, f"{rel}: looks up a record by an id from the request without scoping it to the user")
    for lock in (l3, l4, l9):
        lock.notes.append(f"{len(files)} route file(s) inventoried; read each one, the heuristics only point.")


def check_passwords(c: Corpus, lock: Lock) -> None:
    pattern_lock(c, lock, [
        (FAIL, re.compile(r"(?i)(md5|sha1|sha256|sha512|createHash\(['\"]\w+)[^\n]{0,60}passw"), "fast hash on a password"),
        (FAIL, re.compile(r"(?i)passw\w*[^\n]{0,60}(md5\(|sha1\(|sha256\(|hashlib\.|createHash\()"), "fast hash on a password"),
        (WARN, re.compile(r"(?i)bcrypt[^\n]{0,40}(rounds|saltRounds|cost)\s*[:=]?\s*([1-9])\b"), "low bcrypt cost (use >= 10)"),
    ], is_app_code)
    if lock.status != MANUAL:
        return
    if c.any(re.compile(r"(?i)argon2|bcrypt|scrypt|passlib|make_password|Devise|has_secure_password")):
        lock.status = PASS
        lock.notes.append("Argon2id/bcrypt/scrypt in use.")
    elif c.any(re.compile(r"(?i)supabase\.auth|firebase/auth|firebase-admin|@clerk|auth0|next-auth|"
                          r"@auth/|lucia|better-auth|cognito|keycloak")):
        lock.status = PASS
        lock.notes.append("Passwords handled by a hosted auth provider.")
    elif not c.any(re.compile(r"(?i)passw(or)?d\w*['\"]?\s*[:=]"), is_app_code):
        lock.status = NA
        lock.notes.append("No password handling found.")
    else:
        lock.add(WARN, "password fields found but no Argon2id/bcrypt library: check how they are stored")


def check_rate_limit(c: Corpus, lock: Lock) -> None:
    limiter = c.any(re.compile(r"(?i)express-rate-limit|rate-limiter-flexible|@upstash/ratelimit|slowapi|"
                               r"flask[-_]limiter|django[-_]ratelimit|django-axes|rack-attack|ThrottleRequests|"
                               r"throttle|rateLimit|ratelimit"))
    login = c.any(re.compile(r"(?i)['\"/](login|signin|sign-in|auth/token)['\"/]|signInWithPassword|"
                             r"def login|function login|authenticate\("), is_app_code)
    delegated = c.any(re.compile(r"(?i)supabase\.auth|firebase/auth|@clerk|auth0|cognito"))
    if limiter:
        lock.status = MANUAL if login else PASS
        lock.notes.append("A rate limiter is present; confirm it wraps the login route and that repeated "
                          "failures lock the account or add delay.")
    elif login and not delegated:
        lock.add(FAIL, "login flow found but no rate limiter or lockout library")
    elif delegated:
        lock.notes.append("Hosted auth provider: confirm its brute-force protection / CAPTCHA is on.")
    else:
        lock.status = NA
        lock.notes.append("No login flow found.")


def check_cors(c: Corpus, lock: Lock) -> None:
    wild = re.compile(r"(?i)Access-Control-Allow-Origin['\"]?\s*[:,]\s*['\"]\*|origin\s*:\s*['\"]\*['\"]|"
                      r"origin\s*:\s*true\b|\bcors\(\s*\)|allow_origins\s*=\s*\[\s*['\"]\*|"
                      r"CORS_ALLOW_ALL_ORIGINS\s*=\s*True|CORS_ORIGIN_ALLOW_ALL\s*=\s*True|AllowAnyOrigin\(")
    creds = re.compile(r"(?i)credentials\s*:\s*true|allow_credentials\s*=\s*True|Allow-Credentials|"
                       r"CORS_ALLOW_CREDENTIALS\s*=\s*True|AllowCredentials\(")
    for rel, i, line, _m in c.grep(wild, is_code):
        both = bool(creds.search(c.files[rel]))
        what = "wildcard origin WITH credentials" if both else "wildcard/reflected origin"
        lock.add(FAIL if both and not is_test(rel) else WARN, f"{rel}:{i} {what}: `{line[:90]}`")
    if lock.status == MANUAL:
        lock.notes.append("No wildcard CORS found in code; check host config and test live with --url.")


def check_headers_config(c: Corpus, lock: Lock) -> None:
    wanted = {
        "CSP": re.compile(r"(?i)Content-Security-Policy|contentSecurityPolicy|helmet\("),
        "HSTS": re.compile(r"(?i)Strict-Transport-Security|hsts|helmet\(|SECURE_HSTS_SECONDS"),
        "X-Content-Type-Options": re.compile(r"(?i)X-Content-Type-Options|noSniff|helmet\(|SECURE_CONTENT_TYPE_NOSNIFF"),
        "frame-ancestors": re.compile(r"(?i)frame-ancestors|X-Frame-Options|frameguard|helmet\(|X_FRAME_OPTIONS"),
    }
    missing = [name for name, pat in wanted.items() if not c.any(pat)]
    if missing:
        lock.add(WARN, "not set anywhere in code/config: " + ", ".join(missing)
                 + " (set in vercel.json / netlify _headers / next.config / helmet / server config)")
    else:
        lock.notes.append("All four headers are configured; confirm on the live site with --url.")


def check_debug(c: Corpus, lock: Lock) -> None:
    pattern_lock(c, lock, [
        (FAIL, re.compile(r"^\s*DEBUG\s*=\s*True\b"), "DEBUG=True"),
        (FAIL, re.compile(r"(?i)app\.run\([^)]*debug\s*=\s*True|app\.debug\s*=\s*True|FLASK_DEBUG\s*=\s*1|"
                          r"APP_DEBUG\s*=\s*true"), "debug mode on"),
        (FAIL, re.compile(r"(?i)productionBrowserSourceMaps\s*:\s*true"), "source maps shipped to browsers"),
        (FAIL, re.compile(r"(?i)res\.(send|json|status\(\d+\)\.(send|json))\([^)]*\.stack\b"), "stack trace sent to client"),
        (WARN, re.compile(r"(?i)traceback\.format_exc\(\)|err(or)?\.stack\b"), "stack trace handled; make sure it is not returned"),
        (WARN, re.compile(r"(?i)['\"]/(test|debug|_debug|seed|reset-db|phpinfo|playground)\b"), "test/debug route"),
        (WARN, re.compile(r"(?i)\bsourcemap\s*:\s*true"), "build source maps on"),
    ], is_app_code)
    if lock.status == MANUAL:
        lock.status = PASS
        lock.notes.append("No debug flags, stack-trace responses or test routes found.")


def check_xss(c: Corpus, lock: Lock) -> None:
    sanitized = re.compile(r"(?i)DOMPurify|sanitize-html|sanitizeHtml|bleach|xss\(")
    pat = re.compile(r"dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write\(|"
                     r"\bv-html\b|\{@html|\|\s*safe\b|mark_safe\(|\.html_safe\b|bypassSecurityTrust|\{\{\{")
    for rel, i, line, _m in c.grep(pat, is_app_code):
        note = " (file uses a sanitizer)" if sanitized.search(c.files[rel]) else ""
        lock.add(WARN, f"{rel}:{i} raw HTML sink{note}: `{line[:90]}`")
    if lock.status == MANUAL:
        lock.status = PASS
        lock.notes.append("No raw-HTML sinks found; framework auto-escaping applies.")


def check_sql(c: Corpus, lock: Lock) -> None:
    pattern_lock(c, lock, [
        (FAIL, re.compile(r"(?i)\b(execute|executemany|raw|text)\(\s*f['\"]"), "SQL built with an f-string"),
        (FAIL, re.compile(r"\$(queryRawUnsafe|executeRawUnsafe)\b"), "Prisma unsafe raw query"),
        (FAIL, re.compile(r"(?i)\b(query|execute|raw|exec)\w*\(\s*`[^`]*\b(select|insert|update|delete)\b[^`]*\$\{"),
         "SQL built with a template literal"),
        (WARN, re.compile(r"(?i)['\"]\s*(select\s.+\sfrom|insert into|update\s+\w+\s+set|delete from)\b[^'\"]*['\"]\s*(\+|%|\.format\()"),
         "SQL built with string concatenation/formatting"),
    ], is_app_code)
    validators = c.any(re.compile(r"(?i)\bzod\b|joi\b|yup\b|pydantic|express-validator|"
                                  r"class-validator|marshmallow|valibot|forms\.Form|serializers\."))
    lock.notes.append("Validation library found; check every handler uses it." if validators else
                      "No schema validation library found: check every handler validates type, length and format.")


def check_dead_code(c: Corpus, lock: Lock) -> None:
    for rel in c.files:
        if re.search(r"\.(bak|old|orig|tmp|swp)$|(^|/)(old|legacy|deprecated|unused|backup)[-_/]|copy\s*\d*\.\w+$", rel, re.I):
            lock.add(WARN, f"{rel}: backup/legacy file")
        if is_test(rel) and re.search(r"(^|/)(public|static|www|htdocs)/", rel):
            lock.add(WARN, f"{rel}: test file inside a public directory")
    for rel, i, line, _m in c.grep(re.compile(r"(?i)['\"]/(api/)?(v0|old|legacy|test|tmp|temp|deprecated)\b"), is_app_code):
        lock.add(WARN, f"{rel}:{i} old/test endpoint: `{line[:90]}`")
    lock.notes.append("Also run the stack's unused-code tool (npx knip, ts-prune, vulture, deadcode) and "
                      "confirm every route in the inventory is still used.")


def check_uploads(c: Corpus, lock: Lock) -> None:
    up = re.compile(r"(?i)\bmulter\b|formidable|busboy|express-fileupload|UploadFile|request\.files|FileField|"
                    r"\.storage\.from\([^)]*\)\.upload|upload_file|putObject|formData\.get\(['\"]file")
    files = sorted({rel for rel, *_ in c.grep(up, is_app_code)})
    if not files:
        lock.status = NA
        lock.notes.append("No file-upload handling found.")
        return
    for rel in files:
        t = c.files[rel]
        if not re.search(r"(?i)limits|fileSize|maxFileSize|max_size|MAX_CONTENT_LENGTH|maxBytes|size\s*[<>]", t):
            lock.add(WARN, f"{rel}: upload without a visible size limit")
        if not re.search(r"(?i)fileFilter|mimetype|content_type|allowed_ext|magic|file-type|accept", t):
            lock.add(WARN, f"{rel}: upload without a visible server-side type check")
        if not re.search(r"(?i)uuid|randomUUID|randomBytes|secrets\.token|nanoid|cuid|hash", t):
            lock.add(WARN, f"{rel}: upload may keep the user's file name")
        if re.search(r"(?i)(dest|destination|upload_to|UPLOAD_FOLDER)[^\n]{0,40}(public|static|www)/", t):
            lock.add(FAIL, f"{rel}: uploads stored inside the web root")


def check_rls(c: Corpus, lock: Lock) -> None:
    created, rls = {}, set()
    for rel, text in c.files.items():
        if not rel.endswith(".sql"):
            continue
        for m in re.finditer(r"(?i)create\s+table\s+(if\s+not\s+exists\s+)?(\"?public\"?\.)?\"?(\w+)\"?", text):
            created.setdefault(m.group(3).lower(), rel)
        for m in re.finditer(r"(?i)alter\s+table\s+(only\s+)?(\"?public\"?\.)?\"?(\w+)\"?\s+enable\s+row\s+level\s+security", text):
            rls.add(m.group(3).lower())
        if re.search(r"(?i)using\s*\(\s*true\s*\)", text):
            lock.add(WARN, f"{rel}: RLS policy `using (true)` lets everyone through")
    for table, rel in sorted(created.items()):
        if table not in rls:
            lock.add(FAIL, f"{rel}: table `{table}` created without `enable row level security`")


def check_database(c: Corpus, lock: Lock) -> None:
    check_rls(c, lock)
    pattern_lock(c, lock, [
        (FAIL, re.compile(r"allow\s+(read|write|read,\s*write)\s*(:\s*)?if\s+true"), "Firebase rule open to everyone"),
        (FAIL, re.compile(r"['\"]\.(read|write)['\"]\s*:\s*true"), "Realtime Database rule open to everyone"),
        (WARN, re.compile(r"['\"]?(0\.0\.0\.0:)?(5432|3306|27017|6379|1433):(5432|3306|27017|6379|1433)['\"]?"),
         "database port published (bind to 127.0.0.1 or keep it on a private network)"),
        (WARN, re.compile(r"(?i)://(postgres|root|sa|admin):"), "connects as a superuser (use a least-privilege user)"),
        (WARN, re.compile(r"(?i)SERVICE_ROLE"), "service_role key referenced (must only be used server-side)"),
    ], lambda r: is_app_code(r) and not is_env_example(r))
    lock.notes.append("Confirm in the provider console: DB not publicly reachable (network restrictions / "
                      "private networking), app user is least-privilege, RLS or security rules on for every table.")


# ---------------------------------------------------------------- lock 13
def run_cmd(cmd: list[str], cwd: Path, timeout: int = 300):
    try:
        p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout, p.stderr
    except (OSError, subprocess.TimeoutExpired) as exc:
        return None, "", str(exc)


def npm_audit(d: Path, rel: str, lock: Lock) -> None:
    if (d / "pnpm-lock.yaml").exists() and shutil.which("pnpm"):
        cmd = ["pnpm", "audit", "--json"]
    elif (d / "package-lock.json").exists() or (d / "npm-shrinkwrap.json").exists():
        cmd = ["npm", "audit", "--json"]
    elif (d / "yarn.lock").exists():
        lock.add(MANUAL, f"{rel}: yarn project: run `yarn npm audit` (berry) or `yarn audit` (v1)")
        return
    else:
        lock.add(WARN, f"{rel}: no lockfile; run `npm i --package-lock-only` then `npm audit`")
        return
    _code, out, err = run_cmd(cmd, d)
    try:
        data = json.loads(out)
    except json.JSONDecodeError:
        lock.add(WARN, f"{rel}: `{' '.join(cmd)}` gave no JSON ({(err or out).strip()[:120]})")
        return
    vulns = data.get("vulnerabilities") or {}
    for name, v in sorted(vulns.items()):
        sev = v.get("severity", "?")
        lock.add(FAIL if sev in ("high", "critical") else WARN,
                 f"{rel}: {name} ({sev}) fix available: {'yes' if v.get('fixAvailable') else 'no'}")
    if not vulns:
        lock.notes.append(f"{rel}: {' '.join(cmd[:2])} clean")


def py_audit(d: Path, rel: str, lock: Lock) -> None:
    tool = ["pip-audit"] if shutil.which("pip-audit") else (["uvx", "pip-audit"] if shutil.which("uvx") else None)
    if not tool:
        lock.add(MANUAL, f"{rel}: install pip-audit and run it")
        return
    name = Path(rel).name
    target = ["-r", name] if name.endswith(".txt") else ["."]
    code, out, err = run_cmd(tool + target + ["--format", "json", "--progress-spinner", "off"], d)
    try:
        data = json.loads(out)
    except json.JSONDecodeError:
        lock.add(WARN, f"{rel}: pip-audit failed ({(err or out).strip()[-160:]})")
        return
    deps = data.get("dependencies", []) if isinstance(data, dict) else data
    found = [(x["name"], x.get("version", "?"), v["id"]) for x in deps for v in x.get("vulns", [])]
    for pkg, ver, vid in found:
        lock.add(FAIL, f"{rel}: {pkg} {ver} {vid}")
    if not found and code is not None:
        lock.notes.append(f"{rel}: pip-audit clean")


def check_dependencies(c: Corpus, lock: Lock) -> None:
    names = ("package.json", "requirements.txt", "pyproject.toml", "Gemfile.lock", "go.mod", "Cargo.lock", "composer.lock")
    manifests = sorted(r for r in c.files if Path(r).name in names and r.count("/") <= 4)
    if not manifests:
        lock.status = NA
        lock.notes.append("No dependency manifest found.")
        return
    other = {"Gemfile.lock": "bundle exec bundle-audit check --update", "go.mod": "govulncheck ./...",
             "Cargo.lock": "cargo audit", "composer.lock": "composer audit"}
    for rel in manifests:
        d, name = (c.root / rel).parent, Path(rel).name
        if name == "package.json":
            npm_audit(d, rel, lock)
        elif name == "pyproject.toml" and (d / "requirements.txt").exists():
            continue
        elif name in ("requirements.txt", "pyproject.toml"):
            py_audit(d, rel, lock)
        else:
            lock.add(MANUAL, f"{rel}: run `{other[name]}`")
    if lock.status == MANUAL and not lock.findings:
        lock.status = PASS


# ---------------------------------------------------------------- live URL checks
def curl_headers(url: str, extra: list[str] | None = None) -> tuple[dict, str]:
    cmd = ["curl", "-sS", "-L", "--max-time", "20", "-D", "-", "-o", "/dev/null", *(extra or []), url]
    _code, out, err = run_cmd(cmd, Path.cwd(), timeout=30)
    headers = {}
    for line in out.splitlines():
        if line.startswith("HTTP/"):
            headers = {}  # keep only the final response after redirects
        elif ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()
    return headers, err


def check_live(url: str, l10: Lock, l11: Lock, l12: Lock) -> None:
    h, err = curl_headers(url)
    if not h:
        l11.notes.append(f"Could not fetch {url}: {err.strip()[:120]}")
        return
    csp = h.get("content-security-policy", "")
    checks = {"Content-Security-Policy": bool(csp),
              "Strict-Transport-Security": "strict-transport-security" in h,
              "X-Content-Type-Options: nosniff": h.get("x-content-type-options", "").lower() == "nosniff",
              "frame-ancestors / X-Frame-Options": "frame-ancestors" in csp or "x-frame-options" in h}
    l11.findings, l11.status = [], MANUAL
    for name, ok in checks.items():
        if not ok:
            l11.add(FAIL, f"{url}: missing {name}")
    if l11.status == MANUAL:
        l11.status = PASS
        l11.notes.append(f"All four headers present on {url}.")
    h2, _ = curl_headers(url, ["-H", "Origin: https://evil.example"])
    acao, acac = h2.get("access-control-allow-origin", ""), h2.get("access-control-allow-credentials", "")
    if acao == "https://evil.example" or (acao == "*" and acac.lower() == "true"):
        l10.add(FAIL, f"{url}: foreign Origin allowed (ACAO: {acao}, credentials: {acac or 'no'})")
    elif acao == "*":
        l10.add(WARN, f"{url}: Access-Control-Allow-Origin: * (fine only for fully public, cookie-less data)")
    probe = url.rstrip("/") + "/__locks_probe_%d" % int(time.time())
    _code, body, _ = run_cmd(["curl", "-sS", "-L", "--max-time", "20", probe], Path.cwd(), timeout=30)
    if re.search(r"Traceback \(most recent call last\)|at \w+ \(/|Whoops!|Werkzeug Debugger|"
                 r"DEBUG = True|Exception in thread", body or ""):
        l12.add(FAIL, f"{probe}: error page shows a stack trace / debug output")


# ---------------------------------------------------------------- report
def top_fixes(locks: dict[int, Lock]) -> list[str]:
    ranked = sorted((n for n in RISK_RANK if locks[n].status in (FAIL, WARN)),
                    key=lambda n: (STATUS_ORDER[locks[n].status], RISK_RANK.index(n)))
    return [f"Lock {n} ({LOCK_NAMES[n]}): {locks[n].findings[0] if locks[n].findings else locks[n].status}"
            for n in ranked[:3]]


def render(root: Path, state: str, locks: dict[int, Lock], url: str | None) -> str:
    rows = ["| # | Lock | Auto status | Evidence |", "|---|------|-------------|----------|"]
    for n in range(1, 18):
        lk = locks[n]
        ev = (lk.findings[0] if lk.findings else (lk.notes[0] if lk.notes else "")).replace("|", "\\|")
        rows.append(f"| {n} | {LOCK_NAMES[n]} | {lk.status} | {ev[:140]} |")
    fails = sum(1 for n in range(1, 18) if locks[n].status == FAIL)
    rows.append(f"| 18 | {LOCK_NAMES[18]} | {'FAIL' if fails else 'MANUAL'} | {fails} automated FAIL(s); "
                "MANUAL/WARN locks still need code review |")
    fixes = top_fixes(locks)
    out = [f"# 18 security locks: {root.name}", "",
           f"- Project: `{root}`", f"- Code state: `{state}`", f"- Live URL: {url or 'not checked'}",
           f"- Scanned: {time.strftime('%Y-%m-%d %H:%M:%S %Z')}", "",
           "Automated draft. MANUAL and WARN locks need code review before a verdict (see SKILL.md).", "",
           *rows, "", "## Top 3 fixes by risk (draft)", ""]
    out += [f"{i}. {f}" for i, f in enumerate(fixes, 1)] if fixes else ["None found automatically."]
    out += ["", "## Details", ""]
    for n in range(1, 18):
        lk = locks[n]
        out.append(f"### {n}. {LOCK_NAMES[n]}: {lk.status}")
        out += [f"- {f}" for f in lk.findings] + [f"- _note:_ {x}" for x in lk.notes] + [""]
    return "\n".join(out)


def slug(root: Path) -> str:
    return re.sub(r"[^\w.-]", "_", root.name) + "-" + hashlib.sha1(str(root).encode()).hexdigest()[:6]


def run_checks(root: Path, excludes: list[str], url: str | None, history: bool) -> dict[int, Lock]:
    c = Corpus(root, excludes)
    locks = {n: Lock(n) for n in range(1, 19)}
    check_secrets(c, locks[1])
    check_env_files(c, locks[2])
    check_endpoints(c, locks[3], locks[9], locks[4])
    check_sql(c, locks[5])
    check_passwords(c, locks[6])
    check_xss(c, locks[7])
    check_rate_limit(c, locks[8])
    check_cors(c, locks[10])
    check_headers_config(c, locks[11])
    check_debug(c, locks[12])
    check_dependencies(c, locks[13])
    check_dead_code(c, locks[14])
    check_uploads(c, locks[15])
    check_database(c, locks[16])
    if history:
        check_history(c, locks[17])
    else:
        locks[17].notes.append("Skipped (--no-history). Required before launch.")
    if url:
        check_live(url, locks[10], locks[11], locks[12])
    return locks


def scan(args) -> int:
    root = project_root(args.project)
    if not root.is_dir():
        print(f"not a directory: {root}", file=sys.stderr)
        return 2
    locks = run_checks(root, list(args.exclude or []), args.url, not args.no_history)
    state = project_state(root)
    REPORTS.mkdir(parents=True, exist_ok=True)
    base = REPORTS / f"{slug(root)}-{state}"
    report = render(root, state, locks, args.url)
    base.with_suffix(".md").write_text(report)
    base.with_suffix(".json").write_text(json.dumps({
        "project": str(root), "state": state, "url": args.url, "history_scanned": not args.no_history,
        "locks": {n: {"status": lk.status, "findings": lk.findings, "notes": lk.notes} for n, lk in locks.items()},
    }, indent=1))
    print(report)
    print(f"\nReport: {base.with_suffix('.md')}")
    return 1 if any(locks[n].status == FAIL for n in range(1, 18)) else 0


def record(args) -> int:
    root = project_root(args.project)
    state = project_state(root)
    data_file = REPORTS / f"{slug(root)}-{state}.json"
    if not data_file.exists():
        print(f"No scan for the current code state ({state}). Run `scan` first; any code change needs a new scan.",
              file=sys.stderr)
        return 2
    data = json.loads(data_file.read_text())
    fails = [n for n, lk in data["locks"].items() if lk["status"] == FAIL and n != "18"]
    if args.verdict == "PASS" and (fails or not data["history_scanned"]):
        why = f"automated FAIL on lock(s) {', '.join(fails)}" if fails else "git history was not scanned"
        print(f"Refusing PASS: {why}. Fix and rescan, or record ACCEPTED only after the user explicitly "
              "accepts the risk (pass --note naming what they accepted).", file=sys.stderr)
        return 2
    if args.verdict == "ACCEPTED" and not args.note:
        print("ACCEPTED needs --note describing what the user accepted.", file=sys.stderr)
        return 2
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    note = (args.note or "").replace("\t", " ").replace("\n", " ")
    with LOG.open("a") as fh:
        fh.write(f"{root}\t{state}\t{args.verdict}\t{int(time.time())}\t{note}\n")
    print(f"Recorded {args.verdict} for {root} at {state}.")
    return 0


def read_log() -> list[list[str]]:
    try:
        return [ln.split("\t") for ln in LOG.read_text().splitlines() if ln.count("\t") >= 3]
    except OSError:
        return []


def latest_record(root: Path) -> tuple[str, str, int] | None:
    for parts in reversed(read_log()):
        if parts[0] == str(root):
            return parts[1], parts[2], int(parts[3])
    return None


def is_cleared(root: Path) -> tuple[bool, str]:
    state, rec = project_state(root), latest_record(root)
    if rec and rec[0] == state and rec[1] in ("PASS", "ACCEPTED"):
        return True, f"{rec[1]} recorded for {root} at {state}"
    last = f" (last record: {rec[1]} at {rec[0]})" if rec else ""
    return False, f"{root} at code state {state} has no PASS/ACCEPTED record{last}"


def status(args) -> int:
    ok, msg = is_cleared(project_root(args.project))
    print(("OK: " if ok else "NOT CLEARED: ") + msg)
    return 0 if ok else 1


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("scan")
    s.add_argument("project")
    s.add_argument("--url", help="live site to check headers, CORS and error pages")
    s.add_argument("--no-history", action="store_true", help="skip the git history scan (draft only)")
    s.add_argument("--exclude", action="append", help="glob of paths to skip (repeatable)")
    r = sub.add_parser("record")
    r.add_argument("project")
    r.add_argument("verdict", choices=["PASS", "ACCEPTED"])
    r.add_argument("--note")
    st = sub.add_parser("status")
    st.add_argument("project")
    args = ap.parse_args(argv)
    return {"scan": scan, "record": record, "status": status}[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())

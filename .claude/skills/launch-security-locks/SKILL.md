---
name: launch-security-locks
description: Mandatory 18-lock security audit before any website, app or API is deployed, migrated to new hosting, made public, or published (vercel/netlify/firebase/cloudflare/fly/railway/supabase deploys, npm publish, git push to a deploy remote, Vercel or Supabase MCP deploys). Checks secrets, .env, admin routes, per-user data scoping, input validation and SQL, password hashing, XSS, login rate limits, endpoint auth, CORS, security headers, debug mode, dependencies, dead code, uploads, database exposure and RLS, and git history, then ends with an 18-row table and the top 3 fixes. Use for every project, whenever the user says deploy, launch, go live, publish, ship, migrate, make public, or asks "is it secure?".
---

# 18 security locks (pre-launch gate)

No project goes public until all 18 locks have been checked. This applies to every
project, every time it is deployed, migrated to new hosting or published, including
redeploys after code changes.

**Enforced:** `.claude/hooks/security-locks-deploy-gate.py` blocks deploy and publish
commands, plus the Vercel and Supabase deploy MCP tools, until `locks_audit.py record`
has stored PASS or ACCEPTED for the exact code being deployed (HEAD plus any uncommitted
diff). If the code changes after the audit, it has to be audited again. Never bypass
the gate with `SECURITY_LOCKS_GATE=off` unless the user explicitly asks you to, and say
so if you do.

## The 18 locks

| # | Lock | Must be true |
|---|------|--------------|
| 1 | API keys and secrets | None in code or in the frontend bundle; read from env or a secret manager on the server |
| 2 | .env files | In .gitignore and never committed |
| 3 | Admin pages and routes | Behind login AND a server-side role check |
| 4 | Own data only | Every query scoped to the logged-in user; changing an id in the URL never shows another user's data |
| 5 | Forms and inputs | Validated on the server (type, length, format); parameterized queries, no SQL built from strings |
| 6 | Passwords | Argon2id or bcrypt; never plain text or a fast hash (MD5/SHA*) |
| 7 | XSS | Output encoded; no innerHTML / dangerouslySetInnerHTML / v-html with user content |
| 8 | Login | Rate limit and lockout against brute force |
| 9 | Every API endpoint | Checks authentication and authorization on the server |
| 10 | CORS | Only your own domains; never a wildcard together with credentials |
| 11 | Security headers | CSP, HSTS, X-Content-Type-Options, frame-ancestors |
| 12 | Production mode | Debug mode, stack traces and test routes off |
| 13 | Dependencies | `npm audit` (or the stack's tool); list every package with known vulnerabilities |
| 14 | Dead code | Unused routes, old endpoints and test files removed |
| 15 | File uploads | Type and size checked on the server, stored outside the web root, random file names |
| 16 | Database | Not reachable from the public internet; least-privilege user; RLS (Supabase) / security rules (Firebase) on |
| 17 | Git history | Search every old commit for keys; any key ever committed is revoked and replaced first (deleting the commit is not enough) |
| 18 | Full audit | End with a table of all 18 locks and the top 3 fixes by risk |

How to check each lock, per stack, and what counts as PASS: `references/locks.md`.

## Workflow

Run all commands from the repo root that holds this skill (`/home/user/Claude_repo`).
`<project>` is the project's directory, for example `.` or a cloned repo path.

1. **Automated pass**
   ```bash
   python3 .claude/skills/launch-security-locks/scripts/locks_audit.py scan <project> --url https://<live-or-preview-url>
   ```
   - Leave out `--url` if nothing is live yet. Locks 10, 11 and 12 then stay MANUAL until a preview URL exists; check them on the preview before going to production.
   - Add `--exclude 'path/glob'` for vendored code that does not ship.
   - The scan writes a draft report to `.claude/security-locks/reports/` (gitignored) and shows secrets only in redacted form.
   - Exit code 1 means at least one automated FAIL.

   **DAST with ZAP (every project that can run):** start the app locally or use the
   preview URL, then follow the `zap-dast` skill:
   ```bash
   bash zap/scan.sh baseline http://localhost:<port>    # always
   bash zap/scan.sh full     http://localhost:<port>    # projects with forms, login or an API
   ```
   Use its alerts as evidence for locks 5, 7, 10, 11 and 12. Fix every High, and every
   Medium or explain it, before recording PASS. A static site with nothing to run may
   skip this with a stated reason.

2. **Code review: the scanner only points, you decide.** For every lock marked WARN
   or MANUAL, read the code the report names and follow `references/locks.md`. In
   particular:
   - Locks 3, 4 and 9: open every route file in the inventory. Confirm each handler checks the session server-side, checks the role on admin routes, and filters by the user's id. Try the IDOR test from the reference.
   - Lock 5: every handler that takes input validates it with a schema, and every query is parameterized.
   - Lock 16: check the hosting and database console settings (public network access, DB user, RLS on every table). Ask the user for anything you cannot see.
   - Lock 14: run the stack's unused-code tool.
   - Mark a lock N/A only with a reason, for example "static site, no backend".

3. **Fix** every FAIL, and every WARN that turns out to be real. Use the
   `security-and-hardening` skill for the fixes. For lock 17, a leaked key is fixed
   only when it has been **revoked at the provider and replaced**. Tell the user
   which keys to rotate. Rewriting history is optional and comes after rotation.
   Rescan after fixing.

4. **Report to the user (lock 18).** Always end with:
   - a table of all 18 locks: `# | Lock | Status (PASS/FAIL/N/A, plus reason) | Evidence (file:line or check run)`
   - **the top 3 fixes by risk**, each with the concrete change.
   - a final line: **CLEARED for launch** or **NOT CLEARED**.

   Never say "secure" or "all locks pass" for a lock you did not actually verify.
   Say what was not verifiable, for example a console setting you could not see.

5. **Record the verdict** (this unlocks the deploy gate for this exact code state):
   ```bash
   python3 .claude/skills/launch-security-locks/scripts/locks_audit.py record <project> PASS
   ```
   - PASS is refused while an automated FAIL remains or if git history was skipped.
   - Record PASS only when all 18 locks are PASS or justified N/A after your review.
   - If the user explicitly accepts a remaining risk, record ACCEPTED with their words: `record <project> ACCEPTED --note "user accepted: no rate limit until v2"`.
   - `status <project>` shows whether the current code is cleared.

## Rules

- Run this before **every** production deploy, hosting migration, domain go-live or package publish, not only the first one.
- Do not deploy by another route (dashboard instructions, a different CLI, CI changes) to get around the gate. If the user deploys by themselves, still give them the 18-lock table first.
- Never print a full secret. Refer to it by file:line and its first 4 characters.
- Do not commit the reports; they can map out weaknesses. They live in the gitignored `.claude/security-locks/`.
- Using this in a repo outside Claude_repo: copy this skill folder and `.claude/hooks/security-locks-deploy-gate.py`, add the two PreToolUse entries from this repo's `.claude/settings.json`, and add `.claude/security-locks/` to its `.gitignore`.

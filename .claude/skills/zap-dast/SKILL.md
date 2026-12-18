---
name: zap-dast
description: Dynamic security scan (DAST) of a running website, web app or API with ZAP (zaproxy), built from source in this workspace. Use for every project once it runs somewhere (localhost, preview or production) - before deploys as part of the launch-security-locks audit, after security fixes, and whenever the user asks to pentest, scan for vulnerabilities, check OWASP Top 10, test an API, or "is my site secure?". Finds XSS, SQL injection, missing headers, cookie flags, CORS, information leaks and more by actually sending requests.
---

# ZAP DAST scans

ZAP 2.17.1 is built from `zaproxy/zaproxy` source into `~/zap` by `zap/install.sh`
(`zap/scan.sh` runs the install itself on first use in a fresh container, ~5 min).
Scan add-ons come from GitHub releases via `zap/addons.py`, SHA-256 checked.
Provenance and the SkillSpector review: `zap/SOURCE.md`.

## Rules

- **Only scan targets the user owns or has written permission to test.** `baseline` is
  passive (normal crawling); `full` and `api` send attack payloads and can create data,
  send emails or trip alerts. `scan.sh` refuses active scans of non-local hosts unless
  you pass `--authorized`: pass it only when the user confirmed they own the target.
- Prefer scanning a local or preview instance over production.
- Reports go to `.claude/security-locks/zap/` (gitignored). Never commit them: they
  contain request/response data.

## Commands (from the repo root)

```bash
bash zap/scan.sh baseline http://localhost:3000            # passive, safe anywhere you may browse
bash zap/scan.sh full     http://localhost:3000            # + active scan (local: no flag needed)
bash zap/scan.sh full     https://preview.example.com --authorized --minutes 20
bash zap/scan.sh api      http://localhost:8000 --api http://localhost:8000/openapi.json
```

Options: `--minutes N` active-scan budget (default 10), `--fail-on high|medium|low|none`
(default high), `--out DIR`. Exit 0 = nothing at the fail level, 1 = findings, 2 = error.

To scan a project that is not running yet, start it locally first (its dev or
production-mode server), then scan `http://localhost:<port>`.

## Workflow

1. Start the app (prefer production mode so debug pages behave as in production).
2. Run `baseline`; for a project with forms, login or an API, also run `full` or `api`
   on a local/preview instance.
3. Read the summary table and the HTML report. For each High/Medium alert, open the
   instance URLs and evidence in `zap-report.json`, find the code responsible and fix it
   (use the `security-and-hardening` skill). Mark confirmed false positives with a reason.
4. Rescan until no High remains and every Medium is fixed or explained.
5. Feed results into the `launch-security-locks` table: ZAP evidence covers locks 5
   (injection), 7 (XSS), 10 (CORS), 11 (security headers) and 12 (debug / stack traces),
   and supports 3, 8, 9 and 15 when the scan reached those routes.

## Limits

- Unauthenticated by default: pages behind login are not tested. For authenticated
  scans, add an `authentication` section and `users` to the generated `plan.yaml`
  (ZAP Automation Framework docs) and run `~/zap/zap.sh -cmd -autorun <plan.yaml>`.
- A passing scan is not proof of security; it complements the code review in the locks.
- Public targets go through the environment's HTTPS proxy; hosts the network policy
  blocks cannot be scanned from this container.

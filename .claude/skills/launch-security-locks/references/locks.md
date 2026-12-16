# How to check each lock

Each lock has three parts: what PASS means, how to verify it, and the usual fix.
"Auto" marks what `locks_audit.py scan` already checks; everything else needs reading
code or settings.

## 1. API keys and secrets
- **PASS:** no key, token, password or private key in source, config or the built client bundle. Server code reads secrets from env or a secret manager, and no secret sits in a browser-exposed variable (`NEXT_PUBLIC_*`, `VITE_*`, `REACT_APP_*`, `EXPO_PUBLIC_*`, `PUBLIC_*`).
- **Auto:** provider key patterns, DB URLs with passwords, Supabase `service_role` JWTs, public-prefixed secret env names, and built output in `dist/ build/ out/ .next/static/ public/`.
- **Manual:**
  - Build the app (`npm run build`) so the bundle exists, then rescan.
  - Grep the client code for `fetch(` calls to third-party APIs that send a key from the browser. Those calls belong behind a server route.
  - Public-by-design keys are fine only if restricted: a Supabase anon key needs RLS (lock 16), a Firebase web key needs rules plus App Check, and a Google Maps key needs an HTTP referrer restriction.
- **Fix:** move the secret to server env (Vercel/Netlify env vars, Supabase/Firebase secrets) and call the API from a server route. Rotate the key if it ever shipped (lock 17).

## 2. .env files
- **PASS:** `.env` and `.env.*` are ignored (keep `!.env.example` with placeholder values only), no `.env` file is tracked, and none was ever committed.
- **Auto:** tracked files, `git check-ignore`, and every `.env*` file ever added in history.
- **Fix:** add `.env` and `.env.*` to `.gitignore`, then `git rm --cached .env`. Rotate everything the file held.

## 3. Admin pages and routes
- **PASS:** every admin page and admin API checks the session AND the role on the server (middleware, route handler or RLS). Hiding the link in the UI does not count.
- **Verify:**
  - List admin routes: grep routes and pages for `admin|dashboard|internal|manage`.
  - Next.js: `middleware.ts` matcher covers `/admin/:path*`, and each admin page or server action re-checks `session.user.role`.
  - Request the admin API with no cookie or with a normal user's cookie. It must return 401 or 403.
- **Fix:** add a server-side `requireRole('admin')` guard in middleware and in every admin handler or server action.

## 4. Own data only (IDOR)
- **PASS:** every read, update and delete by id also filters by the owner, for example `where: { id, userId: session.user.id }`, `.eq('user_id', user.id)`, or RLS `using (auth.uid() = user_id)`.
- **Verify:** for each route that takes an id from the URL, body or query, read the query. Live test: log in as user A, open `/api/items/<B's id>` or change the id in the page URL. It must return 404 or 403.
- **Fix:** scope queries to the session user, or enforce it in the database with RLS.

## 5. Forms and inputs, SQL
- **PASS:** every handler validates its input on the server (zod, valibot, joi, pydantic, express-validator, Django forms or serializers) for type, length and format. Every query uses parameters or the ORM, with no string-built SQL. Client-side validation does not count.
- **Auto:** f-string, template-literal and concatenated SQL, plus `$queryRawUnsafe`.
- **Fix:** `schema.parse(await req.json())` at the top of the handler; switch to `$1` placeholders, Prisma `$queryRaw` tagged templates, or SQLAlchemy `text()` with bound params.

## 6. Passwords
- **PASS:** Argon2id (preferred) or bcrypt with cost >= 10 (scrypt is acceptable), or a hosted auth provider (Supabase Auth, Firebase Auth, Clerk, Auth0, Cognito). Never plain text, MD5, SHA-1 or a bare SHA-256.
- **Auto:** fast-hash patterns near "password" and whether a hashing library is present.
- **Verify:** read the signup and password-change code and check what gets written to the DB. Passwords must not appear in logs.

## 7. XSS
- **PASS:** user content renders through framework escaping. No `innerHTML`, `dangerouslySetInnerHTML`, `v-html`, `{@html}`, `|safe`, `mark_safe` or `html_safe` with user content, unless it is sanitized with DOMPurify, sanitize-html or bleach. The CSP (lock 11) is the second layer.
- **Auto:** lists every raw-HTML sink. For each one, trace where the value comes from.
- **Also check:** `href={userUrl}`, which must block `javascript:` URLs, and markdown renderers, which must have HTML disabled or sanitized.

## 8. Login rate limit and lockout
- **PASS:**
  - Login, password reset and OTP endpoints are rate-limited per IP and per account, for example 5 attempts per 15 minutes, with lockout or growing delay after repeated failures. A CAPTCHA after N failures is fine.
  - With hosted auth, the provider's rate limits or attack protection are on: Supabase Auth rate limits plus CAPTCHA, Firebase App Check, Clerk attack protection.
- **Verify:** find the limiter middleware and confirm it wraps the login route. On serverless hosts an in-memory limiter does nothing, so use Upstash, Redis, the database or the edge.

## 9. Every API endpoint checks auth on the server
- **PASS:** every non-public endpoint (API routes, server actions, edge functions, GraphQL resolvers, RPCs) checks the session or token itself or through middleware whose matcher really covers it. Public endpoints are listed on purpose.
- **Auto:** inventories route files and flags those with no visible auth call.
- **Verify:** call each endpoint with curl and no credentials. Next.js server actions are public POST endpoints, so each one needs its own check.

## 10. CORS
- **PASS:** allowed origins are an explicit list of your own domains. Never `*` together with `credentials: true`, never a reflected Origin, and no `origin: true`.
- **Auto:** code patterns, plus a live probe with `Origin: https://evil.example` when `--url` is given.
- **Fix:** `cors({ origin: ['https://app.example.com'], credentials: true })`; on Vercel or Netlify, set the header in config for your own domains only.

## 11. Security headers
- **PASS:** the live site sends:
  - `Content-Security-Policy` (no `unsafe-inline` for scripts if possible)
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
  - `X-Content-Type-Options: nosniff`
  - `frame-ancestors 'none'` or `'self'` in the CSP (or `X-Frame-Options: DENY`)
- **Auto:** config presence; with `--url`, the real response headers.
- **Where to set:** `vercel.json` `headers`, `next.config.js` `headers()`, Netlify `_headers`, Cloudflare `_headers`, `helmet()` for Express, Django `SECURE_*` settings, nginx `add_header`.

## 12. Debug, stack traces, test routes
- **PASS:**
  - Production runs with `NODE_ENV=production`, `DEBUG=False` (Django) and no Flask/Werkzeug debugger.
  - Error responses are generic, with no stack trace or SQL error.
  - No `/test`, `/debug`, `/seed` or `/playground` routes, and no browser source maps (`productionBrowserSourceMaps` off).
- **Auto:** code patterns, plus a live 404 probe with `--url`.

## 13. Dependencies
- **PASS:** the audit tool has run, every vulnerable package is listed for the user, and high and critical issues are fixed (upgrade) or explicitly accepted.
- **Auto:** `npm audit` / `pnpm audit` (needs a lockfile) and `pip-audit`.
- **Other stacks:** `yarn npm audit`, `bundle-audit`, `govulncheck ./...`, `cargo audit`, `composer audit`, `dotnet list package --vulnerable`.

## 14. Dead code
- **PASS:** no unused routes, old API versions, `.bak`/`.old` files, test pages or test fixtures in deployable or public directories.
- **Tools:** `npx knip`, `npx ts-prune`, `vulture .`, `deadcode ./...`. Compare the route inventory against what the frontend actually calls, and delete what nothing uses.

## 15. File uploads
- **PASS:**
  - The server checks size (a limit in multer/busboy/framework) and type (an allow-list plus magic-byte sniffing, not just the extension or the client's Content-Type).
  - Files are stored outside the web root (object storage such as S3, R2 or Supabase Storage with private buckets and signed URLs).
  - Stored names are random (UUID), and served files carry `Content-Disposition` and the right content type.
- **N/A** if the app has no uploads (auto-detected).

## 16. Database
- **PASS:**
  - The DB is not open to the internet: private network, IP allow-list, or provider network restrictions (Supabase "Network Restrictions", Neon IP allow, RDS not publicly accessible). No `5432:5432` published on a public server.
  - The app connects as a least-privilege role, not `postgres`, `root` or `sa`.
  - Supabase: RLS is on for every table in exposed schemas, with real policies (not `using (true)` for writes), and `service_role` is used only on the server.
  - Firebase: Firestore, Storage and RTDB rules are not `if true` and are scoped to `request.auth.uid`.
- **Auto:** migrations without `enable row level security`, open Firebase rules, published ports, superuser URLs, `SERVICE_ROLE` references.
- **Manual:** Supabase MCP `get_advisors` (security) or Dashboard > Advisors, `list_tables` to confirm RLS. Check the provider console network settings, or ask the user for screenshots or confirmation.

## 17. Git history
- **PASS:** a full scan of every commit on all branches finds no secret. If one is found, it has been **revoked at the provider and replaced**, and the user has confirmed the rotation. Deleting the commit or rewriting history is NOT enough: forks, clones, caches and GitHub's own copies keep it.
- **Auto:** scans `git log -p --all`. For a second opinion, run `gitleaks detect --log-opts="--all"` or `trufflehog git file://.` when they are installed.
- **After rotating:** optionally purge with `git filter-repo` and force-push, but only with the user's consent, and only after rotation.

## 18. Full audit report
Always end with:

```
| # | Lock | Status | Evidence |
|---|------|--------|----------|
| 1 | API keys and secrets | PASS | scan clean incl. .next/static bundle |
| ... 17 rows ... |
| 18 | Full audit | DONE | this table |

Top 3 fixes by risk
1. <highest risk>: <exact change, file:line>
2. ...
3. ...

Verdict: CLEARED for launch | NOT CLEARED (n locks open)
```

Rank the fixes by impact first: leaked or live secrets (1, 17), then data exposure
(16, 4, 9, 3), then injection (5, 7), then the rest.

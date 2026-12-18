# ZAP (zaproxy) — provenance

- Upstream: https://github.com/zaproxy/zaproxy (Apache-2.0), tag `v2.17.1` (pinned in `VERSION`).
- Not vendored: `install.sh` shallow-clones the tag to `~/zaproxy-src`, builds
  `:zap:distCrossplatform` with the repo's Gradle wrapper, and unpacks it to `~/zap`.
- Add-ons (scan rules, spider, automation, reports, openapi, ...): `addons.py` reads
  `ZapVersions-2.17.xml` from `raw.githubusercontent.com/zaproxy/zap-admin`, resolves
  dependencies and downloads from `github.com/zaproxy/zap-extensions` releases, checking
  each file's SHA-256 against the catalogue. ZAP's own updater (`cfu.zaproxy.org`) is
  blocked by this environment's network policy.

## SkillSpector scan (2026-12-17)

Verdict **DO_NOT_INSTALL** (score 100, 764 findings, none CRITICAL). The HIGH findings were
reviewed and are false positives for a security scanner written in Java:

| Rule | Where | Why it is benign |
|---|---|---|
| TM1 Tool parameter abuse | `docker/Dockerfile-*`, integration test scripts | `rm -Rf webswing/apps/` and similar build cleanup |
| MP3 Memory manipulation (142) | `zap/src/main/dist/lang/*.properties` | UI strings such as "Delete History" |
| SC9 Concealed executable (32) | `gradle/wrapper/gradle-wrapper.jar` | standard Gradle wrapper |
| P2 Hidden instructions (17) | spider parser test HTML | `<!-- Ignored: -->` comments in fixtures |
| PE3 Credential access | unit tests, docs | `/etc/passwd` path-traversal test payloads |
| P6, AR2, OH1, RA1, TM2, AST5, AE3 | Java sources, CI, changelog, license RTF | code identifiers, `sudo apt-get` in CI, NUL bytes in an RTF |

The user explicitly accepted the verdict on 2026-12-18; it is recorded with
`bash skillspector/scan.sh --accept https://github.com/zaproxy/zaproxy.git`.
Rescan before moving to a new tag.

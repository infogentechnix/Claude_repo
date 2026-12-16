# Claude_repo

## Arcads (AI video and image ads)

The Arcads skill pack lives in `arcads/` (vendored from krusemediallc/arcads-claude-code, MIT).

- For any Arcads task, work from inside `arcads/` and follow @arcads/CLAUDE.md.
- Skills are synced to `arcads/.claude/skills/` by the SessionStart hook; resync with `bash arcads/scripts/sync-skill.sh`.
- Credentials go in `arcads/.env` (gitignored). If it is missing, have the user run `bash arcads/scripts/setup.sh`.
- Check connectivity with `bash arcads/scripts/check-arcads-env.sh`.

## Kimi K3

`kimi/kimi_k3.py` calls Kimi on NVIDIA's API (default `moonshotai/kimi-k3.1-pro`; `moonshotai/kimi-k3` was retired with HTTP 410; override with `--model` or `KIMI_MODEL`). In the Claude_repo cloud environment the NVIDIA key is saved as the `integrate.api.nvidia.com` network secret, which the proxy injects, so no variable or `.env` is needed; elsewhere it reads `NVIDIA_API_KEY` from the environment or `kimi/.env`. It retries NVIDIA's 503 overload responses and prints a plain message for 401/403/404/410/429.

## OpenRouter free models

`openrouter/free-models.md` is a reference list of OpenRouter's `:free` models, rate limits and deprecations (from gist rlnorthcutt/e6f392cd1ffb1339cc42dfb024c3cf7f). Several models listed there were slated for deprecation in July 2026; check https://openrouter.ai/models before relying on one.

`openrouter/openrouter_chat.py` calls OpenRouter's chat API (default model `openrouter/free`, override with `--model`); In the Claude_repo cloud environment the OpenRouter key is saved as the `openrouter.ai` network secret, which the proxy injects, so no variable or `.env` is needed; elsewhere it reads `OPENROUTER_API_KEY` from the environment or `openrouter/.env`.

## Lemo-Opuscar (code-rendered films)

The `lemo-opuscar` skill (lemomo-ai/lemo-opuscar, MIT, commit 5c05490) is vendored in `.claude/skills/lemo-opuscar/`. It stands in for `claude plugin install lemo-opuscar@lemolab`, because `/plugin` does not work in this environment.

- On first use, `sh .claude/skills/lemo-opuscar/scripts/setup.sh` clones the style library to `~/lemo-opuscar` (not committed: about 190 MB). `setup.sh deps [voice] [music]` installs the packages it needs.
- It needs ffmpeg 7+ and ffprobe; the container ships 6.1. Install 7.1 from nixpkgs, which puts both ahead of `/usr/bin` on `PATH`: `nix --extra-experimental-features 'nix-command flakes' profile install nixpkgs#ffmpeg_7`. A fresh container needs this again. The static build the upstream README suggests (johnvansickle.com) is blocked by the network policy.
- Each film's project goes in a `<name>/` folder in the directory the skill was started from.
- The narration check (`core/tts/asr_check.py`) downloads Whisper from Hugging Face. The Claude_repo environment allows `huggingface.co` and its CDN `us.aws.cdn.hf.co` but not the Xet storage hosts, so run it with `HF_HUB_DISABLE_XET=1`.

## UI/UX Pro Max (design intelligence)

The core `ui-ux-pro-max` skill (nextlevelbuilder/ui-ux-pro-max-skill, MIT, v2.15.0, commit d13dcbe; license in `.claude/references/UI-UX-PRO-MAX-LICENSE`) is vendored in `.claude/skills/ui-ux-pro-max/`. It stands in for `/plugin install ui-ux-pro-max@ui-ux-pro-max-skill`, because `/plugin` does not work in this environment. It is a searchable local database of UI styles, palettes, font pairings, UX guidelines and stack guides; run `python3 scripts/search.py "<query>"` from the skill folder.

- Only the core skill was installed. The plugin's other six skills (`design`, `brand`, `banner-design`, `slides`, `ui-styling`, `design-system`) were left out: SkillSpector rated the repo DO_NOT_INSTALL because their image generators send API keys to third-party providers (muapi.ai, uberllm.dev, atlascloud.ai) and load `.env` files from `~/.claude/`. The user accepted the repo only so the core folder could be fetched.
- The core folder's own scan also said DO_NOT_INSTALL (no critical findings). A manual review found no network calls, subprocesses, secret or `.env` reads, hidden Unicode or encoded content; the high findings were matches in CSV data and tests. `scripts/tests/` was left out: it was the only code that ran subprocesses, and it needs scripts from the upstream repo root.
- Rescan before updating it, and do not vendor the other six skills without a fresh review.

## unslop-anything (UI/UX review for all web projects)

The `unslop-anything` skill (erkamyaman/unslop-anything, MIT, v3.4.1, commit d215579; license in `.claude/references/UNSLOP-ANYTHING-LICENSE`) is vendored in `.claude/skills/unslop-anything/`. It stands in for the upstream plugin/`npx unslop-anything` install. It finds and fixes generic, AI-made-looking UI and UX friction, with a static detector: `node .claude/skills/unslop-anything/scripts/detect.js <src dirs> --platform web --json`.

- Use it on every web development task (React, Next.js, Vue, Nuxt, Svelte, Astro, Angular, plain HTML/CSS, Tailwind): run `review` or `scan` on the screens you built or changed before calling the work done, and `treat` when asked to fix or polish. Pair it with `ui-ux-pro-max` for design choices.
- Only `skills/unslop-anything/` was vendored. The upstream `research/` pipeline (calls the Anthropic API), tests, CLI installer, docs and sponsor images were left out.
- SkillSpector rated the repo DO_NOT_INSTALL (67 findings; the skill folder alone: 9, 3 high). The user accepted it on 2026-12-06. A manual review found the highs were false positives (an ignore-comment syntax, `return rules`, `delete state.pending`). `detect.js` imports only `fs`, `path` and `url` and writes only the SARIF file you name; `dom-probe.js` only reads the page. There are no network calls, subprocesses, env or secret reads, or hidden Unicode. The upstream tests passed (746 pass, 0 fail). The full review and raw scan are in `skillspector/reports/unslop-anything-2026-12-06.{md,json}`, with SARIF output (findings marked as reviewed) in `unslop-anything-2026-12-16.sarif`.
- Rescan before updating it.

## free-for-dev (free-tier services)

`free-for-dev/` vendors the free-for.dev list (ripienaar/free-for-dev): about 1,400 SaaS, PaaS and IaaS services with free tiers, in 57 sections. Provenance, scan verdict and what was left out are in `free-for-dev/SOURCE.md`.

- Whenever a task needs a third-party service, API or infrastructure (hosting, database, email, auth, CI, monitoring, storage, AI APIs, ...) and cost matters, follow the `free-for-dev` skill: search with `python3 free-for-dev/search.py <keywords>` (or `--section`, `--sections`) and offer free-tier options before paid ones.
- Free tiers change; check the provider's pricing page before relying on a limit.
- Refresh with `bash free-for-dev/update.sh`. Upstream accepts no AI-made contributions, so do not open PRs to it.

## Agent Skills (engineering workflows)

`.claude/skills/` also holds the 25 engineering skills from addyosmani/agent-skills (MIT, v0.6.13; license in `.claude/references/AGENT-SKILLS-LICENSE`): spec, planning, TDD, code review, security, performance, shipping, etc. Start with `using-agent-skills` to pick one. Shared checklists live in `.claude/references/`, and the `code-reviewer`, `security-auditor`, `test-engineer` and `web-performance-auditor` subagents in `.claude/agents/`. The upstream slash commands and hooks were not vendored (`/review` clashes with the built-in); to get them, install the plugin with `/plugin marketplace add addyosmani/agent-skills` then `/plugin install agent-skills@addy-agent-skills`.

## GSD Core

GSD Core 1.16.0 (open-gsd/gsd-core, MIT) is installed project-locally in `.claude/` (agents, `/gsd-*` commands, `gsd-core/`, hooks wired in `.claude/settings.local.json`).

- Start with `/gsd-onboard` (existing code) or `/gsd-new-project`; `/gsd-health` checks the install.
- Reinstall/upgrade from the repo root: `npx @opengsd/gsd-core@latest --claude --local`. Installed files contain absolute `/home/user/Claude_repo` paths.

## graphify

graphify 0.9.97 (Graphify-Labs/graphify, Apache-2.0) is installed project-locally: skill in `.claude/skills/graphify/`, PreToolUse hooks in `.claude/settings.json`. The CLI is not vendored; a SessionStart hook installs it with `uv tool install graphifyy` when missing. Run `graphify update .` to rebuild `graphify-out/` (gitignored).

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.

## ECC (Everything Claude Code)

ECC 2.2.3 (affaan-m/ECC, MIT) is installed project-locally with its own installer, trimmed to this repo's stack with the `agent-sort` skill. `/plugin` is unavailable here, so this replaces `/plugin install ecc@ecc`. Install state is in `.claude/ecc/install-state.json`.

- **DAILY (installed, loaded every session):**
  - ECC modules `rules-core`, `hooks-runtime`, `platform-configs` and `shared-script-utils`: rules in `.claude/rules/ecc/`, hook scripts in `.claude/scripts/`, and hooks merged into `.claude/settings.json`.
  - 15 skills: agent-sort, configure-ecc, ecc-guide, skill-stocktake, context-budget, gateguard, security-scan, python-patterns, python-testing, api-connector-builder, cost-aware-llm-pipeline, content-engine, marketing-campaign, brand-voice, video-editing.
  - Install command, run from an ECC checkout at the repo root: `install.sh --target claude-project --modules rules-core,hooks-runtime,platform-configs,shared-script-utils --skills agent-sort,configure-ecc,ecc-guide,skill-stocktake,context-budget,gateguard,security-scan,python-patterns,python-testing,api-connector-builder,cost-aware-llm-pipeline,content-engine,marketing-campaign,brand-voice,video-editing --enable-hooks`.
- **DAILY agents:** `python-reviewer` and `marketing-agent` are plain copies in `.claude/agents/`. ECC can only install agents as one 70-agent module, so these two are not ECC-managed.
- **LIBRARY (kept, not loaded):** the other 299 ECC skills, 68 agents and 98 commands are in `.claude/skill-library/`. The `skill-library` router skill lists them by area and explains how to use one or promote it to DAILY.
  - Several library entries overlap with skills that are already installed, for example `tdd-workflow`, `git-workflow`, `security-review`, `deep-research`, `api-design` and the `/code-review` and `/plan` commands. The agent-skills pack, the built-in skills or GSD cover those.
  - `strategic-compact` was left in the library on purpose: ECC files it under the whole `workflow-quality` module, so installing it pulls in 51 other skills.
- **Rules:** `rules-core` installs every language rule pack. They are path-scoped, so only `common/` and the packs matching edited files, such as `python/`, load.
- **Hook commands** contain absolute `/home/user/Claude_repo` paths.
- **Managing the install** (from an ECC checkout): `node scripts/ecc.js doctor --target claude-project` checks it; `repair` and `uninstall` manage it. Re-running the installer does not remove skills dropped from the selection. To change the selection, run `uninstall`, delete `.claude/ecc/install-state.json`, then reinstall.
- **Local hardening:**
  - `env.ECC_SKIP_LLM_SUMMARY=1` in `.claude/settings.json` stops the Stop hook from spawning `claude -p` to summarise the transcript.
  - Remove the `includeCoAuthoredBy: false` setting that the installer adds on every install, so commit attribution is unchanged.
  - The library copies of `kotlin-test`, `rust-test` and `update-docs` contain no literal example credentials.
- **GateGuard:** the hook denies the first Edit/Write of each file in a session and asks for facts first; the retry goes through. To skip it, set `ECC_GATEGUARD=off` or add a glob to `GATEGUARD_EXEMPT_GLOBS`.

## SkillSpector (scan before every install)

SkillSpector 2.13.7 (NVIDIA/SkillSpector, Apache-2.0; license in `.claude/references/SKILLSPECTOR-LICENSE`) is the security scanner for agent skills and repos. The CLI is not vendored: a SessionStart hook installs it with `uv tool install --python 3.13 git+https://github.com/NVIDIA/SkillSpector.git` when missing.

Rules:
- Before installing, cloning or vendoring ANY repo, skill, plugin or package from a git URL, scan it first: `bash skillspector/scan.sh <repo-url | path | zip>` (static, `--no-llm`). Follow the `skill-inspector` skill (`.claude/skills/skill-inspector/`) to read the findings and give the user an SAFE / CAUTION / DO_NOT_INSTALL verdict before going ahead.
- Do not install a DO_NOT_INSTALL verdict unless the user explicitly accepts it; then record it with `bash skillspector/scan.sh --accept <url>`. Tell the user about CAUTION findings before installing.
- `.claude/hooks/skillspector-install-gate.py` (PreToolUse Bash) enforces this: it denies `git clone`, `git submodule add`, `pip/uv/pipx ... git+URL`, `npm/npx ... github:`, `plugin marketplace add`, and `curl | sh` until the repo appears in `.claude/skillspector/scanned.log` (gitignored, so each fresh session rescans). `SKILLSPECTOR_GATE=off` disables it.
- The audit of everything installed before the gate existed is in `skillspector/AUDIT-2026-11-24.md`.
- Large repos scan slowly; for a skill pack, scanning the skill subdirectory of a local copy is faster. LLM analysis is opt-in only: do not set `SKILLSPECTOR_PROVIDER` unless the user asks.

## 18 security locks (before every deploy, migration or publish)

The `launch-security-locks` skill (`.claude/skills/launch-security-locks/`) is mandatory before ANY project in this workspace is deployed, migrated to new hosting, made public or published, and again before every redeploy of changed code.

- Locks: secrets, .env, admin routes, own-data scoping, input validation/SQL, password hashing, XSS, login rate limit, endpoint auth, CORS, security headers, debug off, dependency audit, dead code, uploads, database exposure/RLS, git history, and the final 18-row table with the top 3 fixes. How to check each one is in `references/locks.md`.
- Flow: `python3 .claude/skills/launch-security-locks/scripts/locks_audit.py scan <project> [--url <site>]`, review every WARN/MANUAL lock in the code, fix, rescan, show the user the 18-lock table and top 3 fixes, then `locks_audit.py record <project> PASS`. Record `ACCEPTED --note "..."` only if the user explicitly accepts a remaining risk.
- `.claude/hooks/security-locks-deploy-gate.py` (PreToolUse) blocks deploy/publish commands (vercel, netlify, firebase, wrangler, fly, railway, supabase db push, npm publish, `npm run deploy`, git push to heroku/production, gcloud, eb, ...) and the Vercel/Supabase deploy MCP tools until a PASS/ACCEPTED record matches the exact code state being deployed. `SECURITY_LOCKS_GATE=off` disables it; only use that if the user explicitly asks.
- A leaked key (lock 17) counts as fixed only once it is revoked and replaced at the provider; rewriting git history is not enough.
- Reports and the audit log live in the gitignored `.claude/security-locks/`; never commit them. Tests: `python3 -m pytest .claude/skills/launch-security-locks/tests -q`.

## Cloudflare Workers Builds (`whatsapp-crm`)

The Cloudflare Worker `whatsapp-crm` (a Next.js app built with `opennextjs-cloudflare`) builds from this repo. Its source is the `whatsapp-crm/` folder on the `claude/laughing-planck-vib2b7` branch. That branch is its production branch: a push there runs `npx wrangler deploy`.

- Preview builds (`npx wrangler preview`) run on any other branch only when a push changes a file under `whatsapp-crm/`. The preview default and every existing preview have the build watch path `whatsapp-crm/*`, set on 2026-12-16. Before that they used `*`, so every branch and PR started a build that failed with "root directory not found".
- The production settings still watch `*`.
- Settings are in the Cloudflare dashboard under Workers & Pages > `whatsapp-crm` > Settings > Build, or in the API at `/accounts/{account_id}/builds/workers/{script_tag}` and its `previews/{preview_id}` paths.

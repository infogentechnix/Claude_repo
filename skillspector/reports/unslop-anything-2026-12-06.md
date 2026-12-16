# SkillSpector review: unslop-anything — 2026-12-06

Security evidence for vendoring `erkamyaman/unslop-anything` (MIT, v3.4.1, commit `d215579`) into
`.claude/skills/unslop-anything/`. Static scan with SkillSpector 2.13.7 (`--no-llm`), plus a manual
source review. The raw scan of the installed folder is in
[`unslop-anything-2026-12-06.json`](unslop-anything-2026-12-06.json).

## Verdict

**Safe to use.** SkillSpector rates it DO_NOT_INSTALL; every finding was read in source and none
points at unsafe behaviour. The user explicitly accepted the rating (`scan.sh --accept`).

| Target | Verdict | Score | Findings (high / medium / low) |
|---|---|---|---|
| Whole upstream repo | DO_NOT_INSTALL | 100 | 67 (13 / 41 / 13) |
| Vendored folder `.claude/skills/unslop-anything/` | DO_NOT_INSTALL | 88 | 9 (3 / 6 / 0) |

The vendored folder is byte-identical to `skills/unslop-anything/` at `d215579` (`diff -r`).

## Findings in the vendored folder

| Sev | Rule | Where | What it actually is |
|---|---|---|---|
| HIGH | P2 Hidden Instructions | `reference/tells.md:121` | Documents the tool's own suppression comment, `<!-- unslop-anything-ignore <rule-id> -->`. |
| HIGH | P6 Prompt Extraction ×2 | `scripts/detect.js:1360, 5929` | `return rules` in the linter's rule-list functions. |
| MEDIUM | EA2 Autonomous Decisions ×4 | `SKILL.md:66,68`, `reference/styles.md:54,55` | The phrase "without asking" inside guardrails ("Never move, remove, or redefine ... without asking"). They restrict the agent. |
| MEDIUM | LP3 No tool scope | `SKILL.md` | No `allowed-tools`; its only shell use is `node <skill-dir>/scripts/detect.js`. |
| MEDIUM | RP1 Unpinned package | `scripts/detect.js:5915` | A printed help hint (`Fixes: npx unslop-anything detect --list-rules`), never executed. |

The findings in the rest of the upstream repo cover files that were not vendored: `research/`
(calls the Anthropic API), tests, the `npx` installer, docs and sponsor SVGs.

## Manual review

- `scripts/detect.js` (6,149 lines) requires only `fs`, `path` and `url`. It reads the source files
  it is pointed at and the nearest `package.json`, and writes only the SARIF file named with `--sarif`
  (temp file then rename). No network, `child_process`, `eval`/`new Function`, `process.env` or home-dir access.
- `scripts/dom-probe.js` (126 lines) runs in a page and only reads the DOM; it changes nothing.
- `SKILL.md`, `reference/*.md` and `agents/openai.yaml` (a 4-line Codex display config) contain no
  instructions to fetch, send, or read secrets. They contain no hidden Unicode (format/private-use/tag characters) and no encoded blobs.
- Upstream test suite: 748 tests, 746 pass, 0 fail.
- The detector flags the upstream slop fixtures and passes the clean fixtures.

Rescan before updating: `bash skillspector/scan.sh https://github.com/erkamyaman/unslop-anything.git`.

## SARIF evidence (2026-12-16)

`unslop-anything-2026-12-16.sarif` is SkillSpector 2.13.9's SARIF 2.1.0 output for the vendored folder:
`skillspector scan .claude/skills/unslop-anything --no-llm --format sarif`. It has the same 9 findings as above.
Paths were made repo-relative, and each finding carries a SARIF `suppressions` entry
(`kind: external`, `status: accepted`) with the reason from the findings table. Nothing else was changed.
Regenerate it whenever the skill is updated.

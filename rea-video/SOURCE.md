# rea-video (vendored)

Source: https://github.com/JuneYaooo/rea-video (site: https://www.reavideo.ai)
Upstream commit: 79840bd201216ffa040a9ac93d4eaf1a0cda0266 (2026-12-10)
Last synced: 2026-12-13
License: Apache-2.0 (`LICENSE`, `NOTICE`)

Reverse-engineers a video shot by shot: whether each shot was filmed, AI-generated, 3D, coded or screen-captured, plus captions and overlays, voice, music and sound effects, edit timing, and a remake plan. Output is a `VIDEO.md` breakdown and an HTML report.

## What is here

- The upstream code, skill, docs text, translations and scripts, unmodified.
- Not vendored: git history and the demo media (`docs/cases/`, `*.gif`, `*.mp4`, `*.png`, `*.jpg`, `*.webp`, about 77 MB).
- The skill is installed separately in `.claude/skills/rea-video/` with local notes at the top of `SKILL.md` and `references/chatcut.md`. This folder's `skills/` copy is the unmodified upstream version.

## Install

```bash
uv tool install --python 3.13 './rea-video[ocr]'
```

Run from the repo root. Do not use `scripts/install_skill.sh`: it links the skill into `~/.claude`, `~/.codex` and `~/.gemini`.

## Security review (2026-12-13)

SkillSpector rated it DO_NOT_INSTALL (score 100, 94 findings); the user accepted it (`skillspector/scan.sh --accept`, recorded against the scanned local copy because the URL scan exceeds SkillSpector's size limit). Manual review:

- The 2 CRITICAL "credentials to network" findings are the user's own API key sent to Google's Gemini API or to a VLM endpoint the user sets. False positives.
- The 8 HIGH "credential file" findings are its `.env` loader, which reads only its own `.env` or a file passed with `--env-file`, never the current folder's. False positives.
- Real concern: `skills/rea-video/references/chatcut.md` tells the agent to install the ChatCut desktop app (the project's sponsor) with `curl ... | sh`. The local skill notes forbid that.
- `sudo` appears only in hint messages. Model downloads come from GitHub releases; the face and audio-separation downloaders check SHA-256.

## Tested here

`rea-video decompose` on a synthetic two-shot clip: found both shots and the sound, wrote the report, 34 s. Blocked by the network policy: the OCR model (modelscope.cn) and the face-detection model download. The VLM step through OpenRouter authenticated but the free vision models were rate-limited (HTTP 429) or retired.

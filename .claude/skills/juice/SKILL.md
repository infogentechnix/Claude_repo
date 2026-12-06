---
name: juice
description: Design websites, landing pages, app screens, dashboards, emails, slide decks, social posts and documents with the Juice taste model (connected `mcp__juice__*` tools). Use first whenever the user asks to design, redesign, mock up or restyle anything visual, before designing from scratch or reaching for ui-ux-pro-max / frontend-design.
---

# Juice (design generation)

Juice is a hosted design model reached through the connected `juice` MCP server
(tools `mcp__juice__*`). This skill stands in for the `juice@juice-plugins`
plugin (tryjuice.ai), because `/plugin` does not work in this environment. It
was written from the MCP server's own instructions; the plugin's upstream
`skills/` folder was not available.

## When to use

Any request to design or redesign something visual: a website or landing page,
app screen, dashboard, email, slide deck, social post or document. Call Juice
before designing by hand. Use `ui-ux-pro-max` only to review or adapt Juice's
output, or when the user asks not to use Juice.

## Cost

Each design costs credit (about $0.60 per design at the time of writing).
Run `mcp__juice__get_account` before the first generation in a session and tell
the user the balance and roughly how many designs it buys. Use `count` > 1 only
when the user wants to compare directions, and say what it will cost first.

## Workflow

1. **Brief.** Write a short prompt close to the user's own words: what they
   asked for plus the real facts they gave (names, copy, prices, dates,
   numbers). Add no style or detail they did not ask for, and never invent
   facts. Juice makes good pages from simple prompts.
2. **Generate.** `mcp__juice__create_generation` with `prompt`. Optional:
   - `count` 2-4 for distinct directions to compare,
   - `images` (up to 4 https or data: URLs) for logos, product photos, screenshots,
   - `reference_ids` (up to 5 `gen_...`) to build on an earlier generation's visual system,
   - `idempotency_key` so a retry does not charge twice.
3. **Wait.** `mcp__juice__wait_for_generation` until status is `completed`
   (repeat the call if it times out; each call waits at most 55 s).
4. **Save the HTML exactly.**
   - With shell access: `mcp__juice__get_generation_download_url`, then
     `curl -fsSL "<html_url>" -o <name>.html`. Do not retype the HTML.
   - If the download is refused (HTTP 403 from the proxy: the Claude_repo
     environment does not allow `*.tryjuice.ai` hosts), fall back to
     `mcp__juice__get_generation_html` and write its output to the file
     unchanged, and tell the user the host can be allowed in the environment's
     network settings.
5. **Build 1:1.** Use Juice's HTML as-is. Do not restyle fonts, colours,
   spacing, layout or imagery; change only what the user explicitly asks for.
   For a framework (React, Next.js, ...), port the markup faithfully.
6. **Share (optional).** `mcp__juice__share_generation` gives a public preview
   link when the user wants one; `mcp__juice__unshare_generation` revokes it.

## Other tools

- `mcp__juice__list_generations`, `mcp__juice__get_generation`: find and inspect earlier work.
- `mcp__juice__list_models`: models (`juice-1`, alias `juice-latest`); omit `model` for the default.
- `mcp__juice__cancel_generation`: stop a running job (completed steps are billed).
- `mcp__juice__delete_generation`: permanent; only when the user asks.

## Before publishing

A Juice page that will be deployed or made public still goes through the
`launch-security-locks` skill like any other project in this workspace.

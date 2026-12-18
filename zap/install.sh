#!/usr/bin/env bash
# Build ZAP (zaproxy/zaproxy) from source and install it with the scan add-ons.
#
#   bash zap/install.sh            # tag in zap/VERSION, source in ~/zaproxy-src, install in ~/zap
#
# Env overrides: ZAP_VERSION, ZAP_SRC, ZAP_HOME. Needs Java 17+ (the container has 21).
# The repo was scanned with SkillSpector (DO_NOT_INSTALL, false positives, accepted by the
# user on 2026-12-18); see zap/SOURCE.md. Each fresh container needs this once (~5 minutes).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ZAP_VERSION="${ZAP_VERSION:-$(cat "$ROOT/zap/VERSION")}"
ZAP_SRC="${ZAP_SRC:-$HOME/zaproxy-src}"
ZAP_HOME="${ZAP_HOME:-$HOME/zap}"
URL=https://github.com/zaproxy/zaproxy.git

if [[ ! -d "$ZAP_SRC/.git" ]]; then
  # The SkillSpector gate allows this clone once the repo is in the scanned log.
  grep -q 'github.com/zaproxy/zaproxy' "$ROOT/.claude/skillspector/scanned.log" 2>/dev/null \
    || bash "$ROOT/skillspector/scan.sh" --accept "$URL"
  git clone --depth 1 --branch "v$ZAP_VERSION" "$URL" "$ZAP_SRC"
fi

echo "Building ZAP $ZAP_VERSION..."
(cd "$ZAP_SRC" && ./gradlew --no-daemon -q :zap:distCrossplatform)
ZIP="$(ls "$ZAP_SRC"/zap/build/distributions/ZAP_*Crossplatform*.zip | head -1)"
rm -rf "$ZAP_HOME" && mkdir -p "$ZAP_HOME"
python3 -I -c 'import sys,zipfile;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$ZIP" "$ZAP_HOME.tmp"
mv "$ZAP_HOME.tmp"/*/* "$ZAP_HOME"/ && rm -rf "$ZAP_HOME.tmp"
chmod +x "$ZAP_HOME/zap.sh"

echo "Installing scan add-ons from GitHub releases..."
python3 -I "$ROOT/zap/addons.py" "$ZAP_VERSION" "$ZAP_HOME/plugin"

mkdir -p "$HOME/.local/bin" && ln -sf "$ZAP_HOME/zap.sh" "$HOME/.local/bin/zap.sh"
echo "ZAP $ZAP_VERSION installed in $ZAP_HOME (zap.sh on PATH via ~/.local/bin)."

#!/usr/bin/env bash
# 把 rea-video skill 链接到常见 agent 的 skills 目录，并安装 CLI。可重复运行。
# PYTHON_BIN=python3.12 bash scripts/install_skill.sh   # 指定解释器
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# ---- Windows (Git Bash / MSYS / Cygwin) ----
# pip 是 Windows 程序，读不懂 /c/Users/... 这种路径，要先转成 C:\Users\...；venv 的可执行文件在 Scripts/ 而不是 bin/；
# ln -s 默认会复制目录而不是建链接，skill 改用目录联接（junction）。
IS_WIN=0
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) IS_WIN=1 ;; esac
PIP_ROOT="$ROOT"
VENV_BIN="bin"
if [ "$IS_WIN" -eq 1 ]; then
  PIP_ROOT="$(cygpath -w "$ROOT")"
  VENV_BIN="Scripts"
fi

# ---- ffmpeg ----
if ! command -v ffmpeg >/dev/null 2>&1 || ! command -v ffprobe >/dev/null 2>&1; then
  echo "⚠ 没找到 ffmpeg / ffprobe，rea-video 跑不起来。安装：macOS 'brew install ffmpeg'，Ubuntu/Debian 'sudo apt install ffmpeg'，Windows 'winget install Gyan.FFmpeg'" >&2
fi

# ---- Python >= 3.10 ----
# 依赖 onnxruntime 只给已发布的 Python 版本出预编译包；太新的解释器（如刚发布的 3.15）装不上。
# 自动选择时优先 3.10–3.14，没有才退回更新的版本。
py_ok() { "$1" -c 'import sys; sys.exit(sys.version_info < (3, 10))' 2>/dev/null; }
py_known() { "$1" -c 'import sys; sys.exit(not ((3, 10) <= sys.version_info[:2] <= (3, 14)))' 2>/dev/null; }
CANDIDATES="python3 python3.14 python3.13 python3.12 python3.11 python3.10 python"  # Windows 上通常只有 python
PY="${PYTHON_BIN:-}"
if [ -z "$PY" ]; then
  for c in $CANDIDATES; do
    if command -v "$c" >/dev/null 2>&1 && py_known "$c"; then PY="$c"; break; fi
  done
fi
if [ -z "$PY" ]; then
  for c in $CANDIDATES; do
    if command -v "$c" >/dev/null 2>&1 && py_ok "$c"; then
      PY="$c"
      echo "⚠ 只找到 $("$c" --version 2>&1)，依赖 onnxruntime 可能还没有这个版本的安装包。装不上的话装一个 3.12，再 PYTHON_BIN=python3.12 bash $0" >&2
      break
    fi
  done
fi
if [ -z "$PY" ] || ! py_ok "$PY"; then
  echo "✗ 需要 Python ≥ 3.10（当前 ${PY:-python3}: $("${PY:-python3}" --version 2>&1 || echo 未安装)）。" >&2
  echo "  macOS: brew install python@3.12；Ubuntu: sudo apt install python3.12 python3.12-venv；Windows: winget install Python.Python.3.12；然后 PYTHON_BIN=python3.12 bash $0" >&2
  exit 1
fi
echo "使用 ${PY}（$("$PY" --version 2>&1)）"
install_failed() {
  echo "✗ 安装失败，见上面的输出。" >&2
  if ! py_known "$PY"; then
    echo "  $("$PY" --version 2>&1) 太新，onnxruntime 等依赖可能还没有对应的安装包。换一个 3.10–3.14 的解释器：PYTHON_BIN=python3.12 bash $0" >&2
  else
    echo "  可以换个解释器重试：PYTHON_BIN=python3.12 bash $0" >&2
  fi
  exit 1
}

# Python ≤ 3.12 上的 OCR 依赖 rapidocr-onnxruntime 会带上 opencv-python，和 rea-video 的 opencv-python-headless
# 共用 cv2 目录，后装的覆盖先装的（3.13 及以上用的 rapidocr 3 不带，下面自然跳过）。
# 只留 headless 一套：删掉 opencv-python 后强制重装 headless（删除会带走共用文件）。
dedupe_cv() {  # 参数：能跑 pip 的命令，如 python -m pip / pipx runpip rea-video
  if "$@" show opencv-python >/dev/null 2>&1; then
    "$@" uninstall -y opencv-python >/dev/null
    "$@" install --force-reinstall --no-deps "opencv-python-headless>=4.8,<5" >/dev/null
    echo "已去掉重复的 opencv-python，只保留 opencv-python-headless"
  fi
}

# 插件目录会随升级、卸载变动：从这里装时 CLI 不引用该目录，skill 也由插件自己提供。
EDITABLE="-e"
VENV="$ROOT/.venv"
PLUGIN_COPY=0
case "$ROOT" in
  */plugins/cache/*|*/plugins/marketplaces/*|*/.tmp/marketplaces/*)
    EDITABLE=""
    VENV="$HOME/.local/share/rea-video/venv"
    PLUGIN_COPY=1
    ;;
esac

# ---- 安装 CLI：pip -> (系统 Python 不让装时) pipx -> 独立 venv ----
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
if "$PY" -m pip install $EDITABLE "$PIP_ROOT[ocr]" 2>&1 | tee "$log"; [ "${PIPESTATUS[0]}" -eq 0 ]; then
  dedupe_cv "$PY" -m pip
elif grep -qi "externally-managed" "$log"; then
  echo "系统 Python 不允许直接 pip 安装（PEP 668），改用隔离环境。" >&2
  if command -v pipx >/dev/null 2>&1; then
    pipx install --force --python "$PY" $EDITABLE "$PIP_ROOT[ocr]" || install_failed
    dedupe_cv pipx runpip rea-video
  else
    mkdir -p "$(dirname "$VENV")"
    "$PY" -m venv "$VENV" || install_failed
    "$VENV/$VENV_BIN/python" -m pip install $EDITABLE "$PIP_ROOT[ocr]" || install_failed
    dedupe_cv "$VENV/$VENV_BIN/python" -m pip
    mkdir -p "$HOME/.local/bin"
    ln -sfn "$VENV/$VENV_BIN/rea-video" "$HOME/.local/bin/rea-video"
    echo "已装到 ${VENV}，命令链接到 ~/.local/bin/rea-video"
    case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "⚠ ~/.local/bin 不在 PATH 里，把它加进 shell 配置。" >&2 ;; esac
  fi
else
  install_failed
fi

if [ "$PLUGIN_COPY" -eq 1 ]; then
  echo "done. 试试：rea-video --help"
  exit 0
fi

# ---- 链接 skill：只链到已经装了的 agent（都没装就链到 ~/.claude/skills） ----
targets=()
for home in "$HOME/.claude" "$HOME/.codex" "$HOME/.agents" "$HOME/.gemini"; do
  [ -d "$home" ] && targets+=("$home/skills")
done
[ ${#targets[@]} -eq 0 ] && targets=("$HOME/.claude/skills")
for dir in "${targets[@]}"; do
  mkdir -p "$dir"
  dest="$dir/rea-video"
  if [ -e "$dest" ] && [ ! -L "$dest" ]; then
    # ln -sfn 遇到真实目录会把链接建到它里面，还报成功
    echo "⚠ $dest 是一个真实目录（旧的手动拷贝？），跳过。删掉或改名后重跑。" >&2
    continue
  fi
  if [ "$IS_WIN" -eq 1 ]; then
    # Git Bash 把目录联接当作符号链接（-L 为真），重跑时先删掉旧联接（rmdir 只删联接，不动目标）
    [ -L "$dest" ] && cmd //c rmdir "$(cygpath -w "$dest")"
    cmd //c mklink //J "$(cygpath -w "$dest")" "$(cygpath -w "$ROOT/skills/rea-video")" >/dev/null
  else
    ln -sfn "$ROOT/skills/rea-video" "$dest"
  fi
  echo "linked $dest"
done
echo "done. 试试：rea-video --help"

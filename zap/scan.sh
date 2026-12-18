#!/usr/bin/env bash
# Run a ZAP (zaproxy) DAST scan against a running site or API.
#
#   bash zap/scan.sh baseline <url>                     # spider + passive rules; never attacks
#   bash zap/scan.sh full     <url> [--authorized]      # adds the active scan (sends attack payloads)
#   bash zap/scan.sh api      <url> --api <spec> [--authorized]   # OpenAPI import + active scan
#
# Options: --minutes N (active-scan budget, default 10), --fail-on high|medium|low|none (default high),
#          --out DIR (default .claude/security-locks/zap/<host>-<timestamp>, gitignored).
# Active scans of anything other than localhost need --authorized: only scan sites you own or
# have written permission to test.
# Exit: 0 = no alert at or above --fail-on, 1 = alerts at that level, 2 = setup or scan error.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ZAP_HOME="${ZAP_HOME:-$HOME/zap}"
MODE="${1:-}"; URL="${2:-}"
shift 2 2>/dev/null || { sed -n '2,12p' "$0"; exit 2; }
API=""; MINUTES=10; FAIL_ON=high; OUT=""; AUTH=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --api) API="$2"; shift 2 ;;
    --minutes) MINUTES="$2"; shift 2 ;;
    --fail-on) FAIL_ON="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --authorized) AUTH=1; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
case "$MODE" in baseline|full|api) ;; *) echo "mode must be baseline, full or api" >&2; exit 2 ;; esac

HOST="$(python3 -I -c 'import sys,urllib.parse as u;print(u.urlparse(sys.argv[1]).hostname or "")' "$URL")"
if [[ -z "$HOST" ]]; then echo "not a URL: $URL" >&2; exit 2; fi
if [[ "$MODE" != baseline && $AUTH -eq 0 && ! "$HOST" =~ ^(localhost|127\.[0-9.]+|::1|host\.docker\.internal)$ ]]; then
  echo "Refusing an active scan of $HOST without --authorized (only scan targets you own or may test)." >&2
  exit 2
fi

if [[ ! -x "$ZAP_HOME/zap.sh" ]]; then
  echo "ZAP not found at $ZAP_HOME; building it (first run takes a few minutes)..." >&2
  bash "$ROOT/zap/install.sh" >&2 || exit 2
fi

OUT="${OUT:-$ROOT/.claude/security-locks/zap/${HOST}-$(date -u +%Y%m%dT%H%M%SZ)}"
mkdir -p "$OUT"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
python3 -I "$ROOT/zap/zap_plan.py" plan "$MODE" "$URL" "$OUT" ${API:+--api "$API"} --minutes "$MINUTES" \
  > "$OUT/plan.yaml" || exit 2

# Route ZAP's outbound traffic through the environment's HTTPS proxy, except for local targets.
PROXY_ARGS=()
PROXY="${HTTPS_PROXY:-${https_proxy:-}}"
if [[ -n "$PROXY" && ! "$HOST" =~ ^(localhost|127\.|::1) ]]; then
  read -r PH PP < <(python3 -I -c 'import sys,urllib.parse as u;p=u.urlparse(sys.argv[1]);print(p.hostname,p.port or 80)' "$PROXY")
  PROXY_ARGS=(-config network.connection.httpProxy.enabled=true
              -config "network.connection.httpProxy.host=$PH" -config "network.connection.httpProxy.port=$PP")
fi

echo "ZAP $MODE scan of $URL -> $OUT" >&2
"$ZAP_HOME/zap.sh" -cmd -dir "$WORK/home" -silent -nostdout "${PROXY_ARGS[@]}" \
  -autorun "$OUT/plan.yaml" > "$OUT/zap.log" 2>&1
ZAP_EXIT=$?
if [[ ! -s "$OUT/zap-report.json" ]]; then
  echo "ZAP wrote no report (exit $ZAP_EXIT); see $OUT/zap.log" >&2
  tail -20 "$OUT/zap.log" >&2
  exit 2
fi
python3 -I "$ROOT/zap/zap_plan.py" summary "$OUT/zap-report.json" --fail-on "$FAIL_ON"
RC=$?
echo -e "\nReports: $OUT/zap-report.html  $OUT/zap-report.json" >&2
exit $RC

#!/bin/zsh
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_ROOT"

if [[ -f "$PROJECT_ROOT/.env" ]]; then
  set -a
  source "$PROJECT_ROOT/.env"
  set +a
fi

PYTHON="${PYTHON:-python3}"
if ! command -v "$PYTHON" >/dev/null 2>&1; then
  echo "找不到 python3，請先安裝 Python 3。" >&2
  exit 1
fi

OPEN_PAGE="index.html"
NO_OPEN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --ai)
      OPEN_PAGE="ai_editor.html"
      shift
      ;;
    --index)
      OPEN_PAGE="index.html"
      shift
      ;;
    --page)
      if [[ -z "${2:-}" ]]; then
        echo "--page 需要帶入頁面路徑，例如 --page ai_editor.html" >&2
        exit 1
      fi
      OPEN_PAGE="$2"
      shift 2
      ;;
    --no-open)
      NO_OPEN=1
      shift
      ;;
    *)
      echo "未知參數：$1" >&2
      exit 1
      ;;
  esac
done

OPEN_PAGE="${OPEN_PAGE#/}"

STATE_PREFIX="${TMPDIR:-/tmp}/super_toolkit_ai_server"
PID_FILE="${STATE_PREFIX}.pid"
PORT_FILE="${STATE_PREFIX}.port"
LOG_FILE="${STATE_PREFIX}.log"

is_server_ready() {
  local port="$1"
  curl -fsS -X POST "http://127.0.0.1:${port}/api/ping" \
    -H 'Content-Type: application/json' \
    -d '{}' >/dev/null 2>&1
}

is_port_free() {
  local port="$1"
  ! lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
}

find_free_port() {
  local p
  for p in 8787 8788 8789 8790 8791 8792 8793 8794 8795; do
    if is_port_free "$p"; then
      echo "$p"
      return 0
    fi
  done
  return 1
}

cleanup_stale_state() {
  rm -f "$PID_FILE" "$PORT_FILE"
}

SERVER_PID=""
SERVER_PORT=""
IS_REUSED=0

if [[ -f "$PID_FILE" && -f "$PORT_FILE" ]]; then
  SERVER_PID="$(<"$PID_FILE")"
  SERVER_PORT="$(<"$PORT_FILE")"
  if [[ "$SERVER_PID" == <-> && "$SERVER_PORT" == <-> ]]; then
    CMDLINE="$(ps -p "$SERVER_PID" -o command= 2>/dev/null || true)"
    if kill -0 "$SERVER_PID" >/dev/null 2>&1 && [[ "$CMDLINE" == *"ai_server.py"* ]] && is_server_ready "$SERVER_PORT"; then
      IS_REUSED=1
    else
      cleanup_stale_state
      SERVER_PID=""
      SERVER_PORT=""
    fi
  else
    cleanup_stale_state
    SERVER_PID=""
    SERVER_PORT=""
  fi
fi

if [[ -z "$SERVER_PORT" ]]; then
  SERVER_PORT="$(find_free_port || true)"
fi

if [[ -z "$SERVER_PORT" ]]; then
  echo "找不到可用連接埠（8787~8795 都被占用）。" >&2
  exit 1
fi

if [[ "$IS_REUSED" != "1" ]]; then
  nohup "$PYTHON" "$PROJECT_ROOT/ai_server.py" --host 127.0.0.1 --port "$SERVER_PORT" \
    >"$LOG_FILE" 2>&1 < /dev/null &
  SERVER_PID="$!"
  echo "$SERVER_PID" >"$PID_FILE"
  echo "$SERVER_PORT" >"$PORT_FILE"

  READY=0
  for _ in {1..100}; do
    if is_server_ready "$SERVER_PORT"; then
      READY=1
      break
    fi
    sleep 0.1
  done

  if [[ "$READY" != "1" ]]; then
    kill "$SERVER_PID" >/dev/null 2>&1 || true
    cleanup_stale_state
    echo "後台啟動失敗，請查看日誌：$LOG_FILE" >&2
    exit 1
  fi
fi

URL="http://127.0.0.1:${SERVER_PORT}/${OPEN_PAGE}"

if [[ "$NO_OPEN" != "1" ]]; then
  open "$URL" >/dev/null 2>&1 || true
fi

if [[ "$IS_REUSED" == "1" ]]; then
  echo "✅ 已重用現有服務：$URL"
else
  echo "✅ 已啟動背景服務：$URL"
fi
echo "📝 日誌：$LOG_FILE"
echo "🛑 停止服務：kill $(<"$PID_FILE")"

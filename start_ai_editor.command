#!/bin/zsh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

PYTHON="${PYTHON:-python3}"

if ! command -v "$PYTHON" >/dev/null 2>&1; then
  echo "找不到 python3。請先安裝 Python 3。" >&2
  read -r "?按 Enter 關閉..."
  exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "找不到 curl（macOS 正常都會有）。" >&2
  read -r "?按 Enter 關閉..."
  exit 1
fi

# Pick an available port.
PORT=""
for p in 8787 8788 8789 8790 8791 8792 8793 8794 8795; do
  if ! lsof -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then
    PORT="$p"
    break
  fi
done

if [[ -z "$PORT" ]]; then
  echo "找不到可用的連接埠（8787~8795 都被占用）。" >&2
  read -r "?按 Enter 關閉..."
  exit 1
fi

LOG="/tmp/ai_server_${PORT}.log"

# Start server in background.
"$PYTHON" ai_server.py --port "$PORT" >"$LOG" 2>&1 &
PID="$!"

cleanup() {
  kill "$PID" >/dev/null 2>&1 || true
}
trap cleanup INT TERM EXIT

# Wait until server is ready.
READY="0"
for _ in {1..40}; do
  if curl -s -X POST "http://127.0.0.1:${PORT}/api/ping" -H 'Content-Type: application/json' -d '{}' >/dev/null 2>&1; then
    READY="1"
    break
  fi
  sleep 0.2
done

if [[ "$READY" != "1" ]]; then
  echo "後台啟動失敗或超時。請查看：$LOG" >&2
  read -r "?按 Enter 關閉..."
  exit 1
fi

URL="http://127.0.0.1:${PORT}/ai_editor.html"
open "$URL"

echo "AI 編輯器已開啟：$URL"
echo "提示：關閉這個終端機視窗（或 Ctrl+C）就會停止後台。"
echo "後台紀錄：$LOG"

wait "$PID"

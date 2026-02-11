#!/bin/zsh
cd "$(dirname "$0")"
clear
echo "🛠️  115.2.10 超級工具包 - 啟動中..."
echo ""

PYTHON="${PYTHON:-python3}"

# 尋找可用端口
PORT=8001
for p in 8001 8002 8003 8004 8005; do
  if ! lsof -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then
    PORT="$p"
    break
  fi
done

echo "✅ 端口: $PORT"
"$PYTHON" -m http.server "$PORT" &
SERVER_PID=$!

cleanup() {
  kill $SERVER_PID 2>/dev/null || true
  echo "✅ 已停止"
}
trap cleanup EXIT INT TERM

sleep 2
URL="http://127.0.0.1:${PORT}/index.html"
echo "🌐 開啟: $URL"
open "$URL"
echo ""
echo "✅ 啟動成功！按 Ctrl+C 停止"
echo ""
wait $SERVER_PID

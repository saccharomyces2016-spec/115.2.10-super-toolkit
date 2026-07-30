#!/bin/zsh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR/.."

if ! command -v node >/dev/null 2>&1; then
  echo "找不到 node，請先安裝 Node.js。"
  exit 1
fi

SCRIPT_PATH="$DIR/network-inventory-auto.js"
if [[ ! -f "$SCRIPT_PATH" ]]; then
  echo "找不到腳本：$SCRIPT_PATH"
  exit 1
fi

mkdir -p network-scan-output

LOG_FILE="network-scan-output/run_network_inventory_$(date +%Y%m%d_%H%M%S).log"
nohup node "$SCRIPT_PATH" "$@" >"$LOG_FILE" 2>&1 &
PID=$!

echo "✅ 已啟動背景掃描（PID: $PID）"
echo "📂 結果輸出在：network-scan-output/latest.json"
echo "📝 日誌：$LOG_FILE"
echo "💡 完成後可到工具頁面刷新，查看 latest.json"

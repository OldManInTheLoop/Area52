#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="${AREA52_BIN:-$ROOT/server/area52-current}"
MCP_PORT="${AREA52_MCP_PORT:-8085}"

if [[ ! -x "$BIN" ]]; then
  echo "Area52 binary not found at: $BIN"
  echo "Build it first with: blood build --release -o server/area52-current"
  exit 1
fi

mkdir -p "$ROOT/data/files"

cleanup() {
  echo "Stopping Area52..."
  kill "${MCP_PID:-}" "${SRV_PID:-}" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

(cd "$ROOT" && "$BIN") &
SRV_PID=$!
sleep 1

python3 "$ROOT/tools/area52_mcp.py" --port "$MCP_PORT" &
MCP_PID=$!

echo "Area52 UI:  http://127.0.0.1:8080"
echo "Area52 MCP: http://127.0.0.1:${MCP_PORT}/mcp"
echo "Press Ctrl+C to stop."
wait "$SRV_PID" "$MCP_PID"

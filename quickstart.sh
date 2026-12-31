#!/usr/bin/env bash
set -euo pipefail
umask 077
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="${AREA52_BIN:-$ROOT/server/area52-current}"
export AREA52_PORT="${AREA52_PORT:-8080}"
MCP_PORT="${AREA52_MCP_PORT:-8085}"

if [[ ! -x "$BIN" ]]; then
  echo "Area52 binary not found at $BIN" >&2
  echo "From the source directory run: blood pkg fetch && mkdir -p server && blood build --release -o server/area52-current" >&2
  exit 1
fi
for port in "$AREA52_PORT" "$MCP_PORT"; do
  if [[ ! "$port" =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
    echo "Choose ports between 1 and 65535." >&2
    exit 2
  fi
done
if [[ "$AREA52_PORT" == "$MCP_PORT" ]]; then
  echo "Use different ports for the server and MCP." >&2
  exit 2
fi

mkdir -p "$ROOT/data/files"
cleanup() {
  for pid in "${MCP_PID:-}" "${SRV_PID:-}"; do
    if [[ -n "$pid" ]]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
}
trap cleanup EXIT
trap 'exit 130' INT TERM
(cd "$ROOT" && exec "$BIN" --port "$AREA52_PORT") &
SRV_PID=$!
python3 "$ROOT/tools/area52_mcp.py" --port "$MCP_PORT" &
MCP_PID=$!
echo "Area52 UI:  http://127.0.0.1:${AREA52_PORT}"
echo "Area52 MCP: http://127.0.0.1:${MCP_PORT}/mcp"
echo "Press Ctrl+C to stop."
wait -n "$SRV_PID" "$MCP_PID"

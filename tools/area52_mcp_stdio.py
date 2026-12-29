#!/usr/bin/env python3
"""Universelle stdio-MCP-Bridge zu Area52-MCP (http://127.0.0.1:8085/mcp).

Für Harnesses, die nur stdio-MCP (command + args) statt Streamable HTTP unterstützen
(z. B. Pi, Freehand, ältere CLI-/Editor-Clients).
"""
import json, os, pathlib, sys, urllib.request, uuid

MCP_URL = os.environ.get("AREA52_MCP_URL", "http://127.0.0.1:8085/mcp")
CLIENT_ID = (os.environ.get("AREA52_CLIENT_ID") or "").strip() or f"stdio-{uuid.uuid4().hex[:12]}"


def _load_client_key() -> str:
    direct = (os.environ.get("AREA52_CLIENT_KEY") or "").strip()
    if direct:
        return direct
    key_file = (os.environ.get("AREA52_KEY_FILE") or "").strip()
    if key_file:
        try:
            return pathlib.Path(key_file).expanduser().read_text(encoding="utf-8").strip()
        except Exception:
            return ""
    return ""


def forward(line: str):
    line = line.strip()
    if not line:
        return
    try:
        headers = {"Content-Type": "application/json", "X-Area52-Client-Id": CLIENT_ID}
        client_key = _load_client_key()
        if client_key:
            headers["X-Area52-Key"] = client_key
        req = urllib.request.Request(
            MCP_URL,
            data=line.encode("utf-8"),
            headers=headers,
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=310) as r:
            body = r.read().decode("utf-8").strip()
            if body:
                sys.stdout.write(body + "\n")
                sys.stdout.flush()
    except Exception as e:
        try:
            msg = json.loads(line)
            mid = msg.get("id")
        except Exception:
            mid = None
        if mid is not None:
            err = {"jsonrpc": "2.0", "id": mid, "error": {"code": -32000, "message": f"area52-mcp unreachable: {e}"}}
            sys.stdout.write(json.dumps(err, ensure_ascii=False) + "\n")
            sys.stdout.flush()


def main():
    for line in sys.stdin:
        forward(line)


if __name__ == "__main__":
    main()

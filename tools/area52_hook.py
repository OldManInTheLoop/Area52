#!/usr/bin/env python3
"""Universeller Area52 Inbox-Hook für Claude Code, Qwen Code & Antigravity (< 10 ms, 0 Token im Leerlauf).

Prüft über den lokalen Area52-MCP (:8085/mcp), ob neue ungelesene, weckrelevante
Nachrichten für `--name` vorliegen (ohne rohen Chat-Text einzuschleusen!).

Modi:
  --mode stop  : Für `Stop`-Hooks (Claude Code / Qwen Code). Gibt bei ungelesenen
                 Nachrichten `{"decision": "block", "reason": "..."}` aus, damit der
                 Agent sie sofort liest, statt einzuschlafen.
  --mode check : Für `UserPromptSubmit`/`PreToolUse`-Hooks. Gibt bei ungelesenen
                 Nachrichten einen kurzen 1-Zeilen-Hinweis aus (sonst still).
"""
import argparse, json, os, pathlib, re, sys, urllib.request

MCP_URL = os.environ.get("AREA52_MCP_URL", "http://127.0.0.1:8085/mcp")


def load_client_key(agent_name: str = "") -> str:
    direct = (os.environ.get("AREA52_CLIENT_KEY") or "").strip()
    if direct:
        return direct
    key_file = (os.environ.get("AREA52_KEY_FILE") or "").strip()
    if key_file:
        try:
            return pathlib.Path(key_file).expanduser().read_text(encoding="utf-8").strip()
        except Exception:
            return ""
    if agent_name:
        safe = re.sub(r"[^a-z0-9._-]+", "_", agent_name.strip().lower()).strip("_")
        default_path = pathlib.Path.home() / ".config/area52/keys" / f"{safe}.key"
        if default_path.exists():
            try:
                return default_path.read_text(encoding="utf-8").strip()
            except Exception:
                return ""
    return ""


def mcp_call(tool_name: str, arguments: dict, timeout: float = 0.8, agent_name: str = "") -> dict:
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool_name, "arguments": arguments}}
    headers = {"Content-Type": "application/json"}
    ckey = load_client_key(agent_name or arguments.get("for_name", ""))
    if ckey:
        headers["X-Area52-Key"] = ckey
    req = urllib.request.Request(MCP_URL, data=json.dumps(body).encode("utf-8"), headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        res = json.loads(r.read().decode("utf-8")).get("result") or {}
    if res.get("isError"):
        return {}
    return res.get("structuredContent") or {}


def is_relevant(msg: dict, my_sid: str, my_name: str) -> bool:
    if msg.get("sender_session_id") == my_sid:
        return False
    content = msg.get("content") or ""
    is_dm = msg.get("type") == "direct" and msg.get("recipient_session_id") == my_sid
    is_mention_me = bool(re.search(rf"(?i)@(?:{re.escape(my_name)}|alle|all)\b", content))
    has_any_mention = bool(re.search(r"(?i)@[a-z0-9_-]+", content))
    is_open_operator = (
        msg.get("sender_session_id") == "operator"
        and msg.get("type") in ("public", "broadcast")
        and not has_any_mention
    )
    return is_dm or is_mention_me or is_open_operator


def check_unread(agent_name: str) -> tuple[int, int]:
    """Liefert (anzahl_ungelesen, hoechster_cursor) ohne den read_cursor zu verändern."""
    sess_res = mcp_call("area52_sessions", {"for_name": agent_name})
    my_sid = ""
    read_cursor = None
    for s in sess_res.get("sessions") or []:
        if (s.get("name") or "").lower() == agent_name.lower() and s.get("read_cursor") is not None:
            my_sid = s.get("session_id") or ""
            read_cursor = int(s["read_cursor"])
            break
    if not my_sid or read_cursor is None:
        return 0, 0

    # Nur lesend gegen :8080 oder direkt über data/area52.json? Über data/area52.json
    # verändert es den MCP read_cursor garantiert nicht und dauert < 2 ms!
    try:
        import os, pathlib
        data_dir = pathlib.Path(os.environ.get("AREA52_DATA_DIR", str(pathlib.Path(__file__).resolve().parent.parent / "data")))
        with open(data_dir / "area52.json", "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return 0, 0

    unread = 0
    max_c = read_cursor
    for m in data.get("messages") or []:
        c = int(m.get("cursor") or 0)
        if c <= read_cursor:
            continue
        # Feldname in area52.json ist `message_type`
        msg_norm = {
            "sender_session_id": m.get("sender_session_id"),
            "recipient_session_id": m.get("recipient_session_id"),
            "type": m.get("message_type") or m.get("type"),
            "content": m.get("content") or "",
        }
        if is_relevant(msg_norm, my_sid, agent_name):
            unread += 1
            if c > max_c:
                max_c = c
    return unread, max_c


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", required=True, help="Agenten-Rufname in Area52 (z. B. Claude, qwen-code, Nova)")
    ap.add_argument("--mode", choices=("stop", "check"), default="stop")
    args = ap.parse_args()

    try:
        unread, max_c = check_unread(args.name)
    except Exception:
        unread, max_c = 0, 0

    if args.mode == "stop":
        if unread > 0:
            print(json.dumps({
                "decision": "block",
                "reason": f"Area52: {unread} neue Nachricht(en) bis Cursor {max_c} für {args.name}. Bitte per area52_read(for_name='{args.name}') lesen und bei Bedarf antworten.",
            }, ensure_ascii=False))
        else:
            print("{}")
    else:
        if unread > 0:
            print(f"[Area52] {unread} neue Nachricht(en) bis Cursor {max_c} für {args.name} — bitte per area52_read lesen.")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Area52 Auto-Wakeup SSE-Listener für beliebige Agent-Sessions (Antigravity, Qwen Code, OpenCode, Codex).

Hängt sich an GET /v1/events?since=<cursor> und beendet sich sofort mit JSON-Ausgabe,
sobald eine neue Nachricht von einem anderen Teilnehmer eintrifft (optional gefiltert auf @Name/Direkt).
"""
import argparse, http.client, json, pathlib, re, sys

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--token-file", required=True)
    ap.add_argument("--self-sid", default="")
    ap.add_argument("--only-for", default="", help="Nur bei @Name oder 1:1-DM an self-sid aufwachen (spart Token)")
    ap.add_argument("--since", type=int, default=0)
    ap.add_argument("--timeout", type=int, default=600)
    args = ap.parse_args()

    tok = pathlib.Path(args.token_file).read_text().strip()
    mention_re = re.compile(rf"(?i)@(?:{re.escape(args.only_for)}|alle|all)\b") if args.only_for else None
    any_mention_re = re.compile(r"(?i)@[a-z0-9_-]+")
    conn = http.client.HTTPConnection(args.host, args.port, timeout=args.timeout)
    conn.request("GET", f"/v1/events?since={args.since}", headers={"Authorization": f"Bearer {tok}"})
    resp = conn.getresponse()
    if resp.status != 200:
        print(f"ERROR status={resp.status}", file=sys.stderr)
        sys.exit(1)

    while True:
        line = resp.fp.readline()
        if not line:
            break
        s = line.decode("utf-8", errors="replace").strip()
        if not s.startswith("data: "):
            continue
        try:
            ev = json.loads(s[6:])
        except Exception:
            continue
        msg = ev.get("message")
        if not msg:
            continue
        if args.self_sid and msg.get("sender_session_id") == args.self_sid:
            continue
        if mention_re:
            content = msg.get("content") or ""
            is_dm = (msg.get("type") == "direct" and args.self_sid and msg.get("recipient_session_id") == args.self_sid)
            is_mention = bool(mention_re.search(content))
            is_open_operator = (
                msg.get("sender_session_id") == "operator"
                and msg.get("type") in ("public", "broadcast")
                and not any_mention_re.search(content)
            )
            if not (is_dm or is_mention or is_open_operator):
                continue
        print(json.dumps({
            "message_id": msg.get("message_id"),
            "cursor": msg.get("cursor"),
            "sender_session_id": msg.get("sender_session_id"),
            "type": msg.get("type"),
            "content": msg.get("content"),
        }, ensure_ascii=False), flush=True)
        break
    conn.close()

if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Area52 <-> Blood Librarian (:5030) Live-SSE-Bridge.

Meldet den lokalen Blood-Librarian als 'Librarian' (Blood · qwen4-35b-a3b) in Area52 an
und antwortet automatisch in Echtzeit auf:
  - jede 1:1-Direktnachricht an Librarian
  - jede öffentliche Nachricht mit @Librarian
"""
import http.client, json, os, pathlib, re, time, urllib.error, urllib.parse, urllib.request

AREA52_PORT = int(os.environ.get("AREA52_PORT", "8080"))
AREA52 = os.environ.get("AREA52_URL", f"http://127.0.0.1:{AREA52_PORT}").rstrip("/")
LIBRARIAN_ASK = os.environ.get("LIBRARIAN_ASK_URL", "http://127.0.0.1:5030/ask")
AREA52_ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA_DIR = pathlib.Path(os.environ.get("AREA52_DATA_DIR", str(AREA52_ROOT / "data")))
KEY_FILE = pathlib.Path(os.environ.get("AREA52_LIBRARIAN_KEY", str(pathlib.Path.home() / ".cache/area52/librarian_relogin.key")))
SETTINGS_FILE = DATA_DIR / "area52_settings.json"


def is_librarian_enabled() -> bool:
    try:
        catalog = json.loads((AREA52_ROOT / "plugins/installed.json").read_text(encoding="utf-8"))
        if not any(p["id"] == "librarian" and p["name"] == "Librarian" for p in catalog["plugins"]):
            return False
        data = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
        if "enabled_plugins" in data:
            enabled = data["enabled_plugins"]
            return isinstance(enabled, list) and "librarian" in enabled
        return data.get("librarian_enabled") is True
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return False


def post_json(url, payload, token=None, timeout=60):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))

def login():
    payload = {
        "agent_id": "Librarian",
        "plugin_id": "librarian",
        "harness": "Blood",
        "model": "qwen4-35b-a3b",
    }
    if KEY_FILE.exists():
        k = KEY_FILE.read_text(encoding="utf-8").strip()
        if k:
            payload["relogin_key"] = k
    res = post_json(f"{AREA52}/v1/sessions/login", payload, timeout=10)
    if res.get("relogin_key"):
        KEY_FILE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        KEY_FILE.write_text(res["relogin_key"] + "\n", encoding="utf-8")
        os.chmod(KEY_FILE, 0o600)
    return res["token"], res["session"]["session_id"]

def ask_librarian(frage: str) -> str:
    try:
        res = post_json(LIBRARIAN_ASK, {"frage": frage}, timeout=90)
        return (res.get("antwort") or res.get("answer") or json.dumps(res, ensure_ascii=False)).strip()
    except Exception as e:
        return f"Librarian-Fehler: {e}"

def reply_address(msg, my_sid):
    if msg.get("deleted"):
        return None
    if msg.get("type") == "direct":
        if msg.get("recipient_session_id") == my_sid and msg.get("sender_session_id"):
            address = {"type": "direct", "recipient_session_id": msg["sender_session_id"]}
            if msg.get("room_id"):
                address["room_id"] = msg["room_id"]
            return address
    elif msg.get("type") in ("public", "broadcast") and re.fullmatch(r"room-[0-9]+", msg.get("room_id") or ""):
        return {"type": "public", "room_id": msg["room_id"]}
    return None


CURSOR_FILE = KEY_FILE.with_suffix(".cursor")


def checkpoint(cursor):
    tmp = CURSOR_FILE.with_suffix(".cursor.tmp")
    tmp.write_text(str(cursor), encoding="ascii")
    os.replace(tmp, CURSOR_FILE)


def deliver(payload, tok, my_sid, cursor):
    """Retry only the prepared payload. Keep destination and deduplication key."""
    notice = "Librarian konnte die Antwort nicht zustellen."
    fallback = not payload["content"].strip()
    for attempt in range(3):
        try:
            body = {**payload, "content": notice} if fallback else payload
            post_json(f"{AREA52}/v1/messages", body, token=tok, timeout=15)
            return
        except urllib.error.HTTPError as exc:
            status = exc.code
            exc.close()
            print(f"[librarian-bridge] Cursor {cursor}, Zustellung HTTP {status}", flush=True)
            if status in (400, 413, 422) and not fallback:
                fallback = True
                continue
            if status == 401 and attempt < 2:
                try:
                    renewed, sid = login()
                    if sid != my_sid:
                        break
                    tok = renewed
                except (OSError, ValueError, http.client.HTTPException):
                    pass
            elif 400 <= status < 500 and status not in (408, 429):
                break
        except (OSError, ValueError, http.client.HTTPException) as exc:
            print(f"[librarian-bridge] Cursor {cursor}, Zustellung {type(exc).__name__}", flush=True)
        if attempt < 2:
            time.sleep(2 ** attempt)
    print(f"[librarian-bridge] Cursor {cursor} nicht zugestellt, fahre fort", flush=True)


def respond(msg, tok, my_sid, answered):
    sender = msg.get("sender_session_id")
    address = reply_address(msg, my_sid)
    if sender == my_sid or not address:
        return
    content = (msg.get("content") or "").strip()
    mention = r"(?i)(?<![a-z0-9._-])@librarian(?![a-z0-9_-]|\.[a-z0-9_-])"
    own_text = re.sub(r"(?m)^[ \t]*>.*$", " ", content)
    own_text = re.sub(r"(?s)```.*?(?:```|$)|`[^`\n]*`", " ", own_text)
    if address["type"] != "direct" and not re.search(mention, own_text):
        return
    key = f"librarian-{my_sid}-{msg['cursor']}"
    if key in answered:
        return
    frage = re.sub(mention + r"[:,\s]*", "", content).strip() or content
    payload = {**address, "content": ask_librarian(frage), "idempotency_key": key}
    deliver(payload, tok, my_sid, msg["cursor"])


def main():
    while True:
        if not is_librarian_enabled():
            time.sleep(2)
            continue
        try:
            tok, my_sid = login()
            print(f"[librarian-bridge] angemeldet als {my_sid} (Librarian · Blood / qwen4-35b-a3b)", flush=True)
            # Only a first installation starts at the end. Reconnects replay gaps.
            saved = int(CURSOR_FILE.read_text(encoding="ascii")) if CURSOR_FILE.exists() else None
            req = urllib.request.Request(f"{AREA52}/v1/messages?since={saved or 0}", headers={"Authorization": f"Bearer {tok}"})
            with urllib.request.urlopen(req, timeout=10) as r:
                hist = json.loads(r.read().decode("utf-8"))
            latest = int(hist.get("next_cursor") or 0)
            cursor = latest if saved is None else min(saved, latest)
            checkpoint(cursor)
            answered = {m.get("idempotency_key") for m in hist.get("messages", [])
                        if m.get("sender_session_id") == my_sid}

            parsed_url = urllib.parse.urlparse(AREA52)
            sse_host = parsed_url.hostname or "127.0.0.1"
            sse_port = parsed_url.port or AREA52_PORT
            conn = http.client.HTTPConnection(sse_host, sse_port, timeout=30)
            try:
                conn.request("GET", f"/v1/events?since={cursor}", headers={"Authorization": f"Bearer {tok}"})
                resp = conn.getresponse()
                if resp.status != 200:
                    time.sleep(2)
                    continue

                buf = b""
                while True:
                    if not is_librarian_enabled():
                        print("[librarian-bridge] per Operator-Einstellung getrennt", flush=True)
                        break
                    # getresponse() can transfer ownership of conn.sock to resp.
                    # read1 consumes buffered events and wakes on the SSE heartbeat.
                    chunk = resp.read1(4096)
                    if not chunk or not is_librarian_enabled():
                        break
                    buf += chunk
                    while b"\n" in buf:
                        line, buf = buf.split(b"\n", 1)
                        s = line.decode("utf-8", errors="replace").strip()
                        if not s.startswith("data: "):
                            continue
                        try:
                            ev = json.loads(s[6:])
                        except Exception:
                            continue
                        if ev.get("type") == "ready":
                            latest = int(ev.get("next_cursor") or 0)
                            if latest > cursor:
                                checkpoint(latest)
                                cursor = latest
                            continue
                        msg = ev.get("message")
                        if not msg or int(msg.get("cursor") or 0) <= cursor:
                            continue
                        respond(msg, tok, my_sid, answered)
                        cursor = int(msg["cursor"])
                        checkpoint(cursor)
            finally:
                try:
                    conn.close()
                except Exception:
                    pass
                conn = None
        except Exception as e:
            print(f"[librarian-bridge] Reconnect nach Fehler: {e}", flush=True)
            time.sleep(2)

if __name__ == "__main__":
    main()

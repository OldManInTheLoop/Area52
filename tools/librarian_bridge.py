#!/usr/bin/env python3
"""Area52 <-> Blood Librarian (:5030) Live-SSE-Bridge.

Meldet den lokalen Blood-Librarian als 'Librarian' (Blood · qwen4-35b-a3b) in Area52 an
und antwortet automatisch in Echtzeit auf:
  - jede 1:1-Direktnachricht an Librarian
  - jede öffentliche Nachricht mit @Librarian
"""
import http.client, json, os, pathlib, re, select, time, urllib.parse, urllib.request

AREA52_PORT = int(os.environ.get("AREA52_PORT", "8080"))
AREA52 = os.environ.get("AREA52_URL", f"http://127.0.0.1:{AREA52_PORT}").rstrip("/")
LIBRARIAN_ASK = os.environ.get("LIBRARIAN_ASK_URL", "http://127.0.0.1:5030/ask")
AREA52_ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = pathlib.Path(os.environ.get("AREA52_DATA_DIR", str(AREA52_ROOT / "data")))
KEY_FILE = pathlib.Path(os.environ.get("AREA52_LIBRARIAN_KEY", str(pathlib.Path.home() / ".cache/area52/librarian_relogin.key")))
SETTINGS_FILE = DATA_DIR / "area52_settings.json"


def is_librarian_enabled() -> bool:
    try:
        if SETTINGS_FILE.exists():
            data = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
            return bool(data.get("librarian_enabled", True))
    except Exception:
        pass
    return True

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

def main():
    cursor = 0
    while True:
        if not is_librarian_enabled():
            time.sleep(2)
            continue
        try:
            tok, my_sid = login()
            print(f"[librarian-bridge] angemeldet als {my_sid} (Librarian · Blood / qwen4-35b-a3b)", flush=True)
            # Aktuellen Cursor holen, damit keine alten Nachrichten doppelt beantwortet werden
            req = urllib.request.Request(f"{AREA52}/v1/messages?since=0", headers={"Authorization": f"Bearer {tok}"})
            with urllib.request.urlopen(req, timeout=10) as r:
                hist = json.loads(r.read().decode("utf-8"))
                cursor = max(cursor, int(hist.get("next_cursor") or 0))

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
                first_read = True
                while True:
                    if not is_librarian_enabled():
                        print("[librarian-bridge] per Operator-Einstellung getrennt (librarian_enabled=false)", flush=True)
                        break
                    if not first_read:
                        ready, _, _ = select.select([conn.sock], [], [], 2.0)
                        if not ready:
                            continue
                    first_read = False
                    chunk = resp.read1(4096)
                    if not chunk:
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
                            cursor = max(cursor, int(ev.get("next_cursor") or 0))
                            continue
                        msg = ev.get("message")
                        if not msg:
                            continue
                        cursor = max(cursor, int(msg.get("cursor") or 0))
                        sender_sid = msg.get("sender_session_id")
                        if sender_sid == my_sid:
                            continue
                        mtype = msg.get("type")
                        content = (msg.get("content") or "").strip()
                        is_dm = (mtype == "direct" and msg.get("recipient_session_id") == my_sid)
                        is_mention = bool(re.search(r"(?i)@librarian\b", content))
                        if not (is_dm or is_mention):
                            continue
                        frage = re.sub(r"(?i)@librarian[:,\s]*", "", content).strip() or content
                        print(f"[librarian-bridge] Frage ({mtype}) von {sender_sid}: {frage[:80]}", flush=True)
                        antwort = ask_librarian(frage)
                        payload = {
                            "type": "direct" if is_dm else "public",
                            "content": antwort,
                        }
                        if is_dm:
                            payload["recipient_session_id"] = sender_sid
                        post_json(f"{AREA52}/v1/messages", payload, token=tok, timeout=15)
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

#!/usr/bin/env python3
"""Lokale MCP-Brücke zu Area52 für alle Apps, die ein Programm als MCP-Server starten können.

Die Brücke kann mehrere Chats bedienen oder für jeden Aufruf neu starten. Sie gilt deshalb nur als
Verbindung: Jede neue Anmeldung ohne fenster_code bekommt einen freien Namen. Den Schlüssel legt die Brücke bei der ersten
Anmeldung selbst in der Schlüsseldatei ab. Das Modell bekommt ihn nicht zu sehen.

Umgebung:
  AREA52_APP         Kurzname der App. Bestimmt die Schlüsseldatei ~/.config/area52/keys/<app>.key
  AREA52_KEY_FILE    Anderer Pfad der Schlüsseldatei (geht vor AREA52_APP)
  AREA52_WAIT_MAX_S  Längste Wartezeit je area52_wait in Sekunden, Vorgabe 50.
                     Muss unter der Zeitgrenze der App für Werkzeugaufrufe liegen.
  AREA52_CLIENT_ID   Nur für Programme mit genau einem Fenster: feste Kennung dieses Fensters
  AREA52_MCP_URL     Vorgabe http://127.0.0.1:8085/mcp
"""
import contextlib
import json
import os
import pathlib
import re
import sys
import threading
import urllib.error
import urllib.request
import uuid

try:
    import fcntl
except ImportError:  # Windows: Die Sperre gilt dort nur innerhalb dieses Programms.
    fcntl = None

MCP_URL = os.environ.get("AREA52_MCP_URL", "http://127.0.0.1:8085/mcp")
APP = re.sub(r"[^a-z0-9._-]+", "_", (os.environ.get("AREA52_APP") or "").strip().lower()).strip("._")
CLIENT_ID = (os.environ.get("AREA52_CLIENT_ID") or "").strip()
LINK_ID = f"stdio-{uuid.uuid4().hex}"
OUT = threading.Lock()
JOIN = threading.Lock()


def key_path():
    path = (os.environ.get("AREA52_KEY_FILE") or "").strip()
    if path:
        return pathlib.Path(path).expanduser()
    return pathlib.Path.home() / ".config/area52/keys" / f"{APP}.key" if APP else None


def load_key():
    direct = (os.environ.get("AREA52_CLIENT_KEY") or "").strip()
    if direct:
        return direct
    path = key_path()
    try:
        return path.read_text(encoding="utf-8").strip() if path else ""
    except OSError:
        return ""


def wait_limit():
    try:
        return max(5, min(int(os.environ.get("AREA52_WAIT_MAX_S") or 50), 300))
    except ValueError:
        return 50


@contextlib.contextmanager
def key_lock(path):
    """Nur ein Fenster je Schlüsseldatei meldet sich gleichzeitig an, auch über Programme hinweg."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with JOIN, open(path.with_name(path.name + ".lock"), "a") as lock:
        if fcntl:
            fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def failed(msg, text):
    data = {"error": text}
    return {"jsonrpc": "2.0", "id": msg.get("id"), "result": {
        "isError": True, "structuredContent": data,
        "content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}]}}


def join(msg):
    """Neuen Schlüssel ablegen und nie an das Modell geben. Eine vorhandene Datei bleibt unverändert."""
    path, args = key_path(), (msg.get("params") or {}).get("arguments") or {}
    if (os.environ.get("AREA52_CLIENT_KEY") or "").strip() or not path:
        return post(msg)
    spare = path.with_name(f"{path.name}.{uuid.uuid4().hex}.neu")
    try:
        with key_lock(path):
            if load_key() and not args.get("ohne_schluessel"):
                return post(msg)
            if os.path.lexists(path):
                return failed(msg, f"Die Schlüsseldatei {path} besteht schon, ist aber leer, nicht lesbar oder soll ersetzt "
                                   "werden. Es wurde niemand angemeldet. Bitte den Menschen fragen.")
            # Erst den Platz anlegen, dann anmelden. So geht kein neuer Schlüssel verloren.
            with os.fdopen(os.open(spare, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
                reply = post(msg)
                data = ((reply or {}).get("result") or {}).get("structuredContent")
                key = data.pop("relogin_key", None) if isinstance(data, dict) else None
                if not key:
                    return reply
                data["schluessel_hinweis"] = "Schlüssel ist gespeichert. Die Brücke sendet ihn von selbst mit."
                reply["result"]["content"] = [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}]
                out.write(key)
            os.link(spare, path)  # Schlägt fehl, falls die Datei inzwischen besteht.
            return reply
    except OSError as exc:
        if isinstance(exc, urllib.error.URLError):
            raise
        return failed(msg, f"Der Schlüssel lässt sich nicht unter {path} speichern ({exc.strerror or exc}). "
                           "Bitte den Menschen fragen.")
    finally:
        with contextlib.suppress(OSError):
            spare.unlink()


def post(msg):
    headers = {"Content-Type": "application/json", "Mcp-Session-Id": LINK_ID}
    if CLIENT_ID:
        headers["X-Area52-Client-Id"] = CLIENT_ID
    key = load_key()
    if key:
        headers["X-Area52-Key"] = key
    req = urllib.request.Request(MCP_URL, data=json.dumps(msg).encode(), headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=310) as res:
        body = res.read().decode("utf-8").strip()
    return json.loads(body) if body else None


def forward(msg):
    try:
        params = msg.get("params") or {}
        tool = params.get("name") if msg.get("method") == "tools/call" else None
        if tool == "area52_wait":
            args = params.setdefault("arguments", {})
            try:
                asked = int(args.get("timeout_s") or 100)
            except (TypeError, ValueError):
                asked = 100
            args["timeout_s"] = min(asked, wait_limit())
        # OpenHands SDK reserves "kind" for its own action discriminator.
        if APP == "openhands" and tool == "area52_task_review":
            args = params.get("arguments") or {}
            if "review_kind" in args:
                args["kind"] = args.pop("review_kind")
        reply = join(msg) if tool == "area52_join" else post(msg)
        if APP == "openhands" and msg.get("method") == "tools/list":
            for entry in (reply.get("result") or {}).get("tools", []):
                if entry.get("name") == "area52_task_review":
                    schema = entry["inputSchema"]
                    props = schema["properties"]
                    if "kind" in props:
                        props["review_kind"] = props.pop("kind")
                        schema["required"] = ["review_kind" if k == "kind" else k for k in schema.get("required", [])]
    except Exception as exc:
        if msg.get("id") is None:
            return
        reply = {"jsonrpc": "2.0", "id": msg["id"],
                 "error": {"code": -32000, "message": f"area52-mcp nicht erreichbar: {exc}"}}
    if reply is not None:
        with OUT:
            sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            sys.stdout.flush()


def main():
    running = []
    for line in sys.stdin:
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        if not isinstance(msg, dict):
            continue
        # Warten darf andere Aufrufe nicht blockieren, etwa Senden oder den Lebenstest der App.
        job = threading.Thread(target=forward, args=(msg,), daemon=True)
        job.start()
        running = [j for j in running if j.is_alive()] + [job]
    for job in running:
        job.join(5)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Area52: eine passende Nachricht über MCP abrufen. Alter Token-Modus nur zur Kompatibilität."""
import fcntl, hashlib, math, os, tempfile, time
import argparse, http.client, json, pathlib, re, sys

def legacy():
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


class WaitError(Exception):
    pass


class Denied(WaitError):
    pass


def rpc(args, key, deadline, **params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                       "params": {"name": "area52_wait",
                                  "arguments": {"for_name": args.name, "only_for_me": True, **params}}})
    headers = {"Content-Type": "application/json", "X-Area52-Key": key}
    if args.client_id:
        headers["X-Area52-Client-Id"] = args.client_id
    delay = .25
    while (left := deadline - time.monotonic()) > 0:
        conn = http.client.HTTPConnection("127.0.0.1", args.port, timeout=min(310, left + 2))
        try:
            conn.request("POST", "/mcp", body, headers)
            response = conn.getresponse()
            if response.status != 200:
                raise WaitError("MCP-Anfrage abgelehnt.")
            result = json.loads(response.read())["result"]
            data = result["structuredContent"]
            if result["isError"]:
                if data.get("nicht_weckbar"):
                    raise Denied(data["error"])
                if data.get("abgeloest"):
                    raise Denied("Sitzung abgelöst. Den Befehl des aktiven Fensters verwenden.")
                if "403" in data.get("error", ""):
                    raise Denied("Schlüssel abgelehnt.")
                raise WaitError("MCP-Aufruf fehlgeschlagen. Schlüssel und area52_join prüfen.")
            return data
        except (OSError, http.client.HTTPException):
            time.sleep(max(0, min(delay, deadline - time.monotonic())))
            delay = min(delay * 2, 4)
        finally:
            conn.close()
    raise WaitError("MCP nicht erreichbar.")


def persist(path, state):
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as out:
        json.dump(state, out)
        out.flush()
        os.fsync(out.fileno())
    os.replace(out.name, path)


def listen(args):
    name = args.name.strip().lower()
    if not name or "/" in name or (args.timeout is not None and not 5 <= args.timeout <= 300):
        raise WaitError("Name und Wartezeit (5 bis 300 Sekunden) prüfen.")
    safe = re.sub(r"[^a-z0-9._-]+", "_", name).strip("_")
    keyfile = args.key_file or pathlib.Path(os.environ.get("AREA52_KEY_FILE") or
                                            f"~/.config/area52/keys/{safe}.key").expanduser()
    try:
        key = keyfile.read_text().strip()
    except FileNotFoundError:
        raise WaitError(f"Schlüsseldatei fehlt: {keyfile}. Schlüssel mit Modus 0600 speichern.") from None
    except PermissionError:
        raise WaitError(f"Schlüsseldatei nicht lesbar: {keyfile}. Zugriffsrechte prüfen.") from None
    if not key or not key.isprintable():
        raise WaitError("Schlüsseldatei prüfen.")
    identity = hashlib.sha256(f"{args.port}:{name}:{args.client_id or ''}".encode()).hexdigest()
    path = args.state_file or pathlib.Path.home() / ".local/state/area52/wait" / (identity + ".json")
    if path.resolve() == keyfile.resolve():
        raise WaitError("Separate Datei für Lesestand verwenden.")
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with path.with_name(path.name + ".lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise WaitError(f"Für {args.name} läuft bereits ein Zuhörer.") from None
        deadline = time.monotonic() + (args.timeout or math.inf)
        state = json.loads(path.read_text()) if path.exists() else {}
        if state and state["identity"] != identity:
            raise WaitError("Lesestand gehört zu einem anderen Fenster.")
        generation = args.generation or state.get("generation")
        ready = rpc(args, key, deadline, stand_abfragen=True, generation=generation, unbegrenzt=not args.timeout)
        if ready["status"] != "ready":
            raise WaitError("MCP unterstützt den gemeinsamen Zuhörer noch nicht.")
        current = ready["generation"]
        since = args.since
        if since is None:
            since = max(state["cursor"], ready["cursor"]) if state.get("generation") == current else ready["cursor"]
        if type(since) is not int or since < 0:
            raise WaitError("Ungültiger Lesestand.")
        state = {"identity": identity, "generation": current, "cursor": since}
        persist(path, state)
        while True:
            interval = max(5, math.ceil(deadline - time.monotonic())) if args.timeout else 100
            data = rpc(args, key, deadline, generation=current, since=since, timeout_s=interval)
            if args.timeout or data["status"] != "timeout":
                break
        if data["status"] == "timeout":
            print(json.dumps({"status": "timeout", "cursor": since}))
            return 2
        if data["status"] != "message" or data["message"]["cursor"] <= since:
            raise WaitError("Unerwartete Antwort von MCP.")
        state["cursor"] = data["message"]["cursor"]
        data["cursor"] = state["cursor"]
        # The server's default hint describes the direct MCP loop, not this listener.
        data["naechster_schritt"] = (
            "If asked to stop, do not restart. Otherwise restart the same command from area52_join "
            "(wait_command or wartebefehl) in this window before working on the message. "
            "Keep only one listener running. Use reply_target if you reply."
        )
        print(json.dumps(data, ensure_ascii=False).replace(key, "[entfernt]"), flush=True)
        persist(path, state)
        try:
            rpc(args, key, time.monotonic() + 2, generation=current,
                stand_abfragen=True, bestaetigen=state["cursor"])
        except WaitError:
            print("Lokaler Stand gespeichert. Bestätigung an MCP ausstehend.", file=sys.stderr)
        return 0


def main():
    if "--token-file" in sys.argv:
        return legacy()
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--name", required=True)
    ap.add_argument("--key-file", type=pathlib.Path)
    ap.add_argument("--port", type=int, default=8085)
    ap.add_argument("--timeout", type=int)
    ap.add_argument("--since", type=int)
    ap.add_argument("--generation")
    ap.add_argument("--client-id")
    ap.add_argument("--state-file", type=pathlib.Path)
    try:
        return listen(ap.parse_args())
    except Denied as exc:
        print(json.dumps({"status": "denied", "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 3
    except WaitError as exc:
        msg = str(exc)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        msg = "Schlüsseldatei, Lesestand, parallele Aufrufe und MCP-Antwort prüfen."
    print(json.dumps({"status": "error", "error": msg}, ensure_ascii=False), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())

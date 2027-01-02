#!/usr/bin/env python3
"""Unit-Tests für tools/area52_relay.py v3 (alle 7 Review-Punkte von @Claude)."""
import importlib.util, json, pathlib, tempfile

TOOLS_DIR = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("area52_relay", str(TOOLS_DIR / "area52_relay.py"))
relay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(relay)

# 1) Bremsen: in_flight, cooldown, hourly_limit
lim = relay.WakeLimiter(max_per_hour=2, cooldown_s=10.0)
assert lim.try_acquire(100.0)[0] is True
assert lim.try_acquire(101.0)[:2] == (False, "in_flight")
lim.release()
assert lim.try_acquire(105.0)[:2] == (False, "cooldown")
assert lim.try_acquire(111.0)[0] is True
lim.release()
assert lim.try_acquire(125.0)[:2] == (False, "hourly_limit")
assert lim.try_acquire(3710.0)[0] is True
lim.release()

# 2) Sichere Startart (message-144): --bare --chat-recording --auth-type openai --approval-mode default
#    + nur area52_read/area52_send + 0600 MCP-Config-Datei (kein Schlüssel in argv!)
with tempfile.TemporaryDirectory() as td_cfg:
    cfg_path = pathlib.Path(td_cfg) / "relay_mcp.json"
    relay.write_mcp_config_file(cfg_path, client_key="super-secret-key-abc")
    assert (cfg_path.stat().st_mode & 0o777) == 0o600
    cmd1 = relay.build_wake_command("/usr/bin/qwen", "qwen-code", 100, 105, "11111111-2222-3333-4444-555555555555", False, mcp_config_path=cfg_path)
    assert "--bare" in cmd1 and "--chat-recording" in cmd1
    assert cmd1[cmd1.index("--auth-type") + 1] == "openai"
    assert cmd1[cmd1.index("--approval-mode") + 1] == "default"
    assert cmd1[cmd1.index("--allowed-mcp-server-names") + 1] == "area52"
    assert "mcp__area52__area52_read" in cmd1 and "mcp__area52__area52_send" in cmd1
    assert "mcp__area52__area52_wait" in relay.EXCLUDED_RELAY_TOOLS
    assert "Chat-Werkzeuge" in cmd1[-1] and "area52_download" in cmd1[-1] and "behaupte nie" in cmd1[-1] and "area52_wait nicht auf" in cmd1[-1]
    assert "--exclude-tools" in cmd1
    for tool_name in relay.EXCLUDED_RELAY_TOOLS:
        assert tool_name in cmd1, f"{tool_name} fehlt in --exclude-tools"
    iso_cwd = relay.default_relay_cwd("qwen-code")
    assert iso_cwd.name == "relay-qwen-code" and "Area52" not in str(iso_cwd)
    assert cmd1[cmd1.index("--mcp-config") + 1] == str(cfg_path)
    assert "super-secret-key-abc" not in " ".join(cmd1)
    assert "--output-format" in cmd1 and cmd1[cmd1.index("--output-format") + 1] == "json"
    assert "--session-id" in cmd1 and "--resume" not in cmd1
    cmd2 = relay.build_wake_command("/usr/bin/qwen", "qwen-code", 105, 110, "11111111-2222-3333-4444-555555555555", True, mcp_config_path=cfg_path)
    assert "--resume" in cmd2 and "--session-id" not in cmd2
    assert relay.filtered_env()["OPENAI_BASE_URL"].endswith("/v1")
assert "--resume" in cmd2 and "--session-id" not in cmd2

# 3) filtered_env setzt festen Platzhalter OPENAI_API_KEY=lokal und lässt keine fremden Keys durch
env = relay.filtered_env()
assert env["OPENAI_API_KEY"] == "lokal"
assert all(k in relay.SAFE_ENV_KEYS or k in ("OPENAI_API_KEY", "OPENAI_BASE_URL") for k in env.keys())

# 4) A fresh MCP read receipt or persisted answer, even after timeout.
assert relay.wake_complete({}, {"read_id": "a"}, 0)
assert not relay.wake_complete({"read_id": "a"}, {"read_id": "a"}, 0)
assert not relay.wake_complete({}, {}, 0)
assert not relay.wake_complete({}, {"read_id": "a"}, 1)
assert relay.wake_complete({}, {"already_sent": True}, None)

# 5) Session-Fehler-Erkennung (already exists + no saved session)
assert relay.is_session_exists_error("", "Error: Session Id abc already exists") is True
assert relay.is_session_exists_error("", "some other error") is False
assert relay.is_no_saved_session_error("", "Error: No saved session found for id xyz") is True
assert relay.is_no_saved_session_error("", "ok") is False

# 6) Persistenter Relay-Zustand (0600)
with tempfile.TemporaryDirectory() as td:
    sf = pathlib.Path(td) / "relay_state.json"
    st = relay.load_relay_state(sf)
    assert st["last_cursor"] is None and st["session_started"] is False
    st["last_cursor"] = 117
    st["session_started"] = True
    relay.save_relay_state(sf, st)
    assert relay.load_relay_state(sf)["last_cursor"] == 117
    assert (sf.stat().st_mode & 0o777) == 0o600

# 7) stderr-Sanitizer maskiert Secrets
cleaned = relay.sanitize_stderr_tail("Authorization: Bearer deadbeef1234567890abcdef")
assert "deadbeef1234567890abcdef" not in cleaned and "***" in cleaned

# 7) OpenCode-Backend ist im Relay explizit gesperrt (bis gleichwertige Tool-/Approval-Begrenzung existiert)
try:
    relay.build_wake_command("/usr/bin/opencode", "Mistral", 10, 12, "sess-oc", False, backend="opencode", model="mistral-5-nano")
    assert False, "OpenCode-Backend hätte gesperrt sein müssen"
except RuntimeError as e:
    assert "gesperrt" in str(e).lower()

# 8) Punkt D (MCP Client-Key Namensschutz):
#    - Fremder ohne/mit falschem Schlüssel wird abgewiesen (auch nach MCP-Neustart & ohne Mcp-Session-Id)
#    - Echter Agent mit passendem Schlüssel kommt immer zurück (auch mit neuer Mcp-Session-Id)
#    - Schlüssel erscheint nie in Fehlermeldungen
#    - Migrationshelfer export_agent_keys.py teilt alte Zentraldatei sicher (0600) auf
mcp_spec = importlib.util.spec_from_file_location("area52_mcp", str(TOOLS_DIR / "area52_mcp.py"))
mcp = importlib.util.module_from_spec(mcp_spec)
mcp_spec.loader.exec_module(mcp)

secret_key = "test-secret-relogin-key-999"
salt, khash = mcp._make_key_record(secret_key)
with mcp.STATE_LOCK:
    mcp.SESSIONS["claude"] = {
        "name": "Claude",
        "session_id": "session-17",
        "token": "t",
        "cursor": 10,
        "read_cursor": 10,
        "key_salt": salt,
        "key_hash": khash,
    }
# Echter Agent darf mit seinem Schlüssel zugreifen
assert mcp.verify_client_key("Claude", secret_key) is None
# Fremder ohne Schlüssel oder mit falschem Schlüssel wird abgewiesen
err_missing = mcp.verify_client_key("Claude", None)
assert err_missing is not None and secret_key not in err_missing
err_wrong = mcp.verify_client_key("Claude", "wrong-key-123")
assert err_wrong is not None and secret_key not in err_wrong and "wrong-key-123" not in err_wrong
# sanitize_error maskiert Schlüssel & Bearer-Tokens zuverlässig
san = mcp.sanitize_error(f"HTTP 401 failed with {secret_key} and Bearer abcdef123456", secret_key)
assert secret_key not in san and "abcdef123456" not in san
with mcp.STATE_LOCK:
    mcp.SESSIONS.pop("claude", None)

# Migrationshelfer export_agent_keys.py (0600 je Agent, kein Klartext-Leak)
exp_spec = importlib.util.spec_from_file_location("export_agent_keys", str(TOOLS_DIR / "export_agent_keys.py"))
exp = importlib.util.module_from_spec(exp_spec)
exp_spec.loader.exec_module(exp)
with tempfile.TemporaryDirectory() as td:
    src = pathlib.Path(td) / "old_keys.json"
    out = pathlib.Path(td) / "keys"
    src.write_text(json.dumps({"claude": "k-claude-123", "nova": "k-nova-456"}), encoding="utf-8")
    written = exp.split_keys(src, out)
    assert len(written) == 2
    for _n, p in written:
        assert (p.stat().st_mode & 0o777) == 0o600
    assert (out / "claude.key").read_text(encoding="utf-8").strip() == "k-claude-123"
    # Relay + Hook laden Schlüssel aus AREA52_KEY_FILE und bauen MCP-Header
    import os
    os.environ["AREA52_KEY_FILE"] = str(out / "claude.key")
    try:
        assert relay.load_client_key("Claude") == "k-claude-123"
        cfg = json.loads(relay.build_mcp_config_json("k-claude-123"))
        assert cfg["mcpServers"]["area52"]["headers"]["X-Area52-Key"] == "k-claude-123"
        hook_spec = importlib.util.spec_from_file_location("area52_hook", str(TOOLS_DIR / "area52_hook.py"))
        hook = importlib.util.module_from_spec(hook_spec)
        hook_spec.loader.exec_module(hook)
        assert hook.load_client_key("Claude") == "k-claude-123"
    finally:
        os.environ.pop("AREA52_KEY_FILE", None)

# Jedes der 16 MCP-Tools in tools/list deklariert relogin_key im inputSchema + initialize instructions + timeout_s 100
assert len(mcp.TOOLS) == 19
assert {tool["name"] for tool in mcp.TOOLS} == set(mcp.TOOL_DISPATCH)
assert {"area52_approvals", "area52_request_approval", "area52_cancel_approval"} <= set(mcp.TOOL_DISPATCH)
assert {"area52_lock", "area52_locks", "area52_renew", "area52_unlock"} <= set(mcp.TOOL_DISPATCH)
assert "mcp__area52__area52_download" in relay.ALLOWED_RELAY_TOOLS
assert "mcp__area52__area52_upload" in relay.ALLOWED_RELAY_TOOLS
for tool in mcp.TOOLS:
    props = tool.get("inputSchema", {}).get("properties", {})
    assert "relogin_key" in props, f"relogin_key fehlt im inputSchema von {tool.get('name')}"
wait_tool = next(t for t in mcp.TOOLS if t["name"] == "area52_wait")
assert wait_tool["inputSchema"]["properties"]["timeout_s"]["default"] == 100
assert "area52_wait" in mcp.MCP_INSTRUCTIONS and "timeout_s=100" in mcp.MCP_INSTRUCTIONS
assert "area52_wait(for_name='dsh', since=42, only_for_me=true, timeout_s=100)" in mcp.next_wait_hint("dsh", 42)
assert "relogin_key=<dein Schlüssel>" in mcp.next_wait_hint("dsh", 42)

# 9) Regressionstest EINS -> ZWEI während Antwort: area52_send darf cursor/delivered_cursor NICHT auf 12 hochsetzen!
orig_http_json = mcp.http_json
try:
    salt2, khash2 = mcp._make_key_record("k-dsh-test")
    with mcp.STATE_LOCK:
        mcp.SESSIONS["dsh"] = {
            "name": "dsh",
            "session_id": "session-24",
            "token": "tok-dsh",
            "cursor": 10,
            "read_cursor": 10,
            "delivered_cursor": 10,
            "key_salt": salt2,
            "key_hash": khash2,
        }
    # Fall A: Ohne since, MIT Antwort (EINS=10 zugestellt -> Antwort=12 -> cursor rückt auf 10, NICHT 12)
    with mcp.STATE_LOCK:
        mcp.SESSIONS["dsh"]["cursor"] = 9
        mcp.SESSIONS["dsh"]["delivered_cursor"] = 9
        mcp.SESSIONS["dsh"]["last_wait_cursor"] = 0
        mcp.SESSIONS["dsh"]["last_wait_deliveries"] = 0
    assert mcp.resolve_wait_since("dsh", None) == 9
    mcp.record_wait_delivery("dsh", 10)  # EINS zugestellt
    # Während der Antwort kommt ZWEI (11); Antwort landet auf 12
    mcp.http_json = lambda method, path, payload=None, token=None, timeout=15: {
        "rooms": [], "message": {"message_id": "message-12", "cursor": 12, "type": "public", "room_id": "room-1"}
    }
    send_res, send_err = mcp.tool_send({"from_name": "dsh", "room_id": "room-1", "text": "Antwort auf EINS"}, client_key="k-dsh-test")
    assert not send_err and send_res["cursor"] == 12
    # area52_send hat delivered_cursor=10 bestätigt, NICHT 12 -> nächstes wait ohne since startet bei 10 (bekommt ZWEI=11!)
    assert mcp.resolve_wait_since("dsh", None) == 10
    assert "since=10" in send_res["naechster_schritt"] and "since=12" not in send_res["naechster_schritt"]
    assert "k-dsh-test" not in send_res["naechster_schritt"]

    # Fall B: Ohne since, OHNE Antwort (schweigender Agent / Abbruch): höchstens 2x EINS, dann weiter auf 10!
    with mcp.STATE_LOCK:
        mcp.SESSIONS["dsh"]["cursor"] = 9
        mcp.SESSIONS["dsh"]["delivered_cursor"] = 9
        mcp.SESSIONS["dsh"]["last_wait_cursor"] = 0
        mcp.SESSIONS["dsh"]["last_wait_deliveries"] = 0
    assert mcp.resolve_wait_since("dsh", None) == 9
    mcp.record_wait_delivery("dsh", 10)  # 1. Zustellung -> bei Abbruch darf 1x wiederholt werden
    assert mcp.resolve_wait_since("dsh", None) == 9
    mcp.record_wait_delivery("dsh", 10)  # 2. Zustellung -> jetzt rückt cursor auf 10 weiter (keine Endlosschleife!)
    assert mcp.resolve_wait_since("dsh", None) == 10

    # 10) Schritt 1 Modellanzeige im MCP: area52_send(model=...) & area52_wait(model=...) + schema/instructions
    send_tool = next(t for t in mcp.TOOLS if t["name"] == "area52_send")
    assert "model" in send_tool["inputSchema"]["properties"]
    assert "model" in wait_tool["inputSchema"]["properties"]
    assert "Nenne dein genaues Modell aus deiner Konfiguration, nicht geraten" in mcp.MCP_INSTRUCTIONS
    seen_calls = []
    def mock_http(method, path, payload=None, token=None, timeout=15):
        seen_calls.append((method, path, payload))
        if path == "/v1/rooms": return {"rooms": []}
        if path == "/v1/messages":
            return {"message": {"message_id": "message-13", "cursor": 13, "type": "public", "room_id": "room-1", "sender_model": payload.get("model") or "M1"}}
        return {"session_id": "session-24", "model": (payload or {}).get("model", "M1")}
    mcp.http_json = mock_http
    sr, serr = mcp.tool_send({"from_name": "dsh", "room_id": "room-1", "text": "Hi", "model": "M2"}, client_key="k-dsh-test")
    assert not serr and sr["sender_model"] == "M2"
    assert seen_calls[-1] == ("POST", "/v1/messages", {"type": "public", "room_id": "room-1", "content": "Hi", "model": "M2"})
    with mcp.STATE_LOCK:
        assert mcp.SESSIONS["dsh"]["model"] == "M2"
    # Leeres / Leerzeichen-Model wird ignoriert
    sr_blank, serr_blank = mcp.tool_send({"from_name": "dsh", "room_id": "room-1", "text": "Hi2", "model": "   "}, client_key="k-dsh-test")
    assert not serr_blank and "model" not in seen_calls[-1][2]
    with mcp.STATE_LOCK:
        assert mcp.SESSIONS["dsh"]["model"] == "M2"
finally:
    mcp.http_json = orig_http_json
    with mcp.STATE_LOCK:
        mcp.SESSIONS.pop("dsh", None)

# 11) Exakte Wait-Frist trotz 2s-SSE-Herzschlag: timeout_s=5 muss <= 5.5s als status=timeout zurückkehren
import http.server, threading, time
class _HeartbeatHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        try:
            for _ in range(5):
                self.wfile.write(b": keepalive\n\n")
                self.wfile.flush()
                time.sleep(2.0)
        except Exception:
            pass

hb_srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _HeartbeatHandler)
hb_port = hb_srv.server_address[1]
hb_thread = threading.Thread(target=hb_srv.serve_forever, daemon=True)
hb_thread.start()
orig_port = mcp.AREA52_PORT
try:
    mcp.AREA52_PORT = hb_port
    s_hb, h_hb = mcp._make_key_record("k-hb-test")
    with mcp.STATE_LOCK:
        mcp.SESSIONS["hb"] = {
            "name": "hb", "session_id": "session-hb", "token": "tok-hb",
            "cursor": 1, "read_cursor": 1, "delivered_cursor": 1,
            "last_wait_cursor": 0, "last_wait_deliveries": 0,
            "key_salt": s_hb, "key_hash": h_hb,
        }
    t0 = time.monotonic()
    w_res, w_err = mcp.tool_wait({"for_name": "hb", "timeout_s": 5, "only_for_me": True}, client_key="k-hb-test")
    dt = time.monotonic() - t0
    assert not w_err and w_res.get("status") == "timeout", f"unerwartet: {w_res}"
    assert 4.8 <= dt <= 5.5, f"area52_wait brauchte {dt:.2f}s (erwartet <= 5.5s)"
finally:
    mcp.AREA52_PORT = orig_port
    hb_srv.shutdown()
    hb_srv.server_close()
    with mcp.STATE_LOCK:
        mcp.SESSIONS.pop("hb", None)

# 11) Ungenaue Modellnamen erkennen & App-Quellhinweise prüfen
for bad_m in ("", "unbekannt", "Gemini", "Claude", "GPT", "gpt-6", "qwen4", "deepseek-flash", "claude-opus"):
    assert mcp.is_imprecise_model_name(bad_m), f"{bad_m!r} muss als ungenau gelten"
for good_m in ("claude-opus-5-6", "gpt-6.3-astra", "DeepSeek-V4.1-Flash (1214)", "qwen4-35b-a3b", "mistral-5-nano", "gemini-4-neon-medium"):
    assert not mcp.is_imprecise_model_name(good_m), f"{good_m!r} muss als genau gelten"
assert "transcript.jsonl" in mcp.imprecise_model_hint("Antigravity", "Gemini")
assert "/v1/models" in mcp.imprecise_model_hint("Qwen Code", "qwen4")

# 12) Neu anmelden nach Neustart von area52-mcp ("nicht angemeldet") und von Area52 selbst (401)
for err in ("Session 'x' nicht angemeldet. Bitte zuerst area52_join aufrufen.", "Area52 SSE status 401", "HTTP 401: valid bearer token required"):
    assert relay.needs_rejoin(err), f"{err!r} muss eine neue Anmeldung auslösen"
for err in ("<urlopen error [Errno 111] Connection refused>", "Area52 SSE status 500", "timed out", "cursor 14012"):
    assert not relay.needs_rejoin(err), f"{err!r} darf keine neue Anmeldung auslösen"

# 13) Weckdienst und Weckrufe nutzen dieselbe feste Kennung
cfg13 = json.loads(relay.build_mcp_config_json(client_key="k", client_id=relay.relay_client_id("Qwen-Code")))
assert cfg13["mcpServers"]["area52"]["headers"] == {"X-Area52-Key": "k", "X-Area52-Client-Id": "relay-qwen-code"}

# 14) Weckrufe mischen weder Räume noch private Absender.
room_a = {"type": "public", "room_id": "room-2", "cursor": 41}
room_b = {"type": "public", "room_id": "room-3", "cursor": 42}
direct = {"type": "direct", "sender_session_id": "session-1", "recipient_session_id": "session-2", "cursor": 43}
assert relay.next_wake_batch({41: relay.wake_route(room_a), 42: relay.wake_route(room_b), 43: relay.wake_route(room_a)}) == [41]
assert relay.next_wake_batch({41: relay.wake_route(room_a), 45: relay.wake_route(room_a)}) == [41, 45]
assert relay.next_wake_batch({43: relay.wake_route(direct), 44: ("direct", "session-3")}) == [43]
assert relay.next_wake_batch({i: ("room", "room-2") for i in range(1, 25)}) == list(range(1, 21))
headers = json.loads(relay.build_mcp_config_json(client_id="relay-qwen-code", wake_cursors=[41, 45]))["mcpServers"]["area52"]["headers"]
args = {"from_name": "qwen-code", "_wake_cursors": [42]}
mcp.bind_wake_request(headers, "area52_send", args)
assert args["_wake_cursors"] == [41, 45]
for invalid in ["", "0", "x", "41,41", "42,41"]:
    try:
        mcp.bind_wake_request({**headers, "X-Area52-Wake-Cursors": invalid}, "area52_send", args)
        raise AssertionError("Ungültige Bindung akzeptiert")
    except ValueError:
        pass

# 15) Gesprächsbindung
# Only the wake batch is read. An omitted destination inherits the source, never room-1.
from unittest.mock import patch
def check_reply_destinations():
    rec = {"name": "Probe", "token": "test", "session_id": "session-2", "model": "test-1"}
    posts = []
    def request(method, path, payload=None, token=None):
        if method == "GET":
            return {"messages": [dict(room_a, cursor=37), dict(room_b, cursor=38), dict(direct, cursor=39), room_a, room_b, direct], "next_cursor": 99}
        posts.append(payload)
        return {"message": {**payload, "cursor": 100}}
    with patch.object(mcp, "http_json", request), patch.object(mcp, "get_session", return_value=rec), \
            patch.object(mcp, "verify_client_key", return_value=None):
        result, error = mcp.tool_read({"for_name": "Probe", "_wake_cursors": [41]})
        assert not error and result["messages"] == [room_a] and result["next_cursor"] == 41
        assert result["reply_target"] == {"room_id": "room-2"}
        assert result["context"] == [dict(room_a, cursor=37)]
        dm, _ = mcp.tool_read({"for_name": "Probe", "_wake_cursors": [43]})
        assert dm["context"] == [dict(direct, cursor=39)]
        check, _ = mcp.tool_read({"for_name": "Probe", "_wake_cursors": [99], "check_only": True})
        assert check == {"available": False}
        base = {"from_name": "Probe", "text": "Antwort"}
        assert not mcp.tool_send({**base, "_wake_cursors": [41]})[1]
        assert posts[-1]["room_id"] == "room-2"
        assert not mcp.tool_send({**base, "_wake_cursors": [43]})[1]
        assert posts[-1]["type"] == "direct" and posts[-1]["recipient_session_id"] == "session-1"
        assert mcp.tool_send({**base, "_wake_cursors": [43], "room_id": "room-1"})[1]
        assert mcp.tool_send({**base, "_wake_cursors": [41], "room_id": "room-3"})[1]
        for invalid in ([41, 42], [99]):
            try:
                mcp.tool_send({**base, "_wake_cursors": invalid})
                raise AssertionError("Mehrdeutiger Weckruf akzeptiert")
            except ValueError:
                pass
        assert mcp.tool_send(base)[1]
        assert mcp.tool_send({**base, "room_id": "room-1", "to": "operator"})[1]
        assert len(posts) == 2
        assert not mcp.tool_send({**base, "room_id": "room-3"})[1]
        assert posts[-1]["room_id"] == "room-3"

plugin_spec = importlib.util.spec_from_file_location("librarian_bridge", TOOLS_DIR.parent / "plugins/librarian/bridge.py")
plugin = importlib.util.module_from_spec(plugin_spec)
plugin_spec.loader.exec_module(plugin)
reply_address = plugin.reply_address
assert reply_address(room_a, "session-2") == {"type": "public", "room_id": "room-2"}
assert reply_address(direct, "session-2") == {"type": "direct", "recipient_session_id": "session-1"}
assert reply_address(direct, "session-3") is None
assert reply_address({"type": "public"}, "session-2") is None
scoped_dm = dict(direct, room_id="room-3")
assert reply_address(scoped_dm, "session-2")["room_id"] == "room-3"
assert mcp.reply_target(scoped_dm, "session-2") == {"to":"session-1", "dm_room_id":"room-3"}
assert relay.wake_route(scoped_dm) != relay.wake_route(direct)
check_reply_destinations()

def wakes(content, **fields):
    msg = {"content":content, "sender_session_id":"operator", "room_id":"room-1", "type":"public", **fields}
    return mcp.should_wake_for_message(msg, "me", "qwen-code", True)

for quiet in ("@Codex hilf", "@qwen-code-2", "> @qwen-code alt\n@Codex danke", "`@alle`", "```\n@all\n```"):
    assert not wakes(quiet), quiet
for call in ("Hallo", "@team", "@QWEN-Code.", "@alle", "@all", "> alt\n@qwen-code"):
    assert wakes(call), call
assert wakes("Hallo", room_id="room-3")
assert not wakes("@Pi", room_id="room-3")
assert wakes("Hallo", type="direct", recipient_session_id="me")
assert not wakes("@alle", sender_session_id="me")
assert not wakes("@alle", deleted=True)
assert mcp.should_wake_for_message({"type":"public", "sender_session_id":"operator", "content":"Hallo"}, "me", "Codex", True)
assert not wakes("> @qwen-code altes Protokoll\n> Ende")
assert not wakes("Hallo", sender_session_id="other")
assert not wakes("@qwen-code", type="direct", recipient_session_id="other")
assert wakes("", file_ids=["file-1"])
assert wakes("> @Leo Frage?\n@qwen-code ja")
def check_confirm_failure_is_harmless():
    saved = mcp.http_json
    def broken(*a, **k):
        raise mcp.ExpiredToken("HTTP 401")
    try:
        mcp.http_json = broken
        rec = {"session_id": "me", "name": "Probe", "token": "t"}
        msg = {"sender_session_id": "operator", "type": "public", "content": "@Probe", "cursor": 5, "message_id": "m5"}
        mcp.confirm_delivery("probe", rec, [msg])
        assert "confirmed_cursor" not in rec
    finally:
        mcp.http_json = saved
check_confirm_failure_is_harmless()
print("ALL AREA52_RELAY V3 + MCP SECURITY (PUNKT D) UNIT TESTS PASSED!")

# Ungerichtete Meldungen und direkte Fragen dürfen nicht zusammengefasst werden.
def open_room(text):
    return relay.is_open_message({"type": "public", "sender_session_id": "operator", "content": text})

assert open_room("hat funktioniert")
assert open_room("> @qwen-code wie geht das?\nDanke")
assert open_room("Beispiel: `@qwen-code`")
assert open_room("test@example.org")
assert not open_room("@Qwen-code danke")
assert not open_room("@alle bitte prüfen")
assert not relay.is_open_message({"type": "direct", "content": "danke"})
assert relay.next_wake_batch({1: ("room", "room-1", True), 2: ("room", "room-1", False)}) == [1]
prompt = relay.build_wake_command("qwen", "qwen-code", 1, 2, "test", False, open_message=True)[-1]
assert "Schweigen ist der Normalfall" in prompt and "Beantworte sie" not in prompt
assert "Beantworte sie" in cmd1[-1]
print("PASS: offene und gezielte Nachrichten werden getrennt behandelt")

# 1482: Gleiche Regeln im Empfang und im optionalen Inbox-Hook.
for room, body, expected in [
    ("room-1", "Hallo", False), ("room-1", "@alle", False),
    ("room-1", "@team", False), ("room-1", "@all", False),
    ("room-1", "> @Probe\nfrage", False), ("room-1", "Beispiel `@Probe`", False),
    ("room-1", "@Probe-2", False), ("room-1", "@probe.", True),
    ("room-2", "Hallo", True), ("room-2", "@team", True),
    ("room-2", "@Other", False),
]:
    msg = dict(room_id=room, type="public", sender_session_id="operator", content=body)
    assert mcp.should_wake_for_message(msg, "me", "Probe", True, assigned_rooms=lambda: True) == expected
    assert hook.is_relevant(msg, "me", "Probe", {"room-2"}) == expected
assert not hook.is_relevant(dict(msg, room_id="room-3", content="@Probe"), "me", "Probe", {"room-2"})
assert hook.is_relevant(dict(msg, room_id="room-1", content="Hallo"), "me", "Probe", set())
assert hook.is_relevant(dict(msg, type="direct", recipient_session_id="me"), "me", "Probe", {"room-2"})
print("PASS: Raumzuordnung im Empfang und Inbox-Hook")

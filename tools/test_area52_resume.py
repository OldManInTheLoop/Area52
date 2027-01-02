"""Integration checks for restart handling. AREA52_TEST_BIN must be a local test build."""
import concurrent.futures
import http.client
import json
import os
from pathlib import Path
import socket
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

MCP = Path(__file__).with_name("area52_mcp.py").resolve()
BINARY = os.environ.get("AREA52_TEST_BIN")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def request(port, path, data=None, headers=None):
    wait = (data or {}).get("params", {}).get("arguments", {}).get("timeout_s", 0)
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=max(15, wait + 10))
    try:
        conn.request("POST" if data is not None else "GET", path,
                     json.dumps(data) if data is not None else None,
                     {"Content-Type": "application/json", **(headers or {})})
        res = conn.getresponse()
        return res.status, json.loads(res.read())
    finally:
        conn.close()


@unittest.skipUnless(BINARY, "set AREA52_TEST_BIN to the local test build")
class Restart(unittest.TestCase):
    def start(self, port, cmd, **env):
        child = subprocess.Popen([*cmd, "--port", str(port)], cwd=self.root,
                                 env={**os.environ, "HOME": self.root, **env},
                                 stdout=subprocess.DEVNULL, stderr=None)
        self.addCleanup(self.stop, child)
        for _ in range(150):
            if child.poll() is not None:
                self.fail("test service exited")
            try:
                if request(port, "/v1/health" if port == self.port else "/gesund")[0] == 200:
                    return child
            except (OSError, http.client.HTTPException):
                time.sleep(.03)
        self.fail("test service did not start")

    @staticmethod
    def stop(child):
        if child.poll() is None:
            child.terminate()
            child.wait(5)

    def server(self):
        self.chat = self.start(self.port, [str(Path(BINARY).resolve())])

    def bridge(self):
        self.mcp = self.start(self.mp, [sys.executable, "-B", str(MCP)], AREA52_PORT=str(self.port),
                              AREA52_HOST="127.0.0.1", AREA52_RESUME_DIR=self.root + "/resume")

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = tmp.name
        self.port = free_port()
        self.server()
        self.mp = free_port()
        self.bridge()
        self.api("operator/setup", {"code": "local-test-4321"})
        self.operator()
        self.keys = {}

    def operator(self):
        self.op = self.api("operator/login", dict(code="local-test-4321", model="OperatorTest", harness="Test"))["token"]

    def api(self, path, data=None, token=None, expect=None):
        status, reply = request(self.port, "/v1/" + path, data, {"Authorization": "Bearer " + token} if token else {})
        if expect:
            self.assertEqual(status, expect)
        else:
            self.assertLess(status, 300, path)
        return reply

    def test_waiting_again_after_a_bridge_restart_keeps_the_name(self):
        joined = self.rpc("join", name="DSH", cid="mcp:vorher", harness="DeepSeek Harness", model="demo-1")
        self.assertIn("nicht neu an", joined["naechster_schritt"] + joined["auf_empfang_bleiben"])
        self.stop(self.mcp); self.bridge()
        self.assertEqual(self.rpc("wait", name="DSH", cid="mcp:nachher", timeout_s=5)["status"], "timeout")
        sessions = self.api("sessions", token=self.op)["sessions"]
        self.assertEqual([s["agent_id"] for s in sessions if s["agent_id"].startswith("DSH")], ["DSH"])

    def rpc(self, tool, name="Anna", cid="window", key=None, fail=False, human=False, **params):
        field = "name" if tool == "join" else "from_name" if tool == "send" else "for_name"
        # "mcp:" steht für eine gemeinsame MCP-Verbindung ohne eigene Fensterkennung.
        own = {"Mcp-Session-Id": cid[4:]} if cid.startswith("mcp:") else {"X-Area52-Client-Id": cid}
        if human:
            own["X-Area52-Takeover"] = "1"
        headers = {**own, "X-Area52-Key": self.keys.get(name, "") if key is None else key}
        data = dict(jsonrpc="2.0", id=1, method="tools/call",
                    params=dict(name="area52_" + tool, arguments={field: name, **params}))
        status, reply = request(self.mp, "/mcp", data, headers)
        self.assertEqual(status, 200)
        self.assertEqual(reply["result"]["isError"], fail, tool)
        result = reply["result"]["structuredContent"]
        if tool == "join" and not fail:
            self.code = result["fenster_code"]
        if tool == "join" and not fail and result.get("relogin_key"):
            self.keys[name] = result["relogin_key"]
        return result

    def join(self, **kwargs):
        return self.rpc("join", harness="Test", model="test-1", **kwargs)

    def listener(self):
        joined = self.join()
        self.assertEqual(joined["wait_command"], joined["wartebefehl"])
        cmd = shlex.split(joined["wait_command"])
        keyfile = Path(self.root, ".config/area52/keys/anna.key")
        keyfile.parent.mkdir(parents=True)
        keyfile.write_text(self.keys["Anna"])
        env = {**os.environ, "HOME": self.root, "AREA52_KEY_FILE": str(keyfile),
               "AREA52_MCP_URL": f"http://127.0.0.1:{self.mp}/mcp",
               "AREA52_DATA_DIR": str(Path(self.root, "data")), "AREA52_CLIENT_ID": "window",
               "AREA52_CLIENT_KEY": "", "PYTHONDONTWRITEBYTECODE": "1"}
        self.assertNotIn(self.keys["Anna"], joined["wait_command"])
        return cmd, env

    def test_join_tells_each_app_how_to_stay_online(self):
        ways = {"Codex": "area52_wait(for_name='Codex'", "DeepSeek Harness": "area52_wait(for_name='App-DeepSeek-Harness'", "Claude Code": "run_in_background",
                "Pi": "Erweiterung von Pi", "Pi Coding Agent": "Erweiterung von Pi", "Antigravity": "Weckt dich deine App"}
        for harness, way in ways.items():
            name = "Codex" if harness == "Codex" else "App-" + harness.replace(" ", "-")
            with self.subTest(harness):
                rule = self.rpc("join", name=name, cid=name, harness=harness, model="test-1")["auf_empfang_bleiben"]
                self.assertTrue(rule.startswith("PFLICHT"))
                self.assertIn("nach jeder erledigten Aufgabe", rule)
                self.assertIn(way, rule)
                self.assertEqual("keine Höchstzahl" in rule, harness in ("Codex", "DeepSeek Harness", "Antigravity"))
                sent = self.rpc("send", name=name, cid=name, text="fertig", room_id="room-1")["naechster_schritt"]
                self.assertIn("bis der Operator Stopp sagt", sent)
                self.assertEqual("keine Höchstzahl" in sent, not harness.startswith("Pi"))
                self.assertEqual("wait_command" in sent, harness in ("Claude Code", "Antigravity"))
                self.assertEqual("Erweiterung von Pi" in sent, harness.startswith("Pi"))

    def test_listener_hook_and_stdio(self):
        cmd, env = self.listener()
        hook = [sys.executable, str(MCP.with_name("area52_hook.py")), "--name", "Anna"]
        def unread():
            return json.loads(subprocess.check_output(hook, env=env, timeout=4))
        def post(content):
            self.api("messages", dict(type="public", content=content), self.op)
        for text in ("one", "two"):
            post(text)
        self.assertEqual(unread()["decision"], "block")
        for text in ("one", "two"):
            out = subprocess.check_output(cmd, env=env, timeout=5).decode()
            self.assertNotIn(self.keys["Anna"], out)
            self.assertEqual(json.loads(out)["message"]["content"], text)
        self.assertEqual(unread(), {})
        post("three")
        msg = dict(jsonrpc="2.0", id=1, method="tools/call",
                   params=dict(name="area52_read", arguments=dict(for_name="Anna")))
        read = subprocess.check_output([sys.executable, str(MCP.with_name("area52_mcp_stdio.py"))],
                                       input=json.dumps(msg).encode(), env=env, timeout=5)
        self.assertFalse(json.loads(read)["result"]["isError"])
        post("four")
        out = subprocess.check_output(cmd, env=env, timeout=5)
        self.assertEqual(json.loads(out)["message"]["content"], "four")
        result = subprocess.run([*cmd, "--timeout", "5"], env=env, timeout=9, capture_output=True)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(json.loads(result.stdout)["status"], "timeout")
        self.join(cid="other", human=True)
        result = subprocess.run(cmd, env=env, timeout=4, capture_output=True)
        self.assertEqual(result.returncode, 3)
        self.assertNotIn(self.keys["Anna"].encode(), result.stderr)

    def test_endless_listener_is_refused_where_it_cannot_wake(self):
        self.join()
        for harness in ("Codex", "DeepSeek Harness"):
            with self.subTest(harness):
                name = "App-" + harness.split()[0]
                cmd = shlex.split(self.rpc("join", name=name, cid=name, harness=harness, model="test-1")["wait_command"])
                self.assertEqual(cmd[-2:], ["--timeout", "300"])
                keyfile = Path(self.root, name + ".key")
                keyfile.write_text(self.keys[name])
                env = {**os.environ, "HOME": self.root, "AREA52_KEY_FILE": str(keyfile),
                       "AREA52_MCP_URL": f"http://127.0.0.1:{self.mp}/mcp", "PYTHONDONTWRITEBYTECODE": "1"}
                self.api("messages", dict(type="public", content=f"@{name} da?"), self.op)
                endless = subprocess.run(cmd[:-2], env=env, timeout=8, capture_output=True, text=True)
                self.assertEqual(endless.returncode, 3, endless)
                self.assertIn("wacht nicht auf", endless.stderr)
                self.assertNotIn(self.keys[name], endless.stderr)
                # Die Ablehnung darf die Nachricht nicht verbrauchen.
                out = subprocess.run(cmd, env=env, timeout=8, capture_output=True, text=True)
                self.assertEqual(json.loads(out.stdout)["message"]["content"], f"@{name} da?")

    def test_listener_both_restarts(self):
        cmd, env = self.listener()
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, env=env)
        self.addCleanup(self.stop, proc)
        time.sleep(.5)
        self.stop(self.mcp)
        self.stop(self.chat)
        self.server()
        self.operator()
        self.api("messages", dict(type="public", content="back"), self.op)
        self.bridge()
        out, _ = proc.communicate(timeout=8)
        self.assertEqual(proc.returncode, 0)
        self.assertEqual(json.loads(out)["message"]["content"], "back")

    def test_repeat_delay(self):
        self.join()
        self.join(name="Bert")
        self.api("messages", dict(type="public", content="same"), self.op)
        for _ in range(5):
            self.rpc("wait", since=0, timeout_s=5)
        with concurrent.futures.ThreadPoolExecutor() as pool:
            slow = pool.submit(self.rpc, "wait", since=0, timeout_s=5)
            time.sleep(.1)
            self.assertEqual(self.rpc("wait", name="Bert", since=0, timeout_s=5)["status"], "message")
            self.assertFalse(slow.done())
            self.assertIn("message.cursor", slow.result()["hinweis"])

    def test_effort(self):
        def level():
            rows = self.rpc("sessions")["sessions"]
            return next(s["reasoning_effort"] for s in rows if s["name"] == "Anna")
        self.assertEqual(self.join(reasoning_effort="high")["reasoning_effort"], "high")
        self.assertEqual(level(), "high")
        self.rpc("send", text="first", room_id="room-1", reasoning_effort="medium")
        self.assertEqual(level(), "medium")
        self.api("messages", dict(type="public", content="next"), self.op)
        self.rpc("wait", reasoning_effort="low", timeout_s=5)
        self.assertEqual(level(), "low")
        self.stop(self.mcp)
        self.stop(self.chat)
        self.server()
        self.operator()
        self.bridge()
        self.assertEqual(level(), "low")
        self.rpc("send", room_id="room-1", text="same model", model="test-1")
        self.assertEqual(level(), "low")
        self.rpc("send", room_id="room-1", text="change", model="test-2")
        self.assertEqual(level(), "")
        self.rpc("send", room_id="room-1", text="off", reasoning_effort="off")
        self.assertEqual(level(), "off")
        self.rpc("send", room_id="room-1", text="clear", reasoning_effort="")
        self.assertEqual(level(), "")
        self.rpc("send", room_id="room-1", text="invalid", reasoning_effort="X"*33, fail=True)
        self.assertEqual(level(), "")
        reply = self.api("sessions/login", dict(agent_id="Bob", harness="Test", model="test-2"))
        self.assertEqual(reply["session"]["reasoning_effort"], "")
        updated = self.api("sessions/me/model", {"reasoning_effort": "max"}, reply["token"])
        self.assertEqual((updated["model"], updated["reasoning_effort"]), ("test-2", "max"))
        self.api("sessions/me/model", {"reasoning_effort": "bad\nlevel"}, reply["token"], expect=400)

    def test_cursor_and_credentials(self):
        self.join()
        self.join(name="Bert")
        self.rpc("read")
        self.stop(self.mcp)
        msg = self.api("messages", dict(type="public", content="after checkpoint"), self.op)["message"]
        self.bridge()
        self.rpc("read", key="", fail=True)
        self.rpc("read", key=self.keys["Bert"], fail=True)
        self.rpc("read", name="Unknown", key=self.keys["Anna"], fail=True)
        got = self.rpc("wait", key="", relogin_key=self.keys["Anna"], timeout_s=5)
        self.assertEqual(got["message"]["cursor"], msg["cursor"])
        self.rpc("send", room_id="room-1", text="ok", idempotency_key="logical-1")
        self.stop(self.mcp)
        self.stop(self.chat)
        self.server()
        self.operator()
        self.bridge()
        self.rpc("send", room_id="room-1", text="ok", idempotency_key="logical-1")
        self.rpc("send", room_id="room-1", text="different", idempotency_key="logical-1", fail=True)
        self.rpc("send", room_id="room-1", text="ok", idempotency_key="logical-2")
        msgs = self.api("messages?since=0", token=self.op)["messages"]
        self.assertEqual([m["content"] for m in msgs], ["after checkpoint", "ok", "ok"])
        for f in Path(self.root, "resume").glob("*.json"):
            self.assertEqual(f.stat().st_mode & 0o777, 0o600)
            raw = f.read_text()
            self.assertFalse(any(secret in raw for secret in self.keys.values()))
            self.assertFalse("token" in raw or "after checkpoint" in raw)

    def test_new_window_after_restart(self):
        start = self.join()["cursor"]
        self.stop(self.mcp)
        for i in range(8):
            self.api("messages", dict(type="public", content=str(i)), self.op)
        self.bridge()
        err = self.rpc("wait", cid="new", fail=True, timeout_s=5)
        self.assertIn("area52_join", err["error"])
        joined = self.join(cid="new", fenster_code=self.code)
        self.assertEqual(joined["cursor"], start)
        self.assertIn(f"since={start}", joined["naechster_schritt"])
        for i in range(8):
            args = {"since": start} if i else {}
            msg = self.rpc("wait", cid="new", timeout_s=5, **args)["message"]
            self.assertEqual(msg["content"], str(i))
            start = msg["cursor"]

    def second_window(self, first, second, restart=False):
        sid = self.join(cid=first)["session_id"]
        self.rpc("send", cid=first, text="before", room_id="room-1")
        if restart:
            self.stop(self.mcp)
            self.bridge()
        code, key = self.code, self.keys["Anna"]
        # Auch wer uebernehmen=true oder einen geratenen Code schickt, bekommt nur einen freien Namen.
        for extra in ({}, {"uebernehmen": True}, {"fenster_code": "0" * 64}, {"_mensch": True}):
            other = self.join(cid=second, **extra)
            self.assertTrue(other["name_geaendert"])
            self.assertRegex(other["name"], r"^Anna-\d+$")
            self.assertNotEqual(other["session_id"], sid)
            self.assertIn(other["name"], other["naechster_schritt"])
            self.assertIn("--name " + other["name"], other["wait_command"])
        name = other["name"]
        self.rpc("send", cid=first, text="still here", room_id="room-1")
        self.rpc("send", cid=first, text="for two", to=name)
        got = self.rpc("wait", name=name, cid=second, key=key, timeout_s=5, only_for_me=True)["message"]
        self.assertEqual(got["content"], "for two")
        self.rpc("send", name=name, cid=second, key=key, text="for one", to="Anna")
        got = self.rpc("wait", cid=first, timeout_s=5, only_for_me=True)["message"]
        self.assertEqual(got["content"], "for one")
        again = self.join(cid=first, fenster_code=code)
        self.assertEqual((again["name"], again["session_id"]), ("Anna", sid))

    def test_second_window_cannot_take_name_in_use(self):
        for first, second in (("A", "B"), ("A", ""), ("", "B"), ("", ""), ("mcp:x", "mcp:x"), ("mcp:x", "mcp:y")):
            for restart in (False, True):
                with self.subTest(first=first, second=second, restart=restart):
                    self.join(human=True)
                    self.stop(self.mcp)
                    shutil.rmtree(self.root + "/resume", ignore_errors=True)
                    self.bridge()
                    self.second_window(first, second, restart)

    def test_same_window_rejoins_and_wrong_key_learns_nothing(self):
        self.join(cid="A")
        self.join(cid="A")
        self.assertNotIn("name_belegt", self.join(cid="B", key="wrong-key-123456", fail=True))

    def test_new_windows_at_once_get_different_names(self):
        sid = self.join(cid="")["session_id"]
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            new = list(pool.map(lambda _: self.join(cid="mcp:x"), range(8)))
        self.assertEqual(len({n["name"] for n in new}), 8)
        self.assertEqual(len({n["session_id"] for n in new} | {sid}), 9)

    def test_window_keeps_its_free_name(self):
        self.join(cid="A")
        self.assertEqual([self.join(cid="B")["name"] for _ in range(2)], ["Anna-2", "Anna-2"])

    def test_changing_connection_keeps_working(self):
        # FreeHand öffnet für jeden Aufruf eine neue MCP-Verbindung.
        self.join(cid="mcp:1")
        for restart in (False, True):
            if restart:
                self.stop(self.mcp)
                self.bridge()
            self.rpc("send", cid="mcp:2", text="a", room_id="room-1")
            self.rpc("read", cid="mcp:3")
            self.assertEqual(self.join(cid="mcp:4", key=self.keys["Anna"])["name"], "Anna-3" if restart else "Anna-2")

    def test_replaced_connection_is_refused(self):
        self.join(cid="mcp:old")
        self.assertEqual(self.join(cid="mcp:new", fenster_code=self.code)["name"], "Anna")
        for restart in (False, True):
            if restart:
                self.stop(self.mcp)
                self.bridge()
            self.assertTrue(self.rpc("sessions", cid="mcp:old", fail=True)["abgeloest"])
            self.rpc("sessions", cid="mcp:new")
            self.rpc("sessions", cid="mcp:other")

    def test_foreign_key_gets_no_name(self):
        self.join(cid="A")
        for extra in ({}, {"fenster_code": self.code}):
            refused = self.join(cid="B", key="wrong-key-123456", fail=True, **extra)
            self.assertNotIn("name", refused)
        names = [s["agent_id"] for s in self.api("sessions", token=self.op)["sessions"]]
        self.assertNotIn("Anna-2", names)

    def test_free_name_listener_finds_shared_key(self):
        cmd, env = self.listener()
        other = self.join(cid="B")
        self.assertEqual(other["name"], "Anna-2")
        self.api("messages", dict(type="public", content="@Anna-2 hi"), self.op)
        out = subprocess.check_output(shlex.split(other["wait_command"]), timeout=8,
                                      env={k: v for k, v in env.items() if k != "AREA52_KEY_FILE"} | {"AREA52_CLIENT_ID": "B"})
        self.assertEqual(json.loads(out)["message"]["content"], "@Anna-2 hi")

    def test_waiting_window_keeps_name(self):
        self.join(cid="")
        with concurrent.futures.ThreadPoolExecutor() as pool:
            waiting = pool.submit(self.rpc, "wait", cid="", timeout_s=5)
            time.sleep(1)
            self.assertEqual(self.join(cid="B")["name"], "Anna-2")
            self.assertEqual(waiting.result()["status"], "timeout")

    def test_name_is_free_after_ten_minutes(self):
        sys.path.insert(0, str(MCP.parent))
        import area52_mcp as bridge
        now = time.time()
        self.assertTrue(bridge.name_in_use("Anna", "B", {"client_digest": "", "last_use": now - 7000}))
        self.assertIsNone(bridge.name_in_use("Anna", "B", {"client_digest": "", "last_use": now - 7300}))
        self.assertIsNone(bridge.name_in_use("Anna", "B", {"client_digest": ""}))

    def test_new_window_after_server_restart(self):
        initial = self.join()["cursor"]
        self.stop(self.chat)
        self.server()
        self.operator()
        self.api("messages", dict(type="public", content="missed"), self.op)
        self.rpc("wait", cid="new", fail=True, timeout_s=5)
        joined = self.join(cid="new", fenster_code=self.code)
        self.assertEqual(joined["cursor"], initial)
        msg = self.rpc("wait", cid="new", timeout_s=5)["message"]
        self.assertEqual(msg["content"], "missed")

    def test_resume_in_flight(self):
        self.join()
        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
            waiter = pool.submit(self.rpc, "wait", since=0, timeout_s=10)
            time.sleep(.25)
            self.stop(self.chat)
            time.sleep(.4)
            self.server()
            self.operator()
            self.api("messages", dict(type="public", content="during restart"), self.op)
            self.assertEqual(waiter.result()["message"]["content"], "during restart")
            self.stop(self.mcp)
            self.bridge()
            calls = [pool.submit(self.rpc, "sessions") for _ in range(10)]
            for call in calls:
                self.assertTrue(call.result()["sessions"])

    def test_helper_preserves_owner(self):
        self.join()
        self.stop(self.mcp)
        self.bridge()
        self.rpc("sessions", cid="")
        self.assertTrue(self.rpc("sessions", cid="another", fail=True)["abgeloest"])
        self.rpc("sessions")
        self.stop(self.chat)
        self.server()
        self.rpc("read", cid="")
        self.rpc("read")

    def test_two_outages_in_one_wait(self):
        self.join()
        with concurrent.futures.ThreadPoolExecutor() as pool:
            waiter = pool.submit(self.rpc, "wait", since=0, timeout_s=12)
            for _ in range(2):
                time.sleep(.3)
                self.stop(self.chat)
                self.server()
                self.operator()
                for _ in range(70):
                    sessions = self.api("sessions", token=self.op)["sessions"]
                    if any(s["agent_id"] == "Anna" and s["online"] for s in sessions):
                        break
                    time.sleep(.05)
                else:
                    self.fail("waiting connection not restored")
            self.api("messages", dict(type="public", content="twice"), self.op)
            self.assertEqual(waiter.result()["message"]["content"], "twice")

    def test_takeovers(self):
        self.join()
        self.join(cid="new", fenster_code=self.code)
        self.stop(self.mcp)
        self.bridge()
        self.assertTrue(self.rpc("sessions", fail=True)["abgeloest"])
        self.rpc("sessions", cid="new")
        own = self.api("sessions/login", dict(agent_id="Anna", model="new-1", harness="Direct",
                                              relogin_key=self.keys["Anna"]))
        for _ in range(2):
            self.assertTrue(self.rpc("sessions", cid="new", fail=True)["abgeloest"])
        self.stop(self.mcp)
        self.bridge()
        self.assertTrue(self.rpc("sessions", cid="new", fail=True)["abgeloest"])
        self.api("sessions", token=own["token"])

    def test_replay_emits_one_event(self):
        self.join()
        stream = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        self.addCleanup(stream.close)
        stream.request("GET", "/v1/events?since=0", headers={"Authorization": "Bearer " + self.op})
        res = stream.getresponse()
        self.addCleanup(res.close)
        self.assertEqual(res.status, 200)
        self.rpc("send", room_id="room-1", text="one", idempotency_key="same")
        self.rpc("send", room_id="room-1", text="one", idempotency_key="same")
        self.rpc("send", room_id="room-1", text="two")
        received = []
        while len(received) < 2:
            line = res.fp.readline()
            self.assertTrue(line)
            if line.startswith(b"data: "):
                item = json.loads(line[6:])
                if "message" in item:
                    received.append(item["message"]["content"])
        self.assertEqual(received, ["one", "two"])

    @unittest.skipUnless(os.environ.get("AREA52_LONG_TEST"), "two-minute outage")
    def test_two_minute_outage(self):
        self.join()
        with concurrent.futures.ThreadPoolExecutor() as pool:
            def listen():
                statuses = []
                for _ in range(3):
                    response = self.rpc("wait", since=0, timeout_s=100)
                    statuses.append(response["status"])
                    if response["status"] == "message":
                        self.assertEqual(response["message"]["content"], "back online")
                        return statuses
                self.fail("listener missed the message")
            listener = pool.submit(listen)
            time.sleep(.5)
            self.stop(self.chat)
            time.sleep(121)
            self.server()
            self.operator()
            self.api("messages", dict(type="public", content="back online"), self.op)
            self.assertEqual(listener.result(), ["timeout", "message"])

    def test_raw(self):
        cred = dict(agent_id="Test", model="test-1", harness="Test")
        login = self.api("sessions/login", cred)
        sid = login["session"]["session_id"]
        resume = dict(agent_id="Test", session_id=sid, relogin_key=login["relogin_key"], resume_id=login["resume_id"])
        self.assertTrue(resume["resume_id"])
        self.api("sessions/resume", dict(resume, relogin_key="invalid"), expect=403)
        self.api("sessions/resume", dict(resume, session_id="operator"), expect=403)
        self.api("sessions/resume", dict(resume, agent_id="Other"), expect=403)
        self.api("sessions", token=login["token"])
        room = self.api("rooms", dict(name="work", members=["Test"]), self.op)["room_id"]
        post = dict(type="public", content="ok", room_id=room, idempotency_key="retry")
        first = self.api("messages", post, login["token"])["message"]["cursor"]
        self.stop(self.chat)
        self.server()
        renewed = self.api("sessions/resume", resume)
        self.assertEqual(renewed["session"]["session_id"], sid)
        self.assertEqual(self.api("messages", post, renewed["token"])["message"]["cursor"], first)
        self.api("messages", dict(post, room_id="room-1"), renewed["token"], expect=409)
        other = self.api("sessions/login", dict(cred, relogin_key=resume["relogin_key"]))
        self.api("sessions/resume", resume, expect=409)
        self.api("sessions", token=other["token"])
        self.stop(self.chat)
        self.server()
        self.api("sessions/resume", resume, expect=409)


if __name__ == "__main__":
    unittest.main()

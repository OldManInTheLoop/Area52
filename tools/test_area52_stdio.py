"""Prüft die lokale MCP-Brücke. AREA52_TEST_BIN muss ein lokaler Testbau sein."""
import json
import os
from pathlib import Path
import queue
import subprocess
import sys
import threading
import time
import unittest

sys.path.insert(0, str(Path(__file__).parent))
import test_area52_resume as base

BRIDGE = Path(__file__).with_name("area52_mcp_stdio.py").resolve()


class Window:
    """Ein App-Fenster startet die Brücke als eigenes Programm."""

    def __init__(self, test, **env):
        clean = {k: v for k, v in os.environ.items() if not k.startswith("AREA52_")}
        self.proc = subprocess.Popen([sys.executable, "-B", str(BRIDGE)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     text=True, env={**clean, "HOME": test.root, "AREA52_APP": "Demo App",
                                                     "AREA52_MCP_URL": f"http://127.0.0.1:{test.mp}/mcp", **env})
        self.out, self.n = queue.Queue(), 0
        threading.Thread(target=lambda: [self.out.put(json.loads(x)) for x in self.proc.stdout], daemon=True).start()
        test.addCleanup(self.close)

    def close(self):
        if self.proc.poll() is None:
            self.proc.stdin.close()
            self.proc.wait(10)
        self.proc.stdout.close()

    def start(self, method, **params):
        self.n += 1
        self.proc.stdin.write(json.dumps(dict(jsonrpc="2.0", id=self.n, method=method, params=params)) + "\n")
        self.proc.stdin.flush()
        return self.n

    def tool(self, name, /, **args):
        number = self.start("tools/call", name="area52_" + name, arguments=args)
        reply = self.out.get(timeout=12)
        assert reply["id"] == number, reply
        return reply["result"]["structuredContent"]

    def join(self, name="Demo"):
        return self.tool("join", name=name, harness="Demo App", model="demo-1")


@unittest.skipUnless(base.BINARY, "set AREA52_TEST_BIN to the local test build")
class Stdio(unittest.TestCase):
    start, stop, server, bridge = base.Restart.start, staticmethod(base.Restart.stop), base.Restart.server, base.Restart.bridge
    setUp, operator, api = base.Restart.setUp, base.Restart.operator, base.Restart.api

    def key(self):
        return Path(self.root, ".config/area52/keys/demo_app.key")

    def test_openhands_review_kind(self):
        win = Window(self, AREA52_APP="openhands")
        for bridge, field in [(win, "review_kind"), (Window(self), "kind")]:
            bridge.start("tools/list")
            tools = bridge.out.get(timeout=10)["result"]["tools"]
            review = next(t for t in tools if t["name"] == "area52_task_review")
            schema = review["inputSchema"]
            self.assertIn(field, schema["required"])
            self.assertEqual(schema["properties"][field]["enum"], ["gelesen", "ausgefuehrt"])
            self.assertNotIn("kind" if field == "review_kind" else "review_kind", schema["properties"])
        win.join()
        mid = win.tool("send", from_name="Demo", room_id="room-1", text="Review")["message_id"]
        task = dict(for_name="Demo", message_id=mid)
        win.tool("task", **task, status="claimed", owner="Demo")
        stand = win.tool("task_stand", **task, stand="test")
        review = win.tool("task_review", **task, stand_id=stand["stand_entry"]["stand_id"],
                          review_kind="gelesen", result="pass", evidence="Test")
        self.assertEqual(review["review_entry"]["kind"], "gelesen")

    def test_key_is_kept_and_hidden(self):
        joined = Window(self).join()
        self.assertTrue(joined["ok"])
        self.assertNotIn("relogin_key", joined)
        self.assertEqual(self.key().stat().st_mode & 0o777, 0o600)
        self.assertNotIn(self.key().read_text().strip(), json.dumps(joined))

    def agents(self):
        return {s["agent_id"] for s in self.api("sessions", token=self.op)["sessions"]} - {"operator"}

    def test_unusable_key_file_registers_nobody(self):
        self.key().parent.mkdir(parents=True)
        self.key().write_text("")
        self.assertIn("error", Window(self).join())
        self.assertEqual((self.key().read_text(), self.agents()), ("", set()))
        self.key().unlink()
        self.key().parent.chmod(0o500)
        self.addCleanup(self.key().parent.chmod, 0o700)
        self.assertIn("error", Window(self).join())
        self.assertEqual(self.agents(), set())

    def test_existing_key_is_not_replaced(self):
        win = Window(self)
        win.join()
        key = self.key().read_text()
        refused = win.tool("join", name="Neu", harness="Demo App", model="demo-1", ohne_schluessel=True)
        self.assertIn("error", refused)
        self.assertNotIn("relogin_key", refused)
        self.assertEqual((self.key().read_text(), self.agents()), (key, {"Demo"}))

    def test_first_starts_at_once_share_one_key(self):
        wins = [Window(self) for _ in range(5)]
        for win in wins:
            win.start("tools/call", name="area52_join", arguments=dict(name="Demo", harness="Demo App", model="demo-1"))
        joined = [w.out.get(timeout=12)["result"]["structuredContent"] for w in wins]
        self.assertEqual({j["name"] for j in joined}, {"Demo", "Demo-2", "Demo-3", "Demo-4", "Demo-5"})
        self.assertFalse(any("relogin_key" in j for j in joined))
        for win, j in zip(wins, joined):
            win.tool("read", for_name=j["name"])
        self.assertEqual(sorted(f.name for f in self.key().parent.iterdir()), ["demo_app.key", "demo_app.key.lock"])

    def test_app_that_restarts_the_bridge_for_each_call(self):
        def call(tool, **args):
            win = Window(self)
            try:
                return win.tool(tool, **args)
            finally:
                win.close()
        names = [call("join", name="FreeHand", harness="FreeHand", model="demo-1")["name"] for _ in range(2)]
        self.assertEqual(names, ["FreeHand", "FreeHand-2"])
        call("send", from_name=names[1], to=names[0], text="hallo")
        self.assertEqual(call("wait", for_name=names[0], only_for_me=True, timeout_s=5)["message"]["content"], "hallo")
        self.assertNotIn("error", call("read", for_name=names[1]))

    def acks(self):
        state = json.loads(Path(self.root, "data/area52.json").read_text())
        names = {s["session_id"]: s["agent_id"] for s in state["sessions"]}
        return {(a["message_id"], names[s]) for a in state["acks"] for s in a["session_ids"]}

    def test_only_delivered_personal_messages_are_confirmed(self):
        win = Window(self); demo = win.join(); win.join(); op = self.op
        def say(text, **to):
            body = {"type": "public", "room_id": "room-1", "content": text, **to}
            return self.api("messages", body, op)["message"]["message_id"]
        early = say("@Demo erste"); self.assertEqual(self.acks(), set())
        newest = say("@Demo zweite"); say("offen für alle"); say("@Demo-2 nicht du")
        win.tool("read", for_name="Demo", since=0)
        self.assertEqual(self.acks(), {(newest, "Demo")})
        self.assertNotIn((early, "Demo"), self.acks())
        asked = win.tool("send", from_name="Demo-2", to="Demo", text="@Demo von einem Agenten")["message_id"]
        self.assertEqual(win.tool("wait", for_name="Demo", timeout_s=5)["message"]["message_id"], asked)
        self.assertEqual(self.acks(), {(newest, "Demo")})
        direct = say("nur du", type="direct", room_id=None, recipient_session_id=demo["session_id"])
        self.assertEqual(win.tool("wait", for_name="Demo", since=self.cursor(asked), timeout_s=5)["message"]["message_id"], direct)
        self.assertEqual(self.acks(), {(newest, "Demo"), (direct, "Demo")})

    def cursor(self, message_id):
        state = json.loads(Path(self.root, "data/area52.json").read_text())
        return next(m["cursor"] for m in state["messages"] if m["message_id"] == message_id)

    def test_windows_share_the_entry_but_not_the_name(self):
        one, two = Window(self), Window(self)
        self.assertEqual(one.join()["name"], "Demo")
        self.assertEqual(two.join()["name"], "Demo-2")
        two.tool("send", from_name="Demo-2", to="Demo", text="hallo")
        got = one.tool("wait", for_name="Demo", only_for_me=True, timeout_s=10)
        self.assertEqual(got["message"]["content"], "hallo")

    def test_chats_sharing_one_bridge_get_their_own_names(self):
        win = Window(self)
        first, second = win.join(), win.join()
        self.assertEqual((first["name"], second["name"]), ("Demo", "Demo-2"))
        self.assertNotEqual(first["session_id"], second["session_id"])
        win.tool("send", from_name="Demo-2", to="Demo", text="hallo")
        got = win.tool("wait", for_name="Demo", only_for_me=True, timeout_s=5)
        self.assertEqual(got["message"]["content"], "hallo")
        again = win.tool("join", name="Demo", harness="Demo App", model="demo-1", fenster_code=first["fenster_code"])
        self.assertEqual((again["name"], again["session_id"]), ("Demo", first["session_id"]))
        win.tool("read", for_name="Demo-2")

    def test_waiting_blocks_nothing_and_stays_below_limit(self):
        win = Window(self, AREA52_WAIT_MAX_S="5")
        since = win.join()["cursor"]
        began = time.monotonic()
        wait = win.start("tools/call", name="area52_wait", arguments=dict(for_name="Demo", since=since, timeout_s=100))
        ping = win.start("ping")
        self.assertEqual(win.out.get(timeout=3), {"jsonrpc": "2.0", "id": ping, "result": {}})
        reply = win.out.get(timeout=9)
        self.assertEqual((reply["id"], reply["result"]["structuredContent"]["status"]), (wait, "timeout"))
        self.assertLess(time.monotonic() - began, 8)

    def test_unreachable_service_gives_an_error(self):
        win = Window(self, AREA52_MCP_URL="http://127.0.0.1:1/mcp")
        win.start("tools/list")
        self.assertIn("nicht erreichbar", win.out.get(timeout=5)["error"]["message"])

    def test_http_follows_the_standard(self):
        for asked, given in (("2025-03-26", "2025-03-26"), ("2024-11-05", "2024-11-05"), ("2099-01-01", "2025-06-18")):
            reply = base.request(self.mp, "/mcp", dict(jsonrpc="2.0", id=1, method="initialize",
                                                       params=dict(protocolVersion=asked)))[1]
            self.assertEqual(reply["result"]["protocolVersion"], given)
        self.assertEqual(base.request(self.mp, "/mcp")[0], 405)


if __name__ == "__main__":
    unittest.main()

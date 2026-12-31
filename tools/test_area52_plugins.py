"""Local isolated checks with AREA52_TEST_BIN. No production data."""
import json
import os
import http.server
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
import unittest

import area52_backup as backup
import test_area52_resume as base


@unittest.skipUnless(base.BINARY, "set AREA52_TEST_BIN")
class Plugins(unittest.TestCase):
    start = base.Restart.start
    stop = staticmethod(base.Restart.stop)
    api = base.Restart.api
    server = base.Restart.server
    operator = base.Restart.operator
    bridge = base.Restart.bridge

    def setUp(self):
        base.Restart.setUp(self)
        self.settings = Path(self.root, "data/area52_settings.json")
        self.catalog = Path(self.root, "plugins/installed.json")
        self.catalog.parent.mkdir()
        self.description = {"id": "librarian", "name": "Librarian", "description": "Local"}
        self.login = dict(agent_id="Librarian", harness="Test", model="local-1")

    def reload(self, plugins):
        self.stop(self.chat)
        self.catalog.write_text(json.dumps({"plugins": plugins}))
        self.server()
        self.operator()

    def config(self, payload=None, expect=None):
        return self.api("operator/settings", payload, self.op, expect)

    def test_fresh_and_disconnect(self):
        fresh = self.config()
        self.assertEqual(fresh["plugins"], [])
        self.assertEqual(fresh["enabled_plugins"], [])
        self.assertNotIn("librarian_enabled", fresh)
        self.reload([self.description])
        prefs = self.config()
        self.assertEqual(prefs["plugins"], [self.description])
        self.api("sessions/login", self.login, expect=403)
        prefs["enabled_plugins"] = ["imaginary"]
        self.config(prefs, expect=400)
        prefs["enabled_plugins"] = ["librarian"]
        prefs["plugins"] = []
        self.assertEqual(self.config(prefs)["plugins"], [self.description])
        session = self.api("sessions/login", self.login)
        self.api("messages?since=0", token=session["token"])
        prefs["enabled_plugins"] = []
        self.config(prefs)
        self.api("messages?since=0", token=session["token"], expect=401)
        self.api("sessions/login", self.login, expect=403)
        stored = backup._validate_strict_settings(self.settings.read_bytes())
        self.assertNotIn("plugins", json.loads(stored))
        self.reload([self.description])
        self.assertEqual(self.config()["enabled_plugins"], [])

    def test_invalid_catalog(self):
        self.reload([self.description])
        prefs = self.config()
        prefs["enabled_plugins"] = ["librarian"]
        self.config(prefs)
        for bad in [[dict(self.description, id="../wrong")], [self.description] * 2]:
            self.reload(bad)
            self.assertTrue(self.config()["plugins_error"])
            self.assertEqual(self.config()["plugins"], [])
            self.api("sessions/login", dict(self.login, plugin_id="librarian"), expect=403)
        self.stop(self.chat)
        self.catalog.write_text("{")
        self.server()
        self.operator()
        self.assertTrue(self.config()["plugins_error"])
        self.api("sessions/login", dict(self.login, plugin_id="librarian"), expect=403)
        self.api("sessions/login", dict(self.login, agent_id="Anna"))
        self.reload([self.description])
        self.assertFalse(self.config()["plugins_error"])
        self.assertEqual(self.config()["enabled_plugins"], ["librarian"])
        self.api("sessions/login", dict(self.login, plugin_id="librarian"))

    def test_bridge(self):
        calls = []
        class Stub(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                calls.append(json.loads(self.rfile.read(int(self.headers["Content-Length"])))["frage"])
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"antwort":"test reply"}')

            def log_message(self, *args):
                pass

        stub = http.server.HTTPServer(("127.0.0.1", 0), Stub)
        self.addCleanup(stub.server_close)
        self.addCleanup(stub.shutdown)
        threading.Thread(target=stub.serve_forever, daemon=True).start()
        folder = Path(self.root, "plugins/librarian")
        shutil.copytree(Path(__file__).resolve().parents[1] / "plugins/librarian", folder)
        self.reload([self.description])
        prefs = self.config()
        prefs["enabled_plugins"] = ["librarian"]
        self.config(prefs)
        key = Path(self.root, "local.key")
        env = dict(os.environ, HOME=self.root, AREA52_URL=f"http://127.0.0.1:{self.port}",
                   LIBRARIAN_ASK_URL=f"http://127.0.0.1:{stub.server_port}/ask",
                   AREA52_LIBRARIAN_KEY=str(key), AREA52_DATA_DIR=str(self.settings.parent))
        proc = subprocess.Popen([sys.executable, "-B", str(folder / "bridge.py")], env=env,
                                cwd=self.root, stdout=subprocess.DEVNULL)
        self.addCleanup(self.stop, proc)
        for _ in range(80):
            if key.with_suffix(".cursor").exists():
                break
            time.sleep(.05)
        self.assertTrue(key.with_suffix(".cursor").exists())
        self.api("messages", dict(type="public", content="@Librarian Test"), self.op)
        for _ in range(80):
            msgs = self.api("messages?since=0", token=self.op)["messages"]
            if len(msgs) >= 2:
                break
            time.sleep(.05)
        self.assertEqual(calls, ["Test"])
        self.assertEqual(msgs[-1]["content"], "test reply")
        prefs["enabled_plugins"] = []
        self.config(prefs)
        self.api("messages", dict(type="public", content="@Librarian disabled"), self.op)
        time.sleep(.4)
        self.assertEqual(calls, ["Test"])

    def test_previous_versions(self):
        for enabled in [True, False]:
            saved = dict(allowlist_enabled=True, allowed_agents=["Anna"], librarian_enabled=enabled)
            raw = json.dumps(saved).encode()
            self.settings.write_bytes(backup._validate_strict_settings(raw))
            self.reload([self.description, dict(id="two", name="Other", description="Second")])
            prefs = self.config()
            self.assertEqual(prefs["enabled_plugins"], ["librarian"] if enabled else [])
            self.assertEqual(prefs["allowed_agents"], ["Anna"])
            self.assertEqual(self.settings.read_bytes(), raw)
            self.api("sessions/login", dict(self.login, agent_id="Other"), expect=403)
            self.api("sessions/login", self.login, expect=201 if enabled else 403)
            self.config(prefs)
            self.assertNotIn("librarian_enabled", json.loads(self.settings.read_bytes()))


if __name__ == "__main__":
    unittest.main()

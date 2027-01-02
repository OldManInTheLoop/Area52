"""Verlauf eines Raums leeren, am echten Server mit eigenen Daten und Neustart."""
import json, os, pathlib, socket, subprocess, tempfile, time, unittest, urllib.error, urllib.request

BIN = os.environ.get("AREA52_TEST_BIN") or str(pathlib.Path(__file__).resolve().parents[1] / "server/area52-current")


class ClearRoom(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="area52-clear-"); self.addCleanup(tmp.cleanup)
        self.root = pathlib.Path(tmp.name); (self.root / "data").mkdir()
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0)); self.port = s.getsockname()[1]
        self.keys = {}; self.child = None; self.addCleanup(self.stop); self.start()
        self.api("operator/setup", {"code": "nur-ein-test"})
        self.op = self.login_op()
        self.anna, self.bert = (self.login(n) for n in ("Anna", "Bert"))
        self.room = self.api("rooms", {"name": "Labor", "topic": "alt", "members": ["Anna"]}, self.op)["room_id"]

    def start(self):
        self.child = subprocess.Popen([BIN, "--port", str(self.port)], cwd=self.root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try: urllib.request.urlopen(f"http://127.0.0.1:{self.port}/", timeout=1).close(); return
            except urllib.error.HTTPError as e: e.close(); return
            except OSError: time.sleep(.05)
        self.fail("Server startet nicht")

    def stop(self):
        if self.child: self.child.kill(); self.child.wait()

    def login_op(self):
        return self.api("operator/login", {"harness": "browser", "model": "Operator", "code": "nur-ein-test"})["token"]

    def login(self, name):
        got = self.api("sessions/login", {"agent_id": name, "harness": "test", "model": "test", "relogin_key": self.keys.get(name)})
        self.keys[name] = got.get("relogin_key") or self.keys.get(name)
        return got["token"]

    def api(self, path, data=None, token=None, expect=None, raw=None, headers=None):
        base = f"http://127.0.0.1:{self.port}"
        head = {"Content-Type": "application/json", "Origin": base, **(headers or {})}
        if token: head["Authorization"] = "Bearer " + token
        body = raw if raw is not None else json.dumps(data).encode() if data is not None else None
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{base}/v1/{path}", body, head), timeout=10) as r:
                out, status = r.read(), r.status
        except urllib.error.HTTPError as e:
            out, status = e.read(), e.code; e.close()
        if expect: self.assertEqual(status, expect, out)
        else: self.assertLess(status, 300, out)
        return json.loads(out) if out[:1] in (b"{", b"[") else out

    def upload(self, token, text):
        return self.api("files", token=token, raw=text, headers={"Content-Type": "text/plain", "X-File-Name": "a.txt"})["file_id"]

    def post(self, token, text, **more):
        return self.api("messages", {"type": "public", "content": text, **more}, token)["message"]

    def texts(self, token):
        return [m["content"] for m in self.api("messages?since=0", token=token)["messages"]]

    def clear(self, token=None, expect=None, **more):
        return self.api(f"rooms/{self.room}/members", {"clear_history": True, **more}, token or self.op, expect)

    def test_clear(self):
        only, shared = self.upload(self.anna, b"nur hier"), self.upload(self.op, b"geteilt")
        self.post(self.op, "Hauptraum", file_ids=[shared])
        self.post(self.anna, "alt", room_id=self.room, file_ids=[only], idempotency_key="k1")
        self.api("messages", {"type": "direct", "content": "privat", "room_id": self.room, "recipient_session_id": "operator"}, self.anna)
        last = self.post(self.op, "alt zwei", room_id=self.room, file_ids=[shared])
        disk = lambda f: any(p.name.startswith(f) for p in (self.root / "data/files").iterdir())
        self.assertTrue(disk(only))

        self.clear(self.anna, 403)
        self.api("rooms/room-99/members", {"clear_history": True}, self.op, 404)
        self.api("rooms/room-1/members", {"clear_history": True}, self.op, 404)
        self.assertIn("alt", self.texts(self.op))

        got = self.clear(topic="neu", members=["Anna", "Bert"])
        self.assertEqual((got["topic"], got["cleared_through"]), ("neu", last["cursor"]))
        new = self.post(self.anna, "frisch", room_id=self.room, idempotency_key="k1")
        self.assertGreater(new["cursor"], last["cursor"])

        for restart in (False, True):
            if restart:
                self.stop(); self.start(); self.op = self.login_op(); self.bert = self.login("Bert")
            self.assertEqual(self.texts(self.op), ["Hauptraum", "privat", "frisch"])
            self.assertEqual(self.texts(self.bert), ["frisch"])
            self.api(f"files/{only}", token=self.op, expect=404)
            self.assertEqual(self.api(f"files/{shared}", token=self.op), b"geteilt")
            self.assertFalse(disk(only)); self.assertTrue(disk(shared))
            self.assertNotIn("alt zwei", (self.root / "data/area52.json").read_text())
            self.assertEqual(self.api("rooms", token=self.op)["rooms"][0]["cleared_through"], last["cursor"])

    def test_normal_edit_and_failed_edit_keep_history(self):
        self.post(self.anna, "bleibt", room_id=self.room)
        self.api("rooms", {"name": "Zwei", "topic": "", "members": []}, self.op)
        self.clear(expect=409, name="Zwei")
        self.assertEqual(self.api(f"rooms/{self.room}/members", {"topic": "neu"}, self.op)["cleared_through"], 0)
        self.assertEqual(self.texts(self.op), ["bleibt"])

    def test_failed_save_keeps_history_and_files(self):
        file = self.upload(self.anna, b"wichtig")
        self.post(self.anna, "bleibt", room_id=self.room, file_ids=[file])
        rooms = self.root / "data/area52_rooms.json"
        for blocked in (rooms, self.root / "data/area52.json"):
            # Ein Ordner mit Inhalt an dieser Stelle lässt das Ersetzen der Datei scheitern.
            keep = blocked.read_bytes(); blocked.unlink(); blocked.mkdir(); (blocked / "x").touch()
            self.clear(expect=500, topic="neu", members=["Anna", "Bert"])
            self.assertEqual(self.texts(self.op), ["bleibt"])
            self.assertEqual(self.texts(self.bert), [])
            self.assertEqual(self.api(f"files/{file}", token=self.op), b"wichtig")
            if blocked == rooms: self.assertIn("bleibt", (self.root / "data/area52.json").read_text())
            (blocked / "x").unlink(); blocked.rmdir(); blocked.write_bytes(keep)
        self.stop(); self.start(); self.op = self.login_op()
        self.assertEqual(self.texts(self.op), ["bleibt"])
        self.assertEqual(self.api("rooms", token=self.op)["rooms"][0]["topic"], "alt")
        self.clear(topic="neu")
        self.assertEqual(self.texts(self.op), [])


if __name__ == "__main__":
    unittest.main()

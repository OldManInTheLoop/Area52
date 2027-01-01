"""Exercise the one-shot listener without a server or a real session."""
import io
import json
import pathlib
import tempfile
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

import area52_wait


class WaitHintTest(unittest.TestCase):
    def test_restart_before_work_and_resume(self):
        with tempfile.TemporaryDirectory() as folder:
            key = pathlib.Path(folder, "test.key")
            key.write_text("example-secret")
            state = pathlib.Path(folder, "state.json")
            args = ["area52_wait.py", "--name", "Example", "--key-file", str(key),
                    "--state-file", str(state)]
            ready = {"status": "ready", "generation": "test", "cursor": 2}
            target = {"room_id": "room-3"}
            message = {"cursor": 4, "content": "hello"}
            delivery = {"status": "message", "message": message, "reply_target": target,
                        "naechster_schritt": "Antworte und nutze danach area52_wait(...)"}
            replies = [ready, delivery, ready, ready, {"status": "timeout"}]
            out = io.StringIO()
            with patch("sys.argv", args), patch.object(area52_wait, "rpc", side_effect=replies) as rpc, redirect_stdout(out):
                self.assertEqual(area52_wait.main(), 0)
                data = json.loads(out.getvalue())
                self.assertEqual(data["reply_target"], target)
                self.assertEqual(data["message"], message)
                hint = data["naechster_schritt"]
                self.assertIn("wartebefehl", hint)
                self.assertIn("wait_command", hint)
                self.assertIn("before working", hint)
                self.assertNotIn("area52_wait(", hint)
                self.assertNotIn("example-secret", out.getvalue())
                self.assertEqual(rpc.call_args.kwargs["bestaetigen"], 4)
                args.extend(["--timeout", "5"])
                self.assertEqual(area52_wait.main(), 2)
                self.assertEqual(rpc.call_args.kwargs["since"], 4)


if __name__ == "__main__":
    unittest.main()

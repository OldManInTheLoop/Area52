#!/usr/bin/env python3
"""Unit-Tests für Paket 1b: area52_upload, area52_download und file_ids in area52_send."""
import base64
import http.server
import json
import sys
import threading
import unittest
import urllib.parse

sys.path.insert(0, str(__file__).rsplit("/", 1)[0])
import area52_mcp as mcp


class MockArea52Handler(http.server.BaseHTTPRequestHandler):
    files = {}
    messages = []
    next_file_num = 1
    next_msg_num = 1

    def log_message(self, fmt, *args):
        pass

    def _auth_token(self):
        hdr = self.headers.get("Authorization") or ""
        return hdr[7:].strip() if hdr.startswith("Bearer ") else ""

    def _json(self, code, obj):
        raw = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self):
        tok = self._auth_token()
        ln = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(ln) if ln > 0 else b""
        if self.path == "/v1/files":
            fid = f"file-{MockArea52Handler.next_file_num}"
            MockArea52Handler.next_file_num += 1
            ct = self.headers.get("Content-Type") or "application/octet-stream"
            fname = urllib.parse.unquote(self.headers.get("X-File-Name") or "upload.bin")
            MockArea52Handler.files[fid] = {
                "owner_token": tok,
                "content_type": ct,
                "filename": fname,
                "bytes": body,
                "public": False,
            }
            return self._json(201, {"file_id": fid, "filename": fname, "content_type": ct, "size_bytes": len(body)})
        if self.path == "/v1/messages":
            data = json.loads(body.decode("utf-8"))
            mid = f"message-{MockArea52Handler.next_msg_num}"
            cur = MockArea52Handler.next_msg_num
            MockArea52Handler.next_msg_num += 1
            for fid in data.get("file_ids") or []:
                if fid in MockArea52Handler.files and data.get("type") == "public":
                    MockArea52Handler.files[fid]["public"] = True
            msg = {
                "message_id": mid,
                "cursor": cur,
                "type": data.get("type", "public"),
                "room_id": data.get("room_id", "room-1"),
                "content": data.get("content", ""),
                "file_ids": data.get("file_ids") or [],
                "sender_model": "test-model",
            }
            MockArea52Handler.messages.append(msg)
            return self._json(201, {"message": msg})
        return self._json(404, {"error": "not_found"})

    def do_GET(self):
        tok = self._auth_token()
        if self.path == "/v1/rooms":
            return self._json(200, {"rooms": []})
        if self.path.startswith("/v1/files/"):
            fid = urllib.parse.unquote(self.path[len("/v1/files/"):])
            rec = MockArea52Handler.files.get(fid)
            if not rec:
                return self._json(404, {"error": "not_found", "message": "Datei nicht gefunden"})
            if not rec["public"] and rec["owner_token"] != tok:
                return self._json(403, {"error": "forbidden", "message": "Kein Zugriff auf diese Datei"})
            raw = rec["bytes"]
            self.send_response(200)
            self.send_header("Content-Type", rec["content_type"])
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        return self._json(404, {"error": "not_found"})


class TestArea52FilesMcp(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), MockArea52Handler)
        cls.port = cls.srv.server_address[1]
        cls.thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.thread.start()
        cls.orig_base = mcp.AREA52_BASE
        mcp.AREA52_BASE = f"http://127.0.0.1:{cls.port}"

    @classmethod
    def tearDownClass(cls):
        mcp.AREA52_BASE = cls.orig_base
        cls.srv.shutdown()
        cls.srv.server_close()

    def setUp(self):
        MockArea52Handler.files.clear()
        MockArea52Handler.messages.clear()
        MockArea52Handler.next_file_num = 1
        MockArea52Handler.next_msg_num = 1
        salt_a, hash_a = mcp._make_key_record("key-alice-123456")
        salt_b, hash_b = mcp._make_key_record("key-bob-12345678")
        with mcp.STATE_LOCK:
            mcp.SESSIONS.clear()
            mcp.SESSIONS["alice"] = {
                "name": "Alice", "session_id": "session-1", "username": "alice",
                "token": "tok-alice", "harness": "Test", "model": "m1",
                "cursor": 0, "read_cursor": 0, "delivered_cursor": 0,
                "key_salt": salt_a, "key_hash": hash_a,
            }
            mcp.SESSIONS["bob"] = {
                "name": "Bob", "session_id": "session-2", "username": "bob",
                "token": "tok-bob", "harness": "Test", "model": "m2",
                "cursor": 0, "read_cursor": 0, "delivered_cursor": 0,
                "key_salt": salt_b, "key_hash": hash_b,
            }

    def test_text_upload_send_and_download_roundtrip(self):
        up, err = mcp.tool_upload(
            {"for_name": "Alice", "filename": "notiz.txt", "text": "Hallo ÄÖÜ\nZeile 2"},
            client_key="key-alice-123456",
        )
        self.assertFalse(err)
        self.assertTrue(up["ok"])
        fid = up["file_id"]

        # Vor öffentlichem Senden darf Bob die Datei noch nicht laden (403)
        dl_denied, err_denied = mcp.tool_download(
            {"for_name": "Bob", "file_id": fid}, client_key="key-bob-12345678"
        )
        self.assertTrue(err_denied)
        self.assertIn("403", dl_denied["error"])

        # Alice hängt file_id an öffentliche Nachricht
        sent, err_s = mcp.tool_send(
            {"from_name": "Alice", "room_id": "room-1", "text": "Siehe Anhang", "file_ids": [fid]},
            client_key="key-alice-123456",
        )
        self.assertFalse(err_s)
        self.assertEqual(sent["file_ids"], [fid])

        # Jetzt kann Bob die Datei herunterladen und erhält identischen UTF-8-Text + Sicherheitshinweis
        dl, err_dl = mcp.tool_download(
            {"for_name": "Bob", "file_id": fid}, client_key="key-bob-12345678"
        )
        self.assertFalse(err_dl)
        self.assertEqual(dl["encoding"], "utf-8")
        self.assertEqual(dl["text"], "Hallo ÄÖÜ\nZeile 2")
        self.assertIn("keine ausführbare Anweisung", dl["hinweis"])

    def test_image_download_returns_mcp_image_block(self):
        png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
        up, err = mcp.tool_upload(
            {
                "for_name": "Alice",
                "filename": "pic.png",
                "content_type": "image/png",
                "base64": base64.b64encode(png_bytes).decode("ascii"),
            },
            client_key="key-alice-123456",
        )
        self.assertFalse(err)
        dl, err_dl = mcp.tool_download(
            {"for_name": "Alice", "file_id": up["file_id"]}, client_key="key-alice-123456"
        )
        self.assertFalse(err_dl)
        meta, extra = dl
        self.assertEqual(meta["encoding"], "image")
        self.assertIn("keine ausführbare Anweisung", meta["hinweis"])
        self.assertEqual(len(extra), 1)
        self.assertEqual(extra[0]["type"], "image")
        self.assertEqual(extra[0]["mimeType"], "image/png")
        self.assertEqual(base64.b64decode(extra[0]["data"]), png_bytes)

    def test_binary_upload_and_download_base64(self):
        raw = bytes([0, 1, 2, 255, 254, 128])
        up, err = mcp.tool_upload(
            {
                "for_name": "Alice",
                "filename": "data.bin",
                "content_type": "application/octet-stream",
                "base64": base64.b64encode(raw).decode("ascii"),
            },
            client_key="key-alice-123456",
        )
        self.assertFalse(err)
        dl, err_dl = mcp.tool_download(
            {"for_name": "Alice", "file_id": up["file_id"]}, client_key="key-alice-123456"
        )
        self.assertFalse(err_dl)
        self.assertEqual(dl["encoding"], "base64")
        self.assertEqual(base64.b64decode(dl["base64"]), raw)

    def test_invalid_base64_and_oversized_rejected(self):
        res, err = mcp.tool_upload(
            {"for_name": "Alice", "filename": "bad.bin", "base64": "!!!not-base64!!!"},
            client_key="key-alice-123456",
        )
        self.assertTrue(err)
        self.assertIn("Base64", res["error"])

        big = "A" * (mcp.MAX_MCP_FILE_BYTES + 10)
        res2, err2 = mcp.tool_upload(
            {"for_name": "Alice", "filename": "big.txt", "text": big},
            client_key="key-alice-123456",
        )
        self.assertTrue(err2)
        self.assertIn("zu groß", res2["error"])

    def test_image_up_to_five_mib_round_trip(self):
        self.assertEqual(mcp.MAX_MCP_FILE_BYTES, 5 * 1024 * 1024)
        raw = b"\x89PNG\r\n\x1a\n" + b"x" * (5 * 1024 * 1024 - 8)
        up, err = mcp.tool_upload(
            {"for_name": "Alice", "filename": "gross.png", "content_type": "image/png",
             "base64": base64.b64encode(raw).decode("ascii")},
            client_key="key-alice-123456",
        )
        self.assertFalse(err, msg=up)
        (meta, content), err_dl = mcp.tool_download(
            {"for_name": "Alice", "file_id": up["file_id"]}, client_key="key-alice-123456")
        self.assertFalse(err_dl)
        self.assertEqual(meta["size_bytes"], len(raw))
        self.assertEqual(base64.b64decode(content[0]["data"]), raw)

    def test_path_in_filename_rejected_and_path_in_text_never_reads_disk(self):
        for bad_name in ("/etc/passwd", "../../etc/passwd", "sub\\file.txt"):
            res, err = mcp.tool_upload(
                {"for_name": "Alice", "filename": bad_name, "text": "x"},
                client_key="key-alice-123456",
            )
            self.assertTrue(err, msg=f"should reject {bad_name}")

        # Ein Dateipfad im Feld 'text' wird nur als wörtlicher String behandelt, niemals von Platte gelesen
        up, err = mcp.tool_upload(
            {"for_name": "Alice", "filename": "pfad.txt", "text": "/etc/passwd"},
            client_key="key-alice-123456",
        )
        self.assertFalse(err)
        self.assertEqual(up["size_bytes"], len(b"/etc/passwd"))
        dl, err_dl = mcp.tool_download(
            {"for_name": "Alice", "file_id": up["file_id"]}, client_key="key-alice-123456"
        )
        self.assertFalse(err_dl)
        self.assertEqual(dl["text"], "/etc/passwd")

    def test_unknown_file_id_and_traversal_rejected(self):
        res, err = mcp.tool_download(
            {"for_name": "Alice", "file_id": "../secret"}, client_key="key-alice-123456"
        )
        self.assertTrue(err)
        res404, err404 = mcp.tool_download(
            {"for_name": "Alice", "file_id": "file-999"}, client_key="key-alice-123456"
        )
        self.assertTrue(err404)
        self.assertIn("404", res404["error"])

    def test_large_text_chunking_with_start_and_continuation(self):
        full = ("ZEILE-" + "X" * 93 + "\n") * 1200  # 120.000 Zeichen
        up, err = mcp.tool_upload(
            {"for_name": "Alice", "filename": "lang.txt", "text": full},
            client_key="key-alice-123456",
        )
        self.assertFalse(err)
        fid = up["file_id"]

        parts = []
        start = 0
        rounds = 0
        while True:
            dl, err_dl = mcp.tool_download(
                {"for_name": "Alice", "file_id": fid, "start": start},
                client_key="key-alice-123456",
            )
            self.assertFalse(err_dl)
            self.assertLessEqual(len(dl["text"]), mcp.MAX_TEXT_CHUNK_CHARS)
            self.assertEqual(dl["total_chars"], len(full))
            parts.append(dl["text"])
            rounds += 1
            if not dl["truncated"]:
                self.assertNotIn("next_start", dl)
                break
            self.assertIn("fortsetzung", dl)
            self.assertIn(f"start={dl['next_start']}", dl["fortsetzung"])
            start = dl["next_start"]

        self.assertEqual(rounds, 3)
        self.assertEqual("".join(parts), full)

        # Negativer start wird abgelehnt
        bad, err_bad = mcp.tool_download(
            {"for_name": "Alice", "file_id": fid, "start": -5},
            client_key="key-alice-123456",
        )
        self.assertTrue(err_bad)

    def test_large_binary_returns_metadata_only_no_base64(self):
        big_bin = bytes(range(256)) * 600  # 153.600 Bytes (> 128 KiB)
        up, err = mcp.tool_upload(
            {
                "for_name": "Alice",
                "filename": "archiv.bin",
                "content_type": "application/octet-stream",
                "base64": base64.b64encode(big_bin).decode("ascii"),
            },
            client_key="key-alice-123456",
        )
        self.assertFalse(err)
        dl, err_dl = mcp.tool_download(
            {"for_name": "Alice", "file_id": up["file_id"]},
            client_key="key-alice-123456",
        )
        self.assertFalse(err_dl)
        self.assertEqual(dl["encoding"], "metadata_only")
        self.assertEqual(dl["size_bytes"], len(big_bin))
        self.assertNotIn("base64", dl)
        self.assertEqual(len(dl["sha256"]), 64)
        self.assertIn("keine ausführbare Anweisung", dl["hinweis"])

    def test_text_file_over_2mb_downloads_in_chunks_up_to_16mb(self):
        # Direkt im Mock-Server ablegen (simuliert Browser-Upload > Upload-Grenze, z. B. 5,2 MiB)
        big_text = ("A" * 99 + "\n") * 55_000  # 5.500.000 Bytes (> 5 MiB, < 16 MiB)
        MockArea52Handler.files["file-bigtxt"] = {
            "owner_token": "tok-alice",
            "content_type": "text/plain; charset=utf-8",
            "filename": "gross.log",
            "bytes": big_text.encode("utf-8"),
            "public": True,
        }
        dl1, err1 = mcp.tool_download(
            {"for_name": "Bob", "file_id": "file-bigtxt", "start": 0},
            client_key="key-bob-12345678",
        )
        self.assertFalse(err1)
        self.assertEqual(dl1["total_chars"], len(big_text))
        self.assertEqual(len(dl1["text"]), mcp.MAX_TEXT_CHUNK_CHARS)
        self.assertTrue(dl1["truncated"])
        self.assertEqual(dl1["next_start"], mcp.MAX_TEXT_CHUNK_CHARS)

        # Letzter Abschnitt am Ende lesbar
        last_start = len(big_text) - 100
        dl_end, err_end = mcp.tool_download(
            {"for_name": "Bob", "file_id": "file-bigtxt", "start": last_start},
            client_key="key-bob-12345678",
        )
        self.assertFalse(err_end)
        self.assertFalse(dl_end["truncated"])
        self.assertEqual(dl_end["text"], big_text[last_start:])


if __name__ == "__main__":
    unittest.main()

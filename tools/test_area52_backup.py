#!/usr/bin/env python3
"""Unit-Tests für A1–A7: Offline-Sicherung, Verifikation und Wiederherstellung (tools/area52_backup.py)."""
import io
import json
import os
import pathlib
import stat
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0, str(__file__).rsplit("/", 1)[0])
import area52_backup as bk


def make_fixture_source(base: pathlib.Path):
    """Erzeugt eine künstliche Quelle analog docs/ACCEPTANCE.md (keine echten Daten/Schlüssel)."""
    data = base / "data"
    files = data / "files"
    files.mkdir(parents=True, mode=0o700)
    file1_bytes = b"Hallo Datei 1 \xc3\xa4\xc3\xb6\xc3\xbc"
    file2_bytes = b"\x89PNG\r\n\x1a\nFAKEPNG"
    (files / "file-1").write_bytes(file1_bytes)
    (files / "file-2").write_bytes(file2_bytes)

    state = {
        "schema_version": 1,
        "next_serial": 3,
        "next_file_serial": 3,
        "next_cursor": 3,
        "sessions": [
            {
                "session_id": "session-1",
                "agent_id": "Ada",
                "username": "ada",
                "harness": "Test",
                "model": "model-v2",
                "avatar": {"color": "#00a884", "label": "A"},
                "online": True,
                "relogin_salt": "salt-ada-1",
                "relogin_hash": "hash-ada-1",
            },
            {
                "session_id": "session-2",
                "agent_id": "Ben",
                "username": "ben",
                "harness": "Test",
                "model": "model-b1",
                "avatar": {"color": "#38bdf8", "label": "B"},
                "online": True,
                "relogin_salt": "salt-ben-1",
                "relogin_hash": "hash-ben-1",
            },
        ],
        "messages": [
            {
                "message_id": "message-1",
                "room_id": "room-2",
                "sender_session_id": "session-1",
                "recipient_session_id": None,
                "recipient_agent_id": None,
                "message_type": "public",
                "content": "Grüße 42 (bearbeitet)",
                "cursor": 1,
                "created_at": "2026-12-29T10:00:00Z",
                "idempotency_key": None,
                "file_ids": [],
                "edited_at": "2026-12-29T10:01:00Z",
                "deleted": False,
                "task_status": "claimed",
                "task_owner": "Ada",
                "sender_model": "model-v1",
            },
            {
                "message_id": "message-2",
                "room_id": "room-2",
                "sender_session_id": "session-2",
                "recipient_session_id": None,
                "recipient_agent_id": None,
                "message_type": "public",
                "content": "Anhang",
                "cursor": 2,
                "created_at": "2026-12-29T10:02:00Z",
                "idempotency_key": None,
                "file_ids": ["file-1", "file-2"],
                "edited_at": None,
                "deleted": True,
                "task_status": None,
                "task_owner": None,
                "sender_model": "model-b1",
            },
        ],
        "files": [
            {"file_id": "file-1", "filename": "text.txt", "content_type": "text/plain", "size": len(file1_bytes), "owner_session_id": "session-2", "created_at": "2026-12-29T10:02:00Z"},
            {"file_id": "file-2", "filename": "pic.png", "content_type": "image/png", "size": len(file2_bytes), "owner_session_id": "session-2", "created_at": "2026-12-29T10:02:00Z"},
        ],
        "idempotency": [],
        "acks": [],
    }
    (data / "area52.json").write_text(json.dumps(state), encoding="utf-8")
    rooms = {
        "next_room_serial": 4,
        "rooms": [
            {"room_id": "room-2", "name": "alpha", "topic": "Neu", "members": ["Ada", "Ben"]},
            {"room_id": "room-3", "name": "beta", "topic": "", "members": ["Ada"]},
        ],
    }
    (data / "area52_rooms.json").write_text(json.dumps(rooms), encoding="utf-8")
    settings = {"allowlist_enabled": True, "allowed_agents": ["Ada", "Ben"], "librarian_enabled": False}
    (data / "area52_settings.json").write_text(json.dumps(settings), encoding="utf-8")
    # Geheimnisse/Laufzeitdateien, die NIEMALS exportiert werden dürfen:
    (data / "operator_code.json").write_text('{"salt":"secret","hash":"secret"}', encoding="utf-8")
    (data / "area52.log").write_text("log line\n", encoding="utf-8")


class TestArea52Backup(unittest.TestCase):
    def test_a1_a2_a3_a4_export_verify_restore_roundtrip(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            src = root / "src"
            dst = root / "dst"
            arc = root / "backup.tar.gz"
            make_fixture_source(src)

            # A1: ohne --ack-private abgelehnt
            with self.assertRaises(bk.BackupError):
                bk.export_backup(src, arc, ack_private=False)

            manifest = bk.export_backup(src, arc, ack_private=True)
            # A1: Modus 0600
            self.assertEqual(stat.S_IMODE(arc.stat().st_mode), 0o600)
            # A2: Manifest & keine Geheimnisse
            self.assertEqual(manifest["format_version"], 1)
            paths = {f["path"] for f in manifest["files"]}
            self.assertEqual(
                paths,
                {"data/area52.json", "data/area52_rooms.json", "data/area52_settings.json", "data/files/file-1", "data/files/file-2"},
            )
            self.assertNotIn("data/operator_code.json", paths)

            # A3/A4: Wiederherstellung in leeres Ziel
            bk.restore_backup(arc, dst)
            self.assertFalse((dst / "data" / "operator_code.json").exists())
            restored_state = json.loads((dst / "data" / "area52.json").read_text(encoding="utf-8"))
            # A4: Alle Sessions sind nach Restore offline, behalten aber relogin_salt/hash
            for s in restored_state["sessions"]:
                self.assertFalse(s["online"])
                self.assertTrue(s["relogin_salt"])
                self.assertTrue(s["relogin_hash"])
            # Bytegenaue Anhänge & Raumdaten
            self.assertEqual((dst / "data" / "files" / "file-1").read_bytes(), (src / "data" / "files" / "file-1").read_bytes())
            self.assertEqual((dst / "data" / "files" / "file-2").read_bytes(), (src / "data" / "files" / "file-2").read_bytes())
            restored_rooms = json.loads((dst / "data" / "area52_rooms.json").read_text(encoding="utf-8"))
            self.assertEqual(restored_rooms["next_room_serial"], 4)
            self.assertEqual(len(restored_rooms["rooms"]), 2)

    def test_a5_corrupt_checksum_and_unknown_version_rejected_no_partial_target(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            src = root / "src"
            arc = root / "backup.tar.gz"
            make_fixture_source(src)
            bk.export_backup(src, arc, ack_private=True)

            # Kopie mit manipulierter Datei (Prüfsummenabweichung)
            bad_sha = root / "bad_sha.tar.gz"
            with tarfile.open(arc, "r:gz") as tin, tarfile.open(bad_sha, "w:gz") as tout:
                for m in tin.getmembers():
                    data = tin.extractfile(m).read()
                    if m.name == "data/files/file-1":
                        data = b"X" * len(data)
                    ti = tarfile.TarInfo(m.name)
                    ti.size = len(data)
                    tout.addfile(ti, io.BytesIO(data))

            dst1 = root / "dst1"
            with self.assertRaises(bk.BackupError) as ctx:
                bk.restore_backup(bad_sha, dst1)
            self.assertIn("SHA-256", str(ctx.exception))
            self.assertFalse((dst1 / "data").exists())

            # Kopie mit unbekannter Formatversion 99
            bad_ver = root / "bad_ver.tar.gz"
            with tarfile.open(arc, "r:gz") as tin, tarfile.open(bad_ver, "w:gz") as tout:
                for m in tin.getmembers():
                    data = tin.extractfile(m).read()
                    if m.name == "manifest.json":
                        obj = json.loads(data.decode("utf-8"))
                        obj["format_version"] = 99
                        data = json.dumps(obj).encode("utf-8")
                    ti = tarfile.TarInfo(m.name)
                    ti.size = len(data)
                    tout.addfile(ti, io.BytesIO(data))

            dst2 = root / "dst2"
            with self.assertRaises(bk.BackupError) as ctx2:
                bk.restore_backup(bad_ver, dst2)
            self.assertIn("Formatversion", str(ctx2.exception))
            self.assertFalse((dst2 / "data").exists())

    def test_a6_nonempty_target_traversal_and_symlink_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            src = root / "src"
            arc = root / "backup.tar.gz"
            make_fixture_source(src)
            bk.export_backup(src, arc, ack_private=True)

            # Belegtes Ziel abgelehnt (auch ohne data/-Unterordner, z. B. nur existing.txt!)
            occupied_root = root / "occupied_root"
            occupied_root.mkdir(parents=True)
            (occupied_root / "existing.txt").write_text("keep-me", encoding="utf-8")
            with self.assertRaises(bk.BackupError):
                bk.restore_backup(arc, occupied_root)
            self.assertEqual((occupied_root / "existing.txt").read_text(encoding="utf-8"), "keep-me")
            self.assertFalse((occupied_root / "data").exists())

            occupied = root / "occupied"
            (occupied / "data").mkdir(parents=True)
            (occupied / "data" / "keep.txt").write_text("do-not-overwrite", encoding="utf-8")
            with self.assertRaises(bk.BackupError):
                bk.restore_backup(arc, occupied)
            self.assertEqual((occupied / "data" / "keep.txt").read_text(encoding="utf-8"), "do-not-overwrite")

            # Traversal-Archiv abgelehnt
            trav = root / "trav.tar.gz"
            with tarfile.open(trav, "w:gz") as tout:
                ti = tarfile.TarInfo("../evil.txt")
                ti.size = 4
                tout.addfile(ti, io.BytesIO(b"evil"))
            with self.assertRaises(bk.BackupError):
                bk.verify_backup(trav)

            # Symlink-Archiv abgelehnt
            sym = root / "sym.tar.gz"
            with tarfile.open(sym, "w:gz") as tout:
                ti = tarfile.TarInfo("data/files/link")
                ti.type = tarfile.SYMTYPE
                ti.linkname = "/etc/passwd"
                tout.addfile(ti)
            with self.assertRaises(bk.BackupError):
                bk.verify_backup(sym)

    def test_a7_running_source_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            src = root / "src"
            arc = root / "backup.tar.gz"
            make_fixture_source(src)
            orig_running = bk.is_area52_running_in
            try:
                bk.is_area52_running_in = lambda _p: True
                with self.assertRaises(bk.BackupError) as ctx:
                    bk.export_backup(src, arc, ack_private=True)
                self.assertIn("läuft noch", str(ctx.exception))
            finally:
                bk.is_area52_running_in = orig_running

    def test_blood_schema_parity_rejects_bad_version_cursor_and_file_size(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            # 1) schema_version=2 abgelehnt
            src1 = root / "src1"
            make_fixture_source(src1)
            st = json.loads((src1 / "data" / "area52.json").read_text(encoding="utf-8"))
            st["schema_version"] = 2
            (src1 / "data" / "area52.json").write_text(json.dumps(st), encoding="utf-8")
            with self.assertRaises(bk.BackupError) as c1:
                bk.export_backup(src1, root / "b1.tar.gz", ack_private=True)
            self.assertTrue("schema_version" in str(c1.exception) or "Blood-Ladepfad" in str(c1.exception))

            # 2) next_cursor=1 bei Nachricht mit cursor=2 abgelehnt
            src2 = root / "src2"
            make_fixture_source(src2)
            st2 = json.loads((src2 / "data" / "area52.json").read_text(encoding="utf-8"))
            st2["next_cursor"] = 1
            (src2 / "data" / "area52.json").write_text(json.dumps(st2), encoding="utf-8")
            with self.assertRaises(bk.BackupError) as c2:
                bk.export_backup(src2, root / "b2.tar.gz", ack_private=True)
            self.assertTrue("Cursor" in str(c2.exception) or "Blood-Ladepfad" in str(c2.exception))

            # 3) Dateigrößenabweichung zwischen data/files/file-1 und area52.json abgelehnt
            src3 = root / "src3"
            make_fixture_source(src3)
            (src3 / "data" / "files" / "file-1").write_bytes(b"short")
            with self.assertRaises(bk.BackupError) as c3:
                bk.export_backup(src3, root / "b3.tar.gz", ack_private=True)
            self.assertTrue("Dateigröße" in str(c3.exception) or "Blood-Ladepfad" in str(c3.exception))

    def test_claude_449_fresh_install_unknown_fields_no_overwrite_and_truncated_archive(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            src = root / "src"
            arc = root / "backup.tar.gz"
            make_fixture_source(src)
            bk.export_backup(src, arc, ack_private=True)

            # 1) Vorhandenes Archiv nicht überschreiben
            with self.assertRaises(bk.BackupError) as c_ow:
                bk.export_backup(src, arc, ack_private=True)
            self.assertIn("existiert bereits", str(c_ow.exception))

            # 2) Wiederherstellung in frische Area52-Installation (.area52-install + leeres data/files/) erlaubt
            fresh = root / "fresh"
            (fresh / "data" / "files").mkdir(parents=True)
            (fresh / ".area52-install").write_text("managed_by=area52-install\n", encoding="utf-8")
            (fresh / "public").mkdir()
            bk.restore_backup(arc, fresh)
            self.assertTrue((fresh / "data" / "area52.json").is_file())

            # 3) Abgeschnittenes Archiv liefert klare Meldung
            trunc = root / "trunc.tar.gz"
            raw_arc = arc.read_bytes()
            trunc.write_bytes(raw_arc[: len(raw_arc) // 2])
            with self.assertRaises(bk.BackupError) as c_tr:
                bk.verify_backup(trunc)
            self.assertIn("abgeschnitten", str(c_tr.exception))

            # 4) Unbekannte Felder abgelehnt
            src_unk = root / "src_unk"
            make_fixture_source(src_unk)
            st = json.loads((src_unk / "data" / "area52.json").read_text(encoding="utf-8"))
            st["extra_secret_field"] = "nope"
            (src_unk / "data" / "area52.json").write_text(json.dumps(st), encoding="utf-8")
            with self.assertRaises(bk.BackupError) as c_unk:
                bk.export_backup(src_unk, root / "unk.tar.gz", ack_private=True)
            self.assertIn("Unbekannte Felder", str(c_unk.exception))

            # 5) Unbekanntes Feld in avatar abgelehnt
            src_av = root / "src_av"
            make_fixture_source(src_av)
            st_av = json.loads((src_av / "data" / "area52.json").read_text(encoding="utf-8"))
            st_av["sessions"][0]["avatar"]["extra"] = "nope"
            (src_av / "data" / "area52.json").write_text(json.dumps(st_av), encoding="utf-8")
            with self.assertRaises(bk.BackupError) as c_av:
                bk.export_backup(src_av, root / "av.tar.gz", ack_private=True)
            self.assertIn("avatar", str(c_av.exception))

            # 6) Älteres Serverprogramm ohne area52-check-v1 Marker wird NICHT gestartet!
            old_bin = root / "old-area52"
            old_bin.write_text("#!/bin/sh\necho SHOULD_NOT_RUN > " + str(root / "ran.flag") + "\n", encoding="utf-8")
            old_bin.chmod(0o755)
            with self.assertRaises(bk.BackupError) as c_old:
                bk.run_blood_check(src / "data", old_bin)
            self.assertIn("Älteres Serverprogramm", str(c_old.exception))
            self.assertFalse((root / "ran.flag").exists())

            # 7) Relativer --server-bin-Pfad mit Leerzeichen funktioniert trotz leerem temp-cwd
            rel_dir = root / "my bin dir"
            rel_dir.mkdir()
            fake_ok = rel_dir / "area52-current"
            fake_ok.write_text("#!/bin/sh\necho 'OK: Area52 data valid [area52-check-v1]'\n", encoding="utf-8")
            fake_ok.chmod(0o755)
            prev_cwd = os.getcwd()
            try:
                os.chdir(root)
                rel_bin = pathlib.Path("./my bin dir/area52-current")
                arc_rel = root / "rel.tar.gz"
                m_rel = bk.export_backup(src, arc_rel, ack_private=True, server_bin=rel_bin)
                self.assertTrue(m_rel["_blood_checked"])
                dst_rel = root / "dst rel"
                m_res = bk.restore_backup(arc_rel, dst_rel, server_bin=rel_bin)
                self.assertTrue(m_res["_blood_checked"])
            finally:
                os.chdir(prev_cwd)

    def test_b6_task_stands_reviews_approvals_roundtrip(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            src = root / "src"
            dst = root / "dst"
            arc = root / "b6.tar.gz"
            make_fixture_source(src)
            st = json.loads((src / "data" / "area52.json").read_text(encoding="utf-8"))
            st["messages"][0]["task_stands"] = [
                {
                    "stand_id": "stand-1",
                    "stand": "Entwurf-S1",
                    "author": "Ada",
                    "author_session_id": "session-1",
                    "author_key_id": "key-ada",
                    "summary": "Erster Stand",
                    "created_at": "2026-12-29T10:10:00Z",
                    "idempotency_key": "s1",
                }
            ]
            st["messages"][0]["task_reviews"] = [
                {
                    "review_id": "review-1",
                    "stand_id": "stand-1",
                    "reviewer": "Ben",
                    "reviewer_session_id": "session-2",
                    "reviewer_key_id": "key-ben",
                    "kind": "gelesen",
                    "result": "pass",
                    "evidence": "Anhang geprüft",
                    "untested": "nicht ausgeführt",
                    "created_at": "2026-12-29T10:11:00Z",
                    "idempotency_key": "r1",
                }
            ]
            st["messages"][0]["task_approvals"] = [
                {
                    "approval_id": "approval-1",
                    "stand_id": "stand-1",
                    "action": "install",
                    "decision": "approved",
                    "operator": "Alex",
                    "operator_session_id": "operator",
                    "note": "Nur Installation",
                    "created_at": "2026-12-29T10:12:00Z",
                    "idempotency_key": "a1",
                }
            ]
            (src / "data" / "area52.json").write_text(json.dumps(st, ensure_ascii=False, indent=2), encoding="utf-8")

            manifest = bk.export_backup(src, arc, ack_private=True)
            self.assertTrue(manifest["_blood_checked"])
            bk.restore_backup(arc, dst)
            restored = json.loads((dst / "data" / "area52.json").read_text(encoding="utf-8"))
            self.assertEqual(restored["messages"][0]["task_stands"], st["messages"][0]["task_stands"])
            self.assertEqual(restored["messages"][0]["task_reviews"], st["messages"][0]["task_reviews"])
            self.assertEqual(restored["messages"][0]["task_approvals"], st["messages"][0]["task_approvals"])


if __name__ == "__main__":
    unittest.main()

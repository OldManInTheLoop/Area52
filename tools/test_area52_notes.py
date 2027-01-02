"""Merkliste am echten Server: Rechte, Ablauf, Neustart und gescheitertes Speichern."""
import json, pathlib, unittest
import area52_backup as backup
from test_area52_clear_room import BIN, ClearRoom as Base


class Notes(Base):
    test_clear = test_normal_edit_and_failed_edit_keep_history = test_failed_save_keeps_history_and_files = None

    def note(self, data, path="", token=None, expect=None):
        return self.api("operator/notes" + path, data, token or self.op, expect)

    def notes(self):
        return self.api("operator/notes", token=self.op)["notes"]

    def test_only_operator(self):
        n = self.note({"text": "privat"})["note"]["note_id"]
        for data, path in ((None, ""), ({"text": "x"}, ""), ({"done": True}, "/" + n), ({}, f"/{n}/delete")):
            self.note(data, path, self.anna, 403)
            self.note(data, path, "falsch", 401)
        self.assertNotIn("privat", json.dumps(self.api("messages?since=0", token=self.anna)))

    def test_flow_and_restart(self):
        msg = self.post(self.anna, "streng geheim", room_id=self.room)["message_id"]
        a = self.note({"message_id": msg}, expect=201)["note"]
        self.assertEqual(self.note({"message_id": msg, "text": " später "})["note"], {**a, "text": "später"})
        free = self.note({"text": "frei äöü 🙂"})["note"]
        self.assertTrue(self.note({"done": True}, "/" + a["note_id"])["note"]["done_at"])
        # Eine erledigte Notiz blockiert kein neues Merken derselben Nachricht.
        b = self.note({"message_id": msg})["note"]
        self.assertNotEqual(a["note_id"], b["note_id"])
        want = self.notes(); self.assertEqual(len(want), 3)
        self.assertNotIn("geheim", (self.root / "data/area52_notes.json").read_text())
        self.stop(); self.start(); self.op = self.login_op()
        self.assertEqual(self.notes(), want)
        self.clear()
        self.assertEqual(self.notes(), want)
        left = self.note({}, f"/{b['note_id']}/delete")["notes"]
        self.assertEqual([n["note_id"] for n in left], [a["note_id"], free["note_id"]])
        self.note({"message_id": msg}, expect=404)

    def test_bad_input(self):
        n = self.note({"text": "x"})["note"]["note_id"]
        for data in ({}, {"text": "  "}, {"text": "x" * 4001}): self.note(data, expect=400)
        self.note({"message_id": "message-999"}, expect=404)
        self.note({"text": " "}, "/" + n, expect=400)
        self.note({"done": True}, "/fehlt", expect=404)
        self.note({}, "/fehlt/delete", expect=404)
        self.assertEqual([x["text"] for x in self.notes()], ["x"])

    def test_failed_save_and_broken_file(self):
        self.note({"text": "bleibt"})
        file = self.root / "data/area52_notes.json"; keep = file.read_bytes()
        file.unlink(); file.mkdir(); (file / "x").touch()
        self.note({"text": "neu"}, expect=500)
        self.assertEqual([x["text"] for x in self.notes()], ["bleibt"])
        (file / "x").unlink(); file.rmdir(); file.write_bytes(b"{kaputt")
        self.stop(); self.start(); self.op = self.login_op()
        self.note({"text": "neu"}, expect=500)
        self.assertEqual(file.read_bytes(), b"{kaputt")  # nie überschreiben
        self.post(self.op, "Chat läuft weiter")
        file.write_bytes(keep)
        self.assertEqual([x["text"] for x in self.notes()], ["bleibt"])

    def test_backup_keeps_notes_after_room_clear(self):
        self.note({"text": "in der Sicherung"}); want = self.notes()
        self.clear()
        self.stop()
        archive, target = self.root / "s.tar.gz", self.root / "neu"
        backup.export_backup(self.root, archive, ack_private=True, server_bin=pathlib.Path(BIN))
        backup.restore_backup(archive, target, server_bin=pathlib.Path(BIN))
        self.assertNotIn("resume_id", (target / "data/area52.json").read_text())
        self.assertEqual(json.loads((target / "data/area52_notes.json").read_text())["entries"], want)


del Base
if __name__ == "__main__":
    unittest.main()

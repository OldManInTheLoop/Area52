#!/usr/bin/env python3
"""Area52 Backup, Verify & Restore CLI (Offline-Verfahren, Operator-only, stdlib-only).

Erfüllt Abnahmekriterien A1–A7 (docs/ACCEPTANCE.md):
  - A1: Nur lokal durch den Operator (kein MCP-Tool), Datenschutz-Hinweis vor Export, Archiv-Modus 0600.
  - A2: Manifest (format_version=1, Dateinamen, Größen, SHA-256). Strikt ohne operator_code.json,
        Bearer-Tokens, Schlüsseldateien, PID-/Log-Dateien oder Symlinks.
        Sitzungsidentitäten (inkl. relogin_salt/relogin_hash, online=false) bleiben erhalten.
  - A3/A4: Geprüfte Wiederherstellung in ein leeres Ziel; atomares Staging, Modus 0700/0600.
  - A5/A6: Lehnt manipulierte/unvollständige Archive, unbekannte Formatversionen, Pfad-Traversal,
           Symlinks, belegte Ziele und laufende Instanzen ab; hinterlässt keine Teilinstallation.
  - A7: Reines Offline-Verfahren — weist eine laufende Quelle ab, damit Nachrichten und Anhänge
        stets konsistent zusammenpassen.
"""
import argparse
import hashlib
import io
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import zlib

FORMAT_VERSION = 1
CHECK_CAPABILITY_MARKER = b"area52-check-v1"
SAFE_FILE_ID_RE = re.compile(r"^[A-Za-z0-9._-]+$")
ALLOWED_DATA_JSON = ("data/area52.json", "data/area52_rooms.json", "data/area52_settings.json", "data/area52_notes.json")
FORBIDDEN_NAMES = ("operator_code.json", ".key", ".pid", ".log", "relay_status.json")
ALLOWED_STATE_KEYS = {
    "schema_version", "next_serial", "next_file_serial", "next_cursor",
    "sessions", "messages", "files", "idempotency", "acks",
}
ALLOWED_SESSION_KEYS = {
    "session_id", "agent_id", "username", "harness", "model", "reasoning_effort",
    "avatar", "online", "relogin_salt", "relogin_hash", "key_id", "last_seen_at",
}
ALLOWED_AVATAR_KEYS = {"color", "label"}
ALLOWED_MESSAGE_KEYS = {
    "message_id", "room_id", "sender_session_id", "recipient_session_id",
    "recipient_agent_id", "message_type", "content", "cursor", "created_at",
    "idempotency_key", "file_ids", "edited_at", "deleted", "task_status",
    "task_owner", "sender_model",
    "task_stands", "task_reviews", "task_approvals",
}
ALLOWED_TASK_STAND_KEYS = {
    "stand_id", "stand", "author", "author_session_id", "author_key_id", "summary", "created_at", "idempotency_key",
}
ALLOWED_TASK_REVIEW_KEYS = {
    "review_id", "stand_id", "reviewer", "reviewer_session_id", "reviewer_key_id", "kind", "result",
    "evidence", "untested", "created_at", "idempotency_key",
}
ALLOWED_TASK_APPROVAL_KEYS = {
    "approval_id", "stand_id", "action", "decision", "operator", "operator_session_id",
    "note", "created_at", "idempotency_key",
}
ALLOWED_FILE_KEYS = {"file_id", "filename", "content_type", "size", "owner_session_id", "created_at"}
ALLOWED_ROOMS_KEYS = {"next_room_serial", "rooms"}
ALLOWED_ROOM_ITEM_KEYS = {"room_id", "name", "topic", "members", "cleared_through"}
ALLOWED_NOTE_KEYS = {"note_id", "text", "message_id", "created_at", "done_at"}
ALLOWED_SETTINGS_KEYS = {"allowlist_enabled", "allowed_agents", "librarian_enabled", "enabled_plugins"}
INCLUDED_SESSION_FIELDS = [
    "session_id",
    "agent_id",
    "username",
    "harness",
    "model",
    "reasoning_effort",
    "avatar",
    "online",
    "relogin_salt",
    "relogin_hash",
    "key_id",
    "last_seen_at",
]
PRIVACY_NOTICE = (
    "HINWEIS / NOTICE: Diese Sicherung enthält alle öffentlichen und privaten Direktnachrichten, "
    "Räume, Anhänge und die Merkliste. Nicht enthalten sind Operator-Zugangsdaten (operator_code.json), "
    "Sitzungstokens und Agenten-Schlüsseldateien (~/.config/area52/keys)."
)


class BackupError(RuntimeError):
    pass


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def is_area52_running_in(base_dir: pathlib.Path) -> bool:
    """Prüft per PID-Datei und /proc, ob in base_dir aktuell ein Area52-Server läuft."""
    resolved = base_dir.resolve()
    pid_file = resolved / "data" / "area52.pid"
    if pid_file.exists():
        try:
            pid = int(pid_file.read_text(encoding="utf-8").strip())
            cmdline = pathlib.Path(f"/proc/{pid}/cmdline").read_bytes().replace(b"\x00", b" ").decode("utf-8", "ignore")
            if "area52" in cmdline:
                return True
        except Exception:
            pass
    proc_root = pathlib.Path("/proc")
    if proc_root.is_dir():
        for entry in proc_root.iterdir():
            if not entry.name.isdigit() or int(entry.name) == os.getpid():
                continue
            try:
                cwd = (entry / "cwd").resolve()
                if cwd != resolved:
                    continue
                cmdline = (entry / "cmdline").read_bytes().replace(b"\x00", b" ").decode("utf-8", "ignore")
                if "area52-current" in cmdline or "area52_server" in cmdline:
                    return True
            except Exception:
                continue
    return False


def _validate_archive_relpath(relpath: str) -> str:
    if not relpath or relpath.startswith("/") or relpath.startswith("\\"):
        raise BackupError(f"Unzulässiger Archivpfad (absolut): {relpath!r}")
    parts = pathlib.PurePosixPath(relpath).parts
    if ".." in parts or any(p == "" for p in parts):
        raise BackupError(f"Unzulässiger Archivpfad (Traversal): {relpath!r}")
    low = relpath.lower()
    for bad in FORBIDDEN_NAMES:
        if low.endswith(bad) or f"/{bad}" in low:
            raise BackupError(f"Verbotene Geheimnis-/Laufzeitdatei im Archiv: {relpath!r}")
    if relpath == "manifest.json":
        return relpath
    if relpath in ALLOWED_DATA_JSON:
        return relpath
    if len(parts) == 3 and parts[0] == "data" and parts[1] == "files" and SAFE_FILE_ID_RE.match(parts[2]):
        return relpath
    raise BackupError(f"Unzulässiger oder unbekannter Dateipfad im Archiv: {relpath!r}")


MAX_AREA52_FILE_SIZE = 16 * 1024 * 1024  # entspricht MAX_FILE_SIZE in files.blood
VALID_MESSAGE_TYPES = {"public", "direct", "broadcast", "system"}


def _is_pos_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v >= 1


def _check_allowed_keys(obj: dict, allowed: set[str], label: str):
    unknown = set(obj.keys()) - allowed
    if unknown:
        raise BackupError(f"Unbekannte Felder in {label}: {sorted(unknown)}")


def _binary_supports_check(bin_path: pathlib.Path) -> bool:
    """Prüft vor dem Start anhand des eingebetteten Markers, ob das Binary --check kennt (verhindert versehentlichen Serverstart)."""
    try:
        data = bin_path.read_bytes()
        return CHECK_CAPABILITY_MARKER in data
    except OSError:
        return False


def _find_server_bin(explicit: pathlib.Path | None = None, base_hint: pathlib.Path | None = None) -> pathlib.Path | None:
    if explicit is not None:
        return explicit.resolve()
    # Zuerst das Programm neben diesem Werkzeug nehmen (nicht das ggf. ältere der Quelle!)
    cands = [pathlib.Path(__file__).resolve().parent.parent / "server" / "area52-current"]
    if base_hint is not None:
        cands.append(base_hint / "server" / "area52-current")
    for c in cands:
        if c.is_file() and os.access(c, os.X_OK) and _binary_supports_check(c):
            return c.resolve()
    return None


def run_blood_check(data_dir: pathlib.Path, server_bin: pathlib.Path | None) -> bool:
    """Führt `area52-current --check <data-dir>` in einem leeren temporären Arbeitsordner aus.
    Gibt True zurück, wenn mit dem Serverprogramm geprüft wurde, False wenn kein --check-fähiges Binary vorliegt."""
    if server_bin is None:
        return False
    resolved_bin = server_bin.resolve()
    if not resolved_bin.is_file() or not os.access(resolved_bin, os.X_OK):
        raise BackupError(f"Server-Programm nicht ausführbar: {resolved_bin}")
    if not _binary_supports_check(resolved_bin):
        raise BackupError(
            f"Älteres Serverprogramm ohne --check-Unterstützung erkannt ({resolved_bin}) — nicht gestartet, um Port 8080 und Daten zu schützen."
        )
    with tempfile.TemporaryDirectory(prefix="area52-check-") as empty_cwd:
        try:
            proc = subprocess.run(
                [str(resolved_bin), "--check", str(data_dir.resolve())],
                cwd=empty_cwd,
                capture_output=True,
                text=True,
                timeout=15,
            )
        except subprocess.TimeoutExpired:
            raise BackupError("Zeitablauf bei area52-current --check (Prozess abgebrochen).") from None
        except OSError as e:
            raise BackupError(f"Server-Programm konnte nicht gestartet werden ({resolved_bin}): {e}") from None
    if proc.returncode != 0 or "OK: Area52 data valid" not in (proc.stdout or ""):
        detail = (proc.stderr or proc.stdout or "").strip()
        raise BackupError(f"Blood-Ladepfad (--check) fehlgeschlagen (rc={proc.returncode}): {detail}")
    return True


def _sanitize_area52_json(raw: bytes) -> tuple[bytes, dict[str, int]]:
    """Prüft erlaubte Felder in area52.json, setzt online=false und liefert {file_id: expected_size}."""
    try:
        doc = json.loads(raw.decode("utf-8"))
    except Exception as e:
        raise BackupError(f"data/area52.json ist kein gültiges JSON: {e}") from None
    if not isinstance(doc, dict):
        raise BackupError("data/area52.json muss ein JSON-Objekt sein.")
    _check_allowed_keys(doc, ALLOWED_STATE_KEYS, "data/area52.json")
    if doc.get("schema_version") != 1 or isinstance(doc.get("schema_version"), bool):
        raise BackupError(f"Nicht unterstützte schema_version in area52.json: {doc.get('schema_version')!r} (erwartet: 1).")
    if not _is_pos_int(doc.get("next_serial")):
        raise BackupError("Pflichtfeld 'next_serial' in area52.json fehlt oder ist ungültig.")
    if not _is_pos_int(doc.get("next_cursor")):
        raise BackupError("Pflichtfeld 'next_cursor' in area52.json fehlt oder ist ungültig.")
    next_file_serial = doc.get("next_file_serial", 1)
    if not _is_pos_int(next_file_serial):
        raise BackupError("'next_file_serial' in area52.json ist ungültig.")
    if not isinstance(doc.get("sessions"), list) or not isinstance(doc.get("messages"), list):
        raise BackupError("Pflichtfelder 'sessions' und 'messages' müssen Listen sein.")
    if "files" in doc and not isinstance(doc.get("files"), list):
        raise BackupError("'files' in area52.json muss eine Liste sein.")
    if "idempotency" in doc and not isinstance(doc.get("idempotency"), list):
        raise BackupError("'idempotency' in area52.json muss eine Liste sein.")
    if "acks" in doc and not isinstance(doc.get("acks"), list):
        raise BackupError("'acks' in area52.json muss eine Liste sein.")

    next_cursor = doc["next_cursor"]
    for s in doc["sessions"]:
        if not isinstance(s, dict):
            raise BackupError("Ungültiger Sitzungseintrag in area52.json.")
        # Die Wiederaufnahme-Kennung gilt nur für laufende Fenster und gehört nicht in eine Sicherung.
        s.pop("resume_id", None)
        _check_allowed_keys(s, ALLOWED_SESSION_KEYS, "sessions[]")
        if isinstance(s.get("avatar"), dict):
            _check_allowed_keys(s["avatar"], ALLOWED_AVATAR_KEYS, "sessions[].avatar")
        if not (s.get("session_id") or "").strip() or not (s.get("agent_id") or "").strip():
            raise BackupError("Sitzung ohne session_id oder agent_id in area52.json.")
        s["online"] = False

    seen_mids: set[str] = set()
    for m in doc["messages"]:
        if not isinstance(m, dict):
            raise BackupError("Ungültiger Nachrichteneintrag in area52.json.")
        _check_allowed_keys(m, ALLOWED_MESSAGE_KEYS, "messages[]")
        mid = m.get("message_id")
        cur = m.get("cursor")
        mtype = m.get("message_type")
        if not isinstance(mid, str) or not mid:
            raise BackupError("Nachricht ohne message_id in area52.json.")
        if mid in seen_mids:
            raise BackupError(f"Doppelte message_id in area52.json: {mid!r}")
        seen_mids.add(mid)
        if not isinstance(m.get("sender_session_id"), str) or not m["sender_session_id"]:
            raise BackupError(f"Nachricht {mid} ohne sender_session_id.")
        if not isinstance(m.get("content"), str):
            raise BackupError(f"Nachricht {mid} ohne gültiges content-Feld.")
        if not _is_pos_int(cur) or cur >= next_cursor:
            raise BackupError(
                f"Ungültiger Cursor {cur!r} in {mid} (muss >= 1 und < next_cursor={next_cursor} sein)."
            )
        if mtype not in VALID_MESSAGE_TYPES:
            raise BackupError(f"Ungültiger message_type {mtype!r} in {mid}.")
        for fid in m.get("file_ids") or []:
            if not isinstance(fid, str) or not SAFE_FILE_ID_RE.match(fid):
                raise BackupError(f"Ungültige file_id {fid!r} in Nachricht {mid}.")
        for st in m.get("task_stands") or []:
            if not isinstance(st, dict):
                raise BackupError(f"Ungültiger task_stands-Eintrag in {mid}.")
            _check_allowed_keys(st, ALLOWED_TASK_STAND_KEYS, f"messages[{mid}].task_stands[]")
            if not st.get("stand_id") or not isinstance(st.get("stand"), str) or not st["stand"].strip() or not st.get("author_session_id"):
                raise BackupError(f"Unvollständiger task_stands-Eintrag in {mid}.")
        for rev in m.get("task_reviews") or []:
            if not isinstance(rev, dict):
                raise BackupError(f"Ungültiger task_reviews-Eintrag in {mid}.")
            _check_allowed_keys(rev, ALLOWED_TASK_REVIEW_KEYS, f"messages[{mid}].task_reviews[]")
            if not rev.get("review_id") or not rev.get("stand_id") or not rev.get("reviewer_session_id"):
                raise BackupError(f"Unvollständiger task_reviews-Eintrag in {mid}.")
            if rev.get("kind") not in ("gelesen", "ausgefuehrt"):
                raise BackupError(f"Ungültige Prüfart {rev.get('kind')!r} in {mid}.")
            if rev.get("result") not in ("pass", "fail", "offen"):
                raise BackupError(f"Ungültiges Prüfergebnis {rev.get('result')!r} in {mid}.")
        for app in m.get("task_approvals") or []:
            if not isinstance(app, dict):
                raise BackupError(f"Ungültiger task_approvals-Eintrag in {mid}.")
            _check_allowed_keys(app, ALLOWED_TASK_APPROVAL_KEYS, f"messages[{mid}].task_approvals[]")
            if not app.get("approval_id") or not app.get("stand_id") or not isinstance(app.get("action"), str) or not app["action"].strip() or not app.get("operator_session_id"):
                raise BackupError(f"Unvollständiger task_approvals-Eintrag in {mid}.")
            if app.get("decision") not in ("approved", "revoked"):
                raise BackupError(f"Ungültige Freigabe-Entscheidung {app.get('decision')!r} in {mid}.")

    ref_files: dict[str, int] = {}
    for f in doc.get("files") or []:
        if not isinstance(f, dict):
            raise BackupError("Ungültiger Dateieintrag in area52.json.")
        _check_allowed_keys(f, ALLOWED_FILE_KEYS, "files[]")
        fid = f.get("file_id")
        fname = f.get("filename")
        owner = f.get("owner_session_id")
        size = f.get("size")
        if not isinstance(fid, str) or not SAFE_FILE_ID_RE.match(fid):
            raise BackupError(f"Ungültige file_id in area52.json: {fid!r}")
        if not isinstance(fname, str) or not fname.strip():
            raise BackupError(f"Leerer filename für {fid} in area52.json.")
        if not isinstance(owner, str) or not owner:
            raise BackupError(f"Fehlende owner_session_id für {fid} in area52.json.")
        if not isinstance(size, int) or isinstance(size, bool) or size < 0 or size > MAX_AREA52_FILE_SIZE:
            raise BackupError(f"Ungültige Dateigröße {size!r} für {fid} in area52.json.")
        ref_files[fid] = size

    for mp in doc.get("idempotency") or []:
        if not isinstance(mp, dict) or not mp.get("key") or not mp.get("message_id"):
            raise BackupError("Ungültiger idempotency-Eintrag in area52.json.")
    for ack in doc.get("acks") or []:
        if not isinstance(ack, dict) or not ack.get("message_id") or not isinstance(ack.get("session_ids"), list):
            raise BackupError("Ungültiger ack-Eintrag in area52.json.")
        if any(not isinstance(sid, str) or not sid for sid in ack["session_ids"]):
            raise BackupError("Leere session_id in acks in area52.json.")

    clean_bytes = (json.dumps(doc, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    return clean_bytes, ref_files


def _validate_strict_rooms(raw: bytes) -> bytes:
    try:
        doc = json.loads(raw.decode("utf-8"))
    except Exception as e:
        raise BackupError(f"data/area52_rooms.json ist kein gültiges JSON: {e}") from None
    if not isinstance(doc, dict):
        raise BackupError("data/area52_rooms.json muss ein JSON-Objekt sein.")
    _check_allowed_keys(doc, ALLOWED_ROOMS_KEYS, "data/area52_rooms.json")
    if "next_room_serial" not in doc or not isinstance(doc.get("rooms"), list):
        raise BackupError("data/area52_rooms.json fehlen Pflichtfelder ('next_room_serial', 'rooms').")
    for rm in doc["rooms"]:
        if not isinstance(rm, dict):
            raise BackupError("Ungültiger Raumeintrag in data/area52_rooms.json.")
        _check_allowed_keys(rm, ALLOWED_ROOM_ITEM_KEYS, "rooms[]")
    return raw


def _validate_strict_notes(raw: bytes) -> bytes:
    try:
        doc = json.loads(raw.decode("utf-8"))
    except Exception as e:
        raise BackupError(f"data/area52_notes.json ist kein gültiges JSON: {e}") from None
    if not isinstance(doc, dict) or not isinstance(doc.get("entries"), list):
        raise BackupError("data/area52_notes.json muss eine Liste 'entries' enthalten.")
    _check_allowed_keys(doc, {"entries", "loaded"}, "data/area52_notes.json")
    for note in doc["entries"]:
        if not isinstance(note, dict) or not isinstance(note.get("note_id"), str) or not isinstance(note.get("created_at"), int):
            raise BackupError("Ungültiger Eintrag in data/area52_notes.json.")
        _check_allowed_keys(note, ALLOWED_NOTE_KEYS, "entries[]")
    return raw


def _validate_strict_settings(raw: bytes) -> bytes:
    try:
        doc = json.loads(raw.decode("utf-8"))
    except Exception as e:
        raise BackupError(f"data/area52_settings.json ist kein gültiges JSON: {e}") from None
    if not isinstance(doc, dict):
        raise BackupError("data/area52_settings.json muss ein JSON-Objekt sein.")
    _check_allowed_keys(doc, ALLOWED_SETTINGS_KEYS, "data/area52_settings.json")
    if (
        not isinstance(doc.get("allowlist_enabled"), bool)
        or not isinstance(doc.get("allowed_agents"), list)
        or not all(isinstance(name, str) for name in doc["allowed_agents"])
        or ("librarian_enabled" in doc) == ("enabled_plugins" in doc)
        or ("librarian_enabled" in doc and not isinstance(doc["librarian_enabled"], bool))
        or ("enabled_plugins" in doc and (
            not isinstance(doc["enabled_plugins"], list)
            or not all(isinstance(pid, str) and pid.strip() for pid in doc["enabled_plugins"])
            or len(set(doc["enabled_plugins"])) != len(doc["enabled_plugins"])
        ))
    ):
        raise BackupError("data/area52_settings.json fehlen Pflichtfelder.")
    return raw


def export_backup(
    source_dir: pathlib.Path,
    out_archive: pathlib.Path,
    ack_private: bool = False,
    server_bin: pathlib.Path | None = None,
) -> dict:
    if not ack_private:
        raise BackupError(f"{PRIVACY_NOTICE}\nBitte mit --ack-private bestätigen.")
    out_path = out_archive.resolve()
    if out_path.exists():
        raise BackupError(f"Zieldatei existiert bereits und wird nicht überschrieben: {out_path}")
    src = source_dir.resolve()
    data_dir = src / "data"
    if not data_dir.is_dir():
        raise BackupError(f"Kein data/-Ordner in Quelle gefunden: {data_dir}")
    if is_area52_running_in(src):
        raise BackupError(
            f"Quelle läuft noch ({src}). Reines Offline-Verfahren: bitte Area52 zuerst stoppen (A7)."
        )
    # Wenn ein --check-fähiges Blood-Binary verfügbar ist, Quelle direkt mit dem echten Ladepfad prüfen
    blood_checked = run_blood_check(data_dir, _find_server_bin(server_bin, src))

    state_file = data_dir / "area52.json"
    if not state_file.is_file() or state_file.is_symlink():
        raise BackupError(f"Fehlende oder unzulässige Datei: {state_file}")

    entries: list[tuple[str, bytes]] = []
    state_bytes, ref_files = _sanitize_area52_json(state_file.read_bytes())
    entries.append(("data/area52.json", state_bytes))

    rooms_file = data_dir / "area52_rooms.json"
    if rooms_file.exists():
        if rooms_file.is_symlink() or not rooms_file.is_file():
            raise BackupError(f"Unzulässige Raumdatei (Symlink/kein File): {rooms_file}")
        entries.append(("data/area52_rooms.json", _validate_strict_rooms(rooms_file.read_bytes())))

    settings_file = data_dir / "area52_settings.json"
    if settings_file.exists():
        if settings_file.is_symlink() or not settings_file.is_file():
            raise BackupError(f"Unzulässige Einstellungsdatei (Symlink/kein File): {settings_file}")
        entries.append(("data/area52_settings.json", _validate_strict_settings(settings_file.read_bytes())))

    notes_file = data_dir / "area52_notes.json"
    if notes_file.exists():
        if notes_file.is_symlink() or not notes_file.is_file():
            raise BackupError("data/area52_notes.json ist keine reguläre Datei.")
        entries.append(("data/area52_notes.json", _validate_strict_notes(notes_file.read_bytes())))

    files_dir = data_dir / "files"
    for fid, expected_size in sorted(ref_files.items()):
        fpath = files_dir / fid
        if not fpath.is_file() or fpath.is_symlink():
            raise BackupError(f"Referenzierter Anhang fehlt oder ist Symlink: {fpath}")
        fbytes = fpath.read_bytes()
        if len(fbytes) != expected_size:
            raise BackupError(
                f"Dateigröße von {fpath} ({len(fbytes)} Bytes) weicht von area52.json ({expected_size} Bytes) ab."
            )
        entries.append((f"data/files/{fid}", fbytes))

    manifest = {
        "format_version": FORMAT_VERSION,
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "included_session_identity_fields": INCLUDED_SESSION_FIELDS,
        "excluded_secrets": ["data/operator_code.json", "bearer_tokens", "~/.config/area52/keys/*"],
        "files": [
            {"path": rel, "size": len(blob), "sha256": _sha256_bytes(blob)}
            for rel, blob in entries
        ],
    }
    manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_name(f".{out_path.name}.tmp.{os.getpid()}")
    try:
        fd = os.open(tmp_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as fh:
            with tarfile.open(fileobj=fh, mode="w:gz") as tf:
                def _add(name: str, data: bytes):
                    ti = tarfile.TarInfo(name=name)
                    ti.size = len(data)
                    ti.mode = 0o600
                    ti.mtime = int(time.time())
                    tf.addfile(ti, io.BytesIO(data))

                _add("manifest.json", manifest_bytes)
                for rel, blob in entries:
                    _add(rel, blob)
        os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, out_path)
        os.chmod(out_path, 0o600)
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except Exception:
            pass
        raise
    manifest["_blood_checked"] = blood_checked
    return manifest


def verify_backup(
    archive_path: pathlib.Path,
    server_bin: pathlib.Path | None = None,
) -> tuple[dict, dict[str, bytes]]:
    """Prüft ein Sicherungsarchiv vollständig gegen Formatversion, Pfadregeln, Größen und SHA-256."""
    if not archive_path.is_file():
        raise BackupError(f"Archiv nicht gefunden: {archive_path}")
    try:
        tf = tarfile.open(archive_path, mode="r:*")
    except Exception as e:
        raise BackupError(f"Archiv unlesbar: {e}") from None

    archive_blobs: dict[str, bytes] = {}
    try:
        with tf:
            for member in tf.getmembers():
                if member.issym() or member.islnk() or not member.isfile():
                    raise BackupError(f"Unzulässiger Archiveintrag (Symlink/Link/kein reguläres File): {member.name!r}")
                clean_name = _validate_archive_relpath(member.name)
                if clean_name in archive_blobs:
                    raise BackupError(f"Doppelter Eintrag im Archiv: {clean_name!r}")
                fobj = tf.extractfile(member)
                if fobj is None:
                    raise BackupError(f"Eintrag nicht lesbar: {clean_name!r}")
                archive_blobs[clean_name] = fobj.read()
    except BackupError:
        raise
    except (EOFError, tarfile.TarError, zlib.error, OSError) as e:
        raise BackupError(f"Archiv ist abgeschnitten oder beschädigt: {e}") from None

    if "manifest.json" not in archive_blobs:
        raise BackupError("manifest.json fehlt im Archiv.")
    try:
        manifest = json.loads(archive_blobs["manifest.json"].decode("utf-8"))
    except Exception as e:
        raise BackupError(f"manifest.json unlesbar: {e}") from None

    if not isinstance(manifest, dict):
        raise BackupError("manifest.json hat falsches Format.")
    ver = manifest.get("format_version")
    if ver != FORMAT_VERSION:
        raise BackupError(f"Unbekannte/nicht unterstützte Formatversion: {ver!r} (erwartet: {FORMAT_VERSION}).")

    m_files = manifest.get("files")
    if not isinstance(m_files, list) or not m_files:
        raise BackupError("manifest.json enthält keine gültige Dateiliste.")

    expected_paths: set[str] = set()
    for item in m_files:
        if not isinstance(item, dict):
            raise BackupError("Ungültiger Eintrag in manifest.json.")
        rel = _validate_archive_relpath(str(item.get("path") or ""))
        if rel == "manifest.json":
            raise BackupError("manifest.json darf sich nicht selbst in files[] listen.")
        expected_paths.add(rel)
        if rel not in archive_blobs:
            raise BackupError(f"Datei laut Manifest fehlt im Archiv: {rel}")
        blob = archive_blobs[rel]
        if len(blob) != item.get("size"):
            raise BackupError(f"Größenabweichung bei {rel}: erwartet {item.get('size')}, ist {len(blob)}.")
        actual_sha = _sha256_bytes(blob)
        if actual_sha != item.get("sha256"):
            raise BackupError(f"SHA-256-Prüfsummenabweichung bei {rel}.")

    actual_data_paths = set(archive_blobs.keys()) - {"manifest.json"}
    extra = actual_data_paths - expected_paths
    if extra:
        raise BackupError(f"Unerwartete zusätzliche Dateien im Archiv: {sorted(extra)}")
    if "data/area52.json" not in expected_paths:
        raise BackupError("data/area52.json fehlt im Manifest.")

    # Inhaltliche Schemaprüfung
    _, ref_files = _sanitize_area52_json(archive_blobs["data/area52.json"])
    if "data/area52_rooms.json" in archive_blobs:
        _validate_strict_rooms(archive_blobs["data/area52_rooms.json"])
    if "data/area52_settings.json" in archive_blobs:
        _validate_strict_settings(archive_blobs["data/area52_settings.json"])
    if "data/area52_notes.json" in archive_blobs:
        _validate_strict_notes(archive_blobs["data/area52_notes.json"])
    for fid, expected_size in ref_files.items():
        key = f"data/files/{fid}"
        if key not in archive_blobs:
            raise BackupError(f"In area52.json referenzierter Anhang fehlt im Archiv: {key}")
        if len(archive_blobs[key]) != expected_size:
            raise BackupError(
                f"Dateigröße von {key} ({len(archive_blobs[key])} Bytes) weicht von area52.json ({expected_size} Bytes) ab."
            )

    # Wenn ein --check-fähiges Serverprogramm vorliegt, auch bei verify den echten Blood-Ladepfad prüfen
    sbin = _find_server_bin(server_bin, None)
    blood_checked = False
    if sbin is not None:
        with tempfile.TemporaryDirectory(prefix="area52-verify-") as vtmp:
            vroot = pathlib.Path(vtmp)
            (vroot / "files").mkdir(mode=0o700)
            for rel, blob in archive_blobs.items():
                if rel == "manifest.json":
                    continue
                out_f = vroot / rel[len("data/"):]
                out_f.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
                out_f.write_bytes(blob)
            blood_checked = run_blood_check(vroot, sbin)
    manifest["_blood_checked"] = blood_checked
    return manifest, archive_blobs


def _data_dir_has_files(data_dir: pathlib.Path) -> bool:
    if not data_dir.exists():
        return False
    for p in data_dir.rglob("*"):
        if p.is_file() or p.is_symlink():
            return True
    return False


def restore_backup(
    archive_path: pathlib.Path,
    target_dir: pathlib.Path,
    server_bin: pathlib.Path | None = None,
) -> dict:
    """Stellt ein verifiziertes Archiv atomar in ein leeres Ziel oder eine frische Area52-Installation wieder her."""
    manifest, blobs = verify_backup(archive_path)
    dst = target_dir.resolve()
    if is_area52_running_in(dst):
        raise BackupError(f"Im Ziel läuft bereits ein Area52-Server ({dst}) — Wiederherstellung abgelehnt (A6).")
    dst_data = dst / "data"
    is_fresh_install = (dst / ".area52-install").is_file() and not _data_dir_has_files(dst_data)
    if dst.exists() and any(dst.iterdir()) and not is_fresh_install:
        raise BackupError(
            f"Zielordner {dst} ist nicht leer (und keine frische Area52-Installation ohne Dateien in data/) — abgelehnt (A6)."
        )

    created_dst = not dst.exists()
    dst.mkdir(parents=True, exist_ok=True)
    staging = dst / f".restore-staging.{os.getpid()}"
    if staging.exists():
        shutil.rmtree(staging)
    try:
        (staging / "files").mkdir(parents=True, mode=0o700)
        os.chmod(staging, 0o700)
        os.chmod(staging / "files", 0o700)
        for rel, blob in blobs.items():
            if rel == "manifest.json":
                continue
            # rel beginnt garantiert mit "data/" (geprüft durch verify_backup)
            sub = rel[len("data/"):]
            out_file = (staging / sub).resolve()
            if not str(out_file).startswith(str(staging.resolve()) + os.sep):
                raise BackupError(f"Zielpfad liegt außerhalb des Staging-Ordners: {rel}")
            out_file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            fd = os.open(out_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as fh:
                fh.write(blob)
            os.chmod(out_file, 0o600)
        # Echten Blood-Ladepfad gegen das Staging-Verzeichnis prüfen, BEVOR data/ übernommen wird!
        blood_checked = run_blood_check(staging, _find_server_bin(server_bin, dst))
        if dst_data.exists():
            shutil.rmtree(dst_data)
        os.replace(staging, dst_data)
        os.chmod(dst_data, 0o700)
        manifest["_blood_checked"] = blood_checked
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        if created_dst:
            try:
                dst.rmdir()
            except OSError:
                pass
        raise
    return manifest


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Area52 Offline-Sicherung, Prüfung & Wiederherstellung (Operator-only)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_exp = sub.add_parser("export", help="Erstellt ein 0600-Sicherungsarchiv aus einer gestoppten Area52-Quelle")
    p_exp.add_argument("--source", required=True, help="Quellordner (enthält data/)")
    p_exp.add_argument("--output", required=True, help="Zieldatei (.tar.gz; existiert sie bereits, wird abgebrochen)")
    p_exp.add_argument("--ack-private", action="store_true", help="Bestätigt den Datenschutz-Hinweis (private Nachrichten & Anhänge)")
    p_exp.add_argument("--server-bin", default=None, help="Optional: Pfad zu area52-current für echten Blood --check")

    p_ver = sub.add_parser("verify", help="Prüft Manifest, Formatversion, Dateigrößen, SHA-256 und optional Blood --check")
    p_ver.add_argument("--archive", required=True, help="Pfad zum .tar.gz-Archiv")
    p_ver.add_argument("--server-bin", default=None, help="Optional: Pfad zu area52-current für echten Blood --check")

    p_res = sub.add_parser("restore", help="Stellt ein geprüftes Archiv atomar in ein leeres Ziel oder eine frische Installation wieder her")
    p_res.add_argument("--archive", required=True, help="Pfad zum .tar.gz-Archiv")
    p_res.add_argument("--target", required=True, help="Leerer Zielordner oder frische Area52-Installation (erhält data/)")
    p_res.add_argument("--server-bin", default=None, help="Optional: Pfad zu area52-current für echten Blood --check vor Übernahme")

    args = ap.parse_args(argv)
    try:
        if args.cmd == "export":
            print(PRIVACY_NOTICE)
            sbin = pathlib.Path(args.server_bin) if args.server_bin else None
            m = export_backup(pathlib.Path(args.source), pathlib.Path(args.output), ack_private=args.ack_private, server_bin=sbin)
            suffix = " (mit Serverprogramm geprüft)" if m.get("_blood_checked") else " (Hinweis: nicht mit dem Serverprogramm geprüft)"
            print(f"OK: Export erstellt ({len(m['files'])} Dateien, Modus 0600){suffix} -> {args.output}")
        elif args.cmd == "verify":
            sbin = pathlib.Path(args.server_bin) if args.server_bin else None
            m, _ = verify_backup(pathlib.Path(args.archive), server_bin=sbin)
            suffix = " (mit Serverprogramm geprüft)" if m.get("_blood_checked") else " (Hinweis: nicht mit dem Serverprogramm geprüft)"
            print(f"OK: Archiv gültig (format_version={m['format_version']}, {len(m['files'])} Dateien){suffix}")
        elif args.cmd == "restore":
            sbin = pathlib.Path(args.server_bin) if args.server_bin else None
            m = restore_backup(pathlib.Path(args.archive), pathlib.Path(args.target), server_bin=sbin)
            suffix = " (mit Serverprogramm geprüft)" if m.get("_blood_checked") else " (Hinweis: nicht mit dem Serverprogramm geprüft)"
            print(f"OK: Wiederhergestellt ({len(m['files'])} Dateien){suffix} -> {args.target}/data")
            print("Hinweis: Bitte im Browser einen neuen Operator-Code festlegen; bisherige Agenten-Schlüssel funktionieren weiter.")
        return 0
    except BackupError as e:
        print(f"FEHLER: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

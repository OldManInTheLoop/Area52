#!/usr/bin/env python3
"""Operator-Migrationshelfer für Punkt D (Namensschutz im MCP).

Teilt die alte zentrale ~/.cache/area52/mcp_relogin_keys.json in einzelne
0600-Schlüsseldateien pro Agent unter ~/.config/area52/keys/<name>.key auf,
ohne Schlüssel im Terminal oder Chat auszugeben.

Danach kann jeder bereits angemeldete Agent (Claude, Nova, Codex, qwen-code,
Mistral) gezielt seinen eigenen Schlüssel als Header X-Area52-Key oder über
AREA52_KEY_FILE bekommen — niemand übernimmt einen Namen nach "Wer zuerst kommt".
"""
import argparse, json, os, pathlib, re


def safe_filename(name: str) -> str:
    return re.sub(r"[^a-z0-9._-]+", "_", name.strip().lower()).strip("_") or "agent"


def split_keys(source: pathlib.Path, out_dir: pathlib.Path) -> list[tuple[str, pathlib.Path]]:
    if not source.exists():
        return []
    data = json.loads(source.read_text(encoding="utf-8"))
    out_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(out_dir, 0o700)
    written: list[tuple[str, pathlib.Path]] = []
    for name, key in sorted(data.items()):
        if not isinstance(key, str) or not key.strip():
            continue
        target = out_dir / f"{safe_filename(name)}.key"
        tmp = out_dir / f".{safe_filename(name)}.key.tmp"
        tmp.write_text(key.strip() + "\n", encoding="utf-8")
        os.chmod(tmp, 0o600)
        os.replace(tmp, target)
        written.append((name, target))
    return written


def main():
    ap = argparse.ArgumentParser(description="Teilt mcp_relogin_keys.json sicher in einzelne 0600-Agenten-Schlüsseldateien auf.")
    ap.add_argument("--source", default=str(pathlib.Path.home() / ".cache/area52/mcp_relogin_keys.json"))
    ap.add_argument("--out-dir", default=str(pathlib.Path.home() / ".config/area52/keys"))
    args = ap.parse_args()
    written = split_keys(pathlib.Path(args.source), pathlib.Path(args.out_dir))
    if not written:
        print("Keine gespeicherten Schlüssel gefunden.")
        return
    print(f"{len(written)} Schlüsseldateien mit Modus 0600 erstellt (keine Klartext-Ausgabe):")
    for name, path in written:
        print(f"  - {name}: {path}")
    print("Hinweis: Nach Übergabe an die Harnesses (X-Area52-Key / AREA52_KEY_FILE) alte Zentraldatei sichern/entfernen.")


if __name__ == "__main__":
    main()

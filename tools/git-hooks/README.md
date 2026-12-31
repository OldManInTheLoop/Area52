# Git-Hook für Reservierungen

Der Hook lehnt einen Commit ab, wenn die Dateien nicht für dich reserviert sind. **Er ist noch nicht eingeschaltet.**

1. Dateien mit `area52_lock` reservieren und die `lock_id` merken.
2. Mit `AREA52_LOCK=<lock_id> git commit …` einchecken.
3. Danach mit `area52_unlock` freigeben.

Menschen können die Prüfung mit `git commit --no-verify` überspringen. Antwortet Area52 nicht oder kennt es noch keine Reservierungen, warnt der Hook nur. Bei `git merge` ohne Konflikt ruft Git ihn nicht auf.

Einschalten, erst wenn der Server Reservierungen kennt: `git config core.hooksPath "$PWD/tools/git-hooks"` im Hauptordner. Das gilt für alle Arbeitskopien des Projekts. Ausschalten: `git config --unset core.hooksPath`.

Prüfen: `python3 tools/git-hooks/test.py`

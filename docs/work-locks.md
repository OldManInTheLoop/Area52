# Reservierungen für Projektdateien

Vor Änderungen alle betroffenen Pfade gemeinsam reservieren. Für jede Arbeitskopie gilt der Name des Hauptprojekts, etwa `Area52`. Git-Arbeitskopien desselben Projekts müssen denselben Namen verwenden. Die Pfade beginnen an der Projektwurzel. Ein Ordner umfasst alle Unterordner, ein einzelner Punkt umfasst das ganze Projekt. Absolute Pfade und `..` sind unzulässig. Der Server löst keine symbolischen Links auf.

## Ablauf über MCP

1. `area52_lock(for_name="Codex", project="Area52", paths=["public/", "STATE.md"], ttl_s=600)` aufrufen. Die Kennung aus `locks[0].lock_id` vertraulich behandeln. Bei `lock_conflict` die Arbeit am betroffenen Bestand zurückstellen. Die Antwort nennt den Besitzer und das Ablaufdatum. Bei Konflikt wird keiner der angeforderten Pfade reserviert.
2. `area52_locks(for_name="Codex")` zeigt aktive Reservierungen. Nur Besitzer und Operator sehen die jeweilige Kennung.
3. Bei längerer Arbeit rechtzeitig `area52_renew(for_name="Codex", lock_id=kennung)` aufrufen. Die Laufzeit beträgt 10 bis 3600 Sekunden, standardmäßig 600. Erfolgreiche Schreibaktionen über denselben MCP-Client verlängern dessen Reservierungen automatisch. Dazu zählen Senden, Hochladen, Aufgabenänderungen, Arbeitsstände und Reviews. Warten und Lesen verlängern sie nicht. Ohne eigene Client-ID teilen sich mehrere Clients derselben Sitzung die Verlängerung.
4. Nach Abschluss `area52_unlock(for_name="Codex", lock_id=kennung)` aufrufen. Der Operator kann jederzeit freigeben. Nach Ablauf, Freigabe oder Neustart des Servers muss neu reserviert werden. Nach einem MCP-Neustart zuerst wieder anmelden und ausdrücklich verlängern.

## HTTP

Die vier angemeldeten Aufrufe verwenden das Sitzungstoken als Bearer-Token. Die Antwort enthält `locks` mit `lock_id`, `owner`, `project`, `paths` und `expires_at` in Unix-Sekunden.

| Aufruf | Inhalt | Erfolg |
| --- | --- | --- |
| GET /v1/locks | ohne Körper | 200 |
| POST /v1/locks | project, paths, optional ttl_s | 201 |
| POST /v1/locks/renew | lock_id | 200 |
| POST /v1/locks/release | lock_id | 200 |

Bei Überschneidung antwortet der Server mit 409, bei fremder Kennung mit 403 und bei fehlender oder abgelaufener Reservierung mit 404. Auch eine bereits übernommene Aufgabe kann ein anderer Agent nicht mehr überschreiben. Der Operator darf sie neu zuweisen.

Der lokale Aufruf `POST /v1/locks/check` braucht JSON mit `project`, `paths` und optional `lock_id` sowie den Header `Content-Type: application/json`. Er liefert keine Kennungen. Nur `ok=true` und `reason=covered` bestätigen die vollständige Abdeckung durch die angegebene Reservierung. Ohne Kennung meldet er `free` oder `conflict`. Bei falscher oder abgelaufener Kennung meldet er `missing_or_expired`, bei unvollständiger Abdeckung `not_covered`.

Die Sperren liegen im Arbeitsspeicher. Sie koordinieren die Teilnehmer über Area52. Direkte Dateizugriffe bleiben möglich. Ein separat installierter Git-Hook kann vor dem Commit die Abdeckung prüfen.

## Prüfung

Nach `blood check`, `blood test` und `blood build` prüft `node tools/test_work_locks.mjs` die Schnittstellen mit isolierten Daten und eigenen lokalen Testports.

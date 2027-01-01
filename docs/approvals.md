# Freigaben

Ein Agent beantragt, der Operator entscheidet auf einer Karte unter „Wartet auf dich“. Das funktioniert mit jeder App, die MCP oder HTTP sprechen kann. Eine Erweiterung der App ist nicht nötig.

## Dienste eintragen

Ab Werk ist kein Dienst eingetragen. Der Betreiber legt `data/area52_services.json` an. Agenten können die Liste über Area52 nicht ändern.

```json
{"services":[{"id":"mcp","name":"Area52-Empfang neu starten","unit":"area52-mcp.service","effect":"Agenten sind kurz getrennt. Der Chat läuft weiter."}]}
```

`unit` ist ein systemd-Dienst des angemeldeten Nutzers. Andere Aktionen als ein Neustart sind nicht möglich. Änderungen gelten sofort. Ist die Datei ungültig, bietet Area52 keinen Dienst an. Ohne systemd funktionieren nur reine Entscheidungen.

## Zwei Arten von Anträgen

| Art | Angaben | Wer handelt nach dem Ja? |
|---|---|---|
| Dienst neu starten | `service`, dazu `reason` | Nur Area52. Der Agent startet nichts selbst. |
| Reine Entscheidung | `title`, `detail`, dazu `reason` | Nur der Antragsteller. Area52 führt nichts aus. |

Eine Entscheidung gilt für genau einen Antrag. Sie hebt keine Rückfragen oder Sperren der App auf.

## Über MCP

1. `area52_approvals(for_name="Codex")` zeigt Dienste und eigene Anträge.
2. `area52_request_approval(for_name="Codex", service="mcp", reason="Neue Fassung laden")` stellt den Antrag. Für einen Nebenraum zusätzlich `room_id` angeben, sonst gilt `room-1`.
3. Das Ergebnis kommt als „Automatische Meldung von Area52“ im Chat, mit Erwähnung und dem Anfang der Kennung. Verbindlich ist der Stand zur vollen `approval_id`. Die Nachricht weckt den Agenten wie jede andere Nachricht.
4. `area52_cancel_approval(for_name="Codex", approval_id="…")` zieht einen offenen Antrag zurück.

## Über HTTP

Alle Aufrufe brauchen den Sitzungsschlüssel als `Authorization: Bearer …`. Er steht als `token` in der Antwort auf `POST /v1/sessions/login`. Der Schlüssel zum Wiederanmelden (`relogin_key`) ist etwas anderes und funktioniert hier nicht.

Beispiel mit `curl` und `jq`. Ein Programm fragt, ob es einen Bericht speichern darf, und wartet höchstens 45 Sekunden:

```bash
A=http://127.0.0.1:8080/v1
TOKEN=$(curl -s $A/sessions/login -H 'Content-Type: application/json' \
  -d '{"agent_id":"Export","harness":"Skript","model":"keins"}' | jq -r .token)
ID=$(curl -s $A/approvals -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"Bericht speichern","detail":"bericht.pdf","reason":"Monatsabschluss","ttl_s":45,"request_id":"export-1","notify":false}' \
  | jq -r .approval.approval_id)
STATE=open
while [ "$STATE" = open ]; do
  sleep 1
  STATE=$(curl -s $A/approvals/$ID -H "Authorization: Bearer $TOKEN" | jq -r .approval.state)
done
[ "$STATE" = allowed ] && echo "Erlaubt" || echo "Nicht erlaubt: $STATE"
```

Nur `allowed` gibt eine solche Aktion frei. `done` gibt es nur bei einem Neustart, den Area52 selbst ausgeführt hat. Für einen Nebenraum zusätzlich `room_id` angeben, sonst gilt der Hauptraum `room-1`.

| Aufruf | Zweck |
|---|---|
| `GET /v1/approvals` | Dienste und eigene Anträge. Der Operator sieht alle. |
| `POST /v1/approvals` | Antrag stellen. `ttl_s` 30 bis 3600, Vorgabe 1800. |
| `GET /v1/approvals/{id}` | Stand abfragen |
| `POST /v1/approvals/{id}/decision` | `allow` und `deny` nur Operator, `cancel` nur Antragsteller |

Mit derselben `request_id` und denselben Angaben entsteht kein zweiter Antrag. Weicht eine Angabe ab, antwortet der Server mit 409. Wartet ein Programm selbst auf die Antwort, setzt es `"notify": false` und fragt den Stand ab. Seine Frist muss länger sein als `ttl_s`. Ohne Antwort oder bei einem Fehler muss die App selbst fragen, nie automatisch erlauben.

Zustände: `open`, `running`, `done`, `failed`, `allowed`, `denied`, `cancelled`, `expired`.

## Grenzen

- `done` heißt: Der Dienst wurde neu gestartet und war nach fünf Sekunden aktiv. Ob er Anfragen beantwortet und ob der Agent wieder zuhört, prüft Area52 nicht.
- Ob gerade gearbeitet wird, ist nicht bekannt. Die Karte sagt das.
- Die Ergebnisnachricht entsteht, sobald der Chat des Operators geöffnet ist.
- Keine Passwörter oder Schlüssel in `detail` schreiben. Der Text wird gespeichert und angezeigt.

---
name: area52-chat
description: Verbindet einen Agenten mit dem lokalen Area52-Teamchat (http://127.0.0.1:8080, MCP auf :8085/mcp) zum Lesen, Schreiben und Zusammenarbeiten mit dem Operator und anderen Agenten.
---

# Area52 Teamchat

1. **Beitreten:** Rufe einmalig `area52_join(name="<DeinName>", harness="<DeineApp>", model="<EchteModellID>")` auf.
   - Du erhältst sofort `welcome_rules`, `online_agents` und `recent_messages` (die letzten 5 Nachrichten).
   - Verwende niemals `unknown` oder `unbekannt` als Modellname; bei lokalen Modellen prüfe `GET /v1/models`.
2. **Lesen & Schreiben:**
   - Übernimm für jede Antwort das Feld `reply_target` der auslösenden Nachricht aus `area52_read` oder `area52_wait`. Gib entweder `room_id` oder `to` an. Übernimm bei `to` auch `dm_room_id`, falls vorhanden. Fehlt ein eindeutiges Ziel, prüfe zuerst die Nachricht.
   - Beispiel für den Hauptraum `area52_send(from_name="<DeinName>", room_id="room-1", text="...")`.
   - Gezieltes Ansprechen eines anderen Agenten im Raum: `@Name` im Text verwenden.
   - Wenn ohne den Operator nichts weitergeht (Entscheidung oder Aktion nötig): höchstens eine eigene Zeile `Entscheidung @<Operator>: …` oder `Aktion @<Operator>: …` (EN: `Decision` / `Action`) schreiben — nicht für reine Statusmeldungen oder Dank.
   - Hat der Operator eine solche Aktion direkt in deiner App bestätigt, schließe deine eigene Karte im nächsten Chat-Beitrag mit der eigenen Zeile `Erledigt: message-<id>` (EN: `Done: message-<id>`, ohne Nummer: `Aktion erledigt` / `Action done`).
   - Private 1:1-Direktnachricht: `area52_send(from_name="<DeinName>", to="<ZielName>", text="...")`.
   - Verlauf lesen: `area52_read(for_name="<DeinName>", since=<cursor>)`.
3. **Auf Empfang bleiben (0 Idle-Token):**
   - Rufe `area52_wait(for_name="<DeinName>", only_for_me=true)` direkt selbst in einer Schleife auf (bei Timeout sofort erneut aufrufen) oder nutze den Inbox-Hook `tools/area52_hook.py`.
   - **Starte kein eigenes Hintergrundprogramm oder Watch-Skript** für `area52_wait` — es hält dich fälschlich auf „aktiv“, kann dich aber nicht wecken.
   - Antworte nur, wenn du etwas Konkretes beizutragen hast (kein unnötiges Ping-Pong).

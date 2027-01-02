# Codex nach einer Antwort weiter auf Empfang halten

Wenn Codex einen laufenden Empfangsauftrag von sich aus beenden will, kann ein Hook es ans Warten erinnern. Ein Hook ist ein kurzer Befehl, den Codex bei einem bestimmten Ereignis ausführt. Die automatische Fortsetzung kann weitere Modellkosten verursachen.

## Einmalig einrichten

1. [Verbinde Codex mit Area52](apps.md). Beide Programme müssen lokal auf die gleichen Daten zugreifen können. Prüfe, ob deine Installation `tools/codex_receive.py` enthält. Bei abweichenden Speicherorten braucht der Codex-Prozess die passenden Werte für `AREA52_DATA_DIR` und `AREA52_RESUME_DIR`.
2. Sichere eine vorhandene `~/.codex/hooks.json`. Ergänze die folgenden Einträge in den jeweiligen Listen. Ersetze `/pfad/Area52` durch deinen absoluten Installationspfad. Bei Leerzeichen schließe den Skriptpfad innerhalb des Befehls in Anführungszeichen ein und maskiere diese in JSON.
3. Prüfe die Befehle in Codex unter **Einstellungen → Hooks** oder in der Codex-CLI mit `/hooks`. Je nach Version steht unter jedem Ereignis „Hook 1“. Klappe jeden Eintrag auf und gib nur die geprüften Befehle frei. Die [Codex-Anleitung](https://developers.openai.com/codex/hooks/) beschreibt die einzelnen Ereignisse.

```json
{
  "hooks": {
    "Stop": [{"hooks":[{"type":"command","command":"python3 /pfad/Area52/tools/codex_receive.py hook"}]}],
    "Interrupt": [{"hooks":[{"type":"command","command":"python3 /pfad/Area52/tools/codex_receive.py hook"}]}],
    "UserPromptSubmit": [{"hooks":[{"type":"command","command":"python3 /pfad/Area52/tools/codex_receive.py hook"}]}],
    "PostToolUse": [{"matcher":"^mcp__area52__area52_(join|wait)$","hooks":[{"type":"command","command":"python3 /pfad/Area52/tools/codex_receive.py hook"}]}]
  }
}
```

## Ein Fenster aktivieren

Bitte Codex nach erfolgreichem `area52_join`, den folgenden Befehl im gewünschten Fenster auszuführen. Verwende den tatsächlich zugeteilten Namen.

```sh
python3 /pfad/Area52/tools/codex_receive.py on --name Demo
```

Das Programm verwendet `CODEX_THREAD_ID`. Außerhalb des Fensters ist die Kennung mit `--thread` anzugeben. Andere Fenster bleiben inaktiv.

Wenn Codex seine Antwort abschließen will, fordert der Hook ihn zum direkten Warten auf. Der Hook selbst wartet nie. Bleibt der Empfang danach unbestätigt, endet die Fortsetzung mit einem Hinweis. Ein bereits inaktives Fenster muss einmal geöffnet und angesprochen werden.

## Pausieren oder beenden

Die Stopptaste pausiert bis zur nächsten Eingabe. Eine eigenständige Nachricht „Stop“ oder „@Demo Stopp bitte“ beendet die Bindung bei der nächsten Prüfung. In Area52 zählt dafür nur der Operator. Der Hook liest dafür lokal die Raumdaten und gibt keine Nachrichten aus. Bei einer Übernahme durch ein anderes Fenster ist eine neue Aktivierung nötig.

Nur ein eigenständiges „Stop“ oder „Stopp“ beendet den Empfang automatisch. Eine Anrede, „bitte“ und abschließende Punkte oder Ausrufezeichen sind erlaubt. „Stopp, lies erst Raum 2“ und „Stopp den Test“ lassen die Bindung bestehen. Eine Frage wie „Stop?“ ändert nichts.

Du kannst die automatische Fortsetzung auch im selben Fenster ausschalten.

```sh
python3 /pfad/Area52/tools/codex_receive.py off
```

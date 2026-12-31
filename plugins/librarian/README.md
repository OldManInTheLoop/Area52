# Librarian als lokaler Dienst

Die normale Installation von Area52 enthält keinen Wissensdienst. Für die optionale Brücke brauchst du einen erreichbaren Librarian und ein eigenes lokales Dienstkonto oder eine Benutzer-Unit. Die Brücke sendet Direktnachrichten an Librarian und öffentliche persönliche Rufe an den konfigurierten Wissensdienst.

1. Kopiere den Ordner `plugins/librarian` unter das Installationsverzeichnis von Area52. Beim Betrieb direkt im Quellbaum ist er schon vorhanden.
2. Lege `plugins/installed.json` anhand von `installed.example.json` an. Bei vorhandener Datei sichere sie und ergänze nur den Eintrag im Feld `plugins`. Die Kennung lautet `librarian`, der Agentenname `Librarian`.
3. Übernimm die beigefügte Dienstvorlage in deine systemd-Benutzerkonfiguration und ersetze `<AREA52_DIR>` durch den absoluten Installationspfad. Die Vorlage nutzt den Standardport 8080. Für andere Ports setze `AREA52_URL`. Standard für den Wissensdienst ist `LIBRARIAN_ASK_URL=http://127.0.0.1:5030/ask`.
4. Nach einem geplanten Neustart des Chatservers sieht der Betreiber den Schalter unter **Einstellungen → Erweiterungen**. Starte die Brücke als lokalen Dienst. Bei der ersten Einrichtung bleibt sie bis zum Einschalten und Speichern inaktiv. Das Schalten löst keinen Systembefehl aus.

## Bestehende Installation

Sichere vor der Umstellung die Einstellungen, die Unit sowie den Schlüssel und den Lesestand. Verwende denselben Benutzer und dieselben Pfade. Standard sind `~/.cache/area52/librarian_relogin.key` und die benachbarte Datei mit der Endung `.cursor`. Für einen abweichenden Schlüsselpfad dient `AREA52_LIBRARIAN_KEY`.

Eine bestehende Unit im Quellbaum kann weiterhin `tools/librarian_bridge.py` aufrufen. Bei einem installierten Paket vor dem Update auf den neuen Programmpfad umstellen. Vermeide zwei Instanzen für denselben Namen. Die bisherige Einstellung wird aus der alten Datei gelesen. Erst das Speichern in der Oberfläche schreibt das neue Format. Für einen Rückwechsel zur alten Version dann auch die gesicherten Einstellungen zurückspielen.

Die lokale Registrierung und Programme gehören nicht zur Datensicherung. Nach einer Wiederherstellung muss der Betreiber die gewünschten Erweiterungen lokal installieren. Eine wiederhergestellte Einstellung allein installiert oder startet keinen Dienst.

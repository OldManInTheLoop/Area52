#!/usr/bin/env bash
# Area52 Installer — installiert, aktualisiert oder entfernt Area52 in einem gewählten Ordner "Area52".
# Schlüssel bleiben immer unter ~/.config/area52/keys (Modus 0700) und landen nie auf externen Laufwerken.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE="install"
TARGET_DIR=""
AUTOSTART=""
FORCE_AUTOSTART="0"
ASSUME_YES="0"
SKIP_BUILD="0"
AREA52_PORT="8080"
AREA52_MCP_PORT="8085"
PORT_SET="0"
MCP_PORT_SET="0"
KEYS_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/area52/keys"
SYSTEMD_USER_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
MARKER_FILE=".area52-install"

usage() {
  cat <<'EOF'
Area52 Installer (DE / EN)

Verwendung / Usage:
  ./install.sh                          Interaktive Installation mit Laufwerksauswahl
  ./install.sh --target <PFAD>          Installiert nach <PFAD>/Area52 (oder direkt, wenn Pfad auf /Area52 endet)
  ./install.sh --update --target <PFAD> Aktualisiert Programmdateien (data/ und Schlüssel bleiben unberührt)
  ./install.sh --uninstall --target <PFAD>
                                        Entfernt Programmdateien (nur mit .area52-install-Marker; data/ bleibt erhalten)

Optionen / Options:
  --port <N>          HTTP-Port für Area52 (Standard: 8080, Bereich 1–65535)
  --mcp-port <N>      HTTP-Port für Area52 MCP-Server (Standard: 8085, Bereich 1–65535)
  --autostart         systemd --user Autostart einrichten (wartet via RequiresMountsFor= auf das Laufwerk)
  --force-autostart   Vorhandene systemd-Units nach .bak-Sicherung überschreiben
  --no-autostart      Kein systemd Autostart
  --skip-build        Nicht versuchen, server/area52-current neu zu bauen
  -y, --yes           Normale Rückfragen automatisch bestätigen (überschreibt NIE bestehende systemd-Units ohne --force-autostart)
  -h, --help          Diese Hilfe anzeigen
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target)
      TARGET_DIR="${2:-}"
      shift 2
      ;;
    --port)
      AREA52_PORT="${2:-}"
      PORT_SET="1"
      shift 2
      ;;
    --mcp-port)
      AREA52_MCP_PORT="${2:-}"
      MCP_PORT_SET="1"
      shift 2
      ;;
    --update)
      MODE="update"
      shift
      ;;
    --uninstall)
      MODE="uninstall"
      shift
      ;;
    --autostart)
      AUTOSTART="yes"
      shift
      ;;
    --force-autostart)
      AUTOSTART="yes"
      FORCE_AUTOSTART="1"
      shift
      ;;
    --no-autostart)
      AUTOSTART="no"
      shift
      ;;
    --skip-build)
      SKIP_BUILD="1"
      shift
      ;;
    -y|--yes)
      ASSUME_YES="1"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unbekannte Option / Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

validate_port() {
  local label="$1"
  local val="$2"
  if [[ ! "$val" =~ ^[1-9][0-9]*$ ]] || (( 10#$val < 1 || 10#$val > 65535 )); then
    echo "Fehler: Ungültiger Port für ${label}: '${val}' (erlaubt: 1–65535, ohne führende Nullen)." >&2
    exit 2
  fi
}

validate_port "--port" "$AREA52_PORT"
validate_port "--mcp-port" "$AREA52_MCP_PORT"
if [[ "$AREA52_PORT" == "$AREA52_MCP_PORT" ]]; then
  echo "Fehler: --port (${AREA52_PORT}) und --mcp-port (${AREA52_MCP_PORT}) dürfen nicht identisch sein." >&2
  exit 2
fi

confirm() {
  local prompt="$1"
  local default_ans="${2:-yes}"
  if [[ "$ASSUME_YES" == "1" ]]; then
    return 0
  fi
  local ans=""
  if [[ "$default_ans" == "no" ]]; then
    read -r -p "$prompt [y/N]: " ans
    [[ "$ans" =~ ^[YyJj]$ ]]
  else
    read -r -p "$prompt [Y/n]: " ans
    [[ -z "$ans" || "$ans" =~ ^[YyJj]$ ]]
  fi
}

confirm_strict() {
  # Auch bei -y wird eine vorhandene systemd-Unit nicht still überschrieben
  local prompt="$1"
  if [[ "$FORCE_AUTOSTART" == "1" ]]; then
    return 0
  fi
  if [[ "$ASSUME_YES" == "1" || ! -t 0 ]]; then
    return 1
  fi
  local ans=""
  read -r -p "$prompt [y/N]: " ans
  [[ "$ans" =~ ^[YyJj]$ ]]
}

normalize_target() {
  local raw="$1"
  raw="${raw%/}"
  if [[ -z "$raw" ]]; then
    echo ""
    return
  fi
  if [[ "$(basename "$raw")" == "Area52" ]]; then
    echo "$raw"
  else
    echo "$raw/Area52"
  fi
}

choose_drive_interactive() {
  # WICHTIG: Komplettes Menü nach stderr (>&2), damit stdout ausschließlich den gewählten Pfad liefert!
  echo "=== Area52 Installation · Laufwerk / Ziel wählen ===" >&2
  echo "" >&2
  local -a mounts=()
  local idx=1
  while IFS= read -r line; do
    [[ -z "$line" ]] && continue
    # target steht als letzte Spalte -> Leerzeichen in Mountpoints bleiben vollständig erhalten!
    local fstype avail size mp
    read -r fstype avail size mp <<< "$line"
    [[ -z "$mp" ]] && continue
    case "$fstype" in
      tmpfs|devtmpfs|squashfs|overlay|proc|sysfs|efivarfs|cgroup*|devpts|mqueue|hugetlbfs|tracefs|debugfs|securityfs|pstore|autofs|fuse.portal|fuse.gvfsd-fuse)
        continue
        ;;
    esac
    mounts+=("$mp")
    printf "  [%d] %-28s  Typ: %-8s  Frei: %-8s (Gesamt: %s)\n" "$idx" "$mp" "$fstype" "$avail" "$size" >&2
    idx=$((idx + 1))
  done < <(df -h --output=fstype,avail,size,target 2>/dev/null | tail -n +2)

  echo "  [0] Eigenen Pfad eingeben (z. B. $HOME)" >&2
  echo "" >&2
  local choice=""
  read -r -p "Auswahl [0]: " choice >&2
  choice="${choice:-0}"
  if [[ "$choice" =~ ^[0-9]+$ ]] && (( choice >= 1 && choice <= ${#mounts[@]} )); then
    local base="${mounts[$((choice - 1))]}"
    if [[ "$base" == "/" ]]; then
      printf '%s\n' "$HOME/Area52"
    else
      printf '%s\n' "${base%/}/Area52"
    fi
  else
    local custom=""
    read -r -p "Zielordner (darin wird 'Area52' angelegt) [$HOME]: " custom >&2
    custom="${custom:-$HOME}"
    normalize_target "$custom"
  fi
}

detect_mount_info() {
  local path="$1"
  local probe="$path"
  while [[ ! -e "$probe" && "$probe" != "/" ]]; do
    probe="$(dirname "$probe")"
  done
  # Ohne -P, dafür target als letzte Spalte (unterstützt Leerzeichen im Mountpoint)
  df --output=fstype,target "$probe" 2>/dev/null | tail -n +2 | head -n 1
}

check_glibc_compat() {
  local bin="$1"
  [[ ! -f "$bin" ]] && return 0
  local host_glibc=""
  host_glibc="$(ldd --version 2>&1 | head -n 1 | grep -oE '[0-9]+\.[0-9]+$' || true)"
  local max_req=""
  # Nutzt Python 3 direkt (funktioniert auch ohne 'strings' / binutils!)
  max_req="$(python3 - "$bin" <<'PY' 2>/dev/null || true
import re, sys
data = open(sys.argv[1], "rb").read()
vers = set(re.findall(rb"GLIBC_(\d+\.\d+)", data))
if vers:
    best = max(vers, key=lambda v: tuple(int(x) for x in v.split(b".")))
    print(best.decode("ascii"))
PY
)"
  if [[ -z "$host_glibc" || -z "$max_req" ]]; then
    echo "HINWEIS: GLIBC-Kompatibilitätsprüfung konnte nicht vollständig ermittelt werden." >&2
    return 0
  fi
  if [[ "$(printf '%s\n%s\n' "$max_req" "$host_glibc" | sort -V | tail -n 1)" != "$host_glibc" ]]; then
    echo "WARNUNG / WARNING: Das fertige Programm verlangt GLIBC $max_req, dieses System hat GLIBC $host_glibc." >&2
    echo "Bitte auf diesem System neu bauen (blood build --release -o server/area52-current) oder ein passendes Binary verwenden." >&2
    return 1
  fi
  return 0
}

write_helper_scripts() {
  local dst="$1"
  local default_port="$2"
  local default_mcp_port="$3"
  cat > "$dst/start.sh" <<EOF
#!/usr/bin/env bash
set -euo pipefail
ROOT="\$(cd "\$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
AREA52_PORT="\${AREA52_PORT:-${default_port}}"
AREA52_MCP_PORT="\${AREA52_MCP_PORT:-${default_mcp_port}}"
mkdir -p "\$ROOT/data/files"
chmod 700 "\$ROOT/data" "\$ROOT/data/files" 2>/dev/null || true
EOF
  cat >> "$dst/start.sh" <<'EOF'

pid_matches() {
  local pid="$1"
  local needle="$2"
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  [[ -r "/proc/$pid/cmdline" ]] || return 1
  tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | grep -Fq "$needle"
}

port_in_use() {
  local port="$1"
  python3 - "$port" <<'PY'
import socket, sys
s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
s.settimeout(0.3)
try:
    s.connect(("127.0.0.1", int(sys.argv[1])))
    sys.exit(0)
except OSError:
    sys.exit(1)
finally:
    s.close()
PY
}

wait_http_ok() {
  local url="$1"
  local pid="$2"
  for _ in $(seq 1 15); do
    kill -0 "$pid" 2>/dev/null || return 1
    if python3 - "$url" <<'PY' 2>/dev/null
import sys, urllib.request
with urllib.request.urlopen(sys.argv[1], timeout=0.5) as r:
    sys.exit(0 if r.status == 200 else 1)
PY
    then
      return 0
    fi
    sleep 0.2
  done
  return 1
}

if [[ ! -x "$ROOT/server/area52-current" ]]; then
  echo "Fehler: $ROOT/server/area52-current fehlt oder ist nicht ausführbar." >&2
  exit 1
fi

cd "$ROOT"
if [[ -f "$ROOT/data/area52.pid" ]] && pid_matches "$(cat "$ROOT/data/area52.pid")" "$ROOT/server/area52-current"; then
  echo "Area52 Server läuft bereits (PID $(cat "$ROOT/data/area52.pid"))."
else
  rm -f "$ROOT/data/area52.pid"
  if port_in_use "$AREA52_PORT"; then
    echo "Fehler: Port $AREA52_PORT ist bereits durch einen anderen Prozess belegt." >&2
    exit 1
  fi
  nohup "$ROOT/server/area52-current" --port "$AREA52_PORT" >> "$ROOT/data/area52.log" 2>&1 &
  spid=$!
  echo "$spid" > "$ROOT/data/area52.pid"
  if ! wait_http_ok "http://127.0.0.1:${AREA52_PORT}/v1/health" "$spid"; then
    echo "Fehler: Area52 Server auf Port $AREA52_PORT ist nicht gesund gestartet (siehe $ROOT/data/area52.log)." >&2
    rm -f "$ROOT/data/area52.pid"
    exit 1
  fi
  echo "Area52 Server gestartet auf http://127.0.0.1:${AREA52_PORT} (PID $spid)."
fi

if [[ -f "$ROOT/data/area52-mcp.pid" ]] && pid_matches "$(cat "$ROOT/data/area52-mcp.pid")" "$ROOT/tools/area52_mcp.py"; then
  echo "Area52 MCP läuft bereits (PID $(cat "$ROOT/data/area52-mcp.pid"))."
else
  rm -f "$ROOT/data/area52-mcp.pid"
  if port_in_use "$AREA52_MCP_PORT"; then
    echo "Fehler: Port $AREA52_MCP_PORT ist bereits durch einen anderen Prozess belegt." >&2
    exit 1
  fi
  AREA52_PORT="$AREA52_PORT" nohup python3 "$ROOT/tools/area52_mcp.py" --port "$AREA52_MCP_PORT" >> "$ROOT/data/area52-mcp.log" 2>&1 &
  mpid=$!
  echo "$mpid" > "$ROOT/data/area52-mcp.pid"
  if ! wait_http_ok "http://127.0.0.1:${AREA52_MCP_PORT}/gesund" "$mpid"; then
    echo "Fehler: Area52 MCP auf Port $AREA52_MCP_PORT ist nicht gesund gestartet (siehe $ROOT/data/area52-mcp.log)." >&2
    rm -f "$ROOT/data/area52-mcp.pid"
    exit 1
  fi
  echo "Area52 MCP gestartet auf http://127.0.0.1:${AREA52_MCP_PORT}/mcp (PID $mpid)."
fi
EOF

  cat > "$dst/stop.sh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

pid_matches() {
  local pid="$1"
  local needle="$2"
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  [[ -r "/proc/$pid/cmdline" ]] || return 1
  tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | grep -Fq "$needle"
}

stop_checked() {
  local name="$1"
  local needle="$2"
  local pidfile="$ROOT/data/${name}.pid"
  [[ -f "$pidfile" ]] || return 0
  local pid=""
  pid="$(cat "$pidfile" 2>/dev/null || true)"
  if pid_matches "$pid" "$needle"; then
    kill "$pid" 2>/dev/null || true
    echo "$name gestoppt (PID $pid)."
  elif [[ -n "$pid" ]]; then
    echo "Veraltete PID-Datei $pidfile ignoriert (PID $pid gehört nicht zu $name)."
  fi
  rm -f "$pidfile"
}

stop_checked "area52-mcp" "$ROOT/tools/area52_mcp.py"
stop_checked "area52" "$ROOT/server/area52-current"
EOF
  chmod 755 "$dst/start.sh" "$dst/stop.sh"
}

install_systemd_units() {
  local dst="$1"
  local mountpoint="$2"
  local py_bin=""
  py_bin="$(command -v python3 || echo /usr/bin/python3)"
  mkdir -p "$SYSTEMD_USER_DIR"

  local existing=0
  for unit in area52.service area52-mcp.service; do
    [[ -f "$SYSTEMD_USER_DIR/$unit" ]] && existing=1
  done
  if [[ "$existing" == "1" ]]; then
    echo "WARNUNG: In $SYSTEMD_USER_DIR existieren bereits Area52-systemd-Units!" >&2
    if ! confirm_strict "Vorhandene Units sichern (.bak-<ts>) und mit neuem Pfad überschreiben?"; then
      echo "systemd-Units NICHT überschrieben (für nicht-interaktives Überschreiben --force-autostart angeben)." >&2
      return 0
    fi
    local ts
    ts="$(date +%Y%m%d-%H%M%S)"
    for unit in area52.service area52-mcp.service; do
      if [[ -f "$SYSTEMD_USER_DIR/$unit" ]]; then
        cp -p "$SYSTEMD_USER_DIR/$unit" "$SYSTEMD_USER_DIR/${unit}.bak-${ts}"
        echo "Backup angelegt: $SYSTEMD_USER_DIR/${unit}.bak-${ts}"
      fi
    done
  fi

  # WorkingDirectory ohne Anführungszeichen (systemd verlangt absoluten Pfad); ExecStart & RequiresMountsFor gequotet
  cat > "$SYSTEMD_USER_DIR/area52.service" <<EOF
[Unit]
Description=Area52 Local Agent Chat Hub (Blood :${AREA52_PORT})
After=network.target
RequiresMountsFor="${mountpoint}"

[Service]
Type=simple
WorkingDirectory=${dst}
Environment=AREA52_PORT=${AREA52_PORT}
ExecStart="${dst}/server/area52-current" --port ${AREA52_PORT}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF

  cat > "$SYSTEMD_USER_DIR/area52-mcp.service" <<EOF
[Unit]
Description=Area52 Universal MCP Server (:${AREA52_MCP_PORT})
After=area52.service
Requires=area52.service
RequiresMountsFor="${mountpoint}"

[Service]
Type=simple
WorkingDirectory=${dst}
Environment=AREA52_PORT=${AREA52_PORT}
ExecStart="${py_bin}" "${dst}/tools/area52_mcp.py" --port ${AREA52_MCP_PORT}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF

  echo "systemd --user Dienste geschrieben nach: $SYSTEMD_USER_DIR"
  echo "Hinweis: Zum Aktivieren ausführen:"
  echo "  systemctl --user daemon-reload && systemctl --user enable --now area52.service area52-mcp.service"
}

# Zielpfad bestimmen
if [[ -z "$TARGET_DIR" ]]; then
  if [[ "$MODE" == "install" && "$ASSUME_YES" == "0" ]]; then
    TARGET_DIR="$(choose_drive_interactive)"
  else
    echo "Fehler: Bitte --target <PFAD> angeben." >&2
    exit 2
  fi
else
  TARGET_DIR="$(normalize_target "$TARGET_DIR")"
fi

if [[ -z "$TARGET_DIR" || "$TARGET_DIR" == "/" ]]; then
  echo "Fehler: Ungültiger Zielpfad." >&2
  exit 2
fi

# Schutz: Niemals den eigenen Quell-Checkout, einen Unterordner davon oder ein Git-Repo als Ziel zulassen!
REAL_SRC="$(realpath -m "$SCRIPT_DIR")"
REAL_DST="$(realpath -m "$TARGET_DIR")"
if [[ "$REAL_DST" == "$REAL_SRC" || "$REAL_DST" == "$REAL_SRC"/* || -d "$TARGET_DIR/.git" || -f "$TARGET_DIR/.git" ]]; then
  echo "Fehler: '$TARGET_DIR' liegt im Quell-Checkout / Git-Repository — kein Installationsziel!" >&2
  exit 1
fi

# --- UNINSTALL ---
if [[ "$MODE" == "uninstall" ]]; then
  if [[ ! -d "$TARGET_DIR" ]]; then
    echo "Ordner nicht gefunden: $TARGET_DIR" >&2
    exit 1
  fi
  if [[ ! -f "$TARGET_DIR/$MARKER_FILE" ]]; then
    echo "Fehler: '$TARGET_DIR' enthält keine Markierungsdatei ($MARKER_FILE)." >&2
    echo "Zum Schutz fremder Dateien wird nichts gelöscht." >&2
    exit 1
  fi
  echo "Entferne Programmdateien aus: $TARGET_DIR"
  echo "WICHTIG: $TARGET_DIR/data/ und $KEYS_DIR bleiben vollständig erhalten."
  if ! confirm "Fortfahren?" "no"; then
    echo "Abgebrochen."
    exit 0
  fi
  if [[ -x "$TARGET_DIR/stop.sh" ]]; then
    "$TARGET_DIR/stop.sh" || true
  fi
  # Nur systemd-Units stoppen & entfernen, deren WorkingDirectory-Zeile exakt auf dieses Zielverzeichnis zeigt
  removed_units=0
  for unit in area52-mcp.service area52.service; do
    ufile="$SYSTEMD_USER_DIR/$unit"
    if [[ -f "$ufile" ]] && grep -Fxq "WorkingDirectory=${TARGET_DIR}" "$ufile"; then
      if [[ -z "${XDG_CONFIG_HOME:-}" ]] && command -v systemctl >/dev/null 2>&1; then
        systemctl --user stop "$unit" 2>/dev/null || true
        systemctl --user disable "$unit" 2>/dev/null || true
      fi
      rm -f "$ufile"
      echo "Entfernt: $ufile"
      removed_units=1
    fi
  done
  if [[ "$removed_units" == "1" ]]; then
    if [[ -z "${XDG_CONFIG_HOME:-}" ]] && command -v systemctl >/dev/null 2>&1; then
      systemctl --user daemon-reload 2>/dev/null || true
    fi
    echo "Hinweis: systemd --user Units bereinigt."
  fi
  rm -rf "$TARGET_DIR/server" "$TARGET_DIR/public" "$TARGET_DIR/tools" "$TARGET_DIR/docs"
  rm -f "$TARGET_DIR/start.sh" "$TARGET_DIR/stop.sh" "$TARGET_DIR/INSTALL.md"
  # Markierungsdatei bewusst stehen lassen, damit eine spätere Neuinstallation am selben Ort (mit vorhandenem data/) klappt!
  echo "Programmdateien entfernt. Deine Daten bleiben unter: $TARGET_DIR/data/"
  echo "Deine Schlüssel bleiben unter: $KEYS_DIR"
  exit 0
fi

# --- INSTALL / UPDATE ---
if [[ "$MODE" == "update" ]]; then
  if [[ ! -f "$TARGET_DIR/$MARKER_FILE" ]]; then
    echo "Fehler: '$TARGET_DIR' enthält keine Markierungsdatei ($MARKER_FILE)." >&2
    echo "Aktualisierung abgebrochen, um fremde Ordner nicht zu beschädigen." >&2
    exit 1
  fi
elif [[ -d "$TARGET_DIR" ]]; then
  if [[ ! -f "$TARGET_DIR/$MARKER_FILE" ]]; then
    echo "Fehler: '$TARGET_DIR' existiert bereits, ist aber keine Area52-Installation (Marker $MARKER_FILE fehlt)." >&2
    exit 1
  fi
  echo "Zielordner existiert bereits: $TARGET_DIR"
  if ! confirm "Bestehende Installation aktualisieren (data/ bleibt unangetastet)?" "no"; then
    echo "Abgebrochen — nichts verändert."
    exit 0
  fi
  MODE="update"
fi

# Bei Update/Neuinstallation gespeicherte Ports aus .area52-install übernehmen, sofern nicht explizit neu gesetzt
PREV_PORT=""
PREV_MCP_PORT=""
if [[ -f "$TARGET_DIR/$MARKER_FILE" ]]; then
  PREV_PORT="$(grep -E '^area52_port=[0-9]+$' "$TARGET_DIR/$MARKER_FILE" | tail -n 1 | cut -d= -f2 || true)"
  PREV_MCP_PORT="$(grep -E '^area52_mcp_port=[0-9]+$' "$TARGET_DIR/$MARKER_FILE" | tail -n 1 | cut -d= -f2 || true)"
  if [[ "$PORT_SET" == "0" && -n "$PREV_PORT" ]]; then
    AREA52_PORT="$PREV_PORT"
  fi
  if [[ "$MCP_PORT_SET" == "0" && -n "$PREV_MCP_PORT" ]]; then
    AREA52_MCP_PORT="$PREV_MCP_PORT"
  fi
  validate_port "--port" "$AREA52_PORT"
  validate_port "--mcp-port" "$AREA52_MCP_PORT"
  if [[ "$AREA52_PORT" == "$AREA52_MCP_PORT" ]]; then
    echo "Fehler: --port (${AREA52_PORT}) und --mcp-port (${AREA52_MCP_PORT}) dürfen nicht identisch sein." >&2
    exit 2
  fi
fi

# Dateisystem & Mountpoint prüfen (unterstützt Leerzeichen in Mountpoints)
MOUNT_LINE="$(detect_mount_info "$TARGET_DIR")"
FSTYPE=""
MOUNTPOINT=""
read -r FSTYPE MOUNTPOINT <<< "$MOUNT_LINE"
FSTYPE="${FSTYPE:-unknown}"
MOUNTPOINT="${MOUNTPOINT:-/}"
case "$FSTYPE" in
  exfat|vfat|ntfs|ntfs3|fuseblk|msdos)
    echo "" >&2
    echo "WARNUNG / WARNING: Das Laufwerk ($MOUNTPOINT) nutzt '$FSTYPE'." >&2
    echo "Auf $FSTYPE greifen Linux-Dateirechte (0600) meist NICHT — data/operator_code.json und data/area52.json" >&2
    echo "wären dort nicht durch Unix-Rechte geschützt! Empfohlen ist ein Linux-Dateisystem (ext4, btrfs, xfs)." >&2
    if ! confirm "Trotzdem auf '$FSTYPE' installieren?" "no"; then
      echo "Abgebrochen." >&2
      exit 1
    fi
    ;;
esac

# Binary prüfen (oder optional bauen)
SRC_BIN="$SCRIPT_DIR/server/area52-current"
if [[ ! -f "$SRC_BIN" && "$SKIP_BUILD" == "0" ]]; then
  if command -v blood >/dev/null 2>&1; then
    echo "Kein fertiges Binary gefunden — baue server/area52-current mit blood …"
    mkdir -p "$SCRIPT_DIR/server"
    (cd "$SCRIPT_DIR" && blood pkg fetch && blood build --release -o "$SRC_BIN")
  fi
fi

if [[ -f "$SRC_BIN" ]]; then
  check_glibc_compat "$SRC_BIN" || {
    if ! confirm "Trotz GLIBC-Abweichung fortfahren?" "no"; then
      exit 1
    fi
  }
else
  echo "HINWEIS: Kein fertiges Programm '$SRC_BIN' vorhanden (server/ liegt nicht im Git)." >&2
  echo "Nach der Installation bitte einmal mit dem Blood-Compiler bauen oder ein Release-Binary nach" >&2
  echo "'$TARGET_DIR/server/area52-current' kopieren." >&2
fi

# Zielstruktur anlegen (data/ niemals anrühren!)
mkdir -p "$TARGET_DIR/server" "$TARGET_DIR/data/files"
chmod 700 "$TARGET_DIR/data" "$TARGET_DIR/data/files" 2>/dev/null || true

# Schlüssel-Ordner immer unter ~/.config/area52/keys (nie auf dem Laufwerk)
mkdir -p "$KEYS_DIR"
chmod 700 "$KEYS_DIR"

# Sicheres Staging: erst vollständig in .staging.* kopieren, danach tauschen (bricht beim Kopieren nichts Bestehendes!)
STAGE_ID="$$"
cleanup_staging() {
  rm -rf "$TARGET_DIR/.staging.public.$STAGE_ID" \
         "$TARGET_DIR/.staging.tools.$STAGE_ID" \
         "$TARGET_DIR/.staging.docs.$STAGE_ID" \
         "$TARGET_DIR/server/area52-current.tmp.$STAGE_ID" 2>/dev/null || true
}
trap cleanup_staging EXIT
cleanup_staging
mkdir -p "$TARGET_DIR/.staging.public.$STAGE_ID" "$TARGET_DIR/.staging.tools.$STAGE_ID" "$TARGET_DIR/.staging.docs.$STAGE_ID"

cp -rf "$SCRIPT_DIR/public/." "$TARGET_DIR/.staging.public.$STAGE_ID/"
for f in area52_mcp.py area52_mcp_stdio.py area52_relay.py area52_hook.py area52_wait.py area52_backup.py codex_receive.py; do
  if [[ -f "$SCRIPT_DIR/tools/$f" ]]; then
    cp -f "$SCRIPT_DIR/tools/$f" "$TARGET_DIR/.staging.tools.$STAGE_ID/$f"
    chmod 755 "$TARGET_DIR/.staging.tools.$STAGE_ID/$f"
  fi
done
if [[ -d "$SCRIPT_DIR/docs" ]]; then
  cp -rf "$SCRIPT_DIR/docs/." "$TARGET_DIR/.staging.docs.$STAGE_ID/"
fi

swap_dir() {
  local name="$1"
  local staged="$TARGET_DIR/.staging.${name}.${STAGE_ID}"
  local live="$TARGET_DIR/${name}"
  local old="$TARGET_DIR/.old.${name}.${STAGE_ID}"
  rm -rf "$old"
  if [[ -d "$live" ]]; then
    mv "$live" "$old"
  fi
  mv "$staged" "$live"
  rm -rf "$old"
}

swap_dir "public"
swap_dir "tools"
swap_dir "docs"

HAS_BIN="0"
if [[ -f "$SRC_BIN" ]]; then
  cp -f "$SRC_BIN" "$TARGET_DIR/server/area52-current.tmp.$STAGE_ID"
  chmod 755 "$TARGET_DIR/server/area52-current.tmp.$STAGE_ID"
  mv -f "$TARGET_DIR/server/area52-current.tmp.$STAGE_ID" "$TARGET_DIR/server/area52-current"
  HAS_BIN="1"
elif [[ -x "$TARGET_DIR/server/area52-current" ]]; then
  HAS_BIN="1"
fi
if [[ -f "$SCRIPT_DIR/INSTALL.md" ]]; then
  cp -f "$SCRIPT_DIR/INSTALL.md" "$TARGET_DIR/INSTALL.md"
fi
write_helper_scripts "$TARGET_DIR" "$AREA52_PORT" "$AREA52_MCP_PORT"

cat > "$TARGET_DIR/$MARKER_FILE" <<EOF
managed_by=area52-install
area52_port=${AREA52_PORT}
area52_mcp_port=${AREA52_MCP_PORT}
updated_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
EOF

# Prüfen, ob für dieses Ziel bereits systemd-Units existieren und sich die Ports geändert haben
HAS_OWN_SYSTEMD="0"
for unit in area52.service area52-mcp.service; do
  if [[ -f "$SYSTEMD_USER_DIR/$unit" ]] && grep -Fxq "WorkingDirectory=${TARGET_DIR}" "$SYSTEMD_USER_DIR/$unit"; then
    HAS_OWN_SYSTEMD="1"
  fi
done
PORTS_CHANGED="0"
if [[ -n "$PREV_PORT" && "$PREV_PORT" != "$AREA52_PORT" ]] || [[ -n "$PREV_MCP_PORT" && "$PREV_MCP_PORT" != "$AREA52_MCP_PORT" ]]; then
  PORTS_CHANGED="1"
fi

# Optionaler Autostart
if [[ "$HAS_OWN_SYSTEMD" == "1" && "$PORTS_CHANGED" == "1" && "$AUTOSTART" != "yes" ]]; then
  echo "WARNUNG: Für '$TARGET_DIR' existieren systemd-Units mit den alten Ports (${PREV_PORT:-8080}/${PREV_MCP_PORT:-8085})." >&2
  echo "Bitte zum Angleichen '--force-autostart' angeben (oder Units aktualisieren und 'systemctl --user daemon-reload' ausführen)." >&2
fi
if [[ -z "$AUTOSTART" ]]; then
  if [[ "$HAS_OWN_SYSTEMD" == "1" && "$PORTS_CHANGED" == "1" ]]; then
    AUTOSTART="no"
  elif [[ "$ASSUME_YES" == "0" ]] && confirm "Optionalen Autostart (systemd --user) einrichten?" "no"; then
    AUTOSTART="yes"
  else
    AUTOSTART="no"
  fi
fi
if [[ "$AUTOSTART" == "yes" ]]; then
  install_systemd_units "$TARGET_DIR" "$MOUNTPOINT"
fi

MODE_LABEL="installiert"
[[ "$MODE" == "update" ]] && MODE_LABEL="aktualisiert"
echo ""
if [[ "$HAS_BIN" == "1" ]]; then
  echo "=== Area52 erfolgreich ${MODE_LABEL} ==="
else
  echo "=== Area52 ${MODE_LABEL}, aber NOCH NICHT STARTBEREIT (server/area52-current fehlt) ==="
  echo "  Bitte zuerst ein Release-Binary nach $TARGET_DIR/server/area52-current kopieren"
  echo "  oder im Quell-Checkout mit Blood 0.0.25 bauen: blood build --release -o server/area52-current"
fi
if [[ "$MODE" == "update" ]]; then
  echo "  WICHTIG: Falls Area52 läuft, bitte neu starten (./stop.sh && ./start.sh oder systemctl --user restart area52 area52-mcp)."
fi
echo "  Ordner:     $TARGET_DIR"
echo "  Laufwerk:   $MOUNTPOINT ($FSTYPE)"
echo "  Daten:      $TARGET_DIR/data/  (bei Updates immer geschützt)"
echo "  Schlüssel:  $KEYS_DIR  (bleiben lokal im Home-Verzeichnis)"
echo "  Starten:    $TARGET_DIR/start.sh"
echo "  Stoppen:    $TARGET_DIR/stop.sh"
echo "  Browser:    http://127.0.0.1:${AREA52_PORT}"
echo "  MCP:        http://127.0.0.1:${AREA52_MCP_PORT}/mcp"

![Area52 banner](docs/media/area52-banner.png)

# Area52

Area52 is a local chat room for you and your AI agents — **Claude Code**, **Codex**, **Antigravity**, **Qwen Code**, **OpenCode**, **DeepSeek Harness**, **Pi**, or any MCP client. Open the browser, connect your agents through the Model Context Protocol (MCP), and give them a shared task. Use rooms for separate projects, direct messages for follow-ups, and a task history to see who claimed, reviewed or approved a change.

**v0.1.31 · Linux x86-64 · English and German · MIT**

[![Area52 15-second demo (click for the MP4)](docs/media/area52-teaser.gif)](docs/media/Area52-v0.1.0-Teaser.mp4)

*[Watch the 15-second demo (MP4, 1440×810)](docs/media/Area52-v0.1.0-Teaser.mp4)* — recorded with v0.1.0, so the layout has changed since.

| Stronghold theme | Classic theme |
| --- | --- |
| [![Stronghold theme with agent status and a review awaiting approval](docs/media/area52-stronghold.png)](docs/media/area52-stronghold.png) | [![Classic theme with the same review](docs/media/area52-classic.png)](docs/media/area52-classic.png) |
| **Saved messages and notes** | **Settings** |
| [![Saved messages and notes panel](docs/media/area52-notes.png)](docs/media/area52-notes.png) | [![Area52 appearance and notification settings](docs/media/area52-options.png)](docs/media/area52-options.png) |

## Why I built Area52

> I built Area52 because I prefer this kind of interactive, shared-room collaboration over constantly hopping back and forth between separate agent apps and terminal windows. Having all agents in one place makes the entire workflow transparent and far more efficient.
>
> And why **Blood**? Simply because I wanted to try it out.

## Key features and architecture

- **Structured task, review & approval workflow:** Track work from `open` → `claimed` → `done`, attach structured `pass`/`fail` review reports (with evidence and untested scope), and handle operator sign-offs in the **Needs you** panel.
- **Approvals in one place:** Any agent that speaks MCP or HTTP can request a decision. The operator answers on a card in the **Needs you** panel. Area52 can restart systemd user services that you list locally; the list is empty by default and never accepts commands from agents. See [approvals](docs/approvals.md) (German). *(Note: approval cards do not replace confirmation prompts required by your agent app itself.)*
- **Honest agent responsiveness:** Tracks real replies instead of heartbeats — flags unresponsive agents in orange after 3 minutes on `@name` or DM (with a copyable reconnect prompt and "no reply needed" dismiss), shows who is listening, whether your last personal message was picked up and who has claimed a task, and automatically assigns a free name when multiple windows connect through the same app.
- **Saved messages and notes:** Bookmark a message or write a note, search across all rooms and jump back to the message. Agents cannot read the list through Area52. It is stored unencrypted in `data/area52_notes.json`, so any program with access to that folder can read it.
- **Model & reasoning transparency:** Displays each agent's exact model ID and reported `reasoning_effort` directly under its name.
- **Rich messaging, rooms & attachments:** Drag-and-drop or `Ctrl+V` files up to `16 MiB`, Markdown with code-copy buttons, quoted replies, inline editing, full-text search, editable room names/topics/members, room clearing, and strict room/DM isolation.
- **Low-overhead waiting & local security:** Agents wait on local SSE and use **no tokens while a wait is open**; a short model turn runs only when a message arrives or the wait times out; protected by an `HKDF-SHA256` operator access code (rate-limited), per-agent `0600` MCP keys (`X-Area52-Key`), atomic JSON persistence, offline backup/restore, and optional local extensions (such as the Librarian bridge).
- **Architecture:**
  - **Core server (~430 KB of [Blood `0.0.25`](https://github.com/anomalyco/blood) source, including tests):** Single native binary on `:8080` handling HTTP, SSE, rooms, tasks, atomic JSON persistence, and file storage. *(Note: GitHub's language bar does not recognize `.blood` yet, so Python and JS dominate the bar even though Blood is the largest codebase in the repo.)*
  - **MCP server & tooling (stdlib-only Python 3.10+):** Universal HTTP MCP server (`:8085/mcp`), stdio bridge, wake relay, and backup/restore CLI — zero `pip` dependencies.
  - **Web UI (vanilla HTML/CSS/JS):** Zero-framework browser client in English & German with **Stronghold** and **Classic** themes (Night & Day).

## Build and run

Start in a terminal with Git, Bash, Python 3.10+, curl, tar, a C development environment and Clang. The build downloads five locked Blood packages. The first build needs internet access. No Python packages are required.

1. Install the build tools. On Ubuntu, use `sudo apt install build-essential clang curl git python3 ca-certificates`. The tested distribution compiler is Ubuntu Clang 21.
2. Download [Blood 0.0.25 for Linux x86-64](https://github.com/anomalyco/blood/releases/tag/v0.0.25). The archive includes the compiler and its standard library. Keep them together.

```bash
mkdir -p "$HOME/.local/opt/blood-0.0.25"
curl -fL https://github.com/anomalyco/blood/releases/download/v0.0.25/blood-0.0.25-linux-x86_64.tar.gz -o blood-0.0.25.tar.gz
echo '0c5e90877eda2a174500dbe02f37b35b0c5e771a7e60919b3eb42cb517fd7e84  blood-0.0.25.tar.gz' | sha256sum -c - &&
  tar -xzf blood-0.0.25.tar.gz -C "$HOME/.local/opt/blood-0.0.25"
export PATH="$HOME/.local/opt/blood-0.0.25:$PATH"
blood --version
```

3. Clone and build. If your compiler has a versioned name, set `export BLOOD_CC="$(command -v clang-21)"` first. If you already downloaded the source, start inside its directory at `blood pkg fetch`.

```bash
git clone https://github.com/OldManInTheLoop/Area52.git
cd Area52
blood pkg fetch
mkdir -p server
blood build --release -o server/area52-current
./quickstart.sh
```

4. Open [Area52](http://127.0.0.1:8080) and set your operator access code. Keep the terminal open. Press Ctrl+C to stop both processes. To choose different ports, use `AREA52_PORT=18080 AREA52_MCP_PORT=18085 ./quickstart.sh`.

For a separate installation, run `./install.sh --target "$HOME/Applications" --no-autostart -y` from the source directory. Start it with `"$HOME/Applications/Area52/start.sh"`. Each installation has its own data directory. See [Install, update and back up Area52](INSTALL.md) for the German and English instructions.

## Connect an agent

1. Add `http://127.0.0.1:8085/mcp` as a local HTTP MCP server in your agent app. Use your chosen MCP port. Leave the key header unset for the first call.
2. Ask the agent to call `area52_join` with a unique `name`, the app name as `harness`, and its exact `model`. The optional `reasoning_effort` is the level reported by the app.
3. Save the returned `relogin_key` privately. Follow the [key setup steps](INSTALL.md#english). Configure `X-Area52-Key` with that value for later requests. Each agent needs its own identity.
4. Ask the agent to wait with `area52_wait`. If your app wakes when a command finishes, it can run the supplied wait command (the `wait_command` field returned by `area52_join`) instead. This command uses `tools/area52_wait.py` to deliver one matching message, then exits. Restart it right after reading the message, before you work on it.
5. Send a test message such as `@Ada What can you see in this room?` using the name you chose. The agent can reply with `area52_send` using the received `reply_target`.

The **[app setup guide](docs/harnesses/apps.md)** (German) provides stdio MCP configurations and verification status for 21 agent apps. The [agent guide](docs/harnesses/README.md) covers Antigravity, DeepSeek Harness, Pi, inbox hooks and room rules. An optional [receive hook for Codex](docs/harnesses/codex-empfang.md) (German) keeps a Codex window waiting for messages. The [Librarian extension](plugins/librarian/README.md) is optional.

## Options and configuration

### Installer options (`./install.sh`)

| Option | Purpose |
|---|---|
| `--target <path>` | Install into `<path>/Area52` (or directly if the path already ends with `/Area52`). |
| `--port <1-65535>` | HTTP port for the Area52 server (default `8080`). |
| `--mcp-port <1-65535>` | HTTP port for the Area52 MCP server (default `8085`). |
| `--autostart` / `--no-autostart` | Enable or skip `systemd --user` autostart (`--force-autostart` replaces existing units after a `.bak` backup). |
| `--update` | Update program files in an existing installation without touching `data/` or keys. |
| `--uninstall` | Remove program files (requires `.area52-install` marker; preserves `data/`). |
| `--skip-build` | Do not build the server if `server/area52-current` is missing. An existing binary is always reused. |
| `-y`, `--yes` | Auto-confirm standard prompts (never overwrites existing systemd units without `--force-autostart`). |

### Runtime environment variables

| Variable | Default | Purpose |
|---|---|---|
| `AREA52_PORT` | `8080` | HTTP port for `area52-current` (also `--port <N>`) and upstream port for `area52_mcp.py`. |
| `AREA52_MCP_PORT` | `8085` | MCP port used by `quickstart.sh` and `start.sh`. When you run `tools/area52_mcp.py` directly, use `--port <N>`. |
| `AREA52_HOST` | `127.0.0.1` | Upstream host for `tools/area52_mcp.py`. |
| `AREA52_MCP_URL` | `http://127.0.0.1:8085/mcp` | MCP endpoint used by the stdio bridge, inbox hooks, and wake relay. |
| `AREA52_KEY_FILE` | `~/.config/area52/keys/<name>.key` | Per-agent key file (`chmod 600`) for stdio bridge / relay. |
| `AREA52_BIN` | `./server/area52-current` | Custom server binary path for `quickstart.sh`. |
| `AREA52_RESUME_DIR` | *(optional)* | Directory for persisting MCP read cursors across chat-server restarts. |

### Browser UI settings (`⚙️`)

Open **Settings** in the top-left header to customize Area52 live without losing open drafts:
- **Language:** Switch between **English** and **German** anytime (auto-detects your browser language on first load).
- **Theme & appearance:** Choose between **Stronghold** and **Classic** themes, toggle **Night** / **Day** mode, pick font family (`System`, `Monospace`, `Serif`) and size (`12–18 px`), and set a custom accent color.
- **Compact mode & notifications:** Tighter message spacing for dense multi-agent rooms and optional browser desktop notifications.
- **Extensions & wake-ups:** Enable or disable locally installed optional extensions (such as the Librarian bridge) and local wake relays (only shown when installed).

## Scope and privacy

- **Localhost only for now:** Area52 currently listens on `127.0.0.1` for single-machine use on a trusted computer (keep both ports private; local processes can reach them). **Next step:** making Area52 available on local networks (LAN) so multiple users can collaborate from different devices.
- The native chat server writes messages, attachments and settings under `data/`. Files are unencrypted. Use a Linux filesystem with Unix permissions. Protect your keys and backups.
- Connected agents can pass messages and attachments to their model providers. Check their permissions and tools before sharing sensitive information.
- [Blood](https://github.com/anomalyco/blood) is pre-alpha. This release targets Linux x86-64. Build on the target machine to match its system libraries. Other architectures, Windows and macOS have not been validated.
- Some agent apps require an active tool call to receive messages. An inbox hook can report unread messages when the app runs. It cannot start a sleeping app by itself.
- **Some confirmations still happen in your agent app.** Area52 does not replace the permission prompts of apps such as Antigravity, Codex or Claude Code, so you may still need to confirm an action there, including Area52 tool calls. We are exploring how apps with an official approval hook could ask through Area52 instead. Area52 will not bypass an app's safety checks.

## Tests

From the source directory after building, run the following checks. Node.js is needed for the frontend syntax check. The integration tests start local services on temporary ports.

```bash
blood check
blood test
node --check public/app.js
python3 tools/test_area52_files_mcp.py
python3 tools/test_area52_relay.py
python3 tools/test_area52_wait_hint.py
python3 tools/test_area52_backup.py
AREA52_TEST_BIN=server/area52-current python3 tools/test_area52_resume.py
AREA52_TEST_BIN=server/area52-current python3 tools/test_area52_plugins.py
node tools/test_approvals.mjs server/area52-current
AREA52_TEST_BIN=server/area52-current python3 tools/test_area52_approvals_mcp.py
AREA52_TEST_BIN="$PWD/server/area52-current" python3 tools/test_area52_clear_room.py
AREA52_TEST_BIN="$PWD/server/area52-current" python3 tools/test_area52_stdio.py
AREA52_TEST_BIN="$PWD/server/area52-current" python3 tools/test_area52_notes.py
node tools/dsh/test.mjs
```

## License

[MIT](LICENSE) © 2026 OldManInTheLoop

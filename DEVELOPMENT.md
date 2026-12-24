# Working on Starboard

What Starboard is and what it reads: [README.md](README.md). What changed: [src/web/CHANGELOG.md](src/web/CHANGELOG.md).

## How it is built
| Part | Where |
|---|---|
| Server (FastAPI, port 8000) and telemetry client | `src/server.py`, `src/client.py` |
| Pages, plain JavaScript without a build step | `src/web/` |
| App window (Electron): starts and watches the server and the overlay, updates | `app/` |
| Overlay: keys, placement over the game (runs as administrator), its window | `src/hud_overlay.py`, `src/overlay_gate.py`, `src/hotkeys.py`, `overlay/main.js` |
| Game icons and HUD font, read from the player's own `Data.p4k` | `src/game_assets.py` |
| Setup file | `packaging/`, `scripts/build_app.ps1` |
| Telemetry interface | `proto/` (stubs are generated into `gen/`) |

The overlay runs as administrator because Windows hides the game's key presses from normal programs. It only listens: every key still reaches the game.

## Run it from source
Needs Windows, Python 3.13 and Node.js.

```powershell
pip install -r requirements.txt
python -m grpc_tools.protoc -I proto --python_out=gen --grpc_python_out=gen proto/sc/game/telemetry/v1/api.proto proto/sc/game/telemetry/v1/types.proto
npm ci --prefix app
node app/node_modules/electron/install.js
app/node_modules/electron/dist/electron.exe app
```

The setup screen then asks for the game folder and the telemetry passphrase. Only the server, with made-up data: `python src/server.py --mock`, then open `http://127.0.0.1:8000/`.

Settings are in `%APPDATA%\Starboard` when Starboard is installed on the same PC, else in this folder. They are never committed.

## Test, build, publish
- Tests: `python -m pytest -q` (runs the JavaScript tests in `tests/js/` too).
- Setup file: `pip install pyinstaller` once, then `pwsh -File scripts/build_app.ps1`. The result is `app/dist/Starboard-Setup-<version>.exe`.
- Publish: raise the version in `app/package.json`, give it an entry with a date in `src/web/CHANGELOG.md`, commit, build, then `pwsh -File scripts/publish_release.ps1`. Installed copies offer the update by themselves.
- The public code: `python scripts/publish_code.py "Starboard <version>"` shows what would change, `--push` publishes it as one commit.

## Limits
- The telemetry has no camera view, so the overlay counts presses of the camera key (F4, or what is set in Settings, "Keys"). "Reset to first person" in the Overlay tab puts it right.
- The setup file isn't signed, so Windows may warn that the publisher is unknown.
- Windows only for now.

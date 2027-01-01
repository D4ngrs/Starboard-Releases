"""Where Starboard's files live (spec 2026-12-21-desktop-app-design.md, "Data location").

Three modes, read at call time:
- source (the repo checkout, development): everything stays where it always was, in the repo;
- STARBOARD_DATA_DIR set (the app shell's children, test servers): user data in that folder;
- packaged (PyInstaller, sys.frozen): user data in %APPDATA%\\Starboard, bundled resources in sys._MEIPASS.
"""
import os
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
APP_NAME = "Starboard"


def is_packaged():
	return bool(getattr(sys, "frozen", False))


def resource_dir():
	"""Read-only files shipped with the app: src/web, gen, src/mock_actions.json."""
	if is_packaged() and getattr(sys, "_MEIPASS", None):
		return Path(sys._MEIPASS)
	return REPO


def _separate_data():
	"""True when user data lives outside the repo (env folder or packaged)."""
	return bool(os.environ.get("STARBOARD_DATA_DIR", "").strip()) or is_packaged()


def data_dir():
	env = os.environ.get("STARBOARD_DATA_DIR", "").strip()
	if env:
		folder = Path(env)
	elif is_packaged():
		folder = Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming") / APP_NAME
	else:
		return REPO
	folder.mkdir(parents=True, exist_ok=True)
	return folder


def adopt_hud_data_dir():
	"""The source folder's HUD: its Windows task gives it no STARBOARD_DATA_DIR, so the app shell names the folder in
	.hud-data-dir (app/copies.js). Only src/hud_overlay.py as a program calls this, before it reads any path."""
	if is_packaged() or os.environ.get("STARBOARD_DATA_DIR", "").strip():
		return
	try:
		folder = (REPO / ".hud-data-dir").read_text(encoding="utf-8").strip()
	except OSError:
		return
	if folder and Path(folder).is_dir():
		os.environ["STARBOARD_DATA_DIR"] = folder


def config_path():
	return data_dir() / "config.json"


def layouts_path():
	return data_dir() / "layouts.json"


def history_path():
	return data_dir() / "history.db"


def blueprints_path():
	return data_dir() / "blueprints.json"


def last_place_path():
	"""Where the player was last (src/star_map.py), for the map after a start."""
	return data_dir() / "last-place.json"


def _sub(name):
	folder = data_dir() / name
	folder.mkdir(parents=True, exist_ok=True)
	return folder


def assets_dir():
	"""The game's icons, visor parts and HUD font, extracted from the user's own Data.p4k."""
	return _sub("assets") if _separate_data() else REPO / "src" / "web" / "sc-icons"


def icon_pack_dir():
	"""The button icon pack (SCK3, the user's own download, never shipped)."""
	return (data_dir() if _separate_data() else REPO) / "Icons" / "white"


def logs_dir():
	return _sub("logs") if _separate_data() else REPO


def screenshots_dir():
	return data_dir() / "screenshots"


def overlay_command(url, parent_pid):
	"""The command that opens the overlay window (overlay/main.js) on `url`, quitting with process `parent_pid`."""
	tail = [f"--url={url}", f"--parent-pid={parent_pid}"]
	if is_packaged():
		exe = os.environ.get("STARBOARD_EXE", "").strip()
		if not exe:  # started by the scheduled task (no env): <app>/resources/backend/starboard-backend.exe
			exe = str(Path(sys.executable).resolve().parents[2] / f"{APP_NAME}.exe")
		if not Path(exe).is_file():
			raise FileNotFoundError("Starboard's program wasn't found (STARBOARD_EXE)")
		return [exe, "--overlay", *tail]
	exe = REPO / "overlay" / "node_modules" / "electron" / "dist" / "electron.exe"
	if not exe.is_file():
		raise FileNotFoundError("Electron isn't installed: run npm install in the overlay folder")
	return [str(exe), str(REPO / "overlay"), *tail]

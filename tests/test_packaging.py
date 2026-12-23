"""The installed app (packaging/, plan 2026-12-21-starboard-desktop-app.md Task 8): the bundled backend's entry, what
goes into the bundle, and that nothing of the game or the user does."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packaging"))
sys.path.insert(0, str(ROOT))

import backend_main
import bundle_files


def test_backend_dispatches(monkeypatch):
	import src.hud_overlay
	import src.server
	calls = []
	monkeypatch.setattr(src.server, "run", lambda **kw: calls.append(("server", kw)))
	monkeypatch.setattr(src.hud_overlay, "main", lambda argv: calls.append(("hud", argv)))
	backend_main.main(["server", "--mock", "--port", "8765"])
	backend_main.main(["server"])
	backend_main.main(["hud", "--no-elevate"])
	assert calls == [("server", {"mock": True, "port": 8765}), ("server", {"mock": False, "port": 8000}), ("hud", ["--no-elevate"])]


def test_bundle_has_the_pages_but_nothing_from_the_game_or_the_user(tmp_path):
	files = [Path(source).relative_to(ROOT).as_posix() for source, _ in bundle_files.web_files(ROOT)]
	for name in ("index.html", "setup.js", "theme.css", "fonts/Orbitron.ttf", "fonts/Orbitron-OFL.txt", "overlay.html"):
		assert f"src/web/{name}" in files
	assert "src/mock_actions.json" in files
	assert not [name for name in files if "sc-icons" in name or "Icons/" in name or name.endswith(("config.json", "layouts.json"))]
	# Every file keeps its place, so the server finds it under resource_dir().
	assert all(Path(source).relative_to(ROOT).parent == Path(target) for source, target in bundle_files.web_files(ROOT))


def test_maker_logos_stay_on_the_development_pc(tmp_path):
	"""The Fankit's logos aren't cleared for a public download: neither in the setup file nor in git."""
	import subprocess
	web = tmp_path / "src" / "web"
	(web / "makers").mkdir(parents=True)
	(web / "makers" / "drake.png").write_bytes(b"x")
	(web / "index.html").write_text("x")
	assert [Path(source).name for source, _ in bundle_files.web_files(tmp_path)] == ["index.html", "mock_actions.json"]
	listed = subprocess.run(["git", "ls-files", "src/web/makers", "Fankit*"], cwd=ROOT, capture_output=True, text=True)
	assert listed.stdout == ""


def test_installer_config():
	config = json.loads((ROOT / "packaging" / "electron-builder.json").read_text(encoding="utf-8"))
	assert config["win"]["requestedExecutionLevel"] == "asInvoker"  # only the HUD is elevated (user)
	assert config["nsis"]["perMachine"] is True  # Program Files: the HUD runs elevated, other programs can't swap it
	assert config["nsis"]["deleteAppDataOnUninstall"] is False
	targets = {item["to"] for item in config["extraResources"]}
	assert targets == {"backend", "overlay/main.js", "icon", "licenses"}
	assert config["nsis"]["artifactName"] == "Starboard-Setup-${version}.${ext}"  # the name app/updater.js looks for


def test_uninstaller_removes_the_installed_task():
	nsh = (ROOT / "packaging" / "installer.nsh").read_text(encoding="utf-8")
	name = re.search(r'INSTALLED_TASK = "([^"]+)"', (ROOT / "app" / "tasks.js").read_text(encoding="utf-8")).group(1)
	assert f'/Delete /TN "{name}" /F' in nsh and "/KEEP_APP_DATA" in nsh  # not when a new version replaces the old


def test_button_icons_in_the_data_folder(monkeypatch, tmp_path):
	import src.config_store as config_store
	import src.server as server
	monkeypatch.setattr(config_store, "CONFIG_PATH", tmp_path / "config.json")
	monkeypatch.setenv("STARBOARD_DATA_DIR", str(tmp_path))
	assert server.icon_dir() == tmp_path / "Icons" / "white"
	monkeypatch.delenv("STARBOARD_DATA_DIR")
	assert server.icon_dir() == ROOT / "Icons" / "white"


def test_licences_go_into_the_bundle(tmp_path):
	"""The SDK's licence asks for itself and its notice in every copy; the bundled packages' licences too."""
	import notices
	notices.write(ROOT, tmp_path)
	assert (tmp_path / "Star Citizen SDK LICENSE.txt").read_bytes() == (ROOT / "proto" / "LICENSE").read_bytes()
	assert (tmp_path / "Star Citizen SDK NOTICE.txt").exists()
	assert (tmp_path / "Starboard LICENSE.txt").read_bytes() == (ROOT / "LICENSE").read_bytes()
	text = (tmp_path / "Third-party licences.txt").read_text(encoding="utf-8")
	for name in ("grpcio", "protobuf", "fastapi", "starlette", "pydantic", "uvicorn", "websockets", "zstandard", "pillow", "Python"):
		assert f"== {name} " in text, name
	assert "== pytest " not in text

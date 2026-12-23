import sys
from pathlib import Path

import pytest

from src import app_paths

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def source_mode(monkeypatch):
	monkeypatch.delenv("STARBOARD_DATA_DIR", raising=False)
	monkeypatch.delattr(sys, "frozen", raising=False)


def test_source_mode_uses_repo(source_mode):
	assert not app_paths.is_packaged()
	assert app_paths.resource_dir() == ROOT
	assert app_paths.data_dir() == ROOT
	assert app_paths.config_path() == ROOT / "config.json"
	assert app_paths.layouts_path() == ROOT / "layouts.json"
	assert app_paths.assets_dir() == ROOT / "src" / "web" / "sc-icons"
	assert app_paths.logs_dir() == ROOT
	assert app_paths.screenshots_dir() == ROOT / "screenshots"


def test_env_data_dir(monkeypatch, tmp_path):
	monkeypatch.delattr(sys, "frozen", raising=False)
	monkeypatch.setenv("STARBOARD_DATA_DIR", str(tmp_path / "data"))
	assert app_paths.data_dir() == tmp_path / "data"
	assert app_paths.config_path() == tmp_path / "data" / "config.json"
	assert app_paths.assets_dir() == tmp_path / "data" / "assets"
	assert app_paths.logs_dir() == tmp_path / "data" / "logs"
	assert app_paths.screenshots_dir() == tmp_path / "data" / "screenshots"
	assert (tmp_path / "data").is_dir() and (tmp_path / "data" / "logs").is_dir()
	assert app_paths.resource_dir() == ROOT  # bundled resources don't move with the data


def test_packaged_uses_appdata(monkeypatch, tmp_path):
	monkeypatch.delenv("STARBOARD_DATA_DIR", raising=False)
	monkeypatch.setattr(sys, "frozen", True, raising=False)
	monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path / "res"), raising=False)
	monkeypatch.setenv("APPDATA", str(tmp_path / "ad"))
	assert app_paths.is_packaged()
	assert app_paths.data_dir() == tmp_path / "ad" / "Starboard"
	assert app_paths.resource_dir() == tmp_path / "res"
	assert app_paths.assets_dir() == tmp_path / "ad" / "Starboard" / "assets"


def test_overlay_command_packaged(monkeypatch, tmp_path):
	exe = tmp_path / "Starboard.exe"
	exe.write_bytes(b"")
	monkeypatch.setattr(sys, "frozen", True, raising=False)
	monkeypatch.setenv("STARBOARD_EXE", str(exe))
	cmd = app_paths.overlay_command("http://x", 7)
	assert cmd[:2] == [str(exe), "--overlay"]
	assert "--url=http://x" in cmd and "--parent-pid=7" in cmd


def test_overlay_command_source(source_mode, monkeypatch, tmp_path):
	exe = tmp_path / "overlay" / "node_modules" / "electron" / "dist" / "electron.exe"
	exe.parent.mkdir(parents=True)
	exe.write_bytes(b"")
	monkeypatch.setattr(app_paths, "REPO", tmp_path)
	cmd = app_paths.overlay_command("http://x", 7)
	assert cmd == [str(exe), str(tmp_path / "overlay"), "--url=http://x", "--parent-pid=7"]


def test_overlay_command_missing_electron(source_mode, monkeypatch, tmp_path):
	monkeypatch.setattr(app_paths, "REPO", tmp_path)
	with pytest.raises(FileNotFoundError):
		app_paths.overlay_command("http://x", 7)


def test_overlay_command_packaged_without_env(monkeypatch, tmp_path):
	"""A HUD started by the scheduled task has no STARBOARD_EXE: Starboard.exe is found from the bundled backend's
	place (<app>/resources/backend/starboard-backend.exe)."""
	app = tmp_path / "Starboard"
	(app / "resources" / "backend").mkdir(parents=True)
	(app / "Starboard.exe").write_bytes(b"")
	monkeypatch.setattr(sys, "frozen", True, raising=False)
	monkeypatch.setattr(sys, "executable", str(app / "resources" / "backend" / "starboard-backend.exe"))
	monkeypatch.delenv("STARBOARD_EXE", raising=False)
	assert app_paths.overlay_command("http://x", 7)[:2] == [str(app / "Starboard.exe"), "--overlay"]


def test_hud_takes_the_shell_data_dir(source_mode, monkeypatch, tmp_path):
	"""The HUD's task gives it no folder: the app shell names it in .hud-data-dir (app/copies.js)."""
	monkeypatch.setattr(app_paths, "REPO", tmp_path)
	app_paths.adopt_hud_data_dir()
	assert app_paths.data_dir() == tmp_path
	data = tmp_path / "shared"
	data.mkdir()
	(tmp_path / ".hud-data-dir").write_text(str(data), encoding="utf-8")
	monkeypatch.setenv("STARBOARD_DATA_DIR", "")  # restored after the test
	app_paths.adopt_hud_data_dir()
	assert app_paths.config_path() == data / "config.json"
	(tmp_path / ".hud-data-dir").write_text(str(tmp_path / "gone"), encoding="utf-8")
	monkeypatch.setenv("STARBOARD_DATA_DIR", "")
	app_paths.adopt_hud_data_dir()  # a folder that is gone: the repo, never made anew
	assert app_paths.data_dir() == tmp_path and not (tmp_path / "gone").exists()

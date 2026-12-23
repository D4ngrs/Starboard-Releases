"""The Electron overlay window: where its program is and finding its window from Python."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.overlay_window import TITLE, electron_path, find_window


def fake_windows():
	return [(11, 99, "Other"), (12, 42, "Starboard Overlay")]


def test_find_window_by_process_and_title():
	assert TITLE == "Starboard Overlay"
	assert find_window(42, enum_windows=fake_windows, timeout=0) == 12


def test_find_window_none_for_other_process():
	assert find_window(7, enum_windows=fake_windows, timeout=0) is None


def test_find_window_needs_the_title():
	assert find_window(99, enum_windows=fake_windows, timeout=0) is None


def test_electron_path_none_when_not_installed(tmp_path):
	assert electron_path(tmp_path) is None


def test_electron_path_when_installed(tmp_path):
	exe = tmp_path / "overlay" / "node_modules" / "electron" / "dist" / "electron.exe"
	exe.parent.mkdir(parents=True)
	exe.write_bytes(b"")
	assert electron_path(tmp_path) == exe


def test_find_window_waits_until_electron_has_shown_it():
	# Chromium only paints a window it showed itself, so the HUD takes over once Electron has shown it.
	assert find_window(42, enum_windows=fake_windows, timeout=0, is_visible=lambda hwnd: False) is None
	assert find_window(42, enum_windows=fake_windows, timeout=0, is_visible=lambda hwnd: hwnd == 12) == 12

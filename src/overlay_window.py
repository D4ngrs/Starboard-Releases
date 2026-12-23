"""The in-game overlay's see-through window: an Electron program in overlay/ that shows the page
src/web/overlay.html. Electron is used because a Windows window that is see-through per pixel (soft edges, glow over
the game) needs a browser engine; Tk can only cut out one colour. This module starts it and finds its window, so
src/hud_overlay.py can place, show, hide and click-through it like its own (spec 2026-12-20-overlay-rework-design.md).
"""
import ctypes
import os
import subprocess
import time
from ctypes import wintypes
from pathlib import Path

try:
	from src import app_paths
except ImportError:  # run from src/ as a script (src/hud_overlay.py)
	import app_paths

TITLE = "Starboard Overlay"  # the page's <title>; Electron's window takes it


def electron_path(root):
	"""Electron's program, when it was installed (npm install in overlay/), else None."""
	exe = Path(root) / "overlay" / "node_modules" / "electron" / "dist" / "electron.exe"
	return exe if exe.is_file() else None


def launch(url):
	"""Start the overlay window on `url` (app_paths.overlay_command: the repo's Electron, or Starboard's own program
	when packaged). It quits by itself when this process ends."""
	return subprocess.Popen(
		app_paths.overlay_command(url, os.getpid()),
		stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
	)


def top_level_windows():
	"""(hwnd, pid, title) of every top-level window."""
	user32 = ctypes.windll.user32
	found = []

	@ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
	def collect(hwnd, _):
		pid = wintypes.DWORD()
		user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
		length = user32.GetWindowTextLengthW(hwnd)
		buffer = ctypes.create_unicode_buffer(length + 1)
		user32.GetWindowTextW(hwnd, buffer, length + 1)
		found.append((hwnd, pid.value, buffer.value))
		return True

	user32.EnumWindows(collect, 0)
	return found


def window_visible(hwnd):
	return bool(ctypes.windll.user32.IsWindowVisible(hwnd))


def find_window(pid, enum_windows=None, timeout=10.0, is_visible=None):
	"""The overlay's window handle in process `pid` (Electron draws it in that process), or None after `timeout`
	seconds. The window keeps its title whatever page it shows. It counts once Electron has shown it: Chromium only
	paints a window it showed itself (one shown only from outside draws a frame or two and stops), and taking over
	before that would let Electron's own show undo the gate's first hide."""
	if is_visible is None:
		is_visible = window_visible if enum_windows is None else (lambda hwnd: True)
	enum_windows = enum_windows or top_level_windows
	deadline = time.monotonic() + timeout
	while True:
		for hwnd, owner, title in enum_windows():
			if owner == pid and title == TITLE and is_visible(hwnd):
				return hwnd
		if time.monotonic() >= deadline:
			return None
		time.sleep(0.1)

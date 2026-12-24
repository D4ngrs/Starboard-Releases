import argparse
import io
import json
import os
import queue
import sys
import threading
import time
import heapq
import itertools
import subprocess
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import hotkeys  # noqa: E402
import keybinds  # noqa: E402
import overlay_gate  # noqa: E402
import overlay_window  # noqa: E402
import app_paths  # noqa: E402


ROOT = Path(__file__).resolve().parents[1]
if __name__ == "__main__":
	app_paths.adopt_hud_data_dir()
CONFIG = app_paths.config_path()
SERVER = "http://127.0.0.1:8000"
AFK_REPORT_INTERVAL = 0.5  # seconds between in-game activity reports while keys are pressed
# Left, right, middle, X1, X2. Polled, not hooked: a low-level mouse hook would sit in the
# path of every mouse move and add input lag in game.
MOUSE_BUTTONS = (0x01, 0x02, 0x04, 0x05, 0x06)
GWL_EXSTYLE = -20
WS_EX_TRANSPARENT = 0x00000020
WS_EX_LAYERED = 0x00080000
# Click-through needs both. The overlay window (Electron) is layered but has no layered bitmap (Chromium draws it
# another way), and a monitor-sized one still lets clicks fall through its drawn parts: edit mode removes both.
CLICK_THROUGH = WS_EX_TRANSPARENT | WS_EX_LAYERED


def load_config():
	try:
		with CONFIG.open("r", encoding="utf-8") as config_file:
			return json.load(config_file)
	except (OSError, json.JSONDecodeError):
		return {}


def load_token():
	return str(load_config().get("app_token", "")).strip()


def token_query():
	token = load_token()
	return f"?token={token}" if token else ""


def http_json(path, method="GET", body=None):
	url = SERVER + path
	if token_query() and "?" not in url:
		url += token_query()
	data = None if body is None else json.dumps(body).encode("utf-8")
	request = urllib.request.Request(
		url,
		data=data,
		method=method,
		headers={"Content-Type": "application/json"},
	)
	try:
		with urllib.request.urlopen(request, timeout=2) as response:
			return json.load(response)
	except (OSError, urllib.error.URLError, json.JSONDecodeError):
		return None


def http_bytes(path, data, content_type):
	url = SERVER + path + token_query()
	request = urllib.request.Request(url, data=data, method="POST", headers={"Content-Type": content_type})
	try:
		with urllib.request.urlopen(request, timeout=10) as response:
			return json.load(response)
	except (OSError, urllib.error.URLError, json.JSONDecodeError):
		return None


class ServerLink:
	"""Talks to the companion server off the Tk thread.

	A refused localhost connection takes ~2 s on Windows; doing that on the Tk
	thread would also stall the window-event callbacks that move the HUD.
	One worker sends queued POSTs first, then fetches a fresh snapshot, so a
	snapshot never predates a POST that was queued before it was fetched.
	"""

	PATHS = {
		"telemetry": "/api/telemetry",
		"control": "/api/hud/control",
	}

	def __init__(self, interval=0.1):
		self.interval = interval
		self.posts = queue.Queue()
		self.posts_queued = 0
		self.snapshot = None
		self.thread = threading.Thread(target=self.loop, daemon=True)
		self.thread.start()

	def post(self, path, body):
		self.posts_queued += 1
		self.posts.put((path, body))

	def post_bytes(self, path, data, content_type):
		self.posts_queued += 1
		self.posts.put((path, (data, content_type)))

	def loop(self):
		posts_done = 0
		while True:
			while True:
				try:
					path, body = self.posts.get_nowait()
				except queue.Empty:
					break
				if isinstance(body, tuple):
					http_bytes(path, *body)
				else:
					http_json(path, "POST", body)
				posts_done += 1
			snapshot = {key: http_json(path) for key, path in self.PATHS.items()}
			snapshot["posts_done"] = posts_done
			self.snapshot = snapshot
			time.sleep(self.interval)


# Night-mode design system (tokens.json of the "SC Companion design system" artifact).

def mouse_button_pressed(get_async_key_state):
	"""True if any mouse button is down, or was pressed since the last poll."""
	return any(get_async_key_state(vk) & 0x8001 for vk in MOUSE_BUTTONS)


HEARTBEAT_INTERVAL = 1.0


def grab_png(rect):
	"""The screen inside rect (left, top, right, bottom) as PNG bytes. GDI grabs leave the overlay window out."""
	from PIL import ImageGrab
	buffer = io.BytesIO()
	ImageGrab.grab(bbox=rect, all_screens=True).save(buffer, "PNG")
	return buffer.getvalue()


CAPTURE_WAIT = 0.2  # s for the screen to redraw without the overlay before the picture


def grab_when_redrawn(rect, grab=grab_png, wait=lambda: time.sleep(CAPTURE_WAIT)):
	"""A picture once the screen is redrawn without the overlay, which was just hidden."""
	wait()
	return grab(rect)


FRONT_WAIT = 2.0  # s at most for the game to come to the front
REDRAW_WAIT = 0.6  # s for it to be drawn there


def picture_of_game(game, picture, windows=overlay_gate, sleep=time.sleep):
	"""picture(rect) with the whole game in view, or None. With one monitor Starboard itself lies over the game (user,
	2026-12-23): then the game comes to the front for the moment, and the window that was there comes back after it."""
	def rect():
		return None if windows.is_minimized(game) else windows.client_rect_on_screen(game)
	area = rect()
	if area and (windows.foreground_window() == game or windows.uncovered(game, area, windows.EVERYWHERE)):
		return picture(area)
	before = windows.foreground_window()
	try:
		if not area:
			windows.restore(game)
		windows.bring_to_front(game)
		for _ in range(round(FRONT_WAIT / 0.05)):
			if windows.foreground_window() == game:
				break
			sleep(0.05)
		sleep(REDRAW_WAIT)
		area = rect()
		if not area or windows.foreground_window() != game and not windows.uncovered(game, area):
			return None  # Windows didn't let it: no picture is better than one of another window
		return picture(area)
	finally:
		if before and before != game:
			windows.bring_to_front(before)


def take_screenshot(rect, server, page, grab=grab_png):
	"""The Overlay tab's Take picture: clear the request first (once), then, with a visible game window, upload a
	picture of its client area for the page the game shows (not the tab's: spec "Calls I made")."""
	server.post("/api/hud/control", {"screenshot": False})
	if not rect or rect[2] <= rect[0] or rect[3] <= rect[1] or not page:
		return
	server.post_bytes(f"/api/overlay/screenshot/{page}", grab(rect), "image/png")


def key_action(keys, vk, held, game_foreground, in_game, editing):
	"""What a global key press does (keybinds.py; the defaults in brackets): edit mode (F10; a function key anywhere,
	others in the game or while editing), the game's camera (F4: 1st/3rd person, in game, not while editing), the overlay
	off and on by hand while the game is in front (F9; user, 2026-12-21)."""
	action = keybinds.action_for(keys, vk, held)
	if action == "edit" and (game_foreground or editing or vk in keybinds.FUNCTION_KEYS):
		return "edit"
	if action == "camera" and game_foreground and in_game and not editing:
		return "camera"
	if action == "toggle" and game_foreground:
		return "toggle"
	return None


def focus_target(editing, foreground, game, overlay):
	"""Which window gets the keyboard focus when edit mode changes, or None. Entering edit mode from in game gives it to
	the overlay, so the game lets go of the mouse and panels can be dragged right away (user, 2026-12-21); leaving
	gives it back to the game. A window the user picked themself (a browser on another monitor) keeps it."""
	if editing:
		return overlay if game and foreground == game else None
	return game if game and foreground == overlay else None


def heartbeat_due(last, now, interval=HEARTBEAT_INTERVAL):
	"""The Overlay tab shows "running" while heartbeats arrive (the server counts 3 s)."""
	return now - last >= interval



# First person + the third-person views: one in seats with a station (pilot, turret, bridge), two on foot and in seats
# without one (bed, bar, drop seat; user and a friend's test, 2026-12-24).
DEFAULT_CAMERA_VIEWS = {"pilot": 2, "turret": 2, "crew": 2, "seated": 3, "on_foot": 3, "eva": 3}


def camera_situation(telemetry):
	locomotion = telemetry.get("locomotion") or ""
	if locomotion.endswith("SEATED"):
		role = telemetry.get("crew_role") or ""
		if role.endswith("PILOT"):
			return "pilot"
		if telemetry.get("turret") or role.endswith("GUNNER"):
			return "turret"
		return "crew" if role.endswith("ROLE_CREW") else "seated"
	if locomotion.endswith("EVA"):
		return "eva"
	return "on_foot"


MENU_STATES = ("GAME_STATE_FRONT_END", "GAME_STATE_LOADING")


def game_shows_overlay(telemetry):
	"""The overlay shows only in game with no menu open: not in the main menu, loading, a menu in game, or a
	telemetry dropout (user decision 2026-12-21). Edit mode (F10) still shows it."""
	return bool(telemetry) and telemetry.get("game") == "GAME_STATE_IN_GAME" and not telemetry.get("menu_open")


def in_menu(game_state):
	"""Main menu or loading into the universe. Anything else (in game, or the server's own
	"connecting"/"disconnected" during a telemetry dropout) counts as possibly in game."""
	return game_state in MENU_STATES


class CameraView:
	"""Tracks 1st/3rd person from F4 presses; telemetry has no camera field.

	Only F4 switches the camera, and the game keeps the view across seat
	changes (sitting down in third person stays third person). How many views
	F4 cycles depends on the situation (views: int for all, or dict like
	DEFAULT_CAMERA_VIEWS). On a situation change the position is kept and only
	clamped into the new cycle. Only the main menu (GAME_STATE_FRONT_END, or
	LOADING into the universe) resets to first person; a telemetry dropout
	does not.
	"""

	def __init__(self, views=None):
		self.views = DEFAULT_CAMERA_VIEWS if views is None else views
		self.index = 0  # 0 = first person
		self.situation = "on_foot"

	@property
	def third_person(self):
		return self.index != 0

	def view_count(self):
		if isinstance(self.views, dict):
			count = self.views.get(self.situation, DEFAULT_CAMERA_VIEWS.get(self.situation, 2))
		else:
			count = self.views
		try:
			return max(2, int(count))
		except (TypeError, ValueError):
			return 2

	def press(self):
		self.index = (self.index + 1) % self.view_count()

	def observe(self, telemetry):
		"""Update the situation. Return True when that changed first/third person."""
		before = self.third_person
		game = telemetry.get("game")
		if in_menu(game):
			self.index = 0
		elif game == "GAME_STATE_IN_GAME":
			# Only real in-game frames carry the seat; during a dropout keep the last one.
			self.situation = camera_situation(telemetry)
			# Keep third person when the new seat has fewer views: use its last view.
			self.index = min(self.index, self.view_count() - 1)
		return self.third_person != before




class MessageLoop:
	"""Timers on the main thread, with the thread's Windows messages pumped in between: the gate's window hooks
	call back through them. No window of its own, so nothing here can take the foreground from the game."""

	def __init__(self):
		self.timers = []
		self.order = itertools.count()
		self.running = False

	def after(self, ms, callback):
		heapq.heappush(self.timers, (time.monotonic() + ms / 1000, next(self.order), callback))

	def stop(self):
		self.running = False

	def pump(self):
		if os.name != "nt":
			return
		import ctypes
		from ctypes import wintypes
		user32 = ctypes.windll.user32
		msg = wintypes.MSG()
		while user32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 1):  # PM_REMOVE
			user32.TranslateMessage(ctypes.byref(msg))
			user32.DispatchMessageW(ctypes.byref(msg))

	def run(self):
		self.running = True
		while self.running:
			self.pump()
			now = time.monotonic()
			while self.running and self.timers and self.timers[0][0] <= now:
				heapq.heappop(self.timers)[2]()
			if self.running:
				wait = self.timers[0][0] - time.monotonic() if self.timers else 0.05
				time.sleep(min(0.01, max(0.0, wait)))


class MobiglasWatch:
	"""Looks for the mobiGlas a few times a second, off the main thread. `open` is what it saw last."""

	EVERY = 0.12  # s between two looks
	SETTING = "overlay_hide_mobiglas"

	def __init__(self, game_rect, look, wanted, clock=time.monotonic):
		"""game_rect: the game's picture on the screen, or None while it can't be seen. look(rect) -> True, False or None
		when it isn't clear. wanted: whether the setting is on."""
		self.game_rect, self.look, self.wanted, self.clock = game_rect, look, wanted, clock
		self.open, self.misses, self.on, self.asked = False, 0, False, None

	def step(self):
		if self.asked is None or self.clock() - self.asked > 2:
			self.asked, self.on = self.clock(), self.wanted()
		rect = self.game_rect() if self.on else None
		if not rect:
			self.open, self.misses = False, 0
			return
		seen = self.look(rect)
		if seen:
			self.open, self.misses = True, 0
		elif seen is False and self.open:
			self.misses += 1  # one missed look, as while a tab changes, doesn't make the overlay flicker
			self.open = self.misses < 2

	def run(self):
		while True:
			try:
				self.step()
			except OSError:
				pass  # no picture, as on the lock screen
			time.sleep(self.EVERY)

	def start(self):
		threading.Thread(target=self.run, daemon=True).start()


def look_for_mobiglas(rect):
	from src import mobiglas, screen_grab
	left, top, right, bottom = rect
	a, b, c, d = mobiglas.place(right - left, bottom - top)
	score = mobiglas.alike(screen_grab.grab((left + a, top + b, left + c, top + d)))
	return True if score >= mobiglas.OPEN else False if score <= mobiglas.CLOSED else None


def require_electron(log):
	"""True when the overlay's Electron is installed; else says how to get it and returns False."""
	try:
		app_paths.overlay_command("about:blank", os.getpid())
		return True
	except FileNotFoundError as error:
		log(f"Overlay can't start: {error}")
		return False


class HudOverlay:
	"""The in-game overlay's shell. The panels are a web page (src/web/overlay.html) in a see-through Electron
	window (src/overlay_window.py); this owns that window by its handle: the gate shows, hides, sizes and stacks it
	with the game, F10 turns click-through off for edit mode, F4 and the camera view hide it, and it reports in-game
	activity for the AFK timer. It has no window of its own: MessageLoop runs its timers."""

	mobiglas_hidden = False

	def __init__(self, target=overlay_gate.TARGET_DEFAULT, title=None, log_path=None):
		if os.name == "nt":
			overlay_gate.enable_dpi_awareness()
		self.loop = MessageLoop()
		self.editing = False
		self.camera_hidden = False
		self.manual_hidden = False  # F9 and the Overlay tab's Show/Hide; the server's control "visible"
		self.mobiglas = None  # MobiglasWatch
		self.game_in_game = False
		self.game_hidden = True  # until telemetry says in game with no menu open
		self.last_heartbeat = -1e9
		self.gate = None
		self.server = ServerLink()
		self.server.post("/api/hud/control", {"quit": False, "editing": False})  # clear a previous run's requests
		self.last_game_input = 0.0  # monotonic time of the last key press that reached the game
		self.last_activity_post = 0.0
		self.camera = CameraView(load_config().get("hud_camera_views"))
		self.snapshot_seen = None
		self.keys = None
		self.keybinds = keybinds.clean(load_config().get("overlay_keys"))
		self.choosing_key = False
		previous_foreground = self.foreground_window()
		self.window = overlay_window.launch(f"{SERVER}/overlay{token_query()}")
		self.hud_hwnd = overlay_window.find_window(self.window.pid)
		if not self.hud_hwnd:
			self.window.kill()
			raise RuntimeError("The overlay window didn't open (is Starboard running?)")
		if os.name == "nt":
			self.keys = hotkeys.RawKeyboard(keybinds.codes(self.keybinds), on_key_down=self.on_key_down, on_mouse=self.on_game_input, tap_keys=keybinds.tap_codes(self.keybinds))
			self.keys.start()
		self.set_click_through(True)
		if os.name == "nt":
			# The gate owns showing, hiding, size and Z-order of the window from here on.
			# Keyboard focus never reaches this window; the keys are read globally in poll_keys.
			self.gate = overlay_gate.GameWindowGate(
				self.hud_hwnd,
				target=target,
				title=title,
				show_when_tabbed_out=bool(load_config().get("hud_visible_when_tabbed_out", True)),
				log=self.make_logger(log_path),
			)
			self.gate.start()
			if previous_foreground:
				import ctypes
				ctypes.windll.user32.SetForegroundWindow(previous_foreground)
			self.mobiglas = MobiglasWatch(self.mobiglas_rect, look_for_mobiglas, lambda: load_config().get(MobiglasWatch.SETTING, True) is not False)
			self.mobiglas.start()
		self.poll()
		self.poll_keys()

	def mobiglas_rect(self):
		"""Where to look for the mobiGlas, or None while there is no reason to: the overlay is off anyway, or the game is covered."""
		game = self.gate.game_hwnd if self.gate else None
		if not game or self.game_hidden or self.manual_hidden or self.camera_hidden or self.editing or overlay_gate.is_minimized(game):
			return None
		rect = overlay_gate.client_rect_on_screen(game)
		if not rect or rect[3] - rect[1] < 600:
			return None
		return rect if overlay_gate.foreground_window() == game or overlay_gate.uncovered(game, rect) else None

	def follow_mobiglas(self):
		hidden = bool(self.mobiglas and self.mobiglas.open)
		if hidden != self.mobiglas_hidden:
			self.mobiglas_hidden = hidden
			print(time.strftime("%H:%M:%S"), "mobiGlas", "open: overlay hidden" if hidden else "closed")
			self.apply_hidden()

	def make_logger(self, log_path):
		if not log_path:
			return None
		log_file = open(log_path, "a", encoding="utf-8")

		def write(entry):
			log_file.write(json.dumps({"t": round(time.time(), 3), **entry}) + "\n")
			log_file.flush()

		return write

	def foreground_window(self):
		if os.name != "nt":
			return None
		import ctypes
		return ctypes.windll.user32.GetForegroundWindow()

	@property
	def game_in_foreground(self):
		return bool(self.gate and self.gate.game_foreground)

	def toggle_camera_overlay(self):
		self.camera.press()
		self.apply_camera_view()

	def apply_camera_view(self):
		# Third person hides the overlay on top of the manual switch; it stays out of the server's "visible", or the
		# next F4 would switch a manual off back on.
		self.camera_hidden = self.camera.third_person
		self.apply_hidden()

	def follow_keybinds(self, control):
		"""Keys changed in Settings work at once; while one is being chosen there, no key does anything here."""
		self.choosing_key = bool(control.get("choosing_key"))
		keys = keybinds.clean(control["keys"]) if control.get("keys") else self.keybinds
		if keys != self.keybinds:
			self.keybinds = keys
			if self.keys:
				self.keys.listen_for(keybinds.codes(keys), keybinds.tap_codes(keys))

	def reset_camera(self):
		"""The Overlay tab's "Reset to first person": F4 tracking can get out of step with the game (a missed press);
		this sets it back to first person and clears the request."""
		self.camera.index = 0
		self.apply_camera_view()
		self.server.post("/api/hud/control", {"camera_reset": False})

	def toggle_manual(self):
		"""F9: the overlay off or on by hand, the same switch as the Overlay tab's Show/Hide."""
		self.manual_hidden = not self.manual_hidden
		self.apply_hidden()
		self.server.post("/api/hud/control", {"visible": not self.manual_hidden})

	def on_key_down(self, vk):
		self.on_game_input()

	def on_game_input(self):
		# Input thread: only note the time. Keys and mouse count for AFK only if the game is in front;
		# tabbed-out input does not reach the game and must not stop its AFK timer.
		gate = self.gate
		if gate and gate.game_pid and overlay_gate.foreground_pid() == gate.game_pid:
			self.last_game_input = time.monotonic()

	def poll_mouse_buttons(self):
		"""Held mouse buttons and held keys (walking with W) send no new input events,
		so they are polled: anything held while the game is in front is activity."""
		if os.name != "nt" or not self.gate or not self.gate.game_pid:
			return
		import ctypes
		pressed = mouse_button_pressed(ctypes.windll.user32.GetAsyncKeyState)
		held = self.keys.any_held() if self.keys else False
		if (pressed or held) and overlay_gate.foreground_pid() == self.gate.game_pid:
			self.last_game_input = time.monotonic()

	def report_game_input(self):
		if self.last_game_input > self.last_activity_post and time.monotonic() - self.last_activity_post >= AFK_REPORT_INTERVAL:
			self.last_activity_post = time.monotonic()
			self.server.post("/api/afk/activity", {})

	def poll_keys(self):
		self.poll_mouse_buttons()
		self.report_game_input()
		self.follow_mobiglas()
		presses = self.keys.take() if self.keys else []
		if self.choosing_key:
			presses = []  # they are for the Settings page
		for vk, held in presses:
			action = key_action(self.keybinds, vk, held, self.game_in_foreground, self.game_in_game, self.editing)
			if action == "edit":
				self.toggle_edit()
			elif action == "camera":
				self.toggle_camera_overlay()
			elif action == "toggle":
				self.toggle_manual()
		self.loop.after(50, self.poll_keys)

	def set_edit(self, editing, tell_server=True):
		"""Edit mode: the window takes the mouse (the page shows its edit bar and lets panels be dragged)."""
		self.editing = editing
		self.set_click_through(not editing)
		self.move_focus(editing)
		if self.gate:
			self.gate.set_editing(editing)
		if tell_server:
			self.server.post("/api/hud/control", {"editing": editing, "visible": True})

	def move_focus(self, editing):
		if os.name != "nt" or not self.hud_hwnd or not self.gate:
			return
		# Electron opens the window unfocusable (WS_EX_NOACTIVATE); edit mode lifts that so it can take the focus.
		if editing:
			overlay_gate.set_ex_style(self.hud_hwnd, remove=overlay_gate.WS_EX_NOACTIVATE)
		target = focus_target(editing, overlay_gate.foreground_window(), self.gate.game_hwnd, self.hud_hwnd)
		if target:
			overlay_gate.bring_to_front(target)
		if not editing:
			overlay_gate.set_ex_style(self.hud_hwnd, add=overlay_gate.WS_EX_NOACTIVATE)

	def toggle_edit(self):
		self.set_edit(not self.editing)

	def sync_foreground_visibility(self, control):
		self.manual_hidden = not bool(control and control.get("visible", True))
		self.apply_hidden()

	def apply_hidden(self):
		if self.gate:
			self.gate.set_user_hidden(self.manual_hidden or self.camera_hidden or self.game_hidden or self.mobiglas_hidden)

	def set_click_through(self, enabled):
		if os.name != "nt" or not self.hud_hwnd:
			return
		if enabled:
			overlay_gate.set_ex_style(self.hud_hwnd, add=CLICK_THROUGH)
		else:
			overlay_gate.set_ex_style(self.hud_hwnd, remove=CLICK_THROUGH)

	def poll(self):
		if self.window.poll() is not None:
			print("The overlay window closed; stopping the HUD.")
			self.loop.stop()
			return
		if heartbeat_due(self.last_heartbeat, time.monotonic()):
			self.last_heartbeat = time.monotonic()
			self.server.post("/api/hud/heartbeat", {})
		snapshot = self.server.snapshot
		if snapshot is not None and snapshot is not self.snapshot_seen:
			self.snapshot_seen = snapshot
			if self.apply_snapshot(snapshot) == "quit":
				return
		self.loop.after(100, self.poll)

	def apply_snapshot(self, snapshot):
		# Control from before our own latest POST is stale: skip it.
		current = snapshot["posts_done"] >= self.server.posts_queued
		telemetry = snapshot["telemetry"]
		if telemetry:
			self.game_in_game = not in_menu(telemetry.get("game"))
			game_hidden = not game_shows_overlay(telemetry)
			if game_hidden != self.game_hidden:
				self.game_hidden = game_hidden
				print(time.strftime("%H:%M:%S"), "Overlay", "hidden" if game_hidden else "shown", "by game state:",
					telemetry.get("game"), "menu_open:", telemetry.get("menu_open"), "mode:", telemetry.get("game_mode"))
				self.apply_hidden()
			if self.camera.observe(telemetry):
				self.apply_camera_view()
		control = snapshot["control"] if current else None
		if control and control.get("quit"):
			self.loop.stop()  # stop request via the server; run() ends the window and unhooks on the way out
			return "quit"
		if control and control.get("camera_reset"):
			self.reset_camera()
		if control and control.get("screenshot"):
			self.take_game_screenshot(telemetry)
		if control:
			self.follow_keybinds(control)
			if control["editing"] != self.editing:
				self.set_edit(control["editing"], tell_server=False)
			self.sync_foreground_visibility(control)
		return None

	def take_game_screenshot(self, telemetry):
		game = self.gate.game_hwnd if self.gate else None
		page = (telemetry or {}).get("info_page")
		if not game or not page:
			take_screenshot(None, self.server, page)
			return
		self.gate.set_capturing(True)  # our own panels stay out of the picture (user, 2026-12-21)
		try:
			picture_of_game(game, lambda rect: take_screenshot(rect, self.server, page, grab=grab_when_redrawn))
		except OSError as error:
			print("No picture of the game:", error)
		finally:
			self.gate.set_capturing(False)
			self.server.post("/api/hud/control", {"screenshot": False})  # also when there was none

	def run(self):
		try:
			self.loop.run()
		finally:
			if self.keys:
				self.keys.stop()
			if self.gate:
				self.gate.stop()
			if self.window.poll() is None:
				self.window.terminate()
				try:
					self.window.wait(timeout=5)
				except subprocess.TimeoutExpired:
					self.window.kill()


def is_admin():
	if os.name != "nt":
		return True
	import ctypes
	try:
		return bool(ctypes.windll.shell32.IsUserAnAdmin())
	except Exception:
		return False


def elevation_command(argv):
	"""(program, parameters) to relaunch this script as administrator."""
	script = str(Path(__file__).resolve())
	parameters = " ".join(f'"{arg}"' for arg in [script, *argv, "--no-elevate"])
	# pythonw: no console window. Output goes to hud.log (see main).
	windowless = Path(sys.executable).with_name("pythonw.exe")
	program = str(windowless) if windowless.exists() else sys.executable
	return program, parameters


def relaunch_elevated(argv):
	"""Ask Windows (UAC) to start this HUD as administrator. True when started."""
	import ctypes
	program, parameters = elevation_command(argv)
	result = ctypes.windll.shell32.ShellExecuteW(None, "runas", program, parameters, str(ROOT), 7)  # 7: minimized, no focus steal
	return result > 32


def main(argv=None):
	parser = argparse.ArgumentParser(description="Starboard in-game overlay (HUD)")
	parser.add_argument("--target", default=overlay_gate.TARGET_DEFAULT, help="game process image name")
	parser.add_argument("--title", default=None, help="optional game window-title substring (testing)")
	parser.add_argument("--log", default=None, help="append window-placement diagnostics as JSON lines")
	parser.add_argument("--no-elevate", action="store_true",
		help="do not restart as administrator (F4/F10 then do not work while the game is active)")
	args = parser.parse_args(argv)
	if sys.stderr is None:
		# Started windowless (pythonw): keep errors and messages in a log file.
		log = open(app_paths.logs_dir() / "hud.log", "a", encoding="utf-8", buffering=1)
		sys.stdout = sys.stderr = log
		print(time.strftime("%Y-%m-%d %H:%M:%S"), "HUD started, admin:", is_admin())
	if not args.no_elevate and not is_admin():
		# Star Citizen runs above normal privilege; Windows hides its keyboard input from
		# normal programs. As administrator the HUD sees F4/F10 without taking them from the game.
		raw_args = sys.argv[1:] if argv is None else list(argv)
		if relaunch_elevated(raw_args):
			print("Restarted the HUD as administrator (needed to read F4/F10 in game).")
			return
		print("Not running as administrator: F4/F10 will not work while Star Citizen is active.")
	if not require_electron(print):
		sys.exit(2)
	HudOverlay(args.target, args.title, args.log).run()


if __name__ == "__main__":
	main()

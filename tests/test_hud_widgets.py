import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

import hud_overlay
import keybinds


def test_require_electron_logs_and_fails(tmp_path, monkeypatch):
	monkeypatch.delenv("STARBOARD_DATA_DIR", raising=False)
	monkeypatch.setattr(hud_overlay.app_paths, "REPO", tmp_path)
	lines = []
	assert hud_overlay.require_electron(lines.append) is False
	assert lines == ["Overlay can't start: Electron isn't installed: run npm install in the overlay folder"]


def test_require_electron_when_installed(tmp_path, monkeypatch):
	exe = tmp_path / "overlay" / "node_modules" / "electron" / "dist" / "electron.exe"
	exe.parent.mkdir(parents=True)
	exe.write_bytes(b"")
	monkeypatch.setattr(hud_overlay.app_paths, "REPO", tmp_path)
	lines = []
	assert hud_overlay.require_electron(lines.append) is True
	assert lines == []


SEATED = {"game": "GAME_STATE_IN_GAME", "locomotion": "ACTOR_LOCOMOTION_STATE_SEATED", "vehicle_name": "Cutlass"}
ON_FOOT = {"game": "GAME_STATE_IN_GAME", "locomotion": "ACTOR_LOCOMOTION_STATE_ON_FOOT", "vehicle_name": "", "crew_role": ""}
PILOT = dict(SEATED, crew_role="ACTOR_CREW_ROLE_PILOT")


def test_pilot_seat_has_two_views():
	camera = hud_overlay.CameraView()
	assert camera.observe(PILOT) is False
	camera.press()
	assert camera.third_person
	camera.press()
	assert not camera.third_person


def views_in(telemetry):
	camera = hud_overlay.CameraView()
	camera.observe(telemetry)
	camera.press()
	count = 1
	while camera.third_person:
		camera.press()
		count += 1
	return count


def test_seats_with_a_station_have_one_outside_view():
	# Turrets and bridge seats: one third-person view. Seats without a job (bed, bar, drop seat): two, like on foot
	# (user and a friend's test, 2026-12-24).
	assert views_in(PILOT) == 2
	assert views_in(dict(SEATED, crew_role="ACTOR_CREW_ROLE_GUNNER")) == 2
	assert views_in(dict(SEATED, crew_role="ACTOR_CREW_ROLE_CREW")) == 2
	assert views_in(dict(SEATED, crew_role="ACTOR_CREW_ROLE_UNSPECIFIED", turret=True)) == 2
	assert views_in(dict(SEATED, crew_role="ACTOR_CREW_ROLE_UNSPECIFIED")) == 3
	assert views_in(ON_FOOT) == 3


def test_third_person_survives_sitting_down():
	camera = hud_overlay.CameraView()
	camera.observe(ON_FOOT)
	camera.press()
	camera.press()  # second third-person view on foot
	assert camera.observe(PILOT) is False
	assert camera.third_person  # pilot seat: clamped to its only third-person view
	camera.press()
	assert not camera.third_person


def test_first_person_stays_first_on_seat_change():
	camera = hud_overlay.CameraView()
	camera.observe(ON_FOOT)
	assert camera.observe(PILOT) is False
	assert not camera.third_person


def test_main_menu_resets_to_first_person():
	camera = hud_overlay.CameraView()
	camera.observe(ON_FOOT)
	camera.press()
	assert camera.observe({"game": "GAME_STATE_FRONT_END"}) is True
	assert not camera.third_person


def test_telemetry_dropout_keeps_camera_view():
	camera = hud_overlay.CameraView()
	camera.observe(ON_FOOT)
	camera.press()
	for state in ("disconnected", "connecting", "GAME_STATE_UNSPECIFIED"):
		assert camera.observe({"game": state}) is False
		assert camera.third_person


def test_dropout_keeps_seat_view_count():
	camera = hud_overlay.CameraView()
	camera.observe(PILOT)
	camera.press()
	camera.observe({"game": "disconnected"})
	camera.press()  # pilot seat: 2 views, so this is first person again
	assert not camera.third_person


def test_camera_views_config_int_and_dict():
	camera = hud_overlay.CameraView(views=4)
	camera.observe(SEATED)
	for _ in range(3):
		camera.press()
	assert camera.third_person
	camera.press()
	assert not camera.third_person
	camera = hud_overlay.CameraView(views={"on_foot": 2})
	camera.observe({"game": "GAME_STATE_IN_GAME", "locomotion": "ACTOR_LOCOMOTION_STATE_ON_FOOT"})
	camera.press()
	camera.press()
	assert not camera.third_person


def test_edge_tracker_ignores_auto_repeat():
	import hotkeys
	tracker = hotkeys.EdgeTracker([0x79])
	tracker.key_down(0x79)
	tracker.key_down(0x79)
	tracker.key_down(0x41)
	tracker.key_up(0x79)
	tracker.key_down(0x79)
	assert [vk for vk, held in tracker.take()] == [0x79, 0x79]
	assert tracker.take() == []


def test_edge_tracker_remembers_every_held_key():
	import hotkeys
	tracker = hotkeys.EdgeTracker([0x79])
	tracker.key_down(0x57)  # W, not a hotkey: no press, but held
	tracker.key_down(0x10)
	tracker.key_up(0x10)
	assert tracker.take() == []
	assert tracker.held_keys() == {0x57}


def test_key_held_checks_live_state_and_drops_released_keys():
	import hotkeys
	tracker = hotkeys.EdgeTracker([])
	tracker.key_down(0x57)
	tracker.key_down(0x41)
	# W still down; A's key-up was missed but the live state says it is up.
	assert tracker.any_held(lambda vk: 0x8000 if vk == 0x57 else 0) is True
	assert tracker.held_keys() == {0x57}
	assert tracker.any_held(lambda vk: 0) is False
	assert tracker.held_keys() == set()


def test_elevation_command_quotes_args_and_prevents_loop():
	program, parameters = hud_overlay.elevation_command(["--log", "my log.jsonl"])
	assert program.lower().endswith(("pythonw.exe", "python.exe"))
	assert parameters.endswith('"--no-elevate"')
	assert '"my log.jsonl"' in parameters
	assert "hud_overlay.py" in parameters


def test_mouse_button_pressed():
	assert hud_overlay.mouse_button_pressed(lambda vk: 0) is False
	assert hud_overlay.mouse_button_pressed(lambda vk: 0x8000 if vk == 0x02 else 0) is True  # right held
	assert hud_overlay.mouse_button_pressed(lambda vk: 0x0001 if vk == 0x01 else 0) is True  # quick left click
	assert hud_overlay.mouse_button_pressed(lambda vk: 0x8000 if vk == 0x41 else 0) is False  # a key, not a button


def test_message_loop_runs_timers_in_order_until_stopped():
	loop = hud_overlay.MessageLoop()
	ran = []
	loop.after(30, lambda: ran.append("late"))
	loop.after(0, lambda: (ran.append("first"), loop.after(10, lambda: ran.append("again"))))
	loop.after(60, loop.stop)
	loop.run()
	assert ran == ["first", "again", "late"]


def test_click_through_toggles_transparent_and_layered(monkeypatch):
	# A layered window that covers a monitor still lets clicks through at its drawn parts (Chromium draws it without
	# a layered bitmap), so edit mode removes both flags; click-through needs both.
	calls = []
	monkeypatch.setattr(hud_overlay.os, "name", "nt")
	monkeypatch.setattr(hud_overlay.overlay_gate, "set_ex_style", lambda hwnd, add=0, remove=0: calls.append((hwnd, add, remove)), raising=False)
	hud = hud_overlay.HudOverlay.__new__(hud_overlay.HudOverlay)
	hud.hud_hwnd = 7
	hud.set_click_through(False)
	hud.set_click_through(True)
	assert calls == [(7, 0, 0x20 | 0x80000), (7, 0x20 | 0x80000, 0)]


def test_overlay_shows_only_in_game_without_a_menu():
	assert hud_overlay.game_shows_overlay({"game": "GAME_STATE_IN_GAME", "menu_open": False}) is True
	assert hud_overlay.game_shows_overlay({"game": "GAME_STATE_IN_GAME", "menu_open": True}) is False
	for state in ("GAME_STATE_FRONT_END", "GAME_STATE_LOADING", "GAME_STATE_UNSPECIFIED", "connecting", "disconnected"):
		assert hud_overlay.game_shows_overlay({"game": state, "menu_open": False}) is False
	assert hud_overlay.game_shows_overlay(None) is False  # no telemetry yet
	assert hud_overlay.game_shows_overlay({"game": "GAME_STATE_IN_GAME"}) is True  # older server: no menu flag


def test_heartbeat_due_once_a_second():
	assert hud_overlay.heartbeat_due(0.0, 1.0) is True
	assert hud_overlay.heartbeat_due(10.0, 10.5) is False
	assert hud_overlay.heartbeat_due(-1e9, 0.0) is True  # first one at start


class RecordingLink:
	def __init__(self):
		self.sent = []

	def post(self, path, body):
		self.sent.append((path, body))

	def post_bytes(self, path, data, content_type):
		self.sent.append((path, content_type, len(data)))


def test_take_screenshot_without_game_clears_request():
	link = RecordingLink()
	hud_overlay.take_screenshot(None, link, "on_foot", grab=lambda rect: b"png")
	assert link.sent == [("/api/hud/control", {"screenshot": False})]


def test_take_screenshot_uploads_for_the_games_page():
	link = RecordingLink()
	hud_overlay.take_screenshot((0, 0, 3440, 1440), link, "nav", grab=lambda rect: b"x" * 10)
	assert link.sent == [("/api/hud/control", {"screenshot": False}), ("/api/overlay/screenshot/nav", "image/png", 10)]


def test_take_screenshot_empty_rect_or_no_page_only_clears():
	for rect, page in (((0, 0, 0, 0), "nav"), ((0, 0, 3440, 1440), None)):
		link = RecordingLink()
		hud_overlay.take_screenshot(rect, link, page, grab=lambda rect: b"png")
		assert link.sent == [("/api/hud/control", {"screenshot": False})]


def test_edit_mode_moves_focus_between_game_and_overlay():
	# F10 in game: the overlay takes the focus, so the game lets the mouse go (user, 2026-12-21).
	focus_target = hud_overlay.focus_target
	assert focus_target(True, foreground=1, game=1, overlay=2) == 2
	# Turned on from a browser on another monitor: nothing is taken from it.
	assert focus_target(True, foreground=3, game=1, overlay=2) is None
	# Leaving edit mode hands the focus back to the game, unless the user went somewhere else.
	assert focus_target(False, foreground=2, game=1, overlay=2) == 1
	assert focus_target(False, foreground=3, game=1, overlay=2) is None
	assert focus_target(False, foreground=2, game=None, overlay=2) is None


class Windows:
	"""A desktop with the game (1) and Starboard (2)."""
	EVERYWHERE = "everywhere"

	def __init__(self, front, covered, minimized=False, allowed=True):
		self.front, self.covered, self.minimized, self.allowed, self.done = front, covered, minimized, allowed, []

	def is_minimized(self, game):
		return self.minimized

	def client_rect_on_screen(self, game):
		return (0, 0, 1920, 1080)

	def foreground_window(self):
		return self.front

	def uncovered(self, game, rect, spots=None):
		return not self.covered

	def restore(self, game):
		self.minimized = False
		self.done.append("restore")

	def bring_to_front(self, window):
		self.done.append(window)
		if self.allowed:
			self.front, self.covered = window, window != 1


def picture(windows):
	def grab(rect):
		windows.done.append("picture")
		assert windows.front == 1 or not windows.covered
		return rect
	return hud_overlay.picture_of_game(1, grab, windows, sleep=lambda s: None)


def test_with_one_monitor_the_game_comes_forward_for_its_picture():
	desk = Windows(front=2, covered=True)
	assert picture(desk) == (0, 0, 1920, 1080)
	assert desk.done == [1, "picture", 2]
	desk = Windows(front=2, covered=True, minimized=True)
	assert picture(desk) and desk.done == ["restore", 1, "picture", 2]


def test_a_game_in_plain_view_is_left_where_it_is():
	for desk in (Windows(front=2, covered=False), Windows(front=1, covered=False)):
		assert picture(desk) and desk.done == ["picture"]


def test_no_picture_when_the_game_does_not_come_forward():
	desk = Windows(front=2, covered=True, allowed=False)
	assert picture(desk) is None
	assert desk.done == [1, 2]


def test_starboard_comes_back_when_the_picture_fails():
	desk = Windows(front=2, covered=True)
	def broken(rect):
		raise OSError("no screen")
	try:
		hud_overlay.picture_of_game(1, broken, desk, sleep=lambda s: None)
	except OSError:
		pass
	assert desk.front == 2


class RecordingGate:
	def __init__(self):
		self.hidden = []

	def set_user_hidden(self, hidden):
		self.hidden.append(hidden)


def bare_overlay():
	"""A HudOverlay without its window, keys or threads: only the hiding state."""
	hud = object.__new__(hud_overlay.HudOverlay)
	hud.gate, hud.server = RecordingGate(), RecordingLink()
	hud.manual_hidden = hud.camera_hidden = hud.game_hidden = False
	hud.camera = hud_overlay.CameraView()
	hud.server.posts_queued, hud.editing = 0, False
	hud.keys, hud.keybinds = None, keybinds.clean(None)
	return hud


def test_keys_f9_toggles_by_hand_f4_is_the_camera_f10_edits():
	F4, F9, F10 = 0x73, 0x78, 0x79
	key = lambda vk, **state: hud_overlay.key_action(keybinds.DEFAULTS, vk, {vk}, **state)
	assert key(F9, game_foreground=True, in_game=True, editing=False) == "toggle"
	assert key(F9, game_foreground=False, in_game=True, editing=False) is None  # tabbed out: not ours
	assert key(F4, game_foreground=True, in_game=True, editing=False) == "camera"
	assert key(F4, game_foreground=True, in_game=True, editing=True) is None
	assert key(F10, game_foreground=False, in_game=False, editing=False) == "edit"


def test_manual_off_survives_the_camera_and_the_game_state():
	# F9 is a manual on/off of its own; F4 (third person) and the game state hide on top of it (user, 2026-12-21).
	hud = bare_overlay()
	hud.toggle_manual()
	assert hud.gate.hidden[-1] is True and hud.server.sent[-1] == ("/api/hud/control", {"visible": False})
	hud.toggle_camera_overlay()  # into third person and back (F4 cycles all views): still off by hand
	assert hud.camera.third_person
	for _ in range(10):
		if not hud.camera.third_person:
			break
		hud.toggle_camera_overlay()
	assert not hud.camera.third_person
	hud.game_hidden = False
	hud.apply_hidden()
	assert hud.gate.hidden[-1] is True
	assert all(body != {"visible": True} for _, body in hud.server.sent)  # the camera never switches it back on
	hud.toggle_manual()
	assert hud.gate.hidden[-1] is False and hud.server.sent[-1] == ("/api/hud/control", {"visible": True})


def test_tab_show_hide_is_the_manual_switch_and_keeps_the_camera():
	hud = bare_overlay()
	hud.camera_hidden = True  # third person
	hud.sync_foreground_visibility({"visible": True})
	assert hud.gate.hidden[-1] is True  # the tab's Show doesn't override third person
	hud.camera_hidden = False
	hud.sync_foreground_visibility({"visible": False})
	assert hud.manual_hidden is True and hud.gate.hidden[-1] is True


def test_camera_reset_back_to_first_person():
	# F4 tracking out of step (shown in third person, hidden in first): the reset sets it to first person (user, 2026-12-21).
	hud = bare_overlay()
	hud.toggle_camera_overlay()
	assert hud.camera.third_person and hud.gate.hidden[-1] is True
	hud.apply_snapshot({"posts_done": 0, "telemetry": None, "control": {"visible": True, "editing": False, "camera_reset": True}})
	assert not hud.camera.third_person and hud.gate.hidden[-1] is False
	assert ("/api/hud/control", {"camera_reset": False}) in hud.server.sent


def test_f4_counts_as_a_tap_only():
	# Holding F4 adjusts the camera without switching the view (user, 2026-12-21): a tap key counts on release, and only
	# when it was down shorter than the tap time.
	import hotkeys
	now = [0.0]
	tracker = hotkeys.EdgeTracker([0x73, 0x79], tap_keys=[0x73], tap_seconds=0.3, clock=lambda: now[0])
	tracker.key_down(0x73)
	assert tracker.take() == []  # not on the way down
	now[0] = 0.15
	tracker.key_up(0x73)
	assert tracker.take() == [(0x73, {0x73})]
	tracker.key_down(0x73)
	now[0] = 2.0
	tracker.key_down(0x73)  # auto-repeat while held
	tracker.key_up(0x73)
	assert tracker.take() == []  # held: camera adjust, no view change
	tracker.key_down(0x79)
	assert tracker.take() == [(0x79, {0x79})]  # other keys still count on the way down

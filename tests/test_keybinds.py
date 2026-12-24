import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for folder in (ROOT, ROOT / "gen", ROOT / "src"):
	sys.path.insert(0, str(folder))

import hotkeys
import hud_overlay
import src.keybinds as keybinds
import src.server as server
from tests.test_hud_widgets import bare_overlay
from tests.test_settings import client

key = keybinds.key
CTRL, SHIFT = 0x11, 0x10


def test_missing_or_broken_keys_are_the_defaults_and_none_stays_none():
	assert keybinds.clean(None) == keybinds.DEFAULTS
	assert keybinds.clean({"toggle": {"vk": "x"}, "edit": None}) == {**keybinds.DEFAULTS, "edit": None}
	assert keybinds.problem(keybinds.DEFAULTS) is None


def test_which_keys_are_refused():
	keys = keybinds.DEFAULTS
	assert "already used for: Edit the overlay" in keybinds.problem({**keys, "toggle": key(0x79, "F10")}, ["toggle"])
	assert "typing" in keybinds.problem({**keys, "toggle": key(0x48, "H")})
	assert "typing" in keybinds.problem({**keys, "toggle": key(0x48, "H", shift=True)})
	assert "Alt + F4" in keybinds.problem({**keys, "toggle": key(0x73, "F4", alt=True)})
	assert keybinds.problem({**keys, "toggle": key(CTRL, "Ctrl")})
	assert keybinds.problem({**keys, "toggle": key(0x48, "H", ctrl=True), "camera": key(0x56, "V")}) is None  # the game's own key
	assert keybinds.problem({**keys, "toggle": key(0x79, "F10", ctrl=True)}) is None  # not the same as F10


def test_the_combination_that_fits_best_wins():
	keys = {**keybinds.DEFAULTS, "toggle": key(0x79, "F10", ctrl=True)}
	assert keybinds.action_for(keys, 0x79, {0x79}) == "edit"
	assert keybinds.action_for(keys, 0x79, {0x79, CTRL}) == "toggle"
	assert keybinds.action_for(keys, 0x79, {0x79, SHIFT}) == "edit"  # sprinting
	assert keybinds.action_for(keys, 0x78, {0x78}) is None


def test_edit_works_anywhere_only_with_a_function_key():
	tabbed_out = {"game_foreground": False, "in_game": True, "editing": False}
	assert hud_overlay.key_action(keybinds.DEFAULTS, 0x79, {0x79}, **tabbed_out) == "edit"
	keys = {**keybinds.DEFAULTS, "edit": key(0x45, "E", ctrl=True)}
	assert hud_overlay.key_action(keys, 0x45, {0x45, CTRL}, **tabbed_out) is None
	assert hud_overlay.key_action(keys, 0x45, {0x45, CTRL}, **{**tabbed_out, "editing": True}) == "edit"


def test_a_new_key_counts_from_its_next_press():
	tracker = hotkeys.EdgeTracker([0x78])
	tracker.key_down(0x77)  # pressed in Settings
	tracker.listen_for([0x77])
	tracker.key_down(0x77)  # still held: repeats
	assert tracker.take() == []
	tracker.key_up(0x77)
	tracker.key_down(0x77)
	assert tracker.take() == [(0x77, {0x77})]
	tracker.key_up(0x77)
	tracker.key_down(0x78)
	assert tracker.take() == []  # the old key is free


def test_the_running_overlay_takes_new_keys_over():
	hud = bare_overlay()
	hud.keys, hud.keybinds = hotkeys.EdgeTracker(keybinds.codes(keybinds.DEFAULTS)), keybinds.clean(None)
	hud.follow_keybinds({"keys": {**keybinds.DEFAULTS, "toggle": key(0x77, "F8")}, "choosing_key": True})
	assert hud.choosing_key and hud.keys.keys == {0x77, 0x79, 0x73} and hud.keys.tap_keys == {0x73}
	hud.follow_keybinds({"visible": True})  # an older server
	assert not hud.choosing_key and hud.keybinds["toggle"]["name"] == "F8"


def test_settings_save_keys_and_the_overlay_hears_of_it(monkeypatch, tmp_path):
	c, path = client(monkeypatch, tmp_path, {"other": 1})
	assert c.get("/api/settings").json()["keys"] == keybinds.DEFAULTS
	saved = c.post("/api/settings", json={"keys": {"toggle": {"vk": 0x77, "name": "F8"}}}).json()["keys"]
	assert saved == {**keybinds.DEFAULTS, "toggle": key(0x77, "F8")}
	assert c.get("/api/hud/control").json()["keys"] == saved
	assert c.post("/api/settings", json={"keys": {"camera": None}}).json()["keys"]["camera"] is None
	refused = c.post("/api/settings", json={"keys": {"edit": {"vk": 0x77, "name": "F8"}}})
	assert refused.status_code == 400 and "already used for: Hide or show" in refused.json()["detail"]
	assert c.post("/api/settings", json={"keys": {"jump": None}}).status_code == 422
	stored = json.loads(path.read_text(encoding="utf-8"))
	assert stored["other"] == 1 and stored["overlay_keys"]["edit"]["name"] == "F10" and stored["overlay_keys"]["camera"] is None
	c.post("/api/settings", json={"keys": keybinds.DEFAULTS})


def test_choosing_a_key_runs_out_by_itself(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	assert c.post("/api/hud/control", json={"choosing_key": True}).json()["choosing_key"] is True
	monkeypatch.setattr(server, "CHOOSING_KEY_SECONDS", -1)
	assert c.post("/api/hud/control", json={"choosing_key": True}).json()["choosing_key"] is False
	assert c.post("/api/hud/control", json={"choosing_key": False}).json()["choosing_key"] is False

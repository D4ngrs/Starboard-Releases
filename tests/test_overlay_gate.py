import importlib.util
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("overlay_gate", ROOT / "src" / "overlay_gate.py")
gate = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(gate)


def place(**kwargs):
	base = {"has_game": True, "game_foreground": False}
	base.update(kwargs)
	return gate.decide_placement(**base)


def test_exact_process_match_excludes_launcher():
	assert gate.is_game_process("StarCitizen.exe")
	assert not gate.is_game_process("starcitizen_launcher.exe")


def test_foreground_game_is_topmost():
	assert place(game_foreground=True) == (gate.TOPMOST, None)


def test_tabbed_out_sits_directly_above_game():
	assert place(window_above_game=42) == (gate.AFTER, 42)


def test_tabbed_out_with_only_topmost_windows_above():
	assert place(window_above_game=42, window_above_is_topmost=True) == (gate.TOP_OF_NORMAL, None)
	assert place(window_above_game=None) == (gate.TOP_OF_NORMAL, None)


def test_tabbed_out_hidden_when_disabled():
	assert place(show_when_tabbed_out=False, window_above_game=42) == (gate.HIDE, None)


def test_hidden_cases():
	assert place(has_game=False, game_foreground=True) == (gate.HIDE, None)
	assert place(game_foreground=True, game_minimized=True) == (gate.HIDE, None)
	assert place(game_foreground=True, user_hidden=True) == (gate.HIDE, None)


def test_editing_shows_even_when_hidden_by_user():
	assert place(editing=True, user_hidden=True, game_foreground=True) == (gate.TOPMOST, None)
	assert place(editing=True, game_minimized=True) == (gate.HIDE, None)


def test_editing_tabbed_out_stays_below_other_windows():
	# Edit mode takes the mouse over the whole game: on top of everything it blocked every window over the game
	# (user, 2026-12-20). Tabbed out it stacks like normal, directly above the game.
	assert place(editing=True, game_foreground=False, window_above_game=42) == (gate.AFTER, 42)
	assert place(editing=True, game_foreground=False) == (gate.TOP_OF_NORMAL, None)
	assert place(editing=True, game_foreground=False, user_hidden=True, window_above_game=42) == (gate.AFTER, 42)
	assert place(editing=True, game_foreground=False, show_when_tabbed_out=False, window_above_game=42) == (gate.AFTER, 42)


def test_capture_hides_even_in_edit_mode():
	# The Overlay tab's picture of the game must not show our own panels (user, 2026-12-21).
	assert place(capturing=True)[0] == gate.HIDE
	assert place(capturing=True, editing=True)[0] == gate.HIDE
	assert place(capturing=False, editing=True)[0] != gate.HIDE

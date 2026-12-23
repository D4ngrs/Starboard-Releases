import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from afk import AfkTimer


def in_game_timer(now=0.0):
	timer = AfkTimer(now)
	timer.set_game_state("GAME_STATE_IN_GAME", now)
	return timer


def test_warning_starts_at_kick_minus_threshold():
	timer = in_game_timer()
	assert timer.status(14.0, 15)["warning_active"] is False
	status = timer.status(15.0, 15)
	assert status["warning_active"] is True
	assert status["kicking_seconds_remaining"] == 14 * 60 + 45


def test_in_game_activity_resets():
	timer = in_game_timer()
	timer.activity(100.0)
	assert timer.idle_seconds(110.0) == 10.0
	assert timer.status(110.0, 15)["warning_active"] is False


def test_keeps_running_without_activity_and_caps_at_kick():
	timer = in_game_timer()
	assert timer.status(600.0, 15)["kicking_seconds_remaining"] == 300.0
	assert timer.status(2000.0, 15)["kicking_seconds_remaining"] == 0.0


def test_menu_holds_at_zero_and_dropout_keeps_running():
	timer = in_game_timer()
	timer.set_game_state("GAME_STATE_FRONT_END", 50.0)
	assert timer.status(500.0, 15)["warning_active"] is False
	assert timer.idle_seconds(500.0) == 0.0
	timer.set_game_state("GAME_STATE_IN_GAME", 500.0)
	timer.set_game_state("disconnected", 510.0)
	assert timer.idle_seconds(530.0) == 30.0


def test_default_state_does_not_start_the_timer():
	timer = AfkTimer(0.0)
	timer.set_game_state("GAME_STATE_UNSPECIFIED", 0.0)
	timer.set_game_state("GAME_STATE_UNSPECIFIED", 500.0)
	assert timer.idle_seconds(500.0) == 0.0
	assert timer.status(500.0, 15)["in_menu"] is True
	timer.set_game_state("GAME_STATE_IN_GAME", 600.0)  # starts fresh here
	assert timer.idle_seconds(620.0) == 20.0


def test_default_state_after_menu_does_not_restart_the_timer():
	timer = in_game_timer()
	timer.set_game_state("GAME_STATE_FRONT_END", 50.0)
	timer.set_game_state("GAME_STATE_UNSPECIFIED", 60.0)
	assert timer.idle_seconds(500.0) == 0.0


def test_activity_never_moves_backwards():
	timer = in_game_timer()
	timer.activity(100.0)
	timer.activity(90.0)
	assert timer.idle_seconds(110.0) == 10.0

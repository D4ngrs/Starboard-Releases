import asyncio

from src import seat_modes
from src.seat_modes import SeatMode

OK = "TRIGGER_GAME_ACTION_STATUS_OK"


def leave(modes, works, monkeypatch, status=OK):
	"""Go through `modes`, then leave the last one in a game where only the actions in `works` ({action: mode}) do something."""
	monkeypatch.setattr(seat_modes, "WAIT_S", 0.1)
	seat, sent = SeatMode(), []
	for mode in modes:
		seat.saw("ACTOR_OPERATOR_MODE_" + mode)

	async def send(action):
		sent.append(action)
		if action in works:
			seat.saw("ACTOR_OPERATOR_MODE_" + works[action])
		return status

	return asyncio.run(seat.leave(send)), sent


def test_back_to_the_mode_from_before(monkeypatch):
	assert leave(["FLIGHT", "COMBAT", "SCANNING"], {"v_set_guns_mode": "COMBAT"}, monkeypatch) == (True, ["v_set_guns_mode"])
	assert leave(["QUANTUM_NAVIGATION", "SCANNING"], {"v_set_quantum_mode": "QUANTUM_NAVIGATION"}, monkeypatch) == (True, ["v_set_quantum_mode"])


def test_the_next_way_when_the_game_ignores_one(monkeypatch):
	assert leave(["SCANNING"], {"v_set_guns_mode": "COMBAT"}, monkeypatch) == (True, ["v_set_flight_mode", "v_set_guns_mode"])
	assert leave(["SCANNING"], {seat_modes.LAST: "FLIGHT"}, monkeypatch) == (True, ["v_set_flight_mode", "v_set_guns_mode", seat_modes.LAST])


def test_leaving_mining_never_ends_in_scanning(monkeypatch):
	assert leave(["COMBAT", "SCANNING", "MINING"], {"v_set_guns_mode": "COMBAT"}, monkeypatch) == (True, ["v_set_guns_mode"])


def test_says_so_when_nothing_works(monkeypatch):
	assert leave(["SCANNING"], {}, monkeypatch) == (False, ["v_set_flight_mode", "v_set_guns_mode", seat_modes.LAST])
	assert leave(["SCANNING"], {}, monkeypatch, status="TRIGGER_GAME_ACTION_STATUS_FILTERED")[0] is False

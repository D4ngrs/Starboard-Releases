"""The demo: a made-up trip through the normal payload, with its own trackers, never over the real game."""
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

import pytest
from fastapi.testclient import TestClient

import src.server as server
from src.demo import FUEL_COST, LOG, PAY, ROUND_S, Trackers, demo_afk, demo_balance, demo_frame, demo_log
from src.history import Recorder
from src.star_map import Whereabouts


@pytest.fixture
def client(monkeypatch):
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "frames", ())
	monkeypatch.setattr(server, "mock_mode", False)
	monkeypatch.setattr(server, "last_frame_at", None)
	before = dict(server.latest)
	with TestClient(server.app) as c:
		yield c
	server.latest.clear()
	server.latest.update(before)


def test_a_round_visits_every_part():
	trackers = Trackers()
	trackers.prime(time.monotonic())
	seen = [server.frame_payload(demo_frame(s / 2, s + 1), trackers) for s in range(ROUND_S * 2)]
	json.dumps(seen)
	assert [p for i, p in enumerate(x["info_page"] for x in seen) if i == 0 or p != seen[i - 1]["info_page"]] == ["on_foot", "scm", "nav", "scm"]
	flights = [x["info"]["flight"] for x in seen if x["info"]["flight"]]
	assert any(f["gear"] == "retracted" and 0 < (f["radar_altitude"] or 0) < 80 and f["climb"] < 0 for f in flights)  # the gear warning
	assert flights[-1]["landed"] and flights[-1]["gear"] == "deployed"
	assert {x["info"]["quantum"]["state"] for x in seen if x["info"]["quantum"]} == {"idle", "aligning", "traveling", "cooldown"}
	assert {x["info"]["you"]["armistice"] for x in seen} == {True, False}
	assert len({x["info"]["you"]["jurisdiction"] for x in seen}) == 2
	assert any(x["info"]["ship"]["damage"] for x in seen)
	assert seen[-1]["info"]["you"]["uec_session"] == PAY - FUEL_COST
	assert seen[0]["info"]["you"]["food_minutes"]


def test_every_tile_has_something_to_show(tmp_path, monkeypatch):
	"""A new overlay tile needs values in the demo; so do the info tiles' assists, power and weapons."""
	trackers, recorder, began, before, rounds = Trackers(), Recorder(), time.time(), 0, []
	trackers.prime(time.monotonic())
	for step in range(ROUND_S * 2):
		at = step / 2
		monkeypatch.setattr(server, "demo_started", time.monotonic() - at)  # the scans go by it
		payload = server.frame_payload(demo_frame(at, step + 1), trackers)
		recorder.happened([(began + at, kind, text) for kind, text in demo_log(before, at)])
		recorder.frame(payload, began + at, "Demo")
		before = at
		rounds.append({"info": payload["info"], "afk": demo_afk(at), "graph": recorder.recent.news(), "now": (began + at) * 1000})
	path = tmp_path / "demo.json"
	path.write_text(json.dumps(rounds), encoding="utf-8")
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "demo.test.mjs"), str(path)], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr
	infos = [one["info"] for one in rounds]
	flown = [info for info in infos if info["flight"]]
	for assist in ("coupled", "cruise", "esp", "g_safe", "speed_limiter", "proximity_assist"):
		assert {info["flight"]["assists"][assist] for info in flown} == {True, False}, assist
	assert all(all(info["ship"]["power"].values()) for info in flown)
	assert len({info["weapons"]["countermeasures"]["decoy"] for info in flown}) > 1
	assert {info["contract"]["done"] for info in infos} == {0, 1, 2, 3}
	assert {info["you"]["breathable"] for info in infos} == {True, False}


def test_the_balance_goes_on_over_the_rounds():
	assert demo_balance(0) == demo_balance(6.9) > demo_balance(7)
	assert demo_balance(ROUND_S) - demo_balance(0) == demo_balance(2 * ROUND_S) - demo_balance(ROUND_S) == PAY - FUEL_COST
	assert [text for _, kind, text in LOG if kind == "contract_done"] == [demo_frame(1).actor.state.tracked_contract.details.title]


def test_the_performance_tiles_have_numbers():
	from src.info_payload import performance_info
	shown = performance_info(demo_frame(20))
	assert 50 < shown["fps"] < 90 and abs(shown["frame_ms"] * shown["fps"] - 1000) < 1
	assert shown["gpu_ms"] and shown["vram_used_mb"] < shown["vram_budget_mb"] and shown["in_bps"] and shown["server_fps"]


def test_demo_leaves_the_players_trackers_alone(client):
	session, before = server.balance_tracker.session, dict(server.latest)
	assert client.post("/api/demo", json={"on": True}).json() == {"demo": True}
	time.sleep(0.2)
	shown = client.get("/api/telemetry").json()
	assert shown["demo"] and shown["info"]["you"]["seat"] == "On foot"
	assert client.get("/api/afk").json()["warning_active"]
	assert client.post("/api/actions/trigger", json={"action_name": "v_eject", "hold_ms": 0}).status_code == 200  # goes nowhere
	assert server.balance_tracker.session is session
	assert client.post("/api/demo", json={"on": False}).json() == {"demo": False}
	assert client.get("/api/telemetry").json() == json.loads(json.dumps(before))


def test_the_real_game_wins(client, monkeypatch):
	client.post("/api/demo", json={"on": True})
	frame = demo_frame(1)
	frame.game.game_mode = "real"
	server.set_frames([frame])
	for _ in range(40):
		time.sleep(0.05)
		if not server.latest["demo"] and server.latest["game_mode"] == "real":  # the frame comes a moment after the demo ends
			break
	assert server.latest["game_mode"] == "real" and not server.latest["demo"]
	assert client.post("/api/demo", json={"on": True}).status_code == 409


def test_the_map_follows_the_trip():
	trackers, where, seen = Trackers(), Whereabouts(), []
	trackers.prime(time.monotonic())
	for step in range(ROUND_S * 2):
		info = server.frame_payload(demo_frame(step / 2, step + 1), trackers)["info"]
		where.update(info["you"]["places"], info["quantum"], 1000 + step / 2, True)
		seen.append(where.news())
	assert seen[0]["place"] == "lorville" and seen[-1]["place"] == "orison" and seen[-1]["here"]
	done = [one["jump"]["done"] for one in seen if one["jump"]]
	assert len(done) > 5 and done == sorted(done) and done[0] < 0.2 and done[-1] > 0.8
	assert all(one["jump"]["to"] and one["jump"]["on"] for one in seen if one["jump"])
	assert [key for _, key in where.stops] == ["hurston", "crusader"]

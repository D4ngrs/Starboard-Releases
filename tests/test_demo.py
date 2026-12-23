"""The demo: a made-up trip through the normal payload, with its own trackers, never over the real game."""
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

import pytest
from fastapi.testclient import TestClient

import src.server as server
from src.demo import ROUND_S, Trackers, demo_frame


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
	assert seen[-1]["info"]["you"]["uec_session"] == 12_400
	assert seen[0]["info"]["you"]["food_minutes"]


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

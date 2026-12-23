import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from fastapi.testclient import TestClient
from sc.game.telemetry.v1 import types_pb2

import src.server as server
from src.client import mock_frames


def client(monkeypatch, tmp_path):
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "frames", ())
	monkeypatch.setattr(server, "LAYOUT_PATH", tmp_path / "layouts.json")
	(tmp_path / "layouts.json").write_text(json.dumps({}), encoding="utf-8")
	return TestClient(server.app)


def stored(tmp_path):
	return json.loads((tmp_path / "layouts.json").read_text(encoding="utf-8"))


def test_info_pages_listed(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	assert [p["id"] for p in c.get("/api/info-pages").json()["pages"]] == ["on_foot", "scm", "nav", "mining", "salvage", "scanning", "ground"]


def test_unsaved_info_page_returns_default_for_both_devices(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	tablet = c.get("/api/layouts/info:scm").json()
	assert {w["tile"] for w in tablet["widgets"]} == {"shields", "flight", "fuel", "health", "location", "heart"}
	phone = c.get("/api/layouts/info:scm?device=phone").json()
	assert phone["cols"] == 19  # three units
	assert {w["id"] for w in phone["widgets"]} == {w["id"] for w in tablet["widgets"]}


def test_info_phone_post_writes_phone_key(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	phone = c.get("/api/layouts/info:scm?device=phone").json()
	phone["widgets"][0]["row"] = 40
	assert c.post("/api/layouts/info:scm?device=phone", json=phone).status_code == 200
	keys = set(stored(tmp_path))
	assert keys == {"info:scm:phone-pages"}  # the tablet page stays as it was
	assert not any(key.startswith("page:") for key in keys)


def test_info_reset(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	reset = c.post("/api/layouts/info:nav/reset")
	assert reset.status_code == 200
	assert {w["tile"] for w in reset.json()["widgets"]} == {"fuel", "flight", "contract", "health", "location", "heart"}
	assert c.post("/api/layouts/info:bogus/reset").status_code == 404


def test_frame_payload_has_info_page():
	frame = next(mock_frames())
	frame.actor.state.locomotion = types_pb2.ACTOR_LOCOMOTION_STATE_SEATED
	frame.vehicle.state.master_mode.mode = types_pb2.VEHICLE_MASTER_MODE_NAVIGATION
	assert server.frame_payload(frame)["info_page"] == "nav"
	frame.vehicle.state.master_mode.mode = types_pb2.VEHICLE_MASTER_MODE_SCM
	assert server.frame_payload(frame)["info_page"] == "scm"
	frame.actor.state.locomotion = types_pb2.ACTOR_LOCOMOTION_STATE_EVA
	assert server.frame_payload(frame)["info_page"] == "on_foot"


def test_frame_payload_food_and_water_minutes_and_seat_page():
	import src.server as server
	from sc.game.telemetry.v1 import api_pb2, types_pb2
	server.drain_trackers.clear()
	def frame(seconds, hunger):
		return api_pb2.TelemetryStreamResponse(
			header=types_pb2.FrameHeader(game_time_unix_ms=int(seconds * 1000)),
			actor=types_pb2.ActorFrame(vitals=types_pb2.ActorVitals(hunger=types_pb2.Gauge(current=hunger, max=100),
				thirst=types_pb2.Gauge(current=50, max=100)),
				state=types_pb2.ActorState(locomotion=types_pb2.ACTOR_LOCOMOTION_STATE_SEATED,
					operator_mode=types_pb2.ACTOR_OPERATOR_MODE_MINING)))
	first = server.frame_payload(frame(1000, 70.0))
	assert first["info"]["you"]["food_minutes"] is None and first["info_page"] == "mining"
	later = server.frame_payload(frame(1180, 68.65))  # 0.45 %/min over three minutes
	assert abs(later["info"]["you"]["food_minutes"] - 68.65 / 0.45) < 2
	assert later["info"]["you"]["water_minutes"] is None  # not dropping


def test_copy_layout_to_other_info_pages(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	tablet = c.get("/api/layouts/info:scm").json()
	tablet["widgets"] = tablet["widgets"][:2]
	c.post("/api/layouts/info:scm", json=tablet)
	phone = c.get("/api/layouts/info:scm?device=phone").json()
	phone["widgets"][0]["row"] = 40
	c.post("/api/layouts/info:scm?device=phone", json=phone)
	c.post("/api/layouts/info:scm/copy?device=phone", json={"to": ["info:salvage"]})
	assert "info:salvage" not in stored(tmp_path)
	result = c.post("/api/layouts/info:scm/copy", json={"to": ["info:nav", "info:mining", "info:scm", "page:pilot"]}).json()
	assert result["copied"] == ["info:nav", "info:mining"]  # never itself, never a button page
	layouts = stored(tmp_path)
	assert "page:pilot" not in layouts
	for view in ("info:nav", "info:mining"):
		assert layouts[view]["view"] == view
		assert [w["tile"] for w in layouts[view]["widgets"]] == [w["tile"] for w in tablet["widgets"]]
		assert view + ":phone-pages" not in layouts  # phones have a set of their own
	assert c.get("/api/layouts/info:salvage?device=phone").json()["widgets"][0]["row"] == 40


def test_copy_layout_only_from_info_pages(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	assert c.post("/api/layouts/page:pilot/copy", json={"to": ["page:crew"]}).status_code == 404


def test_frame_payload_has_menu_open():
	frame = next(mock_frames())
	assert server.frame_payload(frame)["menu_open"] is False
	frame.game.menu_open = True
	assert server.frame_payload(frame)["menu_open"] is True
	assert server.latest["menu_open"] is False  # before the first frame

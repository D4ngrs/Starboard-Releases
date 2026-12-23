"""Overlay status for the Overlay tab: running (heartbeat), viewport, overlay_version (spec 2026-12-21 part 1-2)."""
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from fastapi.testclient import TestClient

import src.config_store as config_store
import src.server as server


@pytest.fixture
def c(monkeypatch, tmp_path):
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "frames", ())
	monkeypatch.setattr(server, "LAYOUT_PATH", tmp_path / "layouts.json")
	monkeypatch.setattr(config_store, "CONFIG_PATH", tmp_path / "config.json")
	monkeypatch.setattr(server, "hud_control", {"visible": True, "editing": False, "quit": False, "screenshot": False})
	monkeypatch.setattr(server, "hud_last_seen", None)
	monkeypatch.setattr(server, "overlay_viewport", None)
	(tmp_path / "layouts.json").write_text(json.dumps({}), encoding="utf-8")
	return TestClient(server.app)


def test_control_not_running_without_heartbeat(c):
	control = c.get("/api/hud/control").json()
	assert control["running"] is False and control["viewport"] is None
	assert control["screenshot"] is False


def test_heartbeat_marks_running_for_three_seconds(c, monkeypatch):
	now = [100.0]
	monkeypatch.setattr(server.time, "monotonic", lambda: now[0])
	c.post("/api/hud/heartbeat", json={})
	assert c.get("/api/hud/control").json()["running"] is True
	now[0] += 3.5
	assert c.get("/api/hud/control").json()["running"] is False


def test_viewport_kept(c):
	c.post("/api/overlay/viewport", json={"width": 3440, "height": 1440})
	assert c.get("/api/hud/control").json()["viewport"] == [3440, 1440]
	assert c.post("/api/overlay/viewport", json={"width": 5, "height": 1440}).status_code == 422


def test_an_arrived_picture_is_counted(c, monkeypatch):
	monkeypatch.setattr(server.screenshots, "save", lambda page, data: None)
	before = c.get("/api/hud/control").json().get("pictures", 0)
	c.post("/api/overlay/screenshot/nav", content=b"png")
	assert c.get("/api/hud/control").json()["pictures"] == before + 1


def test_screenshot_request_flag(c):
	assert c.post("/api/hud/control", json={"screenshot": True}).json()["screenshot"] is True
	assert c.post("/api/hud/control", json={"screenshot": False}).json()["screenshot"] is False


def test_overlay_layout_writes_bump_version(c):
	v = c.get("/api/hud/control").json()["overlay_version"]
	layout = c.get("/api/layouts/overlay:on_foot").json()
	c.post("/api/layouts/overlay:on_foot", json=layout)
	c.post("/api/layouts/overlay:on_foot/copy", json={"to": ["overlay:nav"]})
	c.post("/api/layouts/overlay:nav/reset")
	assert c.get("/api/hud/control").json()["overlay_version"] == v + 3


def test_other_writes_keep_version(c):
	v = c.get("/api/hud/control").json()["overlay_version"]
	c.post("/api/layouts/info:scm", json=c.get("/api/layouts/info:scm").json())
	c.post("/api/settings", json={"phone_max_width": 700})
	assert c.get("/api/hud/control").json()["overlay_version"] == v


def test_overlay_settings_bump_version(c):
	v = c.get("/api/hud/control").json()["overlay_version"]
	c.post("/api/settings", json={"overlay_tint": 0.2})
	c.post("/api/settings", json={"afk_show_in_hud": False})
	assert c.get("/api/hud/control").json()["overlay_version"] == v + 2


def test_camera_reset_request(c):
	# The Overlay tab's "Reset to first person": the HUD sets its F4 tracking back and clears the flag (user, 2026-12-21).
	assert c.post("/api/hud/control", json={"camera_reset": True}).json()["camera_reset"] is True
	assert c.post("/api/hud/control", json={"camera_reset": False}).json()["camera_reset"] is False

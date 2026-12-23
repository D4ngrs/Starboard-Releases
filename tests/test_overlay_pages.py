"""Overlay pages: the info pages' pages with their own tiles and positions, and the overlay settings."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from fastapi.testclient import TestClient

import src.config_store as config_store
import src.server as server
from src.info_pages import INFO_PAGES


def client(monkeypatch, tmp_path, layouts=None):
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "frames", ())
	monkeypatch.setattr(server, "mock_mode", False)
	monkeypatch.setattr(server, "LAYOUT_PATH", tmp_path / "layouts.json")
	(tmp_path / "layouts.json").write_text(json.dumps(layouts or {}), encoding="utf-8")
	monkeypatch.setattr(config_store, "CONFIG_PATH", tmp_path / "config.json")
	(tmp_path / "config.json").write_text("{}", encoding="utf-8")
	return TestClient(server.app)


def stored(tmp_path):
	return json.loads((tmp_path / "layouts.json").read_text(encoding="utf-8"))


def test_page_list_mirrors_info_pages(monkeypatch, tmp_path):
	data = client(monkeypatch, tmp_path).get("/api/overlay-pages").json()
	assert [p["id"] for p in data["pages"]] == [p["id"] for p in INFO_PAGES]
	assert all(p["view"] == "overlay:" + p["id"] for p in data["pages"])
	assert "afk" in data["tiles"] and "hull" in data["tiles"]


def test_default_layout_when_unsaved(monkeypatch, tmp_path):
	layout = client(monkeypatch, tmp_path).get("/api/layouts/overlay:scm").json()
	assert layout["view"] == "overlay:scm"
	assert [w["tile"] for w in layout["widgets"]] == ["hull", "shields", "fuel", "afk"]
	assert all(0 <= w["x"] <= 1 and 0 <= w["y"] <= 1 for w in layout["widgets"])
	assert len({w["id"] for w in layout["widgets"]}) == 4


def test_unknown_overlay_page_404(monkeypatch, tmp_path):
	assert client(monkeypatch, tmp_path).get("/api/layouts/overlay:nowhere").status_code == 404


def test_save_then_load_roundtrip(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	layout = c.get("/api/layouts/overlay:nav").json()
	layout["widgets"] = [{"id": "nav_hull", "tile": "hull", "x": 0.25, "y": 0.75}]
	c.post("/api/layouts/overlay:nav", json=layout)
	again = c.get("/api/layouts/overlay:nav").json()
	assert again["widgets"] == [{"id": "nav_hull", "tile": "hull", "x": 0.25, "y": 0.75}]


def test_save_keeps_other_keys(monkeypatch, tmp_path):
	others = {"overlay-hud": {"view": "overlay-hud", "widgets": [{"id": "afk", "x": 1}]}, "info:scm": {"view": "info:scm", "widgets": []}}
	c = client(monkeypatch, tmp_path, others)
	layout = c.get("/api/layouts/overlay:scm").json()
	c.post("/api/layouts/overlay:scm", json=layout)
	layouts = stored(tmp_path)
	assert layouts["overlay-hud"] == others["overlay-hud"]
	assert layouts["info:scm"] == others["info:scm"]


def test_copy_only_between_overlay_pages(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	layout = c.get("/api/layouts/overlay:scm").json()
	layout["widgets"] = layout["widgets"][:1]
	c.post("/api/layouts/overlay:scm", json=layout)
	result = c.post("/api/layouts/overlay:scm/copy", json={"to": ["overlay:nav", "info:nav", "overlay:scm"]}).json()
	assert result["copied"] == ["overlay:nav"]
	layouts = stored(tmp_path)
	assert "info:nav" not in layouts
	assert [w["tile"] for w in layouts["overlay:nav"]["widgets"]] == ["hull"]


def test_reset_restores_default(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	layout = c.get("/api/layouts/overlay:scm").json()
	layout["widgets"] = []
	c.post("/api/layouts/overlay:scm", json=layout)
	reset = c.post("/api/layouts/overlay:scm/reset").json()
	assert [w["tile"] for w in reset["widgets"]] == ["hull", "shields", "fuel", "afk"]


def test_overlay_settings_defaults_and_bounds(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	settings = c.get("/api/settings").json()
	assert settings["overlay_scale"] == 1.0
	assert settings["overlay_tint"] == 0.12
	assert settings["overlay_slant_bottom"] == 6.5  # measured against the game's panels (spec 2026-12-21 part 8)
	assert settings["overlay_slant_top"] == -6.5
	assert settings["overlay_style"] == "default"
	assert c.post("/api/settings", json={"overlay_tint": 0.9}).status_code == 422
	assert c.post("/api/settings", json={"overlay_style": "x"}).status_code == 422
	assert c.post("/api/settings", json={"overlay_scale": 0.5}).status_code == 422
	saved = c.post("/api/settings", json={"overlay_style": "drake", "overlay_slant_top": -8.5}).json()
	assert saved["overlay_style"] == "drake" and saved["overlay_slant_top"] == -8.5


def test_overlay_grid_settings_defaults(monkeypatch, tmp_path):
	settings = client(monkeypatch, tmp_path).get("/api/settings").json()
	assert {key: settings[key] for key in ("overlay_grid", "overlay_snap", "overlay_grid_step_x", "overlay_grid_step_y",
		"overlay_grid_origin_x", "overlay_grid_origin_y", "overlay_grid_fine")} == {"overlay_grid": True, "overlay_snap": True,
		"overlay_grid_step_x": 123.0, "overlay_grid_step_y": 158.0, "overlay_grid_origin_x": 110.0, "overlay_grid_origin_y": 1292.0,
		"overlay_grid_fine": 8}


def test_overlay_grid_settings_validated(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	assert c.post("/api/settings", json={"overlay_grid_step_x": 10}).status_code == 422
	assert c.post("/api/settings", json={"overlay_grid_origin_y": 2000}).status_code == 422
	assert c.post("/api/settings", json={"overlay_grid_fine": 3}).status_code == 422
	assert c.post("/api/settings", json={"overlay_grid_fine": 17}).status_code == 422
	assert c.post("/api/settings", json={"overlay_grid_fine": 7}).status_code == 422  # even only: the half cell must be a fine step
	assert c.post("/api/settings", json={"overlay_grid_step_y": 160, "overlay_snap": False}).json()["overlay_grid_step_y"] == 160


def test_default_row_above_game_row():
	from src.overlay_pages import default_overlay_layout
	widgets = default_overlay_layout("on_foot")["widgets"]
	assert (widgets[0]["x"], widgets[0]["y"]) == (round(110 / 3440, 4), round(1134 / 1440, 4))
	assert widgets[1]["x"] == round(232 / 3440, 4)


def test_wide_tiles_listed(monkeypatch, tmp_path):
	tiles = client(monkeypatch, tmp_path).get("/api/overlay-pages").json()["tiles"]
	assert {"flight", "landing", "combat", "contract", "medical"} <= set(tiles)


def test_tiles_match_the_page():
	"""Python offers the tiles, src/web/overlay-tiles.js names and draws them: the same ones."""
	import re
	from pathlib import Path
	from src.overlay_pages import DEFAULT_TILES, OVERLAY_TILES, SHIP_TILES
	source = (Path(__file__).resolve().parents[1] / "src" / "web" / "overlay-tiles.js").read_text(encoding="utf-8")
	assert OVERLAY_TILES == re.findall(r"^\t(\w+): \{ label:", source, re.M)
	assert {tile for tiles in (*DEFAULT_TILES.values(), SHIP_TILES) for tile in tiles} <= set(OVERLAY_TILES)


def test_quantum_idle_setting(monkeypatch, tmp_path):
	c = client(monkeypatch, tmp_path)
	assert c.get("/api/settings").json()["overlay_quantum_idle"] is False
	assert c.post("/api/settings", json={"overlay_quantum_idle": True}).json()["overlay_quantum_idle"] is True
	assert c.get("/api/settings").json()["overlay_hide_mobiglas"] is True
	assert c.post("/api/settings", json={"overlay_hide_mobiglas": False}).json()["overlay_hide_mobiglas"] is False
	assert c.get("/api/settings").json()["overlay_wide_text"] is True
	assert c.post("/api/settings", json={"overlay_wide_text": False}).json()["overlay_wide_text"] is False

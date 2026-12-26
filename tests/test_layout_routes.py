import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from fastapi.testclient import TestClient

import src.server as server
from src.button_pages import DEFAULT_PAGE_LAYOUTS


def client(monkeypatch, tmp_path):
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "frames", ())
	monkeypatch.setattr(server, "LAYOUT_PATH", tmp_path / "layouts.json")
	tablet = json.loads(json.dumps(DEFAULT_PAGE_LAYOUTS["page:pilot"]))
	(tmp_path / "layouts.json").write_text(json.dumps({"page:pilot": tablet}), encoding="utf-8")
	return TestClient(server.app), tablet


def stored(tmp_path):
	return json.loads((tmp_path / "layouts.json").read_text(encoding="utf-8"))


def test_get_phone_layout_of_saved_tablet_page(monkeypatch, tmp_path):
	c, tablet = client(monkeypatch, tmp_path)
	phone = c.get("/api/layouts/page:pilot?device=phone").json()
	assert phone["cols"] == 16
	assert {w["id"] for w in phone["widgets"]} == {w["id"] for w in tablet["widgets"]}


def test_a_phone_has_its_own_set_and_leaves_the_tablet_alone(monkeypatch, tmp_path):
	c, tablet = client(monkeypatch, tmp_path)
	phone = c.get("/api/layouts/page:pilot?device=phone").json()
	kept = phone["widgets"][0]
	kept.update(label="Renamed", screen=1)
	back = c.post("/api/layouts/page:pilot?device=phone", json={**phone, "widgets": [kept], "screens": 2}).json()
	assert [w["label"] for w in back["widgets"]] == ["Renamed"] and back["screens"] == 2
	assert c.get("/api/layouts/page:pilot?device=phone").json() == back
	assert stored(tmp_path)["page:pilot"] == tablet


def test_editing_the_tablet_page_leaves_an_edited_phone_page_alone(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	phone = c.get("/api/layouts/page:pilot?device=phone").json()
	c.post("/api/layouts/page:pilot?device=phone", json=phone)
	c.post("/api/layouts/page:pilot", json={"widgets": []})
	assert len(c.get("/api/layouts/page:pilot?device=phone").json()["widgets"]) == len(phone["widgets"])
	c.post("/api/layouts/page:pilot/reset?device=tablet")
	assert "page:pilot:phone-pages" in stored(tmp_path)


def test_reset_phone_fills_it_from_the_tablet_page_again(monkeypatch, tmp_path):
	c, tablet = client(monkeypatch, tmp_path)
	phone = c.get("/api/layouts/page:pilot?device=phone").json()
	c.post("/api/layouts/page:pilot?device=phone", json={**phone, "widgets": []})
	back = c.post("/api/layouts/page:pilot/reset?device=phone").json()
	assert len(back["widgets"]) == len(tablet["widgets"])
	assert stored(tmp_path) == {"page:pilot": tablet}


def test_what_an_older_version_stored_for_phones_stays(monkeypatch, tmp_path):
	c, tablet = client(monkeypatch, tmp_path)
	old = {"widgets": {}, "view": "page:pilot:phone"}
	(tmp_path / "layouts.json").write_text(json.dumps({"page:pilot": tablet, "page:pilot:phone": old}), encoding="utf-8")
	c.post("/api/layouts/page:pilot", json=tablet)
	c.post("/api/layouts/page:pilot/reset?device=phone")
	assert stored(tmp_path)["page:pilot:phone"] == old


def test_reset_unknown_view_is_404(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	assert c.post("/api/layouts/hud/reset?device=tablet").status_code == 404


def test_device_ignored_for_hud_views(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	assert c.get("/api/layouts/hud?device=phone").json() == c.get("/api/layouts/hud").json()


def test_mock_actions_cover_names_with_groups_and_icons(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	monkeypatch.setattr(server, "mock_mode", True)
	actions = c.get("/api/actions").json()["actions"]
	assert len(actions) > 100
	lights = next(a for a in actions if a["action_name"] == "v_lights")
	assert lights["group"] == "Lights" and lights["icon"] == "lights_light-icon" and lights["label"] == "Lights"


def test_the_touchscreen_has_its_own_set_and_other_pages_hear_of_it(monkeypatch, tmp_path):
	c, tablet = client(monkeypatch, tmp_path)
	touch = c.get("/api/layouts/page:pilot?device=edge").json()
	count = server.latest["layouts"]
	back = c.post("/api/layouts/page:pilot?device=edge", json={"widgets": touch["widgets"][:1], "screens": 1}).json()
	assert len(back["widgets"]) == 1 and server.latest["layouts"] == count + 1
	assert stored(tmp_path)["page:pilot"] == tablet and "page:pilot:edge" in stored(tmp_path)
	c.post("/api/layouts/page:pilot/reset?device=edge")
	assert "page:pilot:edge" not in stored(tmp_path) and stored(tmp_path)["page:pilot"] == tablet
	assert server.is_page_view("page:pilot") and not server.is_page_view("page:pilot:edge-wide")

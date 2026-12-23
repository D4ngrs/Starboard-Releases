import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from fastapi.testclient import TestClient

import src.config_store as config_store
import src.server as server


def client(monkeypatch, tmp_path, config=None):
	path = tmp_path / "config.json"
	path.write_text(json.dumps(config or {}), encoding="utf-8")
	monkeypatch.setattr(config_store, "CONFIG_PATH", path)
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "frames", ())
	monkeypatch.setattr(server, "mock_mode", False)
	monkeypatch.delenv("SC_PASSPHRASE", raising=False)
	monkeypatch.delenv("SC_LAN_ENABLED", raising=False)
	return TestClient(server.app), path


def test_settings_never_leak_secrets(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path, {"passphrase": "secret-pp", "app_token": "secret-tok"})
	r = c.get("/api/settings")
	assert "secret-pp" not in r.text and "secret-tok" not in r.text
	assert r.json()["passphrase_set"] is True


def test_settings_defaults(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	s = c.get("/api/settings").json()
	assert s["afk_warning_seconds"] == 30 and s["afk_show_in_hud"] is True and s["afk_show_in_web"] is True
	assert s["hud_visible_when_tabbed_out"] is True and s["phone_max_width"] == 600
	assert s["lan_enabled"] is False and s["lan_active"] is False and "lan_url" not in s


def test_settings_round_trip(monkeypatch, tmp_path):
	c, path = client(monkeypatch, tmp_path, {"passphrase": "pp", "active_hud_layout": "Test"})
	c.post("/api/settings", json={"afk_warning_seconds": 45, "afk_show_in_web": False, "phone_max_width": 700})
	s = c.get("/api/settings").json()
	assert s["afk_warning_seconds"] == 45 and s["afk_show_in_web"] is False and s["phone_max_width"] == 700
	stored = json.loads(path.read_text(encoding="utf-8"))
	assert stored["passphrase"] == "pp" and stored["active_hud_layout"] == "Test"


def test_settings_reject_unknown_and_out_of_range(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	assert c.post("/api/settings", json={"foo": 1}).status_code == 422
	assert c.post("/api/settings", json={"phone_max_width": 100}).status_code == 422
	assert c.post("/api/settings", json={"afk_warning_seconds": -1}).status_code == 422


def test_passphrase_reveal(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path, {"passphrase": "secret-pp"})
	assert c.get("/api/settings/passphrase").json() == {"passphrase": "secret-pp"}


def test_env_passphrase_reported(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	monkeypatch.setenv("SC_PASSPHRASE", "from-env")
	assert c.get("/api/settings").json()["passphrase_from_env"] is True


def test_afk_status_has_show_flags(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path, {"afk_show_in_hud": False})
	afk = c.get("/api/afk").json()
	assert afk["show_in_hud"] is False and afk["show_in_web"] is True


def test_reconnect_without_passphrase_is_400(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	assert c.post("/api/telemetry/reconnect").status_code == 400


def test_new_token(monkeypatch, tmp_path):
	c, path = client(monkeypatch, tmp_path, {"app_token": "old"})
	monkeypatch.setattr(server, "app_token", "old")
	c.post("/api/settings/new-token")
	assert json.loads(path.read_text(encoding="utf-8"))["app_token"] not in ("old", "")
	assert server.app_token != "old"


def test_overlay_settings_round_trip(monkeypatch, tmp_path):
	c, path = client(monkeypatch, tmp_path, {"passphrase": "pp"})
	values = {"overlay_scale": 1.35, "overlay_tint": 0.2, "overlay_slant_bottom": 7.5, "overlay_slant_top": -2.5, "overlay_style": "argo"}
	assert c.post("/api/settings", json=values).status_code == 200
	s = c.get("/api/settings").json()
	assert {key: s[key] for key in values} == values
	stored = json.loads(path.read_text(encoding="utf-8"))
	assert {key: stored[key] for key in values} == values and stored["passphrase"] == "pp"


def test_the_link_uses_the_home_network_not_the_vpn():
	from src.server import home_address
	assert home_address(["10.0.0.5", "192.168.56.1", "192.168.1.20"]) == "192.168.1.20"
	assert home_address(["10.0.0.5", "172.20.0.1", "10.0.0.5"]) == "10.0.0.5"
	assert home_address(["127.0.0.1", "169.254.3.4"]) == "127.0.0.1"

"""The first-run setup API (spec 2026-12-21-desktop-app-design.md, First-run setup; plan Task 4)."""
import json
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from fastapi.testclient import TestClient

import src.config_store as config_store
import src.server as server


def client(monkeypatch, tmp_path, installs=()):
	path = tmp_path / "config.json"
	path.write_text("{}", encoding="utf-8")
	monkeypatch.setattr(config_store, "CONFIG_PATH", path)
	monkeypatch.setenv("STARBOARD_DATA_DIR", str(tmp_path / "data"))
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.delenv("SC_PASSPHRASE", raising=False)
	monkeypatch.setattr(server.game_assets, "find_installs", lambda roots=None: list(installs))
	monkeypatch.setattr(server, "setup_job", {"running": False, "progress": None, "error": None, "missing": []})
	return TestClient(server.app), path


def wait_until(check, timeout=3.0):
	end = time.monotonic() + timeout
	while time.monotonic() < end:
		if check():
			return True
		time.sleep(0.02)
	return False


def test_status_on_empty_data(monkeypatch, tmp_path):
	installs = [{"channel": "LIVE", "p4k": "D:/x/LIVE/Data.p4k"}]
	c, _ = client(monkeypatch, tmp_path, installs)
	s = c.get("/api/setup/status").json()
	assert s == {"game_p4k": None, "installs": installs, "assets": "missing", "progress": None,
		"passphrase_set": False, "error": None, "missing": []}


def test_assets_ok_when_font_exists(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	(tmp_path / "data" / "assets").mkdir(parents=True)
	(tmp_path / "data" / "assets" / "hud-font.json").write_text("{}", encoding="utf-8")
	assert c.get("/api/setup/status").json()["assets"] == "ok"


def test_choose_game(monkeypatch, tmp_path):
	c, path = client(monkeypatch, tmp_path)
	assert c.post("/api/setup/game", json={"p4k": str(tmp_path / "nope" / "Data.p4k")}).status_code == 400
	other = tmp_path / "Other.p4k"
	other.write_bytes(b"")
	assert c.post("/api/setup/game", json={"p4k": str(other)}).status_code == 400  # must be the game's Data.p4k
	p4k = tmp_path / "Game folder" / "Data.p4k"
	p4k.parent.mkdir()
	p4k.write_bytes(b"")
	r = c.post("/api/setup/game", json={"p4k": str(p4k)})
	assert r.status_code == 200 and r.json()["game_p4k"] == str(p4k)
	assert json.loads(path.read_text(encoding="utf-8"))["game_p4k"] == str(p4k)
	assert c.get("/api/setup/status").json()["game_p4k"] == str(p4k)


def test_extract_needs_a_game(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	assert c.post("/api/setup/extract").status_code == 409


def test_extract_runs_with_progress(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	p4k = tmp_path / "Data.p4k"
	p4k.write_bytes(b"")
	c.post("/api/setup/game", json={"p4k": str(p4k)})
	gate = threading.Event()
	seen = {}

	def fake_extract(source, out, progress=None):
		seen["args"] = (str(source), Path(out))
		progress(1, 2)
		gate.wait(3)
		(Path(out) / "hud-font.json").write_text("{}", encoding="utf-8")
		progress(2, 2)
		return ["some/missing.svg"]

	monkeypatch.setattr(server.game_assets, "extract", fake_extract)
	version = server.overlay_version
	assert c.post("/api/setup/extract").status_code == 200
	assert wait_until(lambda: c.get("/api/setup/status").json()["progress"] == [1, 2])
	s = c.get("/api/setup/status").json()
	assert s["assets"] == "extracting"
	assert c.post("/api/setup/extract").status_code == 409  # one at a time
	gate.set()
	assert wait_until(lambda: c.get("/api/setup/status").json()["assets"] == "ok")
	s = c.get("/api/setup/status").json()
	assert s["progress"] == [2, 2] and s["missing"] == ["some/missing.svg"] and s["error"] is None
	assert seen["args"] == (str(p4k), tmp_path / "data" / "assets")
	assert server.overlay_version > version  # open pages reload and pick the new icons up


def test_extract_error_is_reported(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	p4k = tmp_path / "Data.p4k"
	p4k.write_bytes(b"")
	c.post("/api/setup/game", json={"p4k": str(p4k)})

	def broken(source, out, progress=None):
		raise OSError("disk full")

	monkeypatch.setattr(server.game_assets, "extract", broken)
	c.post("/api/setup/extract")
	assert wait_until(lambda: c.get("/api/setup/status").json()["error"] is not None)
	s = c.get("/api/setup/status").json()
	assert "disk full" in s["error"] and s["assets"] == "missing"


class Refusal(server.grpc.RpcError):
	def __init__(self, code):
		self._code = code

	def code(self):
		return self._code


def test_connection_says_what_is_wrong(monkeypatch, tmp_path):
	c, _ = client(monkeypatch, tmp_path)
	answers = {"right": [], "wrong": server.grpc.StatusCode.UNAUTHENTICATED, "off": server.grpc.StatusCode.UNAVAILABLE}

	def ask(passphrase):
		if passphrase != "right":
			raise Refusal(answers[passphrase])
		return []

	monkeypatch.setattr(server, "mock_mode", False)
	monkeypatch.setattr(server, "list_triggerable_actions", ask)
	monkeypatch.setattr(server, "latest", {"game": "connecting", "demo": False})
	for passphrase, state in ((None, "none"), ("right", "ok"), ("wrong", "wrong"), ("off", "off")):
		monkeypatch.setattr(server, "passphrase", passphrase)
		assert c.get("/api/setup/connection").json()["state"] == state
	monkeypatch.setattr(server, "passphrase", "right")
	assert c.get("/api/setup/connection").json()["debug"] is None  # no frame yet
	for performance, debug in ((None, False), ({"fps": 60}, True)):
		server.latest.update(game="GAME_STATE_IN_GAME", info={"performance": performance})
		assert c.get("/api/setup/connection").json()["debug"] is debug


def test_a_wrong_passphrase_is_shown(monkeypatch):
	import asyncio
	sent = []

	async def broadcast(payload):
		sent.append(payload["game"])

	monkeypatch.setattr(server, "latest", {"game": "connecting", "demo": False})
	monkeypatch.setattr(server, "before_demo", {})
	monkeypatch.setattr(server, "broadcast", broadcast)
	server.refused.set()
	asyncio.run(server.say_refused())
	assert sent == ["wrong passphrase"] and not server.refused.is_set()
	server.latest.update(game="GAME_STATE_IN_GAME", demo=True)  # a demo plays on, and ends in it
	asyncio.run(server.say_refused())
	assert server.latest["game"] == "GAME_STATE_IN_GAME" and server.before_demo["game"] == "wrong passphrase"

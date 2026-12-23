"""Game screenshots for the Overlay tab's backdrop (spec 2026-12-21 part 4)."""
import io
import json
import sys
from pathlib import Path

import pytest
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from fastapi.testclient import TestClient

import src.screenshots as screenshots
import src.server as server


def png(width=3440, height=1440):
	buffer = io.BytesIO()
	Image.new("RGB", (width, height), (20, 30, 40)).save(buffer, "PNG")
	return buffer.getvalue()


@pytest.fixture
def shots(monkeypatch, tmp_path):
	monkeypatch.setattr(screenshots, "DIR", tmp_path / "screenshots")
	return tmp_path / "screenshots"


@pytest.fixture
def c(monkeypatch, tmp_path, shots):
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "frames", ())
	monkeypatch.setattr(server, "LAYOUT_PATH", tmp_path / "layouts.json")
	(tmp_path / "layouts.json").write_text(json.dumps({}), encoding="utf-8")
	return TestClient(server.app)


def test_save_writes_full_and_small(shots):
	screenshots.save("on_foot", png())
	assert Image.open(screenshots.path_for("on_foot", False)).size == (3440, 1440)
	assert Image.open(screenshots.path_for("on_foot", True)).size == (1280, 536)


def test_small_picture_kept_as_is(shots):
	screenshots.save("on_foot", png(800, 450))
	assert Image.open(screenshots.path_for("on_foot", True)).size == (800, 450)


def test_screenshot_fallback_to_latest(shots):
	screenshots.save("nav", png())
	assert screenshots.path_for("scm", True).name == "overlay-nav-small.png"
	assert screenshots.path_for("scm", False).name == "overlay-nav.png"


def test_no_screenshot_is_none(shots):
	assert screenshots.path_for("on_foot", True) is None


def test_screenshot_none_is_404(c):
	assert c.get("/api/overlay/screenshot/on_foot").status_code == 404


def test_screenshot_routes(c):
	assert c.post("/api/overlay/screenshot/on_foot", content=png(), headers={"Content-Type": "image/png"}).status_code == 200
	small = c.get("/api/overlay/screenshot/on_foot?small=1")
	assert small.headers["content-type"] == "image/png" and small.headers["cache-control"] == "no-store"
	assert Image.open(io.BytesIO(small.content)).size == (1280, 536)
	assert c.post("/api/overlay/screenshot/bogus", content=png()).status_code == 404
	assert c.post("/api/overlay/screenshot/on_foot", content=b"no png").status_code == 400

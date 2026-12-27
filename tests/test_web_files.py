import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from fastapi.testclient import TestClient

import src.server as server


def client(monkeypatch, lan=False, token="t0k"):
	monkeypatch.setattr(server, "lan_enabled", lan)
	monkeypatch.setattr(server, "app_token", token)
	monkeypatch.setattr(server, "frames", ())  # no stream in tests
	return TestClient(server.app)


def test_index_and_assets_served(monkeypatch):
	c = client(monkeypatch)
	r = c.get("/")
	assert r.status_code == 200 and "<title>Starboard</title>" in r.text
	css = c.get("/web/theme.css")
	assert css.status_code == 200 and "--accent: #36e3ff" in css.text
	assert css.headers["cache-control"] == "no-cache"


def test_web_files_never_leave_web_dir(monkeypatch):
	c = client(monkeypatch)
	for path in ("/web/../config.json", "/web/..%2Fconfig.json", "/web/", "/web/missing.js"):
		assert c.get(path).status_code == 404, path


def test_token_required_when_lan_enabled(monkeypatch):
	c = client(monkeypatch, lan=True)
	assert c.get("/").status_code == 401
	assert c.get("/web/theme.css").status_code == 401
	assert c.get("/web/theme.css?token=t0k").status_code == 200


def test_overlay_tab_files_served(monkeypatch):
	c = client(monkeypatch)
	assert c.get("/web/overlay-tab.js").status_code == 200
	assert c.get("/web/hud.js").status_code == 404
	assert 'data-view="overlay"' in c.get("/").text and 'data-view="hud"' not in c.get("/").text


def test_old_hud_routes_removed(monkeypatch):
	c = client(monkeypatch)
	assert c.get("/hud").status_code == 404
	assert c.get("/api/hud/layouts").status_code in (404, 405)
	assert c.post("/api/hud/layouts/save", json={"name": "x", "widgets": []}).status_code in (404, 405)


def test_token_cookie_lets_module_imports_through(monkeypatch):
	c = client(monkeypatch, lan=True)
	assert c.get("/?token=t0k").status_code == 200
	assert c.get("/web/theme.css").status_code == 200  # cookie set by the page load
	assert c.get("/api/settings").status_code == 200


def test_wrong_token_sets_no_cookie(monkeypatch):
	c = client(monkeypatch, lan=True)
	assert c.get("/?token=nope").status_code == 401
	assert c.get("/web/theme.css").status_code == 401


def test_new_link_keeps_this_device_signed_in(monkeypatch, tmp_path):
	import src.config_store as config_store
	monkeypatch.setattr(config_store, "CONFIG_PATH", tmp_path / "config.json")
	c = client(monkeypatch, lan=True)
	assert c.get("/?token=t0k").status_code == 200
	new_url = c.post("/api/settings/new-token").json()["lan_url"]
	assert "t0k" not in new_url
	assert c.get("/api/settings").status_code == 200  # cookie now holds the new token
	assert c.get("/api/settings?token=t0k").status_code == 401  # the old link is dead


def test_overlay_page_served(monkeypatch):
	c = client(monkeypatch, lan=True)
	assert c.get("/overlay").status_code == 401
	page = c.get("/overlay?token=t0k")
	assert page.status_code == 200 and "<title>Starboard Overlay</title>" in page.text
	# Its own files carry the token, and the page sets the cookie its module imports rely on (like the app page).
	assert 'href="/web/overlay.css?token=t0k"' in page.text and 'src="/web/overlay.js?token=t0k"' in page.text
	assert "sc_token" in page.headers.get("set-cookie", "") or page.cookies
	for name in ("overlay.js", "overlay.css", "overlay-panel.js", "overlay-logic.js", "tile-logic.js"):
		assert c.get(f"/web/{name}?token=t0k").status_code == 200, name


def test_overlay_panels_have_vertical_scanlines(monkeypatch):
	# Faint vertical scanlines inside the panel shape (user, 2026-12-21): a 90deg repeating gradient in the masked layer.
	css = client(monkeypatch).get("/web/overlay.css").text
	rule = css[css.index(".ov-panel::before"):]
	rule = rule[:rule.index("}")]
	assert "repeating-linear-gradient(90deg" in rule
	# Overlay-blended into the tint itself (user, 2026-12-21): the bands are lighter and darker shades of the tint
	# colour 141,204,255 at the tint's own transparency, not lines of their own on top.
	assert "rgba(198, 230, 255, var(--tint))" in rule and "rgba(84, 178, 255, var(--tint))" in rule
	assert "rgba(190, 225, 255, .10)" not in rule


def test_overlay_panels_never_mark_text(monkeypatch):
	# Dragging a tile must not select its text or the × (user, 2026-12-21).
	css = client(monkeypatch).get("/web/overlay.css").text
	assert any(".ov-panel {" in line and "user-select: none" in line for line in css.splitlines())


def test_wide_panels_stretch_by_three_slices():
	web = ROOT / "src" / "web"
	css = (web / "overlay.css").read_text(encoding="utf-8")
	assert ".ov-panel.wide" in css and "border-image" in css  # ends fixed, middle stretched
	js = (web / "overlay-panel.js").read_text(encoding="utf-8")
	assert "export function createWidePanel" in js and "export function updateWidePanel" in js
	assert "ov-text" not in js  # no T button: text on/off is one of the tile's own settings (user, 2026-12-23)
	tab = (web / "overlay-tab.js").read_text(encoding="utf-8")
	assert "overlay_hide_mobiglas" in tab and "optionsPopover" in tab
	tiles = (web / "overlay-tiles.js").read_text(encoding="utf-8")
	assert "overlay_quantum_idle" in tiles and "overlay_wide_text" in tiles  # shared by all tiles before: now each tile's default


def test_no_old_name_in_web():
	"""The app is Starboard (spec 2026-12-21-desktop-app-design.md, Name): no visible "SC Companion" left."""
	web = ROOT / "src" / "web"
	hits = [str(path.relative_to(web)) for path in web.rglob("*")
		if path.is_file() and "sc-icons" not in path.parts and path.suffix in (".html", ".js", ".css")
		and "SC Companion" in path.read_text(encoding="utf-8")]
	assert hits == []


def test_overlay_titles_match():
	"""The HUD finds the overlay window by its title: Electron's, the page's and the HUD's must agree."""
	import re
	from src.overlay_window import TITLE
	assert TITLE == "Starboard Overlay"
	main_js = (ROOT / "overlay" / "main.js").read_text(encoding="utf-8")
	assert re.search(r'title: "([^"]+)"', main_js).group(1) == TITLE
	page = (ROOT / "src" / "web" / "overlay.html").read_text(encoding="utf-8")
	assert re.search(r"<title>([^<]+)</title>", page).group(1) == TITLE


def test_app_controls_only_in_the_app_window():
	"""window.starboard exists only in the app window: setup.js and touch-screen.js each read it once, guarded, and nothing else touches it."""
	web = ROOT / "src" / "web"
	users = [path.name for path in web.glob("*.js") if "window.starboard" in path.read_text(encoding="utf-8")]
	assert users == ["setup.js"]
	assert [path.name for path in web.glob("*.js") if "globalThis.starboard" in path.read_text(encoding="utf-8")] == ["touch-screen.js"]
	assert "globalThis.starboard || {}" in (web / "touch-screen.js").read_text(encoding="utf-8")
	js = (web / "setup.js").read_text(encoding="utf-8")
	assert js.count("window.starboard") == 1 and "window.starboard || null" in js
	assert "initSetup" in (web / "settings.js").read_text(encoding="utf-8")


def test_no_plain_browser_popups():
	"""Questions come in Starboard's own look (popup.js)."""
	for path in (ROOT / "src" / "web").glob("*.js"):
		assert not re.search(r"(?<![\w.])(?:window\.)?(?:confirm|alert|prompt)\(", re.sub(r"//.*", "", path.read_text(encoding="utf-8"))), path.name

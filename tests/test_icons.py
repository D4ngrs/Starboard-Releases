import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src import server


def test_list_icons_puts_text_tiles_last(tmp_path):
	for name in ("lights_light-icon", "flight-movement_gear-down-text", "flight-movement_gear-icon"):
		(tmp_path / f"{name}.png").write_bytes(b"png")
	(tmp_path / "notes.txt").write_text("x")
	assert server.list_icons(tmp_path) == [
		"flight-movement_gear-icon", "lights_light-icon", "flight-movement_gear-down-text",
	]
	assert server.list_icons(tmp_path / "missing") == []


def test_icon_path_only_serves_icons_in_the_folder(tmp_path):
	(tmp_path / "gear.png").write_bytes(b"png")
	(tmp_path.parent / "secret.png").write_bytes(b"png")
	assert server.icon_path(tmp_path, "gear") == tmp_path / "gear.png"
	assert server.icon_path(tmp_path, "../secret") is None
	assert server.icon_path(tmp_path, "..\\secret") is None
	assert server.icon_path(tmp_path, "missing") is None
	assert server.icon_path(tmp_path, "") is None

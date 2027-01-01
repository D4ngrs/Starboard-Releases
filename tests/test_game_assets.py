import struct
import zlib
from pathlib import Path

import zstandard

from src import game_assets


def make_install(root, channels_with_p4k, other=()):
	base = root / "Roberts Space Industries" / "StarCitizen"
	for channel in channels_with_p4k:
		(base / channel).mkdir(parents=True)
		(base / channel / "Data.p4k").write_bytes(b"")
	for channel in other:
		(base / channel).mkdir(parents=True)
	return base


def test_find_installs_channels(tmp_path):
	base = make_install(tmp_path / "Games here", ["PTU", "LIVE"], other=["Other"])
	found = game_assets.find_installs([base])
	assert found == [
		{"channel": "LIVE", "p4k": str(base / "LIVE" / "Data.p4k")},
		{"channel": "PTU", "p4k": str(base / "PTU" / "Data.p4k")},
	]


def test_find_installs_several_roots_and_missing(tmp_path):
	a = make_install(tmp_path / "a", ["PTU"])
	assert game_assets.find_installs([tmp_path / "nowhere", a]) == [{"channel": "PTU", "p4k": str(a / "PTU" / "Data.p4k")}]
	assert game_assets.find_installs([]) == []


def fake_p4k(path, files):
	"""A tiny ZIP64 archive the reader understands: zstd entries (method 100) and a central directory."""
	blob = bytearray()
	central = bytearray()
	for name, data in files.items():
		comp = zstandard.ZstdCompressor().compress(data)
		offset = len(blob)
		encoded = name.encode()
		blob += struct.pack("<IHHHHHIIIHH", 0x04034B50, 45, 0, 100, 0, 0, zlib.crc32(data), len(comp), len(data), len(encoded), 0)
		blob += encoded + comp
		central += struct.pack("<IHHHHHHIIIHHHHHII", 0x02014B50, 45, 45, 0, 100, 0, 0, zlib.crc32(data), len(comp),
			len(data), len(encoded), 0, 0, 0, 0, 0, offset) + encoded
	start = len(blob)
	blob += central
	blob += struct.pack("<IQHHIIQQQQ", 0x06064B50, 44, 45, 45, 0, 0, len(files), len(files), len(central), start)  # ZIP64 end
	path.write_bytes(bytes(blob))


def test_extract_writes_icons_and_reports_progress(tmp_path):
	icon_path = game_assets.V + game_assets.ICONS["uec"]
	p4k = tmp_path / "Data.p4k"
	fake_p4k(p4k, {icon_path: b"<svg/>"})
	calls = []
	missing = game_assets.extract(p4k, tmp_path / "out", lambda done, total: calls.append((done, total)))
	assert (tmp_path / "out" / "uec.svg").read_bytes() == b"<svg/>"
	assert game_assets.HUD_FONT_SWF in missing  # the fake has no font
	assert calls and calls[-1][0] == calls[-1][1] and calls[-1][1] > 1


def test_the_mobiglas_icon_is_framed_once(tmp_path):
	icon = tmp_path / "mobiglas.svg"
	game_assets.fit_mobiglas(tmp_path)  # not there: nothing to do
	icon.write_text('<svg viewBox="0 0 640 640" overflow="visible"><path/></svg>', encoding="utf-8")
	game_assets.fit_mobiglas(tmp_path)
	framed = icon.read_text(encoding="utf-8")
	assert 'viewBox="45 56 73 73"' in framed and "<path/>" in framed
	game_assets.fit_mobiglas(tmp_path)
	assert icon.read_text(encoding="utf-8") == framed


TOOL = b'<?xml version="1.0"?><svg viewBox="0 0 40 40"><path d="M1,1z"/></svg>'


def test_new_icons_are_added_to_an_older_copy(tmp_path):
	out, p4k = tmp_path / "out", tmp_path / "Data.p4k"
	out.mkdir()
	fake_p4k(p4k, {game_assets.V + game_assets.ICONS["salvage-tool"]: TOOL, game_assets.V + game_assets.ICONS["uec"]: b"<svg>new</svg>"})
	assert game_assets.icons_to_add(out) == []  # nothing copied yet: the setup does it
	(out / "hud-font.json").write_text("{}")
	(out / "uec.svg").write_text("<svg>old</svg>")
	assert "salvage-tool" in game_assets.icons_to_add(out) and "uec" not in game_assets.icons_to_add(out)
	assert game_assets.add_icons(p4k, out) == ["salvage-tool"]
	assert (out / "uec.svg").read_text() == "<svg>old</svg>"
	left, right = ((out / f"salvage-tool-{side}.svg").read_text() for side in ("left", "right"))
	assert '<path d="M1,1z"/>' in left and "<?xml" not in left and left != right
	assert "salvage-tool" not in game_assets.icons_to_add(out)


def test_every_button_symbol_comes_from_the_game(tmp_path):
	"""Each name in game-icons.js is a file the copy makes; and the salvage page has one for every button."""
	import re
	text = (Path(__file__).resolve().parents[1] / "src" / "web" / "game-icons.js").read_text(encoding="utf-8")
	aliases = dict(re.findall(r'"([^"]+)": "([^"]+)"', text[text.index("export const ALIASES"):]))
	made = {"landing-gear-none", "landing-gear-up", "beam-closer", "beam-wider",
		*(f"{name}-{side}" for name in ("salvage-tool", "salvage-efficiency") for side in ("left", "right"))}
	assert set(aliases.values()) <= set(game_assets.ICONS) | made
	from src.button_pages import DEFAULT_PAGE_LAYOUTS
	assert all(w["icon"] in aliases for w in DEFAULT_PAGE_LAYOUTS["page:salvage"]["widgets"] if "icon" in w)

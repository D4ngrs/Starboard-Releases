import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.info_pages import DEFAULT_INFO_LAYOUTS, INFO_GRID, INFO_PAGES, info_page_for, info_page_list
from src.page_layouts import phone_layout, tablet_layout


def overlaps(a, b):
	return (a["col"] < b["col"] + b["colspan"] and b["col"] < a["col"] + a["colspan"]
		and a["row"] < b["row"] + b["rowspan"] and b["row"] < a["row"] + a["rowspan"])


def js_tile_sizes():
	text = (ROOT / "src" / "web" / "tiles.js").read_text(encoding="utf-8")
	return {m[1]: (int(m[2]), int(m[3])) for m in re.finditer(r'^\t(\w+): \{ label: "[^"]*", cols: (\d+), rows: (\d+)', text, re.M)}


def test_page_for_state():
	assert info_page_for("ACTOR_LOCOMOTION_STATE_ON_FOOT", None) == "on_foot"
	assert info_page_for("ACTOR_LOCOMOTION_STATE_EVA", "nav") == "on_foot"
	assert info_page_for("ACTOR_LOCOMOTION_STATE_SEATED", "nav") == "nav"
	assert info_page_for("ACTOR_LOCOMOTION_STATE_SEATED", "scm") == "scm"
	assert info_page_for("ACTOR_LOCOMOTION_STATE_SEATED", None) == "scm"  # no master mode sent, or stealth


def test_no_actor_data_keeps_the_current_page():
	assert info_page_for("", None) is None
	assert info_page_for("ACTOR_LOCOMOTION_STATE_UNSPECIFIED", "nav") is None


def test_page_list():
	assert [p["view"] for p in info_page_list()] == ["info:on_foot", "info:scm", "info:nav", "info:mining", "info:salvage", "info:scanning", "info:ground"]
	assert [p["label"] for p in info_page_list()] == ["On foot", "Ship SCM", "Ship NAV", "Mining", "Salvage", "Scanning", "Ground vehicle"]


def test_defaults_fit_and_never_overlap():
	for view, layout in DEFAULT_INFO_LAYOUTS.items():
		widgets = layout["widgets"]
		assert layout["view"] == view and layout["cols"] == 37
		assert len({w["id"] for w in widgets}) == len(widgets)
		for w in widgets:
			assert w["kind"] == "info" and w["col"] >= 1 and w["row"] >= 1
			assert w["col"] + w["colspan"] - 1 <= layout["cols"], (view, w["id"])
		assert layout["rows"] >= max(w["row"] + w["rowspan"] for w in widgets)
		for i, w in enumerate(widgets):
			for o in widgets[i + 1:]:
				assert not overlaps(w, o), (view, w["id"], o["id"])


def test_default_tiles_exist_in_tiles_js_with_same_size():
	sizes = js_tile_sizes()
	for layout in DEFAULT_INFO_LAYOUTS.values():
		for w in layout["widgets"]:
			assert (w["colspan"], w["rowspan"]) == sizes[w["tile"]], w["tile"]


def test_every_tile_has_the_same_size_and_name_in_both_lists():
	from src.info_pages import TILE_LABELS, TILE_SIZES
	sizes = js_tile_sizes()
	for tile, size in TILE_SIZES.items():
		assert sizes[tile] == size, tile
		assert tile in TILE_LABELS, tile


def test_default_contents():
	tiles = {p["id"]: p["tiles"] for p in INFO_PAGES}
	assert tiles["on_foot"][0] == "position"
	assert set(tiles["scm"]) == {"shields", "flight", "fuel", "health", "location", "heart"}
	assert set(tiles["nav"]) == {"fuel", "flight", "quantum", "health", "location", "heart"}
	assert set(tiles["salvage"]) == {"shields", "flight", "fuel", "health", "location", "heart", "contract", "balance", "zone"}


def on_grid(widget):
	"""Units of 2x2 cells, 1 cell apart: positions 2 + 3k, spans 3n - 1."""
	return (widget["col"] - 2) % 3 == 0 and (widget["row"] - 2) % 3 == 0 \
		and (widget["colspan"] + 1) % 3 == 0 and (widget["rowspan"] + 1) % 3 == 0


def test_defaults_sit_on_the_unit_grid():
	for layout in DEFAULT_INFO_LAYOUTS.values():
		for w in layout["widgets"]:
			assert on_grid(w), w
		# the panel ends one cell past the rightmost tile at most... and is a whole number of units wide
		assert (layout["cols"] - 1) % 3 == 0


def test_phone_layout_is_three_units_on_the_grid():
	for layout in DEFAULT_INFO_LAYOUTS.values():
		phone = phone_layout(layout, None, None, INFO_GRID)
		assert phone["cols"] == 19
		ws = phone["widgets"]
		for w in ws:
			assert on_grid(w), w
			assert w["col"] + w["colspan"] - 1 <= 18, w
		for i, w in enumerate(ws):
			for o in ws[i + 1:]:
				assert w["screen"] != o["screen"] or not overlaps(w, o), (w["id"], o["id"])


def test_wide_tile_shrinks_to_three_units_on_phone():
	nav = phone_layout(DEFAULT_INFO_LAYOUTS["info:nav"], None, None, INFO_GRID)
	assert next(w for w in nav["widgets"] if w["tile"] == "flight")["colspan"] == 17


def test_saved_info_page_snaps_onto_the_grid():
	saved = {"view": "info:scm", "cols": 36, "widgets": [
		{"id": "a", "kind": "info", "tile": "location", "col": 3, "row": 7, "colspan": 10, "rowspan": 4},
		{"id": "b", "kind": "info", "tile": "health", "col": 14, "row": 2, "colspan": 5, "rowspan": 5},
	]}
	tablet = tablet_layout(saved, INFO_GRID)
	assert tablet["cols"] == 37  # whole units plus both margins
	for w in tablet["widgets"]:
		assert on_grid(w), w
	assert next(w for w in tablet["widgets"] if w["id"] == "a")["colspan"] == 11


def test_small_gauge_is_two_by_two_units():
	from src.info_pages import TILE_UNITS
	assert TILE_UNITS["health"] == (2, 2)
	assert TILE_UNITS["location"] == (4, 2)


def test_any_unit_size_stays_on_the_grid():
	saved = {"view": "info:scm", "cols": 37, "widgets": [
		{"id": "a", "kind": "info", "tile": "location", "col": 2, "row": 2, "colspan": 8, "rowspan": 2},  # 3 x 1 units
		{"id": "b", "kind": "info", "tile": "health", "col": 14, "row": 2, "colspan": 2, "rowspan": 2},  # 1 x 1 unit
	]}
	tablet = tablet_layout(saved, INFO_GRID)
	sizes = {w["id"]: (w["colspan"], w["rowspan"]) for w in tablet["widgets"]}
	assert sizes == {"a": (8, 2), "b": (2, 2)}


def test_default_pages_are_full_rectangles():
	"""No empty units inside a default page: every unit of the 12-unit-wide block is covered."""
	for view, layout in DEFAULT_INFO_LAYOUTS.items():
		covered = set()
		for w in layout["widgets"]:
			for c in range((w["col"] - 2) // 3, (w["col"] - 2) // 3 + (w["colspan"] + 1) // 3):
				for r in range((w["row"] - 2) // 3, (w["row"] - 2) // 3 + (w["rowspan"] + 1) // 3):
					covered.add((c, r))
		rows = max(r for _, r in covered) + 1
		assert covered == {(c, r) for c in range(12) for r in range(rows)}, view


def test_ship_pages_centre_location_under_flight():
	for view in ("info:scm", "info:nav"):
		tiles = {w["tile"]: w for w in DEFAULT_INFO_LAYOUTS[view]["widgets"]}
		flight, location = tiles["flight"], tiles["location"]
		assert location["row"] == flight["row"] + flight["rowspan"] + 1, view
		assert 2 * location["col"] + location["colspan"] == 2 * flight["col"] + flight["colspan"], view


def test_seat_modes_and_ground_vehicles_get_their_pages():
	seated = "ACTOR_LOCOMOTION_STATE_SEATED"
	assert info_page_for(seated, "scm", "ACTOR_OPERATOR_MODE_MINING") == "mining"
	assert info_page_for(seated, "nav", "ACTOR_OPERATOR_MODE_SALVAGE") == "salvage"
	assert info_page_for(seated, "scm", "ACTOR_OPERATOR_MODE_SCANNING") == "scanning"
	assert info_page_for(seated, "nav", "ACTOR_OPERATOR_MODE_COMBAT") == "nav"  # other modes: by master mode
	assert info_page_for(seated, None, "ACTOR_OPERATOR_MODE_FLIGHT", "ground") == "ground"
	assert info_page_for(seated, None, None, "boat") == "ground"
	assert info_page_for(seated, "scm", None, "spaceship") == "scm"
	assert info_page_for("ACTOR_LOCOMOTION_STATE_ON_FOOT", None, "ACTOR_OPERATOR_MODE_MINING", "ground") == "on_foot"
	assert {"mining", "salvage", "scanning", "ground"} <= {page["id"] for page in INFO_PAGES}

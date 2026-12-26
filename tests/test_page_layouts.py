import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.button_pages import DEFAULT_PAGE_LAYOUTS
from src.info_pages import DEFAULT_INFO_LAYOUTS, INFO_GRID
from src.page_layouts import PHONE_COLS, PHONE_ROWS, TOUCH_SIZES, phone_layout, save_tablet, tablet_layout, touch_layout


def w(id, col, row, size=4, **extra):
	return {"id": id, "label": id, "action_name": "a_" + id, "col": col, "row": row, "colspan": size, "rowspan": size, **extra}


def overlaps(a, b):
	return a["col"] < b["col"] + b["colspan"] and b["col"] < a["col"] + a["colspan"] and a["row"] < b["row"] + b["rowspan"] and b["row"] < a["row"] + a["rowspan"]


def assert_fits(layout):
	for x in layout["widgets"]:
		assert x["col"] > 1 and x["col"] + x["colspan"] - 1 < layout["cols"] and x["row"] > 1 and x["row"] + x["rowspan"] - 1 < layout["rows"]
		assert 0 <= x["screen"] < layout["screens"]
	ws = layout["widgets"]
	assert not any(a["screen"] == b["screen"] and overlaps(a, b) for i, a in enumerate(ws) for b in ws[i + 1:])


def test_every_default_page_fills_phone_screens_without_scrolling():
	for view, tablet in {**DEFAULT_PAGE_LAYOUTS, **DEFAULT_INFO_LAYOUTS}.items():
		phone = phone_layout(tablet, None, None, INFO_GRID if view.startswith("info:") else None)
		assert {x["id"] for x in phone["widgets"]} == {x["id"] for x in tablet["widgets"]}
		assert_fits(phone)
	assert phone_layout(DEFAULT_PAGE_LAYOUTS["page:pilot"], None)["screens"] == 3


def test_a_tile_larger_than_a_phone_shrinks_to_it():
	phone = phone_layout({"view": "page:p", "widgets": [w("a", 2, 2, 60)]}, None)
	assert_fits(phone)
	assert (phone["widgets"][0]["colspan"], phone["widgets"][0]["rowspan"]) == (PHONE_COLS - 2, PHONE_ROWS - 2)


def test_the_order_of_an_old_phone_arrangement_is_kept():
	tablet = {"view": "page:p", "widgets": [w("a", 2, 2), w("b", 7, 2)]}
	old = {"widgets": {"a": {"col": 2, "row": 9, "colspan": 6, "rowspan": 6}, "b": {"col": 2, "row": 2, "colspan": 4, "rowspan": 4}}}
	phone = phone_layout(tablet, None, old)
	assert [x["id"] for x in phone["widgets"]] == ["b", "a"] and phone["widgets"][1]["colspan"] == 6


def test_a_phone_page_of_its_own_ignores_the_tablet():
	stored = {"widgets": [{**w("x", 2, 2), "screen": 1}], "screens": 2}
	phone = phone_layout({"view": "page:p", "widgets": [w("a", 2, 2)]}, stored)
	assert [x["id"] for x in phone["widgets"]] == ["x"] and phone["screens"] == 2 and phone["cols"] == PHONE_COLS


def test_tablet_layout_marks_widgets_as_buttons():
	assert tablet_layout({"view": "page:p", "cols": 36, "widgets": [w("a", 2, 2)]})["widgets"][0]["kind"] == "button"


def test_save_tablet_takes_size_and_widgets():
	new = save_tablet({"view": "page:p", "cols": 36, "widgets": [w("a", 2, 2)]}, {"cols": 30, "widgets": [w("a", 3, 3)]})
	assert new["cols"] == 30 and new["widgets"][0]["col"] == 3


def test_every_default_page_fits_the_touchscreen_in_all_its_layouts():
	for view, page in {**DEFAULT_PAGE_LAYOUTS, **DEFAULT_INFO_LAYOUTS}.items():
		grid = INFO_GRID if view.startswith("info:") else None
		tablet = tablet_layout(page, grid)
		for device in TOUCH_SIZES:
			touch = touch_layout(tablet, None, device, (), grid)
			assert {x["id"] for x in touch["widgets"]} == {x["id"] for x in tablet["widgets"]} and touch["view"] == view
			assert_fits(touch)
			if grid:
				assert all((x["col"] - 2) % 3 == 0 and (x["row"] - 2) % 3 == 0 for x in touch["widgets"])
	assert touch_layout(DEFAULT_PAGE_LAYOUTS["page:pilot"], None, "edge")["screens"] == 1


def test_the_touchscreen_keeps_an_arrangement_that_fits_and_takes_its_own_first():
	tablet = {"view": "page:p", "widgets": [w("a", 1, 1), w("b", 11, 6)]}
	touch = touch_layout(tablet, None, "edge")
	a, b = touch["widgets"]
	assert (b["col"] - a["col"], b["row"] - a["row"]) == (10, 5) and a["col"] == 14
	half = {"widgets": [{**w("x", 2, 2), "screen": 0}], "screens": 1}
	assert [x["id"] for x in touch_layout(tablet, None, "edge-wide", [None, half])["widgets"]] == ["x"]
	assert touch_layout(tablet, half, "edge")["widgets"][0]["col"] == 2

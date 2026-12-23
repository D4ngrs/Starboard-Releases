import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.action_names import NAMES
from src.button_pages import DEFAULT_PAGE_LAYOUTS, PAGES, page_for_player


def overlaps(a, b):
	return (a["col"] < b["col"] + b["colspan"] and b["col"] < a["col"] + a["colspan"]
		and a["row"] < b["row"] + b["rowspan"] and b["row"] < a["row"] + a["rowspan"])


def test_default_pages_use_known_actions_and_never_overlap():
	for layout in DEFAULT_PAGE_LAYOUTS.values():
		widgets = layout["widgets"]
		assert len({widget["id"] for widget in widgets}) == len(widgets)
		for index, widget in enumerate(widgets):
			assert widget["action_name"] in NAMES
			assert widget["colspan"] == widget["rowspan"]
			for other in widgets[index + 1:]:
				assert not overlaps(widget, other), (widget["id"], other["id"])


def test_default_icons_exist_in_the_pack():
	icons = ROOT / "Icons" / "white"
	if not icons.is_dir():
		return  # the pack is not part of the repo
	for page in PAGES:
		for row in page["rows"]:
			for _, icon in row:
				assert icon is None or (icons / f"{icon}.png").is_file(), icon


def test_page_follows_the_player():
	assert page_for_player("ACTOR_LOCOMOTION_STATE_ON_FOOT", "") == "on_foot"
	assert page_for_player("ACTOR_LOCOMOTION_STATE_EVA", "") == "on_foot"
	assert page_for_player("ACTOR_LOCOMOTION_STATE_SEATED", "ACTOR_CREW_ROLE_PILOT") == "pilot"
	assert page_for_player("ACTOR_LOCOMOTION_STATE_SEATED", "ACTOR_CREW_ROLE_GUNNER") == "turret"
	assert page_for_player("ACTOR_LOCOMOTION_STATE_SEATED", "ACTOR_CREW_ROLE_CREW") == "crew"
	assert page_for_player("ACTOR_LOCOMOTION_STATE_UNSPECIFIED", "") is None


def test_default_buttons_fit_inside_the_panel():
	for layout in DEFAULT_PAGE_LAYOUTS.values():
		for widget in layout["widgets"]:
			assert widget["col"] >= 1 and widget["col"] + widget["colspan"] - 1 <= layout["cols"]
			assert widget["row"] >= 1 and widget["row"] + widget["rowspan"] - 1 <= layout["rows"]

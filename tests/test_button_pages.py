import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "gen")]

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


def test_salvage_mode_has_its_page_in_every_seat():
	seated, salvage = "ACTOR_LOCOMOTION_STATE_SEATED", "ACTOR_OPERATOR_MODE_SALVAGE"
	for role in ("ACTOR_CREW_ROLE_PILOT", "ACTOR_CREW_ROLE_GUNNER", "ACTOR_CREW_ROLE_CREW"):
		assert page_for_player(seated, role, salvage) == "salvage"
	assert page_for_player(seated, "ACTOR_CREW_ROLE_PILOT", "ACTOR_OPERATOR_MODE_FLIGHT") == "pilot"
	assert page_for_player("ACTOR_LOCOMOTION_STATE_ON_FOOT", "", salvage) == "on_foot"


def test_salvage_page_has_every_salvage_action_and_the_way_out():
	from src.button_states import STATE_SOURCES
	actions = [widget["action_name"] for widget in DEFAULT_PAGE_LAYOUTS["page:salvage"]["widgets"]]
	wanted = {action for action in NAMES if action.startswith(("v_salvage_", "tractor_beam_vehicle_"))}
	assert len(wanted) == 16 and wanted <= set(actions)
	source = next(source for source in STATE_SOURCES if source["id"] == "salvage_mode")
	assert actions[0] in source["actions"] and source["leave"]  # pressing it while the mode is on leaves it


def test_default_buttons_fit_inside_the_panel():
	for layout in DEFAULT_PAGE_LAYOUTS.values():
		for widget in layout["widgets"]:
			assert widget["col"] >= 1 and widget["col"] + widget["colspan"] - 1 <= layout["cols"]
			assert widget["row"] >= 1 and widget["row"] + widget["rowspan"] - 1 <= layout["rows"]

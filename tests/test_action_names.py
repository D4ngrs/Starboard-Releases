import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.action_names import NAMES, action_label, group_label


def test_known_actions_get_readable_names():
	assert action_label("v_lights") == "Lights"
	assert action_label("v_toggle_landing_system") == "Landing gear"
	assert group_label("lights_controller") == "Lights"


def test_unknown_actions_fall_back_to_their_id():
	assert action_label("v_new_thing_toggle") == "New thing toggle"
	assert group_label("spaceship_new") == "Spaceship new"


def test_names_are_unique():
	assert len(set(NAMES.values())) == len(NAMES)

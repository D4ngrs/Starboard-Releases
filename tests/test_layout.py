import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.server import load_layout, save_layout


def test_layout_round_trip(tmp_path, monkeypatch):
	layout_path = tmp_path / "layouts.json"
	monkeypatch.setattr("src.server.LAYOUT_PATH", layout_path)
	layout = {
		"view": "flight",
		"widgets": [
			{"id": "gear", "label": "Gear", "action_name": "v_toggle_landing_system", "hold_ms": 0, "col": 1, "row": 1, "colspan": 4, "rowspan": 2},
		],
	}

	saved = save_layout(layout)
	loaded = load_layout("flight")

	assert saved["view"] == "flight"
	assert loaded["widgets"][0]["action_name"] == "v_toggle_landing_system"

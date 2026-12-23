import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from src.client import mock_frames
from src.server import frame_payload


def test_mock_vehicle_states_are_mapped():
	frame = next(mock_frames())
	payload = frame_payload(frame)

	assert payload["vehicle"] is True
	assert payload["vehicle_name"] == "Mock Ship"
	assert payload["gear"] == "VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED"
	assert payload["lights"] is True
	assert payload["engines"] is True
	assert payload["shields"] is True


def test_mock_actor_vitals_are_mapped():
	payload = frame_payload(next(mock_frames()))

	assert payload["hunger"] == 0.62
	assert payload["thirst"] == 0.35
	assert payload["breathable_atmosphere"] is True

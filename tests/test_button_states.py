import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from sc.game.telemetry.v1 import api_pb2, types_pb2
from src.button_states import STATE_SOURCES, frame_states


def frame(**state):
	return api_pb2.TelemetryStreamResponse(vehicle=types_pb2.VehicleFrame(state=types_pb2.VehicleState(**state)))


def test_no_vehicle_means_no_states():
	assert frame_states(api_pb2.TelemetryStreamResponse()) == {}


def test_lights_gear_power_doors_and_master_mode():
	states = frame_states(frame(
		lights_enabled=True,
		flight=types_pb2.VehicleFlight(state=types_pb2.VehicleFlightState(
			gear=types_pb2.VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTING,
		)),
		power=types_pb2.VehiclePowerState(powerplants=True, engines=True, shield_generators=False),
		master_mode=types_pb2.VehicleMasterModeState(mode=types_pb2.VEHICLE_MASTER_MODE_NAVIGATION),
		doors=types_pb2.VehicleDoorState(
			open_state=types_pb2.VehicleDoorState.DOOR_OPEN_STATE_CLOSED,
			lock_state=types_pb2.VehicleDoorState.DOOR_LOCK_STATE_LOCKED,
		),
	))
	assert states["lights"] == "on"
	assert states["gear"] == "retracting"
	assert "vtol" not in states  # not reported: unknown, not "off"
	assert (states["power"], states["engines"], states["shields"], states["weapons"]) == ("on", "on", "off", "off")
	assert states["master_mode"] == "nav"
	assert (states["doors"], states["door_lock"]) == ("closed", "locked")


def test_flight_assists_only_when_the_ship_has_them():
	settings = types_pb2.VehicleFlightSettings(
		ifcs_coupled=types_pb2.Availability(enabled=True, active=False),
		ifcs_esp=types_pb2.Availability(enabled=False, active=False),
	)
	states = frame_states(frame(flight=types_pb2.VehicleFlight(settings=settings)))
	assert states["decoupled"] == "on"
	assert "esp" not in states


def test_decoupled_as_the_game_reports_it():
	# Live (2026-12-20): decoupled arrives as enabled=False, active=False; coupled as enabled=True, active=True.
	def state(enabled, active):
		settings = types_pb2.VehicleFlightSettings(ifcs_coupled=types_pb2.Availability(enabled=enabled, active=active))
		return frame_states(frame(flight=types_pb2.VehicleFlight(settings=settings)))["decoupled"]
	assert state(False, False) == "on"
	assert state(True, True) == "off"


def test_every_source_has_icons_for_its_states_and_unique_actions():
	actions = [action for source in STATE_SOURCES for action in source["actions"]]
	assert len(actions) == len(set(actions))
	for source in STATE_SOURCES:
		assert set(source["active"]) <= set(source["icons"])
		assert set(source.get("moving", [])) <= set(source["icons"])


def test_operator_mode_weapons_assists_and_quantum():
	response = api_pb2.TelemetryStreamResponse(
		actor=types_pb2.ActorFrame(state=types_pb2.ActorState(operator_mode=types_pb2.ACTOR_OPERATOR_MODE_SCANNING)),
		weapons=types_pb2.WeaponsFrame(settings=types_pb2.WeaponsSettings(gimbals_locked=True, use_lag_pips=False)),
		vehicle=types_pb2.VehicleFrame(state=types_pb2.VehicleState(
			flight=types_pb2.VehicleFlight(settings=types_pb2.VehicleFlightSettings(
				ifcs_speed_limiter=types_pb2.Availability(enabled=True, active=True),
				ifcs_g_safe=types_pb2.Availability(enabled=False),
				advanced_hud_enabled_scm=True,
			)),
			quantum_travel=types_pb2.VehicleQuantumTravel(state=types_pb2.QUANTUM_TRAVEL_STATE_TRAVELING),
		)),
	)
	states = frame_states(response)
	assert (states["scan_mode"], states["mining_mode"], states["flight_mode"]) == ("on", "off", "off")
	assert (states["gimbals_locked"], states["pip_lead_lag"]) == ("on", "lead")
	assert states["speed_limiter"] == "on" and "g_safe" not in states
	assert states["advanced_hud"] == "on"  # SCM is the default master mode view
	assert states["quantum_drive"] == "on"


def test_set_only_modes_toggle_back_to_flight():
	scan = next(source for source in STATE_SOURCES if source["id"] == "scan_mode")
	assert scan["actions"] == ["v_set_scan_mode"] and scan["off_action"] == "v_set_flight_mode"


def test_action_icon():
	from src.button_states import action_icon
	assert action_icon("v_lights") == "lights_light-icon"
	assert action_icon("v_invoke_ping") == "flight-radar_ping-icon1"
	assert action_icon("does_not_exist") is None

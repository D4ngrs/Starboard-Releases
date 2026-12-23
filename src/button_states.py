"""State buttons: which telemetry state a button shows, and the SCK3 icon for each state.

A button on the button page can follow one of these sources. Its icon then
changes with the game (lights on/off, gear deployed/retracted, ...), so there
is one button per toggle and no picking of an icon per state.
The SCK3 pack draws "on" as a filled grey tile and "off" as an outline. A
source with one icon for both states gets an accent ring on the page when on.

off_action: some game actions only switch a mode on (v_set_scan_mode). For
those, a press while the mode is already on sends off_action instead, so the
button toggles like the in-game key does.
"""

from sc.game.telemetry.v1 import types_pb2

# id: key in the frame's "states"; actions: game actions that pick this source automatically;
# icons: state value -> icon name; active: states drawn as on; moving: states in transition;
# off_action: action sent instead when a button of this source is pressed while on.


def on_off_source(id, label, actions, on_icon, off_icon=None, **extra):
	return {"id": id, "label": label, "actions": actions,
		"icons": {"on": on_icon, "off": off_icon or on_icon}, "active": ["on"], **extra}


# Operator modes of the seat: (state id, label, set action, icon, telemetry mode).
OPERATOR_MODES = [
	("scan_mode", "Scan mode", "v_set_scan_mode", "vehicles-seat-operator-modes_scan-mode-icon", "ACTOR_OPERATOR_MODE_SCANNING"),
	("mining_mode", "Mining mode", "v_set_mining_mode", "vehicles-seat-operator-modes_mining-mode-icon", "ACTOR_OPERATOR_MODE_MINING"),
	("salvage_mode", "Salvage mode", "v_set_salvage_mode", "vehicles-seat-operator-modes_salvage-mode-icon", "ACTOR_OPERATOR_MODE_SALVAGE"),
	("quantum_mode", "Quantum mode", "v_set_quantum_mode", "vehicles-seat-operator-modes-quantum-mode-icon", "ACTOR_OPERATOR_MODE_QUANTUM_NAVIGATION"),
	("guns_mode", "Guns mode", "v_set_guns_mode", "vehicles-seat-operator-modes_guns-mode-icon", "ACTOR_OPERATOR_MODE_COMBAT"),
	("refuel_mode", "Refuel mode", "v_set_refuel_mode", None, "ACTOR_OPERATOR_MODE_REFUEL"),
]

STATE_SOURCES = [
	{
		"id": "lights", "label": "Lights",
		"actions": ["v_lights", "v_lights_on", "v_lights_off"],
		"icons": {"on": "lights_light-icon-on", "off": "lights_light-icon"},
		"active": ["on"],
	},
	{
		"id": "gear", "label": "Landing gear",
		"actions": ["v_toggle_landing_system", "v_deploy_landing_system", "v_retract_landing_system"],
		"icons": {
			"deployed": "flight-movement_gear-on-icon", "deploying": "flight-movement_gear-on-icon",
			"retracted": "flight-movement_gear-icon", "retracting": "flight-movement_gear-icon",
		},
		"active": ["deployed", "deploying"],
		"moving": ["deploying", "retracting"],
	},
	{
		"id": "vtol", "label": "VTOL",
		"actions": ["v_vtol_toggle", "v_vtol_on", "v_vtol_off"],
		"icons": {
			"deployed": "flight-movement_vtol-mode-on-icon", "deploying": "flight-movement_vtol-mode-on-icon",
			"retracted": "flight-movement_vtol-mode-icon", "retracting": "flight-movement_vtol-mode-icon",
		},
		"active": ["deployed", "deploying"],
		"moving": ["deploying", "retracting"],
	},
	{
		"id": "power", "label": "Power",
		"actions": ["v_power_toggle", "v_power_set_on", "v_power_set_off"],
		"icons": {"on": "flight-power-all-on", "off": "flight-power_power-icon"},
		"active": ["on"],
	},
	{
		"id": "engines", "label": "Engine power",
		"actions": ["v_power_toggle_thrusters", "v_power_set_thrusters_on", "v_power_set_thrusters_off"],
		"icons": {"on": "flight-power-engine-on", "off": "flight-power_engine-icon"},
		"active": ["on"],
	},
	{
		"id": "shields", "label": "Shield power",
		"actions": ["v_power_toggle_shields", "v_power_set_shields_on", "v_power_set_shields_off"],
		"icons": {"on": "flight-power-shield-on", "off": "flight-power_shield-icon"},
		"active": ["on"],
	},
	{
		"id": "weapons", "label": "Weapon power",
		"actions": ["v_power_toggle_weapons", "v_power_set_weapons_on", "v_power_set_weapons_off"],
		"icons": {"on": "flight-power-weapon-on", "off": "flight-power_weapon-icon"},
		"active": ["on"],
	},
	{
		"id": "decoupled", "label": "Decoupled mode",
		"actions": ["v_ifcs_vector_decoupling_toggle", "v_ifcs_vector_decoupling_on", "v_ifcs_vector_decoupling_off"],
		"icons": {"on": "flight-movement_decoupled-mode-on-icon", "off": "flight-movement_decoupled-mode-icon"},
		"active": ["on"],
	},
	{
		"id": "esp", "label": "ESP",
		"actions": ["v_ifcs_toggle_esp"],
		"icons": {"on": "flight-movement_esp-on-icon", "off": "flight-movement_esp-icon"},
		"active": ["on"],
	},
	{
		"id": "master_mode", "label": "Master mode (SCM / NAV)",
		"actions": ["v_master_mode_cycle", "v_master_mode_set_scm", "v_master_mode_set_nav"],
		"icons": {"scm": "flight-movement_scm-mode-icon", "nav": "flight-movement_nav-mode-icon"},
		"active": ["nav"],
	},
	{
		"id": "doors", "label": "Doors",
		"actions": ["v_toggle_all_doors", "v_open_all_doors", "v_close_all_doors"],
		"icons": {"open": "vehicles-cockpit_open-doors-icon", "closed": "vehicles-cockpit_close-doors-icon"},
		"active": ["open"],
	},
	{
		"id": "door_lock", "label": "Door locks",
		"actions": ["v_toggle_all_doorlocks", "v_lock_all_doors", "v_unlock_all_doors"],
		"icons": {"locked": "vehicles-cockpit_lock-doors-icon", "unlocked": "vehicles-cockpit_unlock-doors-icon"},
		"active": ["locked"],
	},
	{
		"id": "light_amplification", "label": "Light amplification",
		"actions": ["v_light_amplification_toggle", "v_light_amplification_on", "v_light_amplification_off"],
		"icons": {"on": "vehicles-seat-operator-modes-light-amplification-LAMP-On", "off": "vehicles-seat-operator-modes-light-amplification-LAMP-Off"},
		"active": ["on"],
	},
	# Flight assists (VehicleFlightSettings; only reported when the ship has them)
	on_off_source("g_safe", "G-safe", ["v_ifcs_toggle_gforce_safety", "v_ifcs_gsafe_on", "v_ifcs_gsafe_off"],
		"flight-movement_g-force-safety-ion-con", "flight-movement_g-force-safety-icon"),
	on_off_source("speed_limiter", "Speed limiter", ["v_ifcs_speed_limiter_toggle", "v_ifcs_speed_limiter_on", "v_ifcs_speed_limiter_off"],
		"flight-movement_speed-limiter"),
	on_off_source("proximity_assist", "Proximity assist", ["v_ifcs_proximity_assist_toggle", "v_ifcs_proximity_assist_on", "v_ifcs_proximity_assist_off"],
		"flight-movement-proximity-assist"),
	on_off_source("gravity_compensation", "Gravity compensation", ["v_ifcs_gravity_compensation_toggle", "v_ifcs_gravity_compensation_on", "v_ifcs_gravity_compensation_off"],
		"flight-movement-gravity-compensation"),
	on_off_source("stability", "Stability assist", ["v_ifcs_stability_toggle", "v_ifcs_stability_on", "v_ifcs_stability_off"], None),
	on_off_source("wind_compensation", "Wind compensation", ["v_ifcs_wind_compensation_toggle", "v_ifcs_wind_compensation_on", "v_ifcs_wind_compensation_off"], None),
	on_off_source("flight_computer", "Flight computer", ["v_ifcs_core_toggle", "v_ifcs_core_on", "v_ifcs_core_off"], None),
	on_off_source("flight_commands", "Flight computer commands", ["v_ifcs_command_toggle", "v_ifcs_command_on", "v_ifcs_command_off"], None),
	on_off_source("advanced_hud", "Advanced HUD", ["v_flight_advanced_hud_toggle", "v_flight_advanced_hud_on", "v_flight_advanced_hud_off"],
		"flight-movement-advanced-hud"),
	# Weapon settings (WeaponsSettings)
	on_off_source("gimbals_locked", "Gimbal lock", ["v_weapon_gimbals_state_toggle", "v_weapon_gimbals_state_set_locked", "v_weapon_gimbals_state_set_unlocked"],
		"vehicles-weapons_gimbal-state-locked-unlocked-toggle-on", "vehicles-weapons_gimbal-state-locked-unlocked-toggle-off"),
	on_off_source("staggered_fire", "Staggered fire", ["v_weapon_staggered_fire_toggle", "v_weapon_staggered_fire_on", "v_weapon_staggered_fire_off"],
		"vehicles-weapons_fire-mode-icon"),
	{
		"id": "pip_lead_lag", "label": "PIP lead / lag",
		"actions": ["v_weapon_pip_toggle_lead_lag", "v_weapon_pip_set_lead", "v_weapon_pip_set_lag"],
		"icons": {"lag": "vehicles-weapons_set-pip-lag_icon", "lead": "vehicles-weapons_set-pip-lead_icon"},
		"active": ["lag"],
	},
	on_off_source("pip_fade", "PIP fade", ["v_weapon_pip_fade_toggle", "v_weapon_pip_fade_on", "v_weapon_pip_fade_off"], None),
	on_off_source("pip_precision_line", "PIP precision line", ["v_weapon_pip_prec_line_toggle", "v_weapon_pip_prec_line_on", "v_weapon_pip_prec_line_off"], None),
	on_off_source("weapon_ui_scale", "Weapon UI scale", ["v_weapon_ui_scale_toggle", "v_weapon_ui_scale_on", "v_weapon_ui_scale_off"], None),
	# Quantum drive: on while spooling or travelling
	on_off_source("quantum_drive", "Quantum drive", ["v_toggle_qdrive_engagement"], "vehicles-seat-operator-modes_qt-mode-icon"),
	# Operator modes: set-only actions that toggle back to flight mode
	*[on_off_source(id, label, [action], icon, off_action="v_set_flight_mode") for id, label, action, icon, _ in OPERATOR_MODES],
	on_off_source("flight_mode", "Flight mode", ["v_set_flight_mode"], "vehicles-seat-operator-modes_flight-mode-icon"),
]

DEPLOYMENT = {
	types_pb2.VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED: "retracted",
	types_pb2.VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYING: "deploying",
	types_pb2.VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED: "deployed",
	types_pb2.VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTING: "retracting",
}
MASTER_MODES = {
	types_pb2.VEHICLE_MASTER_MODE_SCM: "scm",
	types_pb2.VEHICLE_MASTER_MODE_NAVIGATION: "nav",
}
DOOR_OPEN = {
	types_pb2.VehicleDoorState.DOOR_OPEN_STATE_OPENED: "open",
	types_pb2.VehicleDoorState.DOOR_OPEN_STATE_CLOSED: "closed",
}
DOOR_LOCK = {
	types_pb2.VehicleDoorState.DOOR_LOCK_STATE_LOCKED: "locked",
	types_pb2.VehicleDoorState.DOOR_LOCK_STATE_UNLOCKED: "unlocked",
}


def on_off(value):
	return "on" if value else "off"


def assist(states, key, availability):
	"""Availability: enabled = the ship has it, active = it is on. Not on the ship: unknown."""
	if availability.enabled:
		states[key] = on_off(availability.active)


QUANTUM_ACTIVE = {types_pb2.QUANTUM_TRAVEL_STATE_ALIGNING, types_pb2.QUANTUM_TRAVEL_STATE_TRAVELING}


def frame_states(frame):
	"""State id -> value for every source the frame reports. A missing source means unknown."""
	states = {}
	if frame.HasField("actor") and frame.actor.state.HasField("operator_mode"):
		mode = types_pb2.ActorOperatorMode.Name(frame.actor.state.operator_mode)
		for id, _, _, _, telemetry_mode in OPERATOR_MODES:
			states[id] = on_off(mode == telemetry_mode)
		states["flight_mode"] = on_off(mode == "ACTOR_OPERATOR_MODE_FLIGHT")
	if frame.HasField("weapons") and frame.weapons.HasField("settings"):
		weapons = frame.weapons.settings
		states["gimbals_locked"] = on_off(weapons.gimbals_locked)
		states["staggered_fire"] = on_off(weapons.staggered_fire)
		states["pip_lead_lag"] = "lag" if weapons.use_lag_pips else "lead"
		states["pip_fade"] = on_off(weapons.use_fading_pips)
		states["pip_precision_line"] = on_off(weapons.precision_lines)
		states["weapon_ui_scale"] = on_off(weapons.magnified_ui)
	if not frame.HasField("vehicle"):
		return states
	vehicle = frame.vehicle.state
	states["lights"] = on_off(vehicle.lights_enabled)
	if vehicle.HasField("flight"):
		flight = vehicle.flight
		if flight.state.HasField("gear") and flight.state.gear in DEPLOYMENT:
			states["gear"] = DEPLOYMENT[flight.state.gear]
		if flight.state.HasField("vtol") and flight.state.vtol in DEPLOYMENT:
			states["vtol"] = DEPLOYMENT[flight.state.vtol]
		if flight.HasField("settings"):
			settings = flight.settings
			# Availability: enabled = the ship has it, active = it is on.
			# Except coupled: every ship has it, and the game sends decoupled as enabled=False (checked live).
			if settings.HasField("ifcs_coupled"):
				states["decoupled"] = on_off(not (settings.ifcs_coupled.enabled and settings.ifcs_coupled.active))
			assist(states, "esp", settings.ifcs_esp)
			assist(states, "g_safe", settings.ifcs_g_safe)
			assist(states, "speed_limiter", settings.ifcs_speed_limiter)
			assist(states, "proximity_assist", settings.ifcs_proximity_assist)
			assist(states, "gravity_compensation", settings.ifcs_gravity_compensation)
			assist(states, "stability", settings.ifcs_stability)
			assist(states, "wind_compensation", settings.ifcs_wind_compensation)
			assist(states, "flight_computer", settings.ifcs_core)
			assist(states, "flight_commands", settings.ifcs_command_behaviour)
			states["light_amplification"] = on_off(settings.flight_light_amplification)
	if vehicle.HasField("power"):
		power = vehicle.power
		states["power"] = on_off(power.powerplants)
		states["engines"] = on_off(power.engines)
		states["shields"] = on_off(power.shield_generators)
		states["weapons"] = on_off(power.weapons)
	if vehicle.HasField("master_mode") and vehicle.master_mode.mode in MASTER_MODES:
		states["master_mode"] = MASTER_MODES[vehicle.master_mode.mode]
	if vehicle.HasField("flight") and vehicle.flight.HasField("settings"):
		# The advanced HUD is set per master mode: show the one in use.
		settings = vehicle.flight.settings
		nav = states.get("master_mode") == "nav"
		states["advanced_hud"] = on_off(settings.advanced_hud_enabled_nav if nav else settings.advanced_hud_enabled_scm)
	if vehicle.HasField("quantum_travel"):
		states["quantum_drive"] = on_off(vehicle.quantum_travel.state in QUANTUM_ACTIVE)
	if vehicle.HasField("doors"):
		if vehicle.doors.open_state in DOOR_OPEN:
			states["doors"] = DOOR_OPEN[vehicle.doors.open_state]
		if vehicle.doors.lock_state in DOOR_LOCK:
			states["door_lock"] = DOOR_LOCK[vehicle.doors.lock_state]
	return states


def _off_icon(source):
	icons = source["icons"]
	off = next((name for state, name in icons.items() if state not in source["active"] and name), None)
	return off or next((name for name in icons.values() if name), None)


def action_icon(action_name):
	"""An icon for an action in the add-button library: its state's off icon, else a default page's icon."""
	for source in STATE_SOURCES:
		if action_name in source["actions"]:
			icon = _off_icon(source)
			if icon:
				return icon
	from src.button_pages import PAGES  # late: button_pages is the higher-level module
	for page in PAGES:
		for row in page["rows"]:
			for action, icon in row:
				if action == action_name and icon:
					return icon
	return None

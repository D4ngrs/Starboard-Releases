"""Button pages: one page of buttons per player state, and the default buttons on each.

The button page follows the game: on foot it shows the on-foot page, in a
pilot seat the pilot page, and so on. Each page is stored as its own layout
("page:<id>") in layouts.json; a page that was never edited uses its defaults.
"""

from src.action_names import action_label

PAGE_PREFIX = "page:"
TILE = 4  # cells per side of a default button (24 px cells: 96 px)
GAP = 1  # cells between buttons
PER_ROW = 7
MARGIN = 1  # free cells around the buttons
PANEL_COLS = 2 * MARGIN + PER_ROW * (TILE + GAP) - GAP  # 36 cells: 864 px
PANEL_ROWS = 21  # 504 px: four rows of buttons plus margins

# (action, icon) per button, in rows. icon None: the button's state picks it
# (see button_states.py). The icons come from the SCK3 pack in Icons/.
PAGES = [
	{
		"id": "on_foot", "label": "On foot",
		"rows": [
			[("mobiglas", "mobiglass_mobiglass"), ("v_starmap", "starmap"), ("pc_pit_inventory", "mobiglass_inventory2"),
			 ("toggleEquipHelmet", "on-foot-all-helmet-toggle"), ("toggle_flashlight", "on-foot-all_flashlight--icon"),
			 ("visor_wipe", "on-foot-all_wipe-visor")],
			[("emote_wave", "social-emote_wave-icon"), ("emote_salute", "social-emote_salut-icon"),
			 ("emote_point", "social-emote_point-icon"), ("emote_agree", "social-emote_agree-icon"),
			 ("emote_disagree", "social-emote_disagree-icon"), ("emote_come", "social-emote_come-icon"),
			 ("emote_wait", "social-emote_wait-icon")],
			[("emote_cheer", "social-emote_cheer-icon"), ("emote_clap", "social-emote_clap-icon"),
			 ("emote_laugh", "social-emote_laugh-icon"), ("emote_dance", "social-emote_dance-icon"),
			 ("emote_sit", "social-emote_sit-icon"), ("emote_atease", "social-emote_at-ease-icon")],
		],
	},
	{
		"id": "pilot", "label": "Pilot",
		"rows": [
			[("v_flightready", "flight-power_flightsysready"), ("v_power_toggle", None), ("v_power_toggle_thrusters", None),
			 ("v_power_toggle_shields", None), ("v_power_toggle_weapons", None), ("v_lights", None),
			 ("v_light_amplification_toggle", None)],
			[("v_toggle_landing_system", None), ("v_vtol_toggle", None), ("v_master_mode_cycle", None),
			 ("v_ifcs_vector_decoupling_toggle", None), ("v_ifcs_toggle_esp", None),
			 ("v_ifcs_toggle_gforce_safety", "flight-movement_g-force-safety-icon"),
			 ("v_ifcs_speed_limiter_toggle", "flight-movement_speed-limiter")],
			[("v_set_quantum_mode", "vehicles-seat-operator-modes-quantum-mode-icon"),
			 ("v_toggle_qdrive_engagement", "vehicles-seat-operator-modes_qt-mode-icon"),
			 ("v_atc_request", "flight-movement_request-landing-icon"), ("v_toggle_docking_request", "flight-docking_dock-icon"),
			 ("v_invoke_ping", "flight-radar_ping-icon1"), ("v_set_scan_mode", "vehicles-seat-operator-modes_scan-mode-icon"),
			 ("v_target_hail", "flight-target-hailing_hail-icon")],
			[("v_toggle_all_doors", None), ("v_toggle_all_doorlocks", None),
			 ("v_weapon_gimbals_state_toggle", "vehicles-weapons_gimbal-state-locked-unlocked-toggle-off"),
			 ("v_emergency_exit", "vehicles-seat-operator-modes_emergencyexit-icon"),
			 ("v_eject", "vehicles-seat-operator-modes_eject-icon"), ("v_self_destruct", "vehicles-cockpit_self-destruct")],
		],
	},
	{
		"id": "crew", "label": "Crew seat",
		"rows": [
			[("v_power_toggle", None), ("v_power_toggle_thrusters", None), ("v_power_toggle_shields", None),
			 ("v_power_toggle_weapons", None), ("v_lights", None), ("v_light_amplification_toggle", None),
			 ("v_operator_mode_cycle_forward", "vehicles-seat-operator-modes_cycle-operator-mode")],
			[("v_set_scan_mode", "vehicles-seat-operator-modes_scan-mode-icon"), ("v_invoke_ping", "flight-radar_ping-icon1"),
			 ("v_set_guns_mode", "vehicles-seat-operator-modes_guns-mode-icon"),
			 ("v_set_mining_mode", "vehicles-seat-operator-modes_mining-mode-icon"),
			 ("v_set_salvage_mode", "vehicles-seat-operator-modes_salvage-mode-icon"),
			 ("v_toggle_all_doors", None), ("v_toggle_all_doorlocks", None)],
			[("v_enter_remote_turret_1", "vehicles-seat-operator-modes_remote-turret1-icon"),
			 ("v_enter_remote_turret_2", "vehicles-seat-operator-modes_remote-turret2-icon"),
			 ("v_enter_remote_turret_3", "vehicles-seat-operator-modes_remote-turret3-icon"),
			 ("v_emergency_exit", "vehicles-seat-operator-modes_emergencyexit-icon"),
			 ("v_eject", "vehicles-seat-operator-modes_eject-icon")],
		],
	},
	{
		"id": "turret", "label": "Turret",
		"rows": [
			[("v_weapon_gimbals_state_toggle", "vehicles-weapons_gimbal-state-locked-unlocked-toggle-off"),
			 ("v_weapon_staggered_fire_toggle", "vehicles-weapons_fire-mode-icon"),
			 ("v_weapon_pip_toggle_lead_lag", "vehicles-weapons_pip_toggle_lead_lag_icon"),
			 ("v_light_amplification_toggle", None),
			 ("v_operator_mode_cycle_forward", "vehicles-seat-operator-modes_cycle-operator-mode"),
			 ("v_emergency_exit", "vehicles-seat-operator-modes_emergencyexit-icon")],
		],
	},
	{
		# The seat's salvage mode, for pilot and crew alike. The first button leaves it; the last rows fly the ship.
		"id": "salvage", "label": "Salvage",
		"rows": [
			[("v_set_salvage_mode", "vehicles-seat-operator-modes_salvage-mode-icon"),
			 ("v_salvage_focus_all_heads", "vehicles-salvage_focus-all-salvage-heads"),
			 ("v_salvage_focus_left", "vehicles-salvage_focus-left-salvage-heads"),
			 ("v_salvage_focus_right", "vehicles-salvage_focus-right-salvage-heads"),
			 ("v_salvage_focus_fracture", "vehicles-salvage_focus-fracture-tool"),
			 ("v_salvage_focus_disintegrate", "vehicles-salvage_focus-disintegration-tool")],
			[("v_salvage_toggle_gimbal_mode", "vehicles-salvage_gimball-icon"),
			 ("v_salvage_reset_gimbal", "vehicles-salvage_salvage-gimball-reset"),
			 ("v_salvage_decrease_beam_spacing", "vehicles-salvage_decrease-beam-spacing-icon"),
			 ("v_salvage_increase_beam_spacing", "vehicles-salvage_increase-beam-spacing-icon"),
			 ("v_salvage_toggle_beam_spacing_axis", "vehicles-salvage_salvage-beam-axis-toggle-icon"),
			 ("tractor_beam_vehicle_decrease_distance", "vehicles-salvage_decrease-beam-distance-text"),
			 ("tractor_beam_vehicle_increase_distance", "vehicles-salvage_increase-beam-distance-text")],
			[("v_salvage_cycle_modifiers_focused", "vehicles-salvage_cycle-focused-modifiers-icon"),
			 ("v_salvage_cycle_modifiers_left", "vehicles-salvage_cycle-left-modifiers-icon"),
			 ("v_salvage_cycle_modifiers_right", "vehicles-salvage_cycle-right-modifiers-icon"),
			 ("v_salvage_cycle_modifiers_structural", "vehicles-salvage_cycle-structure-modifiers-icon"),
			 ("v_invoke_ping", "flight-radar_ping-icon1"), ("v_set_scan_mode", "vehicles-seat-operator-modes_scan-mode-icon"),
			 ("v_lights", None)],
			[("v_ifcs_vector_decoupling_toggle", None), ("v_ifcs_speed_limiter_toggle", "flight-movement_speed-limiter"),
			 ("v_master_mode_cycle", None), ("v_toggle_landing_system", None), ("v_vtol_toggle", None),
			 ("v_toggle_all_doors", None), ("v_toggle_all_doorlocks", None)],
		],
	},
]

# Easy to hit by accident and costly: these fire on release, so sliding off cancels.
RELEASE_ACTIONS = {"v_self_destruct", "v_eject", "v_emergency_exit"}


def default_layout(page):
	"""The page's default buttons as a layout: square tiles in rows, never overlapping."""
	widgets = []
	for row_index, row in enumerate(page["rows"]):
		for col_index, (action, icon) in enumerate(row[:PER_ROW]):
			widget = {
				"id": f"{page['id']}_{action}",
				"label": action_label(action),
				"action_name": action,
				"hold_ms": 0,
				"fire_on": "release" if action in RELEASE_ACTIONS else "press",
				"col": 1 + MARGIN + col_index * (TILE + GAP),
				"row": 1 + MARGIN + row_index * (TILE + GAP),
				"colspan": TILE,
				"rowspan": TILE,
			}
			if icon:
				widget["icon"] = icon
			widgets.append(widget)
	return {"view": PAGE_PREFIX + page["id"], "widgets": widgets, "cols": PANEL_COLS, "rows": PANEL_ROWS}


DEFAULT_PAGE_LAYOUTS = {PAGE_PREFIX + page["id"]: default_layout(page) for page in PAGES}


def page_list():
	return [{"id": page["id"], "label": page["label"], "view": PAGE_PREFIX + page["id"]} for page in PAGES]


def page_for_player(locomotion, crew_role, operator_mode=None):
	"""Which page fits the player now, or None to keep the current one (no actor data)."""
	if locomotion in ("ACTOR_LOCOMOTION_STATE_ON_FOOT", "ACTOR_LOCOMOTION_STATE_EVA"):
		return "on_foot"
	if locomotion == "ACTOR_LOCOMOTION_STATE_SEATED":
		if operator_mode == "ACTOR_OPERATOR_MODE_SALVAGE":
			return "salvage"
		if crew_role == "ACTOR_CREW_ROLE_PILOT":
			return "pilot"
		if crew_role == "ACTOR_CREW_ROLE_GUNNER":
			return "turret"
		return "crew"
	return None

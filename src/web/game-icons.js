// Game icons for buttons: the game's own single-colour SVGs (src/web/sc-icons/, copied from the player's install by
// scripts/extract_icons.py) in place of the SCK3 pack's PNGs. A button keeps its SCK3 icon where the game has none,
// and every button keeps it when the game icons aren't extracted. The game icon takes the button's state colour.

/** By button state source and state value; one name for all values means the colour alone shows the state. */
export const STATE_ICONS = {
	// Gear (user, 2026-12-20): wheel without arrow when down, arrow up when up or raising, arrow down when lowering.
	gear: { deployed: "landing-gear-none", deploying: "landing-gear", retracted: "landing-gear-up", retracting: "landing-gear-up" },
	lights: "light",
	vtol: "vtol",
	// Power panel icons (user, 2026-12-20)
	power: "generator",
	engines: "thrust",
	shields: "shield-power",
	weapons: "weapons-power",
	decoupled: "coupled",
	esp: "esp",
	master_mode: { scm: "mode-scm", nav: "mode-nav" },
	doors: { open: "door-open", closed: "door-closed" },
	door_lock: { locked: "door-locked", unlocked: "door-unlocked" },
	g_safe: "g-limiter",
	speed_limiter: "speed-limiter",
	gravity_compensation: "gravity-comp",
	quantum_drive: "jump-drive",
	scan_mode: "scanning",
	mining_mode: "mining",
	salvage_mode: "salvage",
	guns_mode: "guns",
	quantum_mode: "quantum-travel",
	flight_mode: "flight",
	gimbals_locked: { on: "gimbal-lock", off: "gimbal-free" },
	staggered_fire: "firemode-burst",
};

/** By SCK3 icon name, for buttons whose icon was chosen (or saved from a default page) rather than set by a state. */
export const ALIASES = {
	"lights_light-icon-on": "light", "lights_light-icon": "light",
	"flight-movement_gear-on-icon": "landing-gear-none", "flight-movement_gear-icon": "landing-gear-up",
	"flight-movement_vtol-mode-on-icon": "vtol", "flight-movement_vtol-mode-icon": "vtol",
	"flight-power-all-on": "generator", "flight-power_power-icon": "generator",
	"flight-power-engine-on": "thrust", "flight-power_engine-icon": "thrust",
	"flight-power-shield-on": "shield-power", "flight-power_shield-icon": "shield-power",
	"flight-power-weapon-on": "weapons-power", "flight-power_weapon-icon": "weapons-power",
	"flight-movement_decoupled-mode-on-icon": "coupled", "flight-movement_decoupled-mode-icon": "coupled",
	"flight-movement_esp-on-icon": "esp", "flight-movement_esp-icon": "esp",
	"flight-movement_scm-mode-icon": "mode-scm", "flight-movement_nav-mode-icon": "mode-nav",
	"vehicles-cockpit_open-doors-icon": "door-open", "vehicles-cockpit_close-doors-icon": "door-closed",
	"vehicles-cockpit_lock-doors-icon": "door-locked", "vehicles-cockpit_unlock-doors-icon": "door-unlocked",
	"flight-movement_g-force-safety-icon": "g-limiter", "flight-movement_g-force-safety-ion-con": "g-limiter",
	"flight-movement_speed-limiter": "speed-limiter",
	"flight-movement-gravity-compensation": "gravity-comp",
	"vehicles-seat-operator-modes_qt-mode-icon": "jump-drive",
	"vehicles-seat-operator-modes-quantum-mode-icon": "quantum-travel",
	"vehicles-seat-operator-modes_scan-mode-icon": "scanning",
	"vehicles-seat-operator-modes_mining-mode-icon": "mining",
	"vehicles-seat-operator-modes_salvage-mode-icon": "salvage",
	"vehicles-seat-operator-modes_guns-mode-icon": "guns",
	"vehicles-seat-operator-modes_flight-mode-icon": "flight",
	"vehicles-seat-operator-modes_remote-turret1-icon": "turret",
	"vehicles-seat-operator-modes_remote-turret2-icon": "turret",
	"vehicles-seat-operator-modes_remote-turret3-icon": "turret",
	"vehicles-seat-operator-modes_emergencyexit-icon": "exit",
	"vehicles-weapons_gimbal-state-locked-unlocked-toggle-on": "gimbal-lock",
	"vehicles-weapons_gimbal-state-locked-unlocked-toggle-off": "gimbal-free",
	"vehicles-weapons_fire-mode-icon": "firemode-burst",
	"vehicles-salvage_focus-all-salvage-heads": "salvage-tool",
	"vehicles-salvage_focus-left-salvage-heads": "salvage-tool-left",
	"vehicles-salvage_focus-right-salvage-heads": "salvage-tool-right",
	"vehicles-salvage_focus-fracture-tool": "salvage-fracture",
	"vehicles-salvage_focus-disintegration-tool": "salvage-disintegrate",
	"vehicles-salvage_gimball-icon": "gimbal-lock",
	"vehicles-salvage_salvage-gimball-reset": "gimbal-free",
	"vehicles-salvage_decrease-beam-spacing-icon": "beam-closer",
	"vehicles-salvage_increase-beam-spacing-icon": "beam-wider",
	"vehicles-salvage_salvage-beam-axis-toggle-icon": "tractor-rotate",
	"vehicles-salvage_decrease-beam-distance-text": "tractor-pull",
	"vehicles-salvage_increase-beam-distance-text": "tractor-push",
	"vehicles-salvage_cycle-focused-modifiers-icon": "salvage-efficiency",
	"vehicles-salvage_cycle-left-modifiers-icon": "salvage-efficiency-left",
	"vehicles-salvage_cycle-right-modifiers-icon": "salvage-efficiency-right",
	"vehicles-salvage_cycle-structure-modifiers-icon": "salvage-cutter",
	"flight-radar_ping-icon1": "radar",
	"flight-movement_request-landing-icon": "ship-landing",
	"starmap": "starmap",
	"on-foot-all-helmet-toggle": "helmet",
	"mobiglass_inventory2": "inventory",
	"mobiglass_mobiglass": "mobiglas",
};

export const GAME = "sc:";  // prefix of a game icon name, as widgetIconName returns it

/** The game icon for a button showing `sck3Name` in state `value` of `sourceId`, or null to keep the SCK3 icon. */
export function gameIcon(sck3Name, sourceId, value) {
	const byState = sourceId && STATE_ICONS[sourceId];
	const name = typeof byState === "string" ? byState : byState && byState[value] || ALIASES[sck3Name];
	return name ? GAME + name : null;
}

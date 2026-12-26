// Made-up ship values for edit mode: ship tiles show what they look like in a ship, so they can be sized
// and placed while the player is on foot. Never shown outside edit mode.

import { sampleGraph } from "./graph.js";
import { sampleFps } from "./performance-tile.js";

const SAMPLE_SHIP = {
	name: "Sample ship", manufacturer: null, health: 0.94, shield_level: 0.85, shield_faces: [1, 0.9, 0.72, 0.55],
	hydrogen_fuel: 0.78, quantum_fuel: 0.62, warnings: [], type: "spaceship",
	boost: { engaged: false, output: 0, reserves: 0.83, critical: false },
	power: { powerplants: true, engines: true, weapons: true, coolers: true, life_support: true, gravity_generators: false,
		sensors: true, shield_generators: true, shield_emitters: true },
	mode: { mode: "scm", spooled: true },
	lights: ["pwr", "wpn", "thr", "shld", "cool", "qdrv", "radr", "prox", "hit", "misl"].map(id => ({
		id, state: id === "prox" ? "minor" : id === "cool" ? "off" : "nominal", flashing: false })),
};
const SAMPLE_FLIGHT = { heading: 42, speed: 186, altitude: 1240, radar_altitude: 310, climb: 4.2, g: 1.3, g_peak: 4.8,
	gear: "retracted", vtol: null, landed: false,
	assists: { coupled: true, cruise: false, esp: true, g_safe: null, speed_limiter: true, proximity_assist: false, gravity_compensation: true } };
const SAMPLE_QUANTUM = { state: "idle", spool: 0.6, calibration: 0.35, destination: "Sample destination", eta_seconds: null, remaining_m: null };
const SAMPLE_WEAPONS = {
	group: null,
	weapons: [{ name: "Sample Laser Cannon S3", maker: "Sample", type: "Laser Cannon", size: 3, count: 2, ready: 2, powered: 2, in_group: 2 },
		{ name: "Sample Repeater S2", maker: "Sample", type: "Repeater", size: 2, count: 2, ready: 1, powered: 2, in_group: 2 }],
	countermeasures: { decoy: 18, noise: 6 },
};

const SAMPLE_PERFORMANCE = { fps: 72, frame_ms: 13.9, main_ms: 11.4, render_ms: 8.9, gpu_ms: 12.9, vram_used_mb: 9400, vram_budget_mb: 15200,
	ping_ms: 38, loss_percent: 0.2, in_bps: 310000, out_bps: 74000, server_fps: 27, server_max_ms: 48, hitches: 1, shard: "Sample shard" };

/** The telemetry info with sample performance values while the game sends none (its telemetry debug info is off). */
export function withSamplePerformance(info) {
	if (info && info.performance) return { info, sample: false };
	return { info: { ...(info || {}), performance: { ...SAMPLE_PERFORMANCE }, fps_graph: sampleFps() }, sample: true };
}

/** The telemetry info with a sample contract while none is tracked. */
export function withSampleContract(info) {
	if (info && info.contract) return { info, sample: false };
	const contract = { title: "Sample contract", giver: "Sample giver", objective: "Deliver 4 boxes to the freight elevator", done: 1, total: 3, ends_at_unix_ms: Date.now() + 42 * 60000 };
	return { info: { ...(info || {}), contract }, sample: true };
}

/** The telemetry info with a sample scan and rock where there are none. */
export function withSampleScan(info) {
	const sample = {
		scan: { signature: 12000, matches: [{ name: "Hand mining", count: 4 }, { name: "Ground vehicle", count: 3 }, { name: "Salvage panels", count: 6 }] },
		rock: { name: "Hephaestanite", mass: 27519, resistance: 24, instability: 168.58 },
	};
	const live = info || {};
	return { info: { ...live, scan: live.scan || sample.scan, rock: live.rock || sample.rock }, sample: !live.scan || !live.rock };
}

/** The telemetry info with a sample ship and flight when the player isn't in a ship.
 * Returns { info, sample }: sample tells whether the ship values are made up. */
export function withSampleShip(info) {
	if (info && info.ship && info.ship.name) return { info, sample: false };
	return {
		info: { you: {}, contract: null, ...(info || {}), ship: structuredClone(SAMPLE_SHIP), flight: structuredClone(SAMPLE_FLIGHT),
			graph: sampleGraph(), quantum: { ...SAMPLE_QUANTUM }, weapons: structuredClone(SAMPLE_WEAPONS) },
		sample: true,
	};
}

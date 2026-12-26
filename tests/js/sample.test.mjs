// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { withSampleContract, withSamplePerformance, withSampleShip } from "../../src/web/sample.js";

// Not in a ship: a made-up ship and flight, marked as sample; the player's own data stays.
const onFoot = { you: { health: 0.9 }, ship: { name: null, hydrogen_fuel: null }, flight: null };
let out = withSampleShip(onFoot);
assert.equal(out.sample, true);
assert.ok(out.info.ship.name && out.info.ship.hydrogen_fuel > 0 && out.info.ship.quantum_fuel > 0);
assert.equal(out.info.ship.shield_faces.length, 4);
assert.ok(out.info.flight && typeof out.info.flight.speed === "number" && typeof out.info.flight.heading === "number");
assert.equal(out.info.you.health, 0.9);
// The ship-system tiles get sample data too: quantum spooling, weapons, countermeasures, power, mode, lights, boost.
assert.ok(out.info.quantum && out.info.quantum.spool > 0);
assert.ok(out.info.weapons.weapons.length && out.info.weapons.countermeasures.decoy > 0);
assert.ok(out.info.ship.power.engines && out.info.ship.mode.mode && out.info.ship.boost.reserves > 0);
assert.equal(out.info.ship.lights.length, 10);
assert.ok(out.info.ship.lights.some(light => light.state === "minor"));
assert.ok(out.info.flight.g_peak > out.info.flight.g);
assert.equal(onFoot.ship.name, null);  // the real data is not changed

// No telemetry at all works too.
assert.equal(withSampleShip(null).sample, true);

// In a ship (even with engines off): the real values.
const seated = { you: {}, ship: { name: "Gladius", hydrogen_fuel: null }, flight: { speed: 0 } };
out = withSampleShip(seated);
assert.equal(out.sample, false);
assert.equal(out.info, seated);

// Performance: samples only while the game sends none; every value the server sends has one (src/info_payload.py).
for (const none of [null, { ...onFoot, performance: null }]) {
	out = withSamplePerformance(none);
	assert.ok(out.sample && Object.values(out.info.performance).every(value => value != null));
}
assert.equal(out.info.you.health, 0.9);
assert.deepEqual(Object.keys(out.info.performance).sort(), ["fps", "frame_ms", "gpu_ms", "hitches", "in_bps", "loss_percent", "main_ms", "out_bps", "ping_ms", "render_ms", "server_fps", "server_max_ms", "shard", "vram_budget_mb", "vram_used_mb"]);
const measured = { performance: { fps: 60 } };
assert.deepEqual(withSamplePerformance(measured), { info: measured, sample: false });

// A contract while none is tracked; every value the server sends has one.
out = withSampleContract(onFoot);
assert.ok(out.sample && ["title", "giver", "objective", "done", "total", "ends_at_unix_ms"].every(key => out.info.contract[key]) && out.info.you === onFoot.you);
assert.equal(withSampleContract({ contract: { title: "Mine" } }).sample, false);
console.log("sample ok");

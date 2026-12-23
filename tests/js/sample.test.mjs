// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { withSampleShip } from "../../src/web/sample.js";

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
console.log("sample ok");

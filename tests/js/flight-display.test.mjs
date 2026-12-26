// Run by tests/test_snap_js.py with Node: the flight display's rules, and its drawings at every size and design.
import assert from "node:assert/strict";
import { brief, climbAngle, DISPLAY_PARTS, displayOptions, displayValues, drawDisplay, setDisplay, spanFor, tooLow, turned } from "../../src/web/flight-display.js";
import { DESIGN_IDS, setDesign } from "../../src/web/gauges.js";
import { wideModel } from "../../src/web/overlay-logic.js";
import { displaySvg } from "../../src/web/overlay-display.js";
import { tileOptions } from "../../src/web/overlay-tiles.js";

const FLIGHT = { heading: 259, speed: 134, altitude: 642, radar_altitude: 522, climb: 12, g: 1.2, g_peak: 4.1, gear: "retracted", landed: false,
	assists: { coupled: true, esp: true, g_safe: true, speed_limiter: false } };
const LOW = { ...FLIGHT, altitude: 142, radar_altitude: 22, climb: -12 };

// Too low: by height and sink rate together; quiet with the gear out, landed, in space, climbing
assert.deepEqual([FLIGHT, LOW, { ...LOW, gear: "deployed" }, { ...LOW, gear: "deploying" }, { ...LOW, landed: true }, { ...LOW, radar_altitude: null }, { ...LOW, climb: 5 }, { ...LOW, climb: -0.5 }, { ...LOW, gear: null }]
	.map(flight => tooLow(flight, 8)), [false, true, false, false, false, false, false, false, true]);
assert.equal(tooLow({ ...LOW, radar_altitude: 2000, climb: -400 }, 8), true);  // a dive from high up
{
	const memory = {}, at = radar_altitude => tooLow({ ...LOW, radar_altitude, climb: -10 }, 8, memory);
	assert.deepEqual([at(85), at(79), at(85), at(105), at(85)], [false, true, true, false, false]);  // doesn't flicker at the limit
}
assert.deepEqual([climbAngle({ speed: 100, climb: 50 }), climbAngle({ speed: 1, climb: 1 }), climbAngle({ speed: 50, climb: -60 })].map(angle => angle && Math.round(angle)), [30, null, -90]);
assert.deepEqual([999.4, 9999, 12345, 120000, 1.23e6, -0.2, -350].map(brief), ["999", "9999", "12.3k", "120k", "1.2M", "0", "-350"]);
assert.deepEqual([359.7, -10, 720].map(turned), [0, 350, 0]);
{
	const spans = [[200, 100], [1000, 500], [5000, Infinity]], memory = {};
	assert.deepEqual([90, 110, 90, 70, 3000, 450, 300].map(value => spanFor(spans, value, memory)), [200, 1000, 1000, 200, 5000, 5000, 1000]);
	for (const ground of [5, 90, 400, 2000, 9000, 40000]) {  // the ground is on the scale at any height above it
		const values = displayValues({ ...FLIGHT, altitude: ground + 3000, radar_altitude: ground }, { unit: "ms", warn: 8 });
		assert.ok(ground <= values.heightSpan / 2, String(ground));
	}
}
// Settings: defaults aren't stored, nonsense falls back
{
	const widget = { display: { warn: 3, unit: "kmh" } };
	assert.deepEqual(displayOptions(widget), { unit: "kmh", warn: 8, range: 30 });
	setDisplay(widget, "warn", 15);
	setDisplay(widget, "unit", "ms");
	assert.deepEqual(widget.display, { warn: 15 });
	setDisplay(widget, "warn", 8);
	assert.equal(widget.display, undefined);
}

// Drawn at every size: nothing broken, and no text outside
const ALL = Object.fromEntries(DISPLAY_PARTS.map(part => [part.key, true])), ship = { hydrogen_fuel: 0.43, quantum_fuel: 0.12 };
const CASES = [FLIGHT, LOW, { ...FLIGHT, speed: 0, climb: 0, landed: true, radar_altitude: 0 }, { ...FLIGHT, altitude: null, radar_altitude: null, g: null, speed: 180000 },
	{ ...FLIGHT, altitude: -40, radar_altitude: 60 }, { ...FLIGHT, altitude: 1.2e6, radar_altitude: 1.2e6, heading: 0, speed: 1234, climb: -900 }, { ...FLIGHT, assists: {} }];
const broken = /NaN|undefined|Infinity|null|—/;
for (const design of DESIGN_IDS) {
	setDesign(design);
	for (const [width, height] of [[106, 106], [178, 106], [250, 178], [394, 178], [250, 394], [394, 394], [826, 394], [826, 826]]) for (const flight of CASES) {
		for (const show of [ALL, { ...ALL, text: false }, { ...ALL, angle: false, low: false, ground: false }, { text: true, speed: true }, { heading: true }, {}]) {
			const html = drawDisplay({ width, height, flight, ship, options: displayOptions({}), show, icon: name => `<i>${name}</i>` });
			assert.ok(!broken.test(html), `${design} ${width}x${height}: ${html.match(broken)}`);
			for (const [, w, h] of html.matchAll(/ width="(-?[\d.]+)" height="(-?[\d.]+)"/g)) assert.ok(w >= 0 && h >= 0);
			let depth = 0;  // texts of the drawing itself; those inside a scale are cut off there
			for (const [tag, x, y, , anchor, text] of html.matchAll(/<svg[^>]*>|<\/svg>|<text x="(-?[\d.]+)" y="(-?[\d.]+)" font-size="([\d.]+)"[^>]*text-anchor="(\w+)">([^<]*)/g)) {
				if (tag.startsWith("<svg")) depth++;
				else if (tag === "</svg>") depth--;
				else if (depth === 1) assert.ok(x >= 0 && x <= width && y >= 0 && y <= height, `${design} ${width}x${height} "${text}" at ${x} ${y} ${anchor}`);
			}
		}
	}
}
setDesign("glass");
{
	const draw = (flight, show = ALL) => drawDisplay({ width: 394, height: 394, flight, ship, options: displayOptions({}), show });
	assert.deepEqual([FLIGHT, LOW].map(flight => draw(flight).includes(">Too low<")), [false, true]);
	assert.ok(!draw(LOW, { ...ALL, low: false }).includes("Too low"));
	assert.ok(draw(FLIGHT).includes("Climb angle +5°") && draw(FLIGHT).includes("522 m above ground") && draw(FLIGHT).includes("Limiter"));
	assert.ok(!/Coupled<|above ground|Climb angle|m\/s</.test(draw(FLIGHT, { ...ALL, text: false })));
}

// The overlay's
{
	const info = flight => ({ ship: { name: "Gladius" }, flight }), model = (flight, opts = {}, more = {}) => wideModel("flight_display", flight ? info(flight) : {}, { options: tileOptions("flight_display", opts), memory: {}, ...more });
	assert.deepEqual([model(FLIGHT).low, model(LOW).low, model(LOW, { warn: 3 }).low, model({ ...LOW, climb: -5 }, { warn: 3 }).low], [false, true, true, false]);
	assert.deepEqual([model(FLIGHT, { unit: "kmh" }).speed, model(null).empty, model(null).noShip, model(null, {}, { editing: true }).empty], ["482", true, true, false]);
	assert.deepEqual([{}, { landed: false }].map(opts => model({ ...FLIGHT, landed: true }, opts).hidden), [false, true]);
	assert.equal(tileOptions("flight_display").panel, false);
	const font = { em: 1000, glyphs: Object.fromEntries([..."0123456789.-KMSPEDALTGROUNVXBWH/ "].map(ch => [ch, ["M0 0h400v-700z", 560]])) };
	for (const [width, height] of [[140, 85], [349, 284], [349, 85], [1047, 852], [140, 852]]) for (const flight of CASES) for (const opts of [{}, { text: false }, { altitude: false }, { speed: false, altitude: false }, { heading: false, low: false, ground: false }]) for (const letters of [null, font]) {
		const html = displaySvg({ width, height, model: model(flight, opts), font: letters, grow: Math.max(1, Math.min(width / 349, height / 284)) });
		assert.ok(!broken.test(html), `${width}x${height}: ${html.match(broken)}`);
	}
	assert.ok(displaySvg({ width: 349, height: 284, model: model(LOW) }).includes("TOO LOW"));
	assert.ok(!displaySvg({ width: 349, height: 284, model: model(LOW, { low: false }) }).includes("TOO LOW"));
}
console.log("flight display ok");

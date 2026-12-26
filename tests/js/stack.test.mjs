// One layout for all info tiles: every tile in TILES is checked, so a new one is too.
import assert from "node:assert/strict";
globalThis.window = { addEventListener() {} };
globalThis.location = { search: "", pathname: "/", href: "http://x/", protocol: "http:", host: "x" };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.history = { replaceState() {} };
const { TILES, tileHtml, alignParts } = await import("../../src/web/tiles.js");
const { stackSizes, linesOf, charWidth } = await import("../../src/web/stack.js");
const { fpsStats, fpsSeconds, setFpsSeconds } = await import("../../src/web/performance-tile.js");
const { withSampleShip, withSampleScan, withSamplePerformance, withSampleContract } = await import("../../src/web/sample.js");
const { setDesign } = await import("../../src/web/gauges.js");

const you = { health: 0.82, heart_rate: 74, body_temperature: 36.8, outside_temperature: -12, hunger: 0.64, thirst: 0.38, food_minutes: 150, water_minutes: 45, oxygen: 1, intoxication: 0,
	radiation: 0.2, breathable: true, pressure: 1.02, gravity: 1, uec: 123456789, uec_session: 10550, crime_stat: 1, jurisdiction: "Crusader Industries", armistice: true, location: "Everus Harbor", seat: "Pilot seat", state: {} };
let info = withSampleShip({ you }).info;
for (const sample of [withSampleScan, withSamplePerformance, withSampleContract]) info = sample(info).info;
const widgetOf = (tile, colspan, rowspan, more = {}) => ({ id: "w", kind: "info", tile, colspan, rowspan, ...more });
/** The stacked texts of a tile: class, height, size and text. */
const textsOf = html => [...html.matchAll(/<div class="(s-main s-big|s-line|s-sub)[^"]*" style="(?:margin-top:[\d.]+px;)?height:([\d.]+)px;line-height:[\d.]+px;font-size:([\d.]+)px[^>]*>([^<]*)</g)].map(([, name, height, size, text]) => ({ name, height: Number(height), size: Number(size), text }));

const PIECES = /class="[^"]*\b(t-row|t-fuel|t-fuels|t-big|t-lights|t-chips|t-assists|t-hpgrid|t-weapons|t-scan|t-contract|g-box|g-cells|g-heart|g-svg|g-graph|g-flight|g-activity|g-map)\b/;
for (const design of ["glass", "clean", "terminal", "holo"]) {
	setDesign(design);
	for (const [id, tile] of Object.entries(TILES)) {
		if (["graph", "flight_display", "activity", "map"].includes(id)) continue;  // drawn to size, with tests of their own
		const usual = tileHtml(id, info, widgetOf(id, tile.cols, tile.rows));
		assert.ok(!/undefined|NaN/.test(usual), `${id}: ${usual}`);
		if (!tile.stack) {
			// A small tile (a symbol or a number with a line under it) has to use the shared layout; the others consist of pieces fitTile knows.
			assert.ok(tile.cols > 5 || tile.rows > 5, `${id} needs "stack" (stack.js)`);
			assert.match(usual, PIECES, id);
			continue;
		}
		for (const [cols, rows] of [[2, 5], [3, 5], [5, 5], [11, 5], [5, 3], [8, 8], [5, 11]]) {
			const html = tileHtml(id, info, widgetOf(id, cols, rows)), width = cols * 24 - 14;
			assert.ok(html.includes("g-stack"), `${id} ${cols}x${rows}: ${html}`);
			for (const { name, size, text } of textsOf(html)) assert.ok(text.length * size * charWidth(name === "s-main s-big") * 0.9 <= width + 1, `${design} ${id} ${cols}x${rows}: "${text}" is too wide`);
		}
	}
}
setDesign("glass");

// Tiles of one height match: the same size of number and caption, whatever they say or how wide they are
const bare = { parts: { details: false } };
const numbers = ["performance", "network", "server"].flatMap(id => [3, 5, 11].map(cols => textsOf(tileHtml(id, info, widgetOf(id, cols, 5, bare)))));
for (const [number, caption] of numbers) assert.deepEqual([number.size, number.height, caption.height], [numbers[0][0].size, numbers[0][0].height, numbers[0][1].height]);
assert.equal(new Set(["performance", "network", "server"].map(id => textsOf(tileHtml(id, info, widgetOf(id, 2, 5, bare)))[1].size)).size, 1);  // also narrow
const hidden = textsOf(tileHtml("performance", { ...info, performance: { ...info.performance, fps: 7 } }, widgetOf("performance", 5, 5, bare)));
assert.equal(hidden[0].size, numbers[0][0].size);  // one digit isn't drawn larger

// In a custom tile those of one row keep room for as many lines, and numbers stand in the middle of the rings beside them
const box = (x, w, y = 0, h = 5) => ({ x, y, w, h });
const parts = alignParts([["vram", 4], ["server", 2], ["performance", 2]].map(([tile, cols], i) => ({ ...widgetOf(tile, cols, 5, tile === "vram" ? {} : bare), box: box(i * 4, cols) })));
assert.deepEqual(parts.map(part => [part.lines, part.topped]), [[2, true], [2, true], [2, true]]);
assert.equal(new Set(parts.slice(1).map(part => textsOf(tileHtml(part.tile, info, part))[0].height)).size, 1);
assert.equal(textsOf(tileHtml("server", info, parts[1]))[0].height, Math.round(stackSizes(1, 106, 2).zone * 10) / 10);
assert.deepEqual(alignParts([{ ...widgetOf("vram", 4, 5), box: box(0, 4) }, { ...widgetOf("server", 4, 5), box: box(0, 4, 5) }]).map(part => part.lines), [2, 1]);  // not in one row
assert.equal(linesOf(widgetOf("vram", 5, 5, { parts: { text: false } }), TILES.vram), 1);

// The frame rate: highest, lowest, 1% low; the graph and these only when switched on
const samples = Array.from({ length: 200 }, (_, i) => [i, i === 50 ? 20 : i === 60 ? 30 : i === 5 ? 10 : 60 + i % 2]);
assert.deepEqual(fpsStats(samples, 10), { high: 61, low: 20, low1: 25 });
assert.equal(fpsStats(samples, 900), null);
const plain = tileHtml("performance", info, widgetOf("performance", 11, 5));
assert.ok(!plain.includes("<svg") && !plain.includes("1% low") && plain.includes("Frame"));
const all = { parts: { graph: true, high: true, low: true, low1: true, details: false } };
assert.match(tileHtml("performance", info, widgetOf("performance", 11, 5, all)), /<svg.*High.*Low.*1% low/s);
// Switched on, it is seen: over the frame times too, at the usual size and most others; without any room the tile says what is missing
{
	const every = { graph: true, high: true, low: true, low1: true };
	for (const design of ["glass", "clean", "terminal", "holo"]) {
		setDesign(design);
		for (const key of Object.keys(every)) for (const parts of [{ [key]: true }, every]) {
			const html = tileHtml("performance", info, widgetOf("performance", TILES.performance.cols, TILES.performance.rows, { parts }));
			assert.ok(html.includes("Frame") && !html.includes("data-left"), `${design} ${Object.keys(parts)}`);
			assert.ok(key === "graph" ? html.includes("<svg") : html.includes({ high: "High", low: ">Low<", low1: "1% low" }[key]), `${design} ${key}`);
		}
		for (const [w, h] of [[5, 5], [8, 5], [14, 5], [11, 3], [5, 11], [8, 8]]) assert.ok(tileHtml("performance", info, widgetOf("performance", w, h, { parts: { graph: true } })).includes("<svg"), `${design} ${w}x${h}`);
	}
	setDesign("glass");
	assert.match(tileHtml("performance", info, widgetOf("performance", 2, 5, all)), /data-left="graph/);
}
const widget = {};
assert.equal(fpsSeconds(widget), 60);
setFpsSeconds(widget, 300);
assert.equal(fpsSeconds(widget), 300);
setFpsSeconds(widget, 60);
assert.deepEqual(widget, {});
console.log("stack ok");

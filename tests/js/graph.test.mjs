// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { DESIGN_IDS, setDesign } from "../../src/web/gauges.js";
import { GRAPH_PARTS, TIMES, VALUES, ago, amount, drawGraph, graphOptions, runsOf, sampleGraph, scaleOf, setGraph, toggleValue } from "../../src/web/graph.js";
import { GraphData } from "../../src/web/graph-data.js";

const kind = key => VALUES.find(value => value.key === key);

// Numbers stay short.
assert.deepEqual(amount(186.4, kind("speed")), ["186", "m/s"]);
const one = value => value.toLocaleString(undefined, { minimumFractionDigits: 1 });  // as the device writes numbers
assert.deepEqual(amount(180000, kind("speed")), [one(180), "km/s"]);
assert.deepEqual(amount(12345, kind("altitude")), [one(12.3), "km"]);
assert.deepEqual(amount(-0.2, kind("climb")), ["0", "m/s"]);
assert.deepEqual(amount(1.25, kind("g")), [one(1.3), "G"]);
assert.deepEqual(amount(null, kind("g")), ["", "G"]);
assert.deepEqual([0, 30, 84, 120].map(ago), ["now", "−30 s", "−1:24", "−2 min"]);

// Scales: from 0, but the altitude around what is seen; climb both ways; fixed as chosen.
assert.deepEqual(scaleOf(kind("speed"), 40, 186), { low: 0, high: 200, ticks: [0, 100, 200] });
assert.deepEqual(scaleOf(kind("altitude"), 5010, 5190), { low: 5000, high: 5200, ticks: [5000, 5100, 5200] });
assert.ok(scaleOf(kind("altitude"), 5000, 5000).low < 5000 && scaleOf(kind("altitude"), 5000, 5000).high > 5000);
assert.ok(scaleOf(kind("climb"), 0, 0).low < 0);
assert.deepEqual(scaleOf(kind("speed"), 40, 900, 500), { low: 0, high: 500, ticks: [0, 200, 400] });
assert.equal(scaleOf(kind("climb"), 0, 0, 100).low, -100);
for (const value of VALUES) for (const [low, high] of [[null, null], [0, 0], [-3, 1e9], [-1e6, -5]]) {
	const scale = scaleOf(value, low, high);
	assert.ok(scale.high > scale.low && scale.ticks.length >= 2 && scale.ticks.length < 9, `${value.key} ${low} ${high}`);
}

// Runs: a break in the samples is a gap in the line; peaks survive the thinning.
const samples = Array.from({ length: 400 }, (_, i) => [1000 + i / 4 + (i >= 200 ? 30 : 0), i === 77 ? 999 : 5]);
const runs = runsOf(samples, 1, 0, 4);
assert.equal(runs.length, 2);
assert.ok(runs.flat().length < 60 && runs.flat().some(([, value]) => value === 999));
assert.deepEqual(runsOf([[1, null], [2, 3]], 1, 0, 1), [[[2, 3]]]);
// Buckets stay where they are while time goes on.
assert.deepEqual(runsOf(samples.slice(40), 1, 0, 4)[0].slice(-10), runs[0].slice(-10));

// Settings: only differences are stored; a graph never shows nothing.
const widget = {};
setGraph(widget, "seconds", 600);
assert.deepEqual(widget, { graph: { seconds: 600 } });
setGraph(widget, "seconds", 30);
assert.deepEqual(widget, {});
toggleValue(widget, "climb");
assert.deepEqual(graphOptions(widget).values, ["speed", "altitude", "ground", "climb"]);
toggleValue(widget, "g");
for (const key of ["speed", "altitude", "ground", "climb"]) toggleValue(widget, key);
assert.equal(toggleValue(widget, "g"), false);
assert.deepEqual(graphOptions(widget).values, ["g"]);
assert.deepEqual([TIMES[0][0], TIMES.at(-1)[0], graphOptions({}).seconds], [15, 600, 30]);
assert.equal(graphOptions({ graph: { seconds: 1800 } }).seconds, 600);  // no longer offered

// Every design draws every size, time and set of values, inside its tile.
const all = on => Object.fromEntries(GRAPH_PARTS.map(part => [part.key, on]));
for (const id of DESIGN_IDS) {
	setDesign(id);
	for (const [width, height] of [[34, 34], [106, 106], [178, 106], [250, 178], [394, 250], [860, 500]]) for (const [seconds] of TIMES) {
		for (const values of [["speed"], VALUES.map(value => value.key)]) for (const show of [all(true), all(false)]) for (const hover of [null, 0, 0.5]) {
			const html = drawGraph({ width, height, data: sampleGraph(), options: { values, seconds, scale: { speed: 250 } }, show, hover });
			assert.ok(!/NaN|undefined|Infinity|null/.test(html), `${id} ${width}x${height}: ${html.slice(0, 300)}`);
			for (const [, x, y] of html.matchAll(/<text x="([^"]+)" y="([^"]+)"/g)) assert.ok(x >= 0 && x <= width && y >= 0 && y <= height, `${id} ${width}x${height} text at ${x} ${y}`);
		}
	}
}
setDesign("glass");
const empty = drawGraph({ width: 250, height: 178, data: { now: 5, samples: [[5, null, null, null, null, null]], events: [] }, options: graphOptions({}), show: all(true) });
assert.ok(!/NaN|undefined|Infinity/.test(empty));

// Without its unit a value in kilometres still says so.
{
	const data = { now: 100, samples: [[99, 180000, 120000, 5, 0, 1], [100, 180000, 120000, 5, 0, 1]], events: [] };
	const html = drawGraph({ width: 250, height: 178, data, options: graphOptions({ graph: { values: ["speed", "altitude", "g"] } }), show: { ...all(false), value: true } });
	assert.ok(html.includes(`>${one(180)}k<`) && html.includes(`>${one(120)}k<`) && html.includes(`>${one(1)}<`));
	assert.ok(drawGraph({ width: 400, height: 250, data, options: graphOptions({}), show: all(true) }).includes(">km/s<"));
}

// The data: loaded once, then one sample at a time; a missed one, or another key, loads everything again.
{
	let loads = 0, state = { key: "a", now: 100, n: 2, events_n: 0, samples: [[99, 1], [100, 2]], events: [] };
	const data = new GraphData(async () => { loads++; return structuredClone(state); });
	const news = (n, extra = {}) => ({ key: "a", now: 98 + n, n, events_n: 0, sample: [98 + n, n], event: null, ...extra });
	await data.want(0);
	assert.equal(loads, 0);  // nothing came yet
	data.follow(news(2));
	const loading = data.want(0);
	data.follow(news(3));  // came while loading
	await loading;
	assert.deepEqual([loads, data.n, data.samples.length], [1, 3, 3]);
	data.follow(news(3));
	data.follow(news(4, { events_n: 1, event: [101, "landed"] }));
	assert.deepEqual([data.samples.length, data.events.length], [4, 1]);
	await data.want(5000);
	assert.equal(loads, 1);
	data.follow(news(7, { events_n: 1 }));
	state = { ...state, n: 7, events_n: 1 };
	await data.want(10000);
	assert.equal(loads, 2);
	data.follow({ ...news(1), key: "b" });
	assert.equal(data.whole, false);
	data.follow({ ...news(2), key: "b" });
	state = { ...state, key: "b", n: 2, events_n: 0 };
	await data.want(20000);
	assert.deepEqual([loads, data.key, data.whole], [3, "b", true]);
	data.follow(news(3, { key: "b", now: 100 + 1850 }));
	assert.equal(data.samples.length, 0);  // older than half an hour
}
console.log("graph ok");

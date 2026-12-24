// Run by tests/test_demo.py with one round of the demo as JSON: every overlay tile has something to show in it.
import assert from "node:assert/strict";
import fs from "node:fs";
import { GraphData } from "../../src/web/graph-data.js";
import { panelModel, panelSlots, trackZone, wideModel } from "../../src/web/overlay-logic.js";
import { OVERLAY_TILES, tileOptions } from "../../src/web/overlay-tiles.js";

const frames = JSON.parse(fs.readFileSync(process.argv[2], "utf-8"));
const first = frames[0].graph, graph = new GraphData(async () => ({ key: first.key, now: first.now, n: 0, events_n: 0, samples: [], events: [] }));
graph.follow(first);
await graph.want();
const memories = Object.fromEntries(Object.keys(OVERLAY_TILES).map(tile => [tile, {}])), shown = new Set();
for (const { info, afk, now, graph: news } of frames) {
	if (news !== first) graph.follow(news);
	trackZone(memories.zone, info.you, now);
	for (const tile of Object.keys(OVERLAY_TILES)) {
		const options = tileOptions(tile), memory = memories[tile];
		const model = panelSlots(tile) > 1 ? wideModel(tile, info, { options, memory, now, graph }) : panelModel(tile, info, afk, options, memory, now);
		if (!model.hidden && !model.empty && !model.noShip) shown.add(tile);
	}
}
assert.deepEqual(Object.keys(OVERLAY_TILES).filter(tile => !shown.has(tile)), [], "tiles without anything to show in the demo: add their values to src/demo.py");
console.log("demo ok");

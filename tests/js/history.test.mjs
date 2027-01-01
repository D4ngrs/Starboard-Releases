// The History page's counting, words and drawing.
import assert from "node:assert/strict";
import { KINDS, MEASURES, balanceLine, barChart, countsOf, csvOf, dayName, dayStart, detailOf, duration, eventsOf, lineChart, noteOf, ofGroup, ownerOf, periodStart, playTime, pointAt, rowsOf, runsOf, shipsOf, timeTicks, withAssists, withBlueprints } from "../../src/web/history-logic.js";
import { EVENTS } from "../../src/web/graph.js";

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).getTime() / 1000;
const now = at(23, 21), events = [
	[at(22, 20), "take_off", null, "Gladius", null], [at(22, 20, 5), "kill", null, "Arrow", null], [at(22, 20, 10), "balance", 500, null, 1500],
	[at(23, 19), "ship", null, "Galaxy", null], [at(23, 19, 5), "quantum", null, "Orison", null], [at(23, 19, 6), "quantum_end", null, "Orison", null],
	[at(23, 19, 10), "contract_done", null, 'Haul; "big"', null], [at(23, 19, 20), "balance", -200, null, 1300], [at(23, 19, 21), "unknown", null, null, null],
];
const sessions = [{ id: 2, began: at(23, 19), ended: at(23, 20, 30) }, { id: 1, began: at(22, 20), ended: at(22, 21) }];

assert.deepEqual(countsOf(events), { kills: 1, assists: 0, lost: 0, contracts: 1, blueprints: 0, jumps: 1, money: 300 });
assert.deepEqual(shipsOf(events), ["Gladius", "Galaxy"]);
assert.equal(eventsOf(sessions[1], events).length, 3);
assert.deepEqual([ofGroup(events, "all").length, ofGroup(events, "jumps").length, ofGroup(events, "money").length], [8, 1, 2]);  // unknown kinds are left out
for (const kind of Object.keys(EVENTS)) assert.ok(KINDS[kind], kind);  // nothing the graphs mark is missing here

assert.deepEqual([duration(9660), duration(3600), duration(2100), duration(3599)], ["2 h 41 min", "1 h", "35 min", "1 h"]);
assert.deepEqual([dayName(at(23, 1), now), dayName(at(22, 23), now), dayName(at(21, 9), now)], ["Today", "Yesterday", "Mon, 21 Dec"]);
assert.match(dayName(new Date(2025, 0, 5).getTime() / 1000, now), /2025/);
assert.deepEqual([periodStart("7", now), periodStart("0", now)], [at(17, 0), 0]);

// Play time: split at midnight, by week for long periods, and all of it counted
const night = [{ began: at(21, 23), ended: at(22, 2) }];
assert.deepEqual(playTime(night, at(20, 0), now).bars.map(bar => bar.played / 3600), [0, 1, 2, 0]);
const long = playTime(sessions, periodStart("365", now), now);
assert.ok(long.weekly && long.bars.length <= 54 && new Date(long.bars[5].from * 1000).getDay() === 1);
assert.equal(long.bars.reduce((sum, bar) => sum + bar.played, 0), 9000);
assert.equal(playTime(sessions, 0, now).bars.length, 2);  // everything saved: from the first session

// The balance: steps, from what it was before the first change
assert.deepEqual(balanceLine(events, at(22, 0), now), [[at(22, 0), 1000], [at(22, 20, 10), 1000], [at(22, 20, 10), 1500], [at(23, 19, 20), 1500], [at(23, 19, 20), 1300], [now, 1300]]);
assert.deepEqual(balanceLine([], 0, 1), []);

// Lines with gaps, and what the pointer finds
const runs = runsOf([[0, 1], [1, 2], [2, null], [10, 3]], 1, 0.25);
assert.deepEqual(runs, [[[0, 1], [1, 2]], [[10, 3]]]);
assert.deepEqual([pointAt(runs, 0.5), pointAt(runs, 5), pointAt(runs, 10)], [[0, 1], null, [10, 3]]);
for (const width of [240, 700]) {
	for (const kind of MEASURES) {
		const made = lineChart({ width, height: 168, runs: [[[at(23, 19), 5], [at(23, 20), 5]], [[at(23, 20, 10), 9]]], from: at(23, 19), to: at(23, 20, 30), kind, marks: [at(23, 19, 5)], now });
		assert.ok(!/NaN|Infinity|undefined/.test(made.svg), made.svg);
		assert.ok(Math.abs(made.timeAt(made.x(at(23, 20))) - at(23, 20)) < 0.01);
	}
	const bars = barChart({ width, height: 168, ...long, now });
	assert.ok(!/NaN|undefined/.test(bars) && (bars.match(/hist-bar/g) || []).length === long.bars.filter(bar => bar.played).length);
}
for (const [from, to] of [[at(23, 19), at(23, 19, 2)], [at(23, 19), at(23, 22)], [at(1, 0), now], [now - 86400 * 900, now]]) assert.ok(timeTicks(from, to, 6, now).length <= 8);

const labels = lineChart({ width: 700, height: 168, runs: [[[0, 1509000], [9, 1571000]]], from: 0, to: 9, kind: MEASURES[0], now: 9 }).svg.match(/end">[^<]+/g);
assert.ok(labels.length > 2 && new Set(labels).size === labels.length, labels.join());  // no two lines with the same number

// Export: newest first, awkward names quoted, the separator the spreadsheet expects
const lines = csvOf(ofGroup(events, "all"), ";").split("\r\n");
assert.equal(lines[0], "\ufeffTime;Event;Name;Owner;Change (aUEC);New balance (aUEC)");
assert.deepEqual([lines[1], lines[2]], ["2026-12-23 19:20:00;Balance;;;-200;1300", '2026-12-23 19:10:00;Completed;"Haul; ""big""";;;']);
assert.equal(csvOf([[at(23, 1), "kill", null, "A, B", null]], ",").split("\r\n")[1], '2026-12-23 01:00:00,Ship kill,"A, B",,,');
assert.deepEqual([["ship_lost", { how: "npc_likely" }], ["ship_lost", { how: "player", by: "Foe" }], ["ship_lost"], ["wreck", { how: "player" }], ["wreck", { how: "player", by: "Pal", by_party: true }],
	["wreck", { how: "self", by_party: true }], ["wreck", { how: "self" }], ["wreck", { how: "crash", by: "Foe" }], ["wreck", { how: "owner" }], ["wreck", { how: "shot" }], ["kill_likely", { how: "self" }], ["kill"], ["downed"]].map(event => noteOf(...event)),
	["Your ship, destroyed, likely by an NPC", "Your ship, destroyed by Foe", "Your ship, destroyed", "Destroyed by a player", "Destroyed by Pal (party)", "Likely destroyed by a party member", "Self-destructed", "Destroyed in a crash with Foe",
		"Destroyed by its owner", "Destroyed", "Likely your kill", "Ship kill", "Downed"]);
// A likely assist: the party's kill while firing, with no other enemy ship destroyed around then
const helped = { how: "self", by: "Pal", by_party: true, fired: true }, wreck = (t, about) => [t, "wreck", null, "Gladiator", null, about], kinds = (...list) => withAssists(list).map(event => event[1]);
assert.deepEqual(kinds(wreck(500, helped)), ["assist"]);
assert.deepEqual(kinds(wreck(500, { ...helped, fired: false }), wreck(700, { ...helped, by_party: false }), wreck(900, { ...helped, owner_party: true }), wreck(1100, { ...helped, how: "crash" })), Array(4).fill("wreck"));
assert.deepEqual(kinds(wreck(500, helped), wreck(560, { how: "player" })), ["wreck", "wreck"]);
assert.deepEqual(kinds([450, "kill", null, "Arrow", null], wreck(500, helped)), ["kill", "wreck"]);
assert.deepEqual(kinds(wreck(358, { how: "player", by: "Foe", owner_party: true }), wreck(480, { how: "player", owner_party: true }), wreck(500, helped)), ["wreck", "wreck", "assist"]);
assert.equal(noteOf("assist", helped), "Destroyed by Pal (party), likely with your help");
assert.deepEqual([countsOf(withAssists([wreck(500, helped)])).assists, ofGroup(withAssists([wreck(500, helped)]), "kills").length], [1, 1]);
assert.deepEqual([ownerOf(), ownerOf({ owner: "Foe" }), ownerOf({ owner_party: true })], ["", "Foe", "a party member"]);
assert.equal(csvOf([[at(23, 1), "ship_lost", null, "M80", null, { how: "player" }]], ",").split("\r\n")[1], "2026-12-23 01:00:00,\"Your ship, destroyed by a player\",M80,,,");
// Blueprints stand under their contract, and alone where only they are asked for or the contract isn't saved
const print = (t, name, about) => [t, "blueprint", null, name, null, about], haul = { ended: 500.002, contract: "Haul" };
const placed = withBlueprints([[500, "contract_done", null, "Haul", null], print(500.5, "Core", haul), print(500.6, "Legs", haul), print(800, "Rifle", { ended: 799, contract: "Patrol" }), print(900, "Arms")]);
assert.deepEqual(rowsOf(placed, "all").map(event => [event[3], detailOf(event[1], event[5])]), [["Haul", "Blueprints: Core, Legs"], ["Rifle", "Contract: Patrol"], ["Arms", ""]]);
assert.deepEqual(rowsOf(ofGroup(placed, "blueprints"), "blueprints").map(event => detailOf(event[1], event[5])), ["Contract: Haul", "Contract: Haul", "Contract: Patrol", ""]);
assert.deepEqual([countsOf(placed).blueprints, noteOf("blueprint", haul), detailOf("wreck", { owner: "Foe" }), detailOf("wreck", {}), detailOf("kill")], [4, "Blueprint received", "Owner: Foe", "", ""]);
assert.equal(dayStart(now), at(23, 0));
console.log("history ok");

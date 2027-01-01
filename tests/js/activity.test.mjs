// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { mock } from "node:test";
import { ACTIVITY_PARTS, ActivityData, drawActivity, initListScroll, keepPlace, money, periodOf, sampleActivity, setPeriod, when } from "../../src/web/activity.js";

const all = Object.fromEntries(ACTIVITY_PARTS.map(part => [part.key, part.on]));
const data = sampleActivity(1.8e9);
const draw = (more = {}, show = {}) => drawActivity({ width: 394, height: 250, data, period: "session", icon: name => `<i data-i="${name}"></i>`, ...more, show: { ...all, ...show } });
const rows = html => (html.match(/act-row/g) || []).length;
const place = html => Number(html.match(/act-list[^>]*style="height:(\d+)px/)[1]);

const n = value => value.toLocaleString();
assert.equal(money(12400), `+${n(12400)}`);
assert.equal(money(-350), "−350");
assert.equal(money(0), "0");
assert.equal(money(1234567, true), `+${n(1.2)}M`);
assert.equal(money(-45600, true), `−${n(45.6)}K`);

// The setting: the default isn't stored.
const widget = {};
assert.equal(periodOf(widget), "session");
setPeriod(widget, "week");
assert.deepEqual([widget, periodOf(widget)], [{ activity: { period: "week" } }, "week"]);
setPeriod(widget, "session");
assert.deepEqual(widget, {});

// More room, more lines; a low tile has the counts only; without counts the list takes it all.
assert.ok(rows(draw({ height: 400 })) > rows(draw()) && rows(draw()) >= 4);
assert.equal(rows(draw({ height: 70 })), 0);
// Below the last of the sample values a line says that there will be more; never in a tile that is full, or with real ones.
const more = "More show up";
assert.ok(draw({ height: 1600 }).includes(more) && !draw({ height: 400 }).includes(more));
assert.ok(!draw({ height: 1600, data: { ...data, sample: false } }).includes(more));
assert.ok(data.events.every(([, kind, value, text]) => kind === "balance" ? value : text));
assert.equal(data.counts.session.kill, data.events.filter(([, kind]) => kind === "kill").length);
assert.ok(rows(draw({}, { counts: false })) > rows(draw()));

// In use every entry of the period is in the list, to scroll to; its place is as high as whole lines fit. The samples stop at the end.
const real = { ...data, sample: false }, inUse = draw({ data: real });
assert.equal(rows(inUse), data.events.length);
assert.equal(place(inUse), place(draw()));
assert.ok(place(inUse) < 250 && rows(draw()) < data.events.length);

// A new entry comes in above: the same ones stay in view. At the top the new one shows.
const listOf = (keys, scrollTop) => ({ scrollTop, children: keys.map(key => ({ dataset: { key }, offsetHeight: 20 })) });
const redraw = (before, after) => {
	let list = before;
	keepPlace({ querySelector: () => list }, () => { list = after; });
	return after.scrollTop;
};
assert.equal(redraw(listOf(["d", "c", "b", "a"], 45), listOf(["e", "d", "c", "b", "a"], 0)), 65);
assert.equal(redraw(listOf(["d", "c"], 0), listOf(["e", "d", "c"], 0)), 0);
assert.equal(redraw(listOf(["d", "c"], 25), listOf(["y", "x"], 0)), 25);

// The counts stand in one row where they fit, else in pairs.
assert.ok(draw().includes("repeat(4,auto)") && draw({ width: 178 }).includes("repeat(2,1fr)"));

// The text stays as it is while a usual line fits, whatever the counts do, and gets larger in a large tile.
const textSize = html => Number(html.match(/act-list[^>]*font-size:(\d+)px/)[1]);
for (const [width, height] of [[394, 250], [290, 310], [250, 178], [220, 300], [394, 110]]) assert.equal(textSize(draw({ width, height })), 13, `${width} x ${height}`);
assert.ok(textSize(draw({ width: 178 })) < 13 && textSize(draw({ width: 178 }, { icon: false, time: false })) === 13);
assert.ok(textSize(draw({ width: 700, height: 400 })) > 16);
for (const height of [50, 84, 106]) assert.ok(draw({ height }, { list: false }).includes('<b style="font-size:20px'), `${height} high`);
assert.ok(draw({ width: 330, height: 310 }).includes("repeat(4,auto)"));

// Very small, as in a custom tile: the names go first, then the symbols, and only whole lines are drawn.
const counted = html => (html.match(/act-count"/g) || []).length, slim = draw({ width: 58 }, { money: false }), thin = draw({ width: 34 }, { list: false });
assert.ok(!slim.includes(">Ship kills<") && slim.includes("data-i") && !thin.includes("data-i"));
assert.ok(counted(draw({ width: 58, height: 60 })) < 4 && counted(draw({ width: 178, height: 34 })) === 2);

// What is switched off is in neither the counts nor the list.
const quiet = draw({}, { money: false, jumps: false });
assert.ok(!quiet.includes('"uec"') && !quiet.includes("Orison") && quiet.includes("Gladius"));
assert.ok(!draw({}, { icon: false }).includes("data-i"));
assert.ok(!draw({}, { time: false }).includes("<time"));
assert.ok(!draw({}, { text: false }).includes(">Ship kills<"));
assert.ok(draw({ height: 400 }).includes("failed"));

// Ships: your own losses show, those destroyed nearby only when asked for, a likely kill says so.
const ships = { ...data, sample: false, events: [[1.8e9, "ship_lost", null, "M80"], [1.8e9, "wreck", null, "Hornet"], [1.8e9, "kill_likely", null, "Aurora"]] };
assert.ok(draw({ data: ships }).includes("M80") && draw({ data: ships }).includes(">likely<") && !draw({ data: ships }).includes("Hornet") && draw({ data: ships }, { around: true }).includes("Hornet"));

// Only the period's events, names made safe, and something to read when there are none.
const now = 1.8e9, own = events => ({ ...data, sample: false, since: { session: now - 100, today: now - 100, week: 0 }, events });
assert.ok(draw({ data: own([[now - 200, "kill", null, "Old"]]) }).includes("Nothing yet"));
assert.ok(draw({ data: own([[now - 200, "kill", null, "Old"]]), period: "week" }).includes("Old"));
assert.ok(draw({ data: own([[now, "contract_done", null, "<b>x"]]) }).includes("&lt;b&gt;x"));
assert.ok(draw({ data: own([[now, "contract_done", null, null]]) }).includes("Contract completed"));
assert.ok(when(now - 86400, now - 100).length > when(now, now - 100).length);

// Left alone for a minute it goes back to the newest entry, however many new ones came in meanwhile; moving it again waits anew.
mock.timers.enable({ apis: ["setTimeout"] });
const on = {}, fit = { querySelector: () => shown };
const listIn = (keys, scrollTop) => Object.assign(listOf(keys, scrollTop), { matches: () => true, closest: () => fit });
let shown = listIn(["d", "c", "b", "a"], 0);
initListScroll({ addEventListener: (name, fn) => { on[name] = fn; } }, () => false);
const scrollBy = top => { shown.scrollTop = top; on.scroll({ target: shown }); };
const arrive = key => {
	keepPlace(fit, () => { shown = listIn([key, ...shown.children.map(row => row.dataset.key)], 0); });
	on.scroll({ target: shown });
};
scrollBy(40);
mock.timers.tick(30000);
scrollBy(45);
for (const key of ["e", "f", "g"]) {
	mock.timers.tick(19000);
	arrive(key);
}
assert.equal(shown.scrollTop, 105);
mock.timers.tick(4000);
assert.equal(shown.scrollTop, 0);
mock.timers.reset();

// Loaded when the key changes, once.
let loads = 0;
const kept = new ActivityData(async () => ({ key: `k${++loads}`, events: [] }));
await kept.want(0);
assert.equal(loads, 0);
kept.follow("k1");
await Promise.all([kept.want(2000), kept.want(2000)]);
await kept.want(9000);
assert.equal(loads, 1);
kept.follow("k2");
await kept.want(2500);
assert.equal(loads, 1);
await kept.want(9000);
assert.equal(loads, 2);
console.log("activity ok");

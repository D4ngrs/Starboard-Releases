// Run by tests/test_snap_js.py with Node. The practice pages of the first start (src/web/practice.js).
import assert from "node:assert/strict";
import { isPractice, keepPractice, practiceLayout, practicePages, practicePresses, practiceStates, practiceView, pressPractice, realView, resetPractice, stepDone } from "../../src/web/practice.js";
import { practiceSteps } from "../../src/web/tour-logic.js";

// The pages: the user's own, under a name of their own, so nothing is ever saved over them.
const [page] = practicePages([{ id: "pilot", label: "Pilot", view: "page:pilot" }]);
assert.deepEqual(page, { id: "pilot", label: "Pilot", view: practiceView("page:pilot") });
assert.ok(isPractice(page.view) && !["page:pilot", "info:on_foot", "default", "", null].some(isPractice));
assert.deepEqual([realView(page.view), realView("page:pilot")], ["page:pilot", "page:pilot"]);

// Changes are kept while it runs, and gone afterwards.
assert.equal(practiceLayout(page.view), null);
keepPractice(page.view, { cols: 30, widgets: [{ id: "a" }] });
practiceLayout(page.view).widgets.pop();
assert.deepEqual(practiceLayout(page.view), { cols: 30, widgets: [{ id: "a" }], view: page.view });

// A press switches over and back, never into a state in between; the demo's other states stay.
const gear = { id: "gear", icons: { deployed: "a", deploying: "a", retracted: "b", retracting: "b" }, active: ["deployed", "deploying"], moving: ["deploying", "retracting"] };
const demo = { gear: "deployed", lights: "on" };
pressPractice(gear, practiceStates(demo));
assert.deepEqual(practiceStates(demo), { gear: "retracted", lights: "on" });
pressPractice(gear, practiceStates(demo));
pressPractice(null, practiceStates(demo));
assert.deepEqual([practiceStates(demo).gear, practicePresses()], ["deployed", 3]);
pressPractice(gear, {});  // the game says nothing about it
assert.equal(practiceStates({}).gear, "deployed");
resetPractice();
assert.deepEqual([practiceLayout(page.view), practiceStates({}), practicePresses()], [null, {}, 0]);

// Each task is done by doing it, and by nothing else.
const at = { view: "info", page: "p", editing: true, presses: 0, keys: 0, widgets: [{ id: "a", col: 2, row: 2, colspan: 5, rowspan: 5 }] };
const changes = {
	press: { presses: 1 }, page: { page: "q" }, add: { widgets: [...at.widgets, { id: "b", col: 8, row: 2, colspan: 5, rowspan: 5 }] }, move: { widgets: [{ ...at.widgets[0], col: 8 }] },
	size: { widgets: [{ ...at.widgets[0], rowspan: 8 }] }, remove: { widgets: [] }, finish: { editing: false }, keys: { keys: 2 },
};
for (const task of Object.keys(changes)) for (const [done, change] of Object.entries(changes)) assert.equal(stepDone(task, at, { ...at, ...change }), task === done, `${task} by ${done}`);
assert.ok(stepDone("info", { ...at, view: "buttons" }, at) && !stepDone("info", at, { ...at, view: "buttons" }));
assert.ok(stepDone("edit", { ...at, editing: false }, at));

// The steps: every one has something to do, except the first and the last; a phone doesn't edit and has no keys.
const desk = practiceSteps(false, { toggle: "F9" }), phone = practiceSteps(true, { toggle: "F9" });
assert.ok(desk.slice(1, -1).every(step => step.done) && !desk[0].done && desk.at(-1).choice);
assert.deepEqual(desk.map(step => step.done).filter(Boolean), ["press", "page", "info", "edit", "add", "move", "size", "remove", "finish", "keys"]);
assert.deepEqual(phone.map(step => step.done).filter(Boolean), ["press", "page", "info"]);
assert.ok(!practiceSteps(false, { toggle: "" }).some(step => step.done === "keys"));  // no key set
assert.ok(desk.find(step => step.done === "keys").text.includes("F9"));
console.log("practice ok");

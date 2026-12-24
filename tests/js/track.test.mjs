// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { track } from "../../src/web/track.js";

function press() {
	const element = new EventTarget(), seen = [];
	element.setPointerCapture = id => seen.push(`capture ${id}`);
	track({ pointerId: 1 }, element, () => seen.push("move"), event => seen.push(`end ${event.type}`));
	return { seen, fire: (type, more = {}) => element.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, buttons: 1, ...more })) };
}
for (const [type, more] of [["pointerup", { buttons: 0 }], ["pointercancel", {}], ["lostpointercapture", {}], ["pointermove", { buttons: 0 }]]) {
	const { seen, fire } = press();
	fire("pointermove");
	fire("pointermove", { pointerId: 2 });  // a second finger neither moves nor ends it
	fire("pointerup", { pointerId: 2 });
	fire(type, more);
	for (const late of ["pointerup", "lostpointercapture", "pointermove"]) fire(late);  // and it ends once
	assert.deepEqual(seen, ["capture 1", "move", `end ${type}`]);
}
console.log("track ok");

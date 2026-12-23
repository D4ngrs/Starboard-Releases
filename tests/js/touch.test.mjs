import assert from "node:assert/strict";
import { test } from "node:test";
import { bindPress, isTap, swipeStep } from "../../src/web/touch.js";

function fakeButton() {
	const handlers = {};
	return { addEventListener: (type, handler) => { handlers[type] = handler; }, contains: () => true,
		send: (type, x, extra = {}) => handlers[type]({ button: 0, pointerId: 1, pointerType: "touch", clientX: x, clientY: 0, detail: 1, preventDefault() {}, ...extra }) };
}

test("a finger fires when it lifts, and not after a swipe", () => {
	for (const onRelease of [false, true]) {
		const button = fakeButton();
		let fired = 0;
		bindPress(button, onRelease, () => fired++);
		button.send("pointerdown", 0);
		assert.equal(fired, 0);
		button.send("pointerup", 4);
		assert.equal(fired, 1);
		button.send("click", 4);  // the click that follows doesn't fire again
		button.send("pointerdown", 0);
		button.send("pointerup", 40);
		button.send("pointerdown", 0);
		button.send("pointercancel", 0);
		button.send("pointerup", 0);
		assert.equal(fired, 1);
	}
});

test("a mouse still fires on press, the keyboard on click", () => {
	const button = fakeButton();
	let fired = 0;
	bindPress(button, false, () => fired++);
	button.send("pointerdown", 0, { pointerType: "mouse" });
	button.send("pointerup", 0, { pointerType: "mouse" });
	button.send("click", 0);
	assert.equal(fired, 1);
	button.send("click", 0, { detail: 0 });
	assert.equal(fired, 2);
});

test("swipes need a flick or some way", () => {
	assert.equal(swipeStep(-30, 50, 380), 1);
	assert.equal(swipeStep(30, 50, 380), -1);
	assert.equal(swipeStep(-30, 600, 380), 0);
	assert.equal(swipeStep(-120, 600, 380), 1);
	assert.ok(isTap({ clientX: 0, clientY: 0 }, { clientX: 5, clientY: 5 }));
});

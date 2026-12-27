// Windows over the page in Starboard's own look, instead of the browser's plain ones (confirm() and the like).
import { el } from "./core.js";

/** A window over the page. `actions`: buttons; Esc closes it. */
export function popup(className, title, children, actions) {
	const box = el("dialog", `popup ${className}`);
	const row = el("div", "popup-actions");
	row.append(...actions);
	box.setAttribute("aria-label", title);
	box.append(el("h2", "popup-title", title), ...children, row);
	for (const type of ["keydown", "pointerdown"]) box.addEventListener(type, event => event.stopPropagation());  // not for the page under it (Delete, Esc, Ctrl + Z)
	box.addEventListener("close", () => box.remove());
	document.body.appendChild(box);
	box.showModal();
	return box;
}

/** Asks before something is done: true for `yes` (the button's text), false for Cancel or Esc. `danger`: it can't be undone, so Enter doesn't do it by accident. */
export function ask(title, text, yes, { danger = false } = {}) {
	return new Promise(resolve => {
		let answer = false;
		const button = (label, className, value) => {
			const node = el("button", className, label);
			node.type = "button";
			node.addEventListener("click", () => { answer = value; box.close(); });
			return node;
		};
		const cancel = button("Cancel", "ghost", false), go = button(yes, danger ? "danger-solid" : "primary", true);
		const box = popup("popup-ask", title, text ? [el("p", "popup-text", text)] : [], [cancel, go]);
		box.addEventListener("close", () => resolve(answer));
		(danger ? cancel : go).focus();
	});
}

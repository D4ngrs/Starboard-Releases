// A panel's own settings as a small window: which parts it shows, when it comes up, and its look (overlay-tiles.js says
// what each tile offers). Used by the Overlay tab, next to its preview, and by the overlay itself in edit mode (F10).
// Nothing native that opens a popup (no selects): the overlay window never takes the focus.
import { LOOK_OPTIONS, offeredOptions, setOption, tileLabel, tileOptions } from "./overlay-tiles.js";

function el(tag, className = "", text = "") {
	const element = document.createElement(tag);
	element.className = className;
	element.textContent = text;
	return element;
}

function button(text, onClick, className = "") {
	const element = el("button", className, text);
	element.type = "button";
	element.addEventListener("click", onClick);
	return element;
}

function row(label, ...children) {
	const line = el("div", "pop-row");
	line.append(el("span", "pop-label", label), ...children);
	return line;
}

const withUnit = (option, value) => option.unit ? `${value}${option.unit === "%" ? "" : " "}${option.unit}` : String(value);

/** onChange(key, value) on every change; the window keeps its own copy of the values. */
export function optionsPopover({ tile, opts, settings, onChange, onReset, onRemove, onClose }) {
	const widget = { tile, opts: { ...(opts || {}) } };
	const pop = el("div", "popover");
	pop.setAttribute("role", "dialog");
	pop.setAttribute("aria-label", `${tileLabel(tile)} settings`);
	pop.addEventListener("pointerdown", event => event.stopPropagation());
	const set = (option, value) => {
		setOption(widget, option.key, value, settings);
		onChange(option.key, value);
	};

	const slider = (option, value) => {
		const input = el("input", "slider"), shown = el("span", "setting-value", withUnit(option, value));
		Object.assign(input, { type: "range", min: option.min, max: option.max, step: option.step, value });
		input.setAttribute("aria-label", option.label);
		input.addEventListener("input", () => {
			shown.textContent = withUnit(option, input.value);
			set(option, Number(input.value));
		});
		return row(option.label, input, shown);
	};
	const pick = (option, value) => {
		const group = el("div", "segmented");
		group.setAttribute("role", "group");
		group.setAttribute("aria-label", option.label);
		for (const [key, text] of option.options) {
			const one = button(text, () => { set(option, key); draw(); });
			one.setAttribute("aria-pressed", String(key === value));
			group.appendChild(one);
		}
		return row(option.label, group);
	};
	const parts = (label, options, values) => {
		const group = el("div", "pop-toggles");
		group.setAttribute("role", "group");
		group.setAttribute("aria-label", label);
		for (const option of options) {
			const one = button(option.label, () => { set(option, !values[option.key]); draw(); }, "toggle");
			one.setAttribute("aria-pressed", String(values[option.key]));
			group.appendChild(one);
		}
		return row(label, group);
	};

	function draw() {
		const values = tileOptions(tile, widget.opts, settings), at = pop.scrollTop;
		pop.textContent = "";
		const head = el("div", "pop-head");
		head.appendChild(el("div", "pop-names", tileLabel(tile)));
		if (Object.keys(widget.opts || {}).length) head.appendChild(button("Defaults", onReset, "ghost"));
		head.append(button("Remove", onRemove, "ghost danger"), button("Close", onClose, "ghost"));
		pop.appendChild(head);
		const looks = new Set(LOOK_OPTIONS), offered = offeredOptions(tile, values);
		const section = (options, label) => {
			const toggles = options.filter(option => option.type === "toggle"), others = options.filter(option => option.type !== "toggle");
			const lines = others.map(option => (option.type === "range" ? slider : pick)(option, values[option.key]));
			if (toggles.length) lines[label === "Show" ? "unshift" : "push"](parts(label, toggles, values));
			if (lines.length) lines[0].classList.add("first");
			pop.append(...lines);
		};
		section(offered.filter(option => !looks.has(option)), "Show");
		section(offered.filter(option => looks.has(option)), "Background");
		pop.scrollTop = at;
	}
	draw();
	return pop;
}

/** Put the window beside a panel (rect in the room's px), where there is more room, so the panel stays in view. */
export function placeBeside(pop, rect, room, zoom = 1) {
	pop.style.maxHeight = `${(room.height - 16) / zoom}px`;
	const width = pop.offsetWidth * zoom, height = pop.offsetHeight * zoom, gap = 14;
	const right = room.width - rect.right >= rect.left;
	const left = Math.max(8, Math.min(room.width - width - 8, right ? rect.right + gap : rect.left - gap - width));
	const top = Math.max(8, Math.min(room.height - height - 8, (rect.top + rect.bottom - height) / 2));
	pop.style.left = `${left / zoom}px`;
	pop.style.top = `${top / zoom}px`;
}

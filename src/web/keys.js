// Settings, "Keys": the few keys Starboard listens for while the overlay runs (src/keybinds.py has the rules).
import { api, el, settings, toast } from "./core.js";

const MODIFIER_CODES = [16, 17, 18, 91, 92, 93];
const WAIT_SECONDS = 10;
const ROWS = [
	["toggle", "Hide or show the overlay", "Works while the game is in front"],
	["edit", "Edit the overlay", "A function key works anywhere, other keys only in the game"],
	["camera", "Camera view", "Set the key your game uses to change the camera. The overlay hides in third person; only a short press counts."],
];
let waiting = null;  // {action, timer} while a key is being chosen

/** The key of a browser key event as Starboard stores it; null for Ctrl, Shift, Alt or Windows alone. */
export function keyFrom(event) {
	const vk = event.keyCode;
	if (!vk || vk === 229 || MODIFIER_CODES.includes(vk)) return null;
	let name = event.code;
	if (/^F\d+$/.test(event.key)) name = event.key;
	else if (event.code.startsWith("Numpad")) name = "Num " + ({ Add: "+", Subtract: "-", Multiply: "*", Divide: "/", Decimal: "." }[event.code.slice(6)] || event.code.slice(6));
	else if ((vk >= 48 && vk <= 57) || (vk >= 65 && vk <= 90)) name = String.fromCharCode(vk);
	else if (event.key.length === 1 && event.key !== " ") name = event.key.toUpperCase();
	else name = event.code.replace(/([a-z])([A-Z])/g, "$1 $2");
	return { vk, ctrl: event.ctrlKey, shift: event.shiftKey, alt: event.altKey, name: name.slice(0, 20) };
}

/** "Ctrl + F9"; "" when the action has no key. */
export function keyText(key) {
	return key ? [key.ctrl && "Ctrl", key.shift && "Shift", key.alt && "Alt", key.name].filter(Boolean).join(" + ") : "";
}

/** The key of an action as set by the user, for texts; "" without one. */
export function keyOf(action, keys = settings.keys) {
	return keyText(keys && keys[action]);
}

/** "Hide (F9)", or only "Hide" when there is no key. */
export function withKey(text, action) {
	const key = keyOf(action);
	return key ? `${text} (${key})` : text;
}

/** The overlay does nothing with a key while one is chosen; the server ends this by itself if the page goes away. */
function tellOverlay(choosing) {
	return api("/api/hud/control", { method: "POST", body: { choosing_key: choosing } }).catch(() => {});
}

function stopWaiting() {
	if (!waiting) return;
	clearTimeout(waiting.timer);
	waiting = null;
	removeEventListener("keydown", onKey, true);
	removeEventListener("blur", stopWaiting);
	setTimeout(() => { if (!waiting) tellOverlay(false); }, 400);  // the overlay has to drop this press first
	fillKeys();
}

function startWaiting(action) {
	const again = waiting && waiting.action === action;
	stopWaiting();
	if (again) return;
	waiting = { action, timer: setTimeout(stopWaiting, WAIT_SECONDS * 1000) };
	addEventListener("keydown", onKey, true);
	addEventListener("blur", stopWaiting);
	tellOverlay(true);
	fillKeys();
}

function onKey(event) {
	event.preventDefault();
	event.stopPropagation();
	if (event.repeat) return;
	const { action } = waiting;
	if (event.key === "Escape") return stopWaiting();
	const key = keyFrom(event);
	if (!key) return;
	stopWaiting();
	saveKeys({ [action]: key });
}

async function saveKeys(keys) {
	try {
		Object.assign(settings, await api("/api/settings", { method: "POST", body: { keys } }));
	} catch (error) {
		toast(error.message);
	}
	document.dispatchEvent(new CustomEvent("settingsfilled"));
}

export function keyRows(field) {
	document.addEventListener("settingsfilled", fillKeys);
	const rows = ROWS.map(([action, label, note]) => {
		const set = el("button", "key-set"), clear = el("button", "ghost", "Clear"), box = el("span", "key-controls");
		set.type = clear.type = "button";
		set.dataset.action = action;
		set.addEventListener("click", () => startWaiting(action));
		clear.setAttribute("aria-label", `Clear the key: ${label}`);
		clear.addEventListener("click", () => { stopWaiting(); saveKeys({ [action]: null }); });
		box.append(clear, set);
		const row = field(label, box, note);
		row.addEventListener("click", event => { if (!event.target.closest("button")) event.preventDefault(); });  // a label would press "Clear"
		return row;
	});
	const reset = el("button", "", "Reset");
	reset.type = "button";
	reset.id = "settings_keys_reset";
	reset.addEventListener("click", () => { stopWaiting(); saveKeys(settings.default_keys); });
	return [...rows, field("Default keys", reset, "Your keys reach the game too, so take ones the game doesn't use. Set them at the PC, with its keyboard.")];
}

function fillKeys() {
	for (const set of document.querySelectorAll(".key-set")) {
		const { action } = set.dataset, chosen = Boolean(waiting && waiting.action === action), text = keyOf(action);
		set.textContent = chosen ? "Press a key…" : text || "Not set";
		set.classList.toggle("primary", chosen);
		set.title = chosen ? "Esc cancels" : "Click, then press the new key";
		set.previousElementSibling.style.visibility = text && !chosen ? "" : "hidden";  // keeps its room, so the row doesn't jump
	}
}

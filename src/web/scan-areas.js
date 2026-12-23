// Search areas for the screen reading: drag a frame on a picture of the game, for when the automatic search misses.
import { api, el, settings, toast, withToken } from "./core.js";
import { button, pictureButtons, pictureFrame } from "./picture-frame.js";
import { openScanTeach } from "./scan-teach.js";

const PARTS = [
	{ id: "signature", name: "Scan signature", page: "scanning", hint: "Frame where the marker with the number shows up. Leave room: it moves with the rock." },
	{ id: "rock", name: "Scan results", page: "mining", hint: "Frame the whole panel, from its heading to INSTABILITY." },
	{ id: "vtol", name: "VTOL symbol", page: "scm", hint: "Frame the place of the VTOL symbol, left of the stick cross. Leave some room: the HUD moves. A small frame is read faster." },
];
let dialog = null, picture, hint, result, tabs, automatic, tryOut, teach, forget;
let part = PARTS[0], own = false;  // own: the user chose or took this picture, so it stays for every tab

/** What a try found, in words. */
export function foundText(id, found) {
	if (!found) return id === "vtol" ? "The flight HUD wasn't found by itself: draw a frame around the symbol" : "Nothing found in this picture";
	if (id === "signature") return `Read ${found.signature.toLocaleString("en-US")}: ${found.matches.map(match => `${match.count}× ${match.name}`).join(", ")}`;
	if (id === "vtol") return found.vtol == null ? "The symbol isn't clear in this picture" : found.vtol ? "VTOL is on" : "No VTOL symbol here: off";
	const values = [found.name, found.mass != null && `mass ${found.mass.toLocaleString("en-US")}`, found.resistance != null && `resistance ${found.resistance}%`,
		found.instability != null && `instability ${found.instability}`].filter(Boolean);
	return values.length ? `Read ${values.join(", ")}` : "Panel found, but its values aren't clear enough";
}

const areaOf = id => (settings.scan_areas || {})[id] || null;
const isTaught = id => (settings.taught_symbols || []).includes(id);

function show() {
	for (const tab of tabs.children) tab.setAttribute("aria-pressed", String(tab.dataset.part === part.id));
	hint.textContent = part.hint;
	const taught = isTaught(part.id);
	result.textContent = (areaOf(part.id) ? "Looks only inside the frame" : "Automatic: no frame drawn")
		+ (taught ? areaOf(part.id) ? ", also for the symbol you taught" : ". The symbol you taught needs a frame" : "");
	automatic.disabled = !areaOf(part.id);
	tryOut.disabled = picture.empty;
	teach.hidden = part.id !== "vtol";
	teach.textContent = taught ? "Teach again" : "Teach the symbol";
	forget.hidden = !taught;
	picture.place(areaOf(part.id));
}

async function change(path, body) {
	try {
		Object.assign(settings, await api(path, { method: "POST", body }));
	} catch (error) {
		toast(error.message);
	}
	show();
}

const save = area => change("/api/scan/area", { part: part.id, area });

async function loadPicture() {
	const page = part.page;
	await picture.show(page);
	own = false;
}

async function tryPicture() {
	const id = part.id;
	tryOut.disabled = true;
	result.textContent = "Reading…";
	try {
		const response = await fetch(withToken(`/api/scan/try/${id}`), { method: "POST", body: picture.file });
		const data = await response.json();
		if (part.id === id) result.textContent = response.ok ? foundText(id, data.found) : data.detail;
	} catch (error) {
		result.textContent = "Couldn't read this picture";
	}
	tryOut.disabled = false;
}

function build() {
	dialog = el("dialog", "scan-areas");
	dialog.setAttribute("aria-label", "Search areas");
	tabs = el("div", "scan-areas-tabs");
	for (const entry of PARTS) {
		const tab = button(entry.name, () => {
			part = entry;
			if (!own) loadPicture();
			show();
		});
		tab.dataset.part = entry.id;
		tabs.append(tab);
	}
	const head = el("div", "scan-areas-head");
	const close = button("×", () => dialog.close(), "scan-areas-close");
	close.setAttribute("aria-label", "Close");
	head.append(tabs, close);
	hint = el("p", "setting-note");
	picture = pictureFrame({
		onArea: area => {
			if (area) return save(area);
			show();
			result.textContent = "That frame is too small";
		},
		onPicture: () => { own = !picture.empty; show(); },
	});
	result = el("p", "scan-areas-result");
	result.setAttribute("role", "status");
	automatic = button("Automatic", () => save(null));
	automatic.title = "Remove the frame and search by itself";
	tryOut = button("Try it on this picture", tryPicture, "primary");
	teach = button("Teach the symbol", () => openScanTeach(show));
	teach.title = "For a HUD whose symbol looks different: show it with two pictures";
	forget = button("Forget the symbol", () => change("/api/scan/forget/vtol"));
	const actions = el("div", "setting-actions");
	actions.append(...pictureButtons(picture, say => { result.textContent = say; }), teach, forget, automatic, tryOut);
	dialog.append(head, hint, picture.element, result, actions);
	document.body.appendChild(dialog);
}

export function openScanAreas() {
	if (!dialog) build();
	loadPicture();
	show();
	dialog.showModal();
}

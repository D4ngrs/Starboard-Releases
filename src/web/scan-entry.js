// Typing a scan signature in by hand: a tap on the Scan signature tile. For when the screen reading is off or wrong.
// Not in the touchscreen window: it never takes the keyboard.
import { api, el, panel, toast } from "./core.js";

let dialog = null, input = null;

async function send(signature) {
	try {
		await api("/api/scan", { method: "POST", body: { signature } });
		dialog.close();
	} catch (error) {
		toast(error.message);
	}
}

function build() {
	dialog = el("dialog", "scan-entry");
	const form = el("form");
	const label = el("label", "", "Scan signature");
	input = el("input");
	input.inputMode = "numeric";
	input.autocomplete = "off";
	input.placeholder = "10,800";
	label.htmlFor = input.id = "scan_entry";
	const clear = el("button", "", "Clear"), show = el("button", "primary", "Show");
	clear.type = "button";
	clear.addEventListener("click", () => send(null));
	form.addEventListener("submit", event => {
		event.preventDefault();
		const signature = Number(input.value.replace(/[\s.,]/g, ""));
		if (!Number.isInteger(signature) || signature < 1000 || signature > 999999) return toast("Enter the number of the scan, such as 10,800");
		send(signature);
	});
	const actions = el("div", "setting-actions");
	actions.append(clear, show);
	form.append(label, input, actions);
	dialog.append(form);
	dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
	document.body.appendChild(dialog);
}

document.addEventListener("click", event => {
	const tile = event.target.closest && event.target.closest("[data-scan-entry]");
	if (panel || !tile || tile.closest(".editing") || !tile.closest("#canvas")) return;
	if (!dialog) build();
	input.value = "";
	dialog.showModal();
});

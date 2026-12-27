// The setup, one question per screen (user, 2026-12-27: a friend who isn't techy got lost). setup.js opens it, gives it what the
// app window can do (`does`) and tells it about every change (`draw`). Its rules: setup-logic.js.
import { api, el, toast } from "./core.js";
import { choices, connectionNote, guideScreens, startScreen } from "./setup-logic.js";

const TABS = ["Game Settings", "Graphics", "Audio", "Controls", "Keybindings", "Comms, FOIP, VR & Head Tracking"];
const ROWS = [["Local Services Access", "Local Only"], ["Game Telemetry", "Yes"], ["Game Telemetry Actions", "Yes"], ["Game Telemetry Debug Info", "Yes"], ["Game Telemetry Passphrase", "canal-iris-diamond"], ["New Game Telemetry Passphrase", "Regenerate"]];

/** A drawing of the end of the game's own menu, with the `lit` rows marked. */
function gameMenu(lit) {
	const box = el("div", "game-menu"), tabs = el("div", "game-tabs"), list = el("div", "game-rows");
	box.setAttribute("role", "img");
	box.setAttribute("aria-label", `The game's options, last tab, end of the list: ${lit.join(", ")}`);
	tabs.append(...TABS.map((name, i) => el("span", i === TABS.length - 1 ? "lit" : "", name)));
	for (const [name, value] of ROWS) {
		const row = el("div", lit.includes(name) ? "game-row lit" : "game-row");
		row.append(el("span", "", name), el("span", /Passphrase/.test(name) ? "game-value boxed" : "game-value", value));
		list.append(row);
	}
	box.append(el("div", "game-title", "Options Menu"), tabs, list);
	return box;
}

function steps(...lines) {
	const list = el("ol", "guide-list");
	list.append(...lines.map(line => el("li", "", line)));
	return list;
}

/** Opens the setup over everything below the title bar. `does`: {status(), tasks(), refresh(), extract(p4k), browse, register,
 *  importOld, finish(), look(), closed(), button(), legal, again}; browse, register and importOld are null where they can't be done.
 *  `again`: opened by hand, so it can simply be closed. */
export function openGuide(does) {
	const shell = document.querySelector(".shell"), box = el("section", "welcome"), inner = el("div", "welcome-inner");
	box.setAttribute("aria-label", "Setup");
	const { button } = does;
	let at = startScreen(does.status(), does.tasks(), does.again), picked = "", connection = null, debug = null, timer = null, open = true, part = {};

	const count = el("span", "guide-count"), body = el("div", "guide-body");
	const title = el("h1", "welcome-title");
	title.tabIndex = -1;
	const aside = button(does.again ? "Close" : "Look around first", "ghost", () => { close(); if (!does.again) return does.look(); });
	const back = button("Back", "ghost", () => go(-1)), next = button("Next", "primary", () => at === "ready" ? finish() : go(1));
	const actions = el("div", "welcome-actions");
	const right = el("div", "guide-next");
	right.append(back, next);
	actions.append(aside, count, right);

	const screens = () => guideScreens(does.status(), does.tasks());

	function close() {
		open = false;
		clearTimeout(timer);
		box.remove();
		shell.inert = false;
		document.documentElement.classList.remove("welcoming");
		does.closed();
	}

	function finish() {
		close();
		return does.finish();
	}

	function go(by) {
		const all = screens();
		at = all[Math.min(all.length - 1, Math.max(0, all.indexOf(at) + by))];
		build();
		title.focus();
	}

	async function ask() {  // how the connection to the game is, while a screen shows it
		clearTimeout(timer);
		const now = at;
		try {
			({ state: connection, debug } = await api("/api/setup/connection"));
		} catch (error) { /* Starboard's server restarts: ask again */ }
		if (!open || at !== now) return;
		draw();
		timer = setTimeout(ask, 2500);
	}

	const make = {
		welcome() {
			title.textContent = "Welcome to Starboard";
			body.append(el("p", "guide-text", "Starboard shows live information from Star Citizen and lets you control the game with buttons. You can use it on your PC, on top of the game or on a tablet."),
				el("p", "guide-text", "Let's connect it to your game first. This takes about three minutes, and you only have to do it once."));
			if (does.importOld) body.append(button("I have an old Starboard folder", "ghost", does.importOld));
			body.append(el("p", "legal", does.legal));
		},
		game() {
			title.textContent = "Where is your game?";
			part.select = el("select", "setting-select");
			part.select.setAttribute("aria-label", "Game folder");
			part.select.addEventListener("change", () => { picked = part.select.value; });
			part.copy = button("Yes, use this one", "primary", () => does.extract(picked));
			const row = el("div", "guide-row");
			row.append(part.select, part.copy);
			if (does.browse) row.append(button("Choose another…", "ghost", async () => { picked = await does.browse() || picked; }));
			part.bar = el("div", "meter setup-progress");
			part.bar.append(el("span"));
			body.append(el("p", "guide-text", "Starboard uses the icons and the font from your game, so it needs to copy them once. Your game files are not changed."), row, part.bar, part.note = el("p", "guide-note"));
		},
		switches() {
			title.textContent = "Switch on three things in the game";
			body.append(steps("Start Star Citizen and open its Options.", "Open the last tab, “Comms, FOIP, VR & Head Tracking”, and scroll to the very end.", "Set the three marked switches to Yes."),
				gameMenu(["Game Telemetry", "Game Telemetry Actions", "Game Telemetry Debug Info"]),
				el("p", "guide-note", "The first sends your values to Starboard, the second lets its buttons work, the third is for FPS, ping and server values. Leave this menu open for the next step."));
		},
		passphrase() {
			title.textContent = "Copy the passphrase from the game";
			const form = el("form", "guide-row"), input = part.input = el("input");
			input.type = "text";
			input.autocomplete = "off";
			input.spellcheck = false;
			input.placeholder = "Paste it here";
			input.setAttribute("aria-label", "Passphrase from the game");
			part.connect = el("button", "primary", "Connect");
			part.connect.type = "submit";
			form.append(input, part.connect);
			form.addEventListener("submit", async event => {
				event.preventDefault();
				if (!input.value.trim()) return toast("Paste the passphrase first");
				part.connect.disabled = true;
				connection = "asking";
				draw();
				try {
					await api("/api/settings", { method: "POST", body: { passphrase: input.value.trim() } });
					await api("/api/telemetry/reconnect", { method: "POST" });
					await does.refresh();
				} catch (error) {
					toast(error.message);
				}
				part.connect.disabled = false;
				ask();
			});
			part.note = el("p", "guide-note guide-state");
			part.note.setAttribute("aria-live", "polite");
			body.append(el("p", "guide-text", "You can find it in the same menu, next to “Game Telemetry Passphrase”. Click it to copy it, then paste it here with Ctrl + V. The passphrase in the picture is only an example."),
				el("p", "guide-text", "If you don't see a passphrase yet, click “Regenerate” once to create one. If you already have one, don't click it, because that would replace your passphrase."),
				gameMenu(["Game Telemetry Passphrase"]), form, part.note);
			ask();
		},
		overlay() {
			title.textContent = "Allow the overlay";
			part.allow = button("Allow", "primary", does.register);
			body.append(el("p", "guide-text", "The overlay shows your tiles on top of the game. It needs permission from Windows, so that your overlay keys work while you're playing."),
				el("p", "guide-text", "When you click “Allow”, Windows asks if you want to allow this app to make changes. Click “Yes”. If you skip this step, Windows will ask you every time."), part.allow, part.note = el("p", "guide-note guide-state"));
		},
		ready() {
			title.textContent = "You're ready";
			body.append(part.note = el("p", "guide-note guide-state"), el("p", "guide-text", "You can change all of this later in Settings, under Setup."));
			ask();
		},
	};

	function build() {
		clearTimeout(timer);
		part = {};
		connection = null;
		body.textContent = "";
		make[at]();
		box.dataset.screen = at;
		box.scrollTop = 0;
		draw();
	}

	function draw() {
		const status = does.status(), tasks = does.tasks(), all = screens(), index = all.indexOf(at);
		count.textContent = index && at !== "ready" ? `Step ${index} of ${all.length - 2}` : "";  // the first and the last screen ask nothing
		back.hidden = !index;
		aside.hidden = at === "ready" && !does.again;
		next.textContent = at === "welcome" ? "Start" : at === "switches" ? "All three are on Yes" : at === "ready" ? "Open Starboard" : at === "overlay" && !tasks.hudTask ? "Skip" : "Next";
		next.disabled = false;
		if (at === "game") {
			const { options, selected } = choices(status), busy = status.assets === "extracting", ok = status.assets === "ok";
			if (!options.some(option => option.value === picked)) picked = selected;
			if ([...part.select.options].map(option => option.value).join() !== options.map(option => option.value).join()) part.select.replaceChildren(...options.map(option => new Option(option.label, option.value)));
			part.select.value = picked;
			part.select.hidden = !options.length;
			part.select.disabled = busy;
			part.copy.hidden = !options.length;
			part.copy.disabled = busy;
			part.copy.className = ok ? "ghost" : "primary";
			part.copy.textContent = busy ? "Copying…" : ok ? "Copy again" : "Yes, use this one";
			part.bar.hidden = !busy;
			const [done, total] = status.progress || [0, 1];
			part.bar.firstChild.style.width = `${Math.round(100 * done / (total || 1))}%`;
			part.note.dataset.state = status.error ? "bad" : ok ? "good" : "";
			part.note.textContent = status.error ? `That didn't work: ${status.error}` : ok ? "Done. The icons and the font have been copied."
				: options.length ? "" : "Starboard didn't find the game. Choose the file “Data.p4k” in the game's folder, for example in StarCitizen\\LIVE.";
			next.disabled = !ok;
		}
		if (at === "passphrase" || at === "ready") {
			const { text, state } = connectionNote(status.passphrase_set ? connection : "none", { last: at === "ready", debug });
			part.note.textContent = text;
			part.note.dataset.state = state;
			if (at === "passphrase") next.disabled = !status.passphrase_set || connection === "wrong" || connection === "asking";
		}
		if (at === "overlay") {
			part.allow.hidden = Boolean(tasks.hudTask);
			part.note.textContent = tasks.hudTask ? "Allowed. The overlay starts with the game." : "";
			part.note.dataset.state = tasks.hudTask ? "good" : "";
		}
		// One bright button: what this screen wants first.
		next.className = part.copy && status.assets !== "ok" || part.connect && connection !== "ok" || part.allow && !part.allow.hidden ? "ghost" : "primary";
	}

	inner.append(document.querySelector(".hero-icon").cloneNode(), title, body, actions);
	box.append(inner);
	document.body.append(box);
	shell.inert = true;
	document.documentElement.classList.add("welcoming");
	build();
	title.focus();
	return { box, draw };
}

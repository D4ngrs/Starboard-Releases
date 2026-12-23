// Teaching a symbol: a guide through two pictures, one with the symbol and one without. The server learns it and
// keeps it only when it can tell the two apart.
import { el, settings, withToken } from "./core.js";
import { button, pictureButtons, pictureFrame } from "./picture-frame.js";

const GOOD = ["Your whole game screen, uncropped, in the resolution you play in",
	"Sitting in the ship, looking straight ahead, with a sharp HUD",
	"A dark, calm background behind the symbol: not the sun, clouds or snow"];
const STEPS = [
	{ title: "Picture 1 of 2: VTOL on", text: "Switch VTOL on and take a picture. Then drag a rough frame around the VTOL symbol to zoom in, and a second, tight one around the symbol alone.", tips: GOOD },
	{ title: "Picture 2 of 2: VTOL off", text: "Same ship and seat, but with VTOL switched off. The frame shows where the symbol was; it should be gone here.", tips: ["Everything else on the HUD should look the same as before"] },
];
const PROBLEMS = {
	small: "The frame or the symbol is too small. Use an uncropped picture of the whole screen.",
	large: "The frame is too large. Drag it tightly around the symbol only.",
	faint: "The symbol doesn't stand out enough. Leave a little dark space around it, nothing else in the frame, or take a picture with a darker background.",
	same: "The second picture shows the symbol too, or something just like it. Use one with VTOL switched off.",
};
let dialog = null, title, text, tips, result, back, next, whole, picture, done = () => {};
const ROUGH = 0.055;  // of the picture's height: a larger frame zooms in instead of being kept
let step = 0, files = [null, null], area = null, busy = false;

/** The answer to a try to learn, in words. */
export function teachText(answer) {
	return PROBLEMS[answer.problem] || "Learned. Starboard knows this symbol now and looks for it inside your frame.";
}

function show() {
	const finished = step === STEPS.length;
	const now = STEPS[Math.min(step, STEPS.length - 1)];
	title.textContent = finished ? "Done" : now.title;
	text.textContent = finished ? "If it's not read well in the game, teach it again with another picture. “Forget the symbol” removes it." : now.text;
	tips.replaceChildren(...(finished ? [] : now.tips).map(tip => el("li", "", tip)));
	tips.hidden = finished;
	picture.locked = step > 0;
	back.hidden = step !== 1;
	next.textContent = busy ? "Learning…" : finished ? "Close" : step ? "Learn it" : "Next";
	next.disabled = busy || !finished && (!files[step] || !area);
	back.disabled = busy;
	whole.hidden = finished || !picture.zoomed;
	for (const item of dialog.querySelectorAll(".scan-teach-picture")) item.hidden = finished;
	if (!finished) result.textContent = !files[step] ? "" : step ? "Ready to learn" : area ? "Frame drawn. Drag again to change it" : picture.zoomed ? "Now a tight frame around the symbol alone" : "Drag a rough frame to zoom in";
}

async function go(to) {
	const kept = area;
	step = to;
	await picture.show(files[step]);
	picture.place(area = kept);
	picture.zoom(area);
	show();
}

async function learn() {
	busy = true;
	show();
	result.textContent = "Learning and trying it on both pictures…";
	let answer;
	try {
		// Both pictures in one body, the length of the first beside it.
		const where = `/api/scan/teach/vtol?area=${area.join(",")}&split=${files[0].size}`;
		const response = await fetch(withToken(where), { method: "POST", body: new Blob(files) });
		answer = await response.json();
		if (!response.ok) throw new Error(typeof answer.detail === "string" ? answer.detail : "Couldn't read these pictures");
	} catch (error) {
		answer = { failed: error.message };
	}
	busy = false;
	if (answer.settings) {
		Object.assign(settings, answer.settings);
		step = STEPS.length;
		done();
	}
	show();
	result.textContent = answer.failed || teachText(answer);
}

function build() {
	dialog = el("dialog", "scan-areas scan-teach");
	dialog.setAttribute("aria-label", "Teach the VTOL symbol");
	const head = el("div", "scan-areas-head");
	const close = button("×", () => dialog.close(), "scan-areas-close");
	close.setAttribute("aria-label", "Close");
	title = el("h2", "scan-teach-title");
	head.append(title, close);
	text = el("p", "scan-teach-text");
	tips = el("ul", "scan-teach-tips setting-note");
	result = el("p", "scan-areas-result");
	result.setAttribute("role", "status");
	picture = pictureFrame({
		least: 0.003,  // the symbol alone, on a very wide screen
		onArea: drawn => {
			if (drawn && !picture.zoomed && drawn[3] - drawn[1] > ROUGH) {
				picture.zoom(drawn, 1.2);
				picture.place(area = null);
			} else if (drawn) area = drawn;
			show();
			if (!drawn) result.textContent = "That frame is too small";
		},
		onPicture: () => {
			if (step === STEPS.length) return;
			files[step] = picture.file;
			if (step === 0 && area) {
				picture.place(area = null);  // another picture, another place
				picture.zoom(null);
			}
			show();
		},
	});
	const pictures = pictureButtons(picture, say => { result.textContent = say; });
	pictures[0].classList.add("scan-teach-picture");
	pictures[1].classList.add("scan-teach-picture");
	back = button("Back", () => go(0));
	whole = button("Whole picture", () => { picture.zoom(null); show(); });
	next = button("Next", () => step === STEPS.length ? dialog.close() : step ? learn() : go(1), "primary");
	const actions = el("div", "setting-actions");
	actions.append(...pictures, whole, back, next);
	dialog.append(head, text, tips, picture.element, result, actions);
	document.body.appendChild(dialog);
}

/** whenLearned(): called once the symbol is kept. */
export function openScanTeach(whenLearned) {
	if (!dialog) build();
	done = whenLearned;
	files = [null, null];
	area = null;
	busy = false;
	go(0);
	dialog.showModal();
}

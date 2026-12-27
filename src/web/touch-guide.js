// The short guide on the touchscreen itself: opens the first time, and again from Settings. Its steps are pure (tests/js/touch-window.test.mjs).

const SEEN_KEY = "sb_touch_guide";

/** `parts`: "buttons" and/or "info", as shown; `upright`: one above the other; `edit`: the parts have an Edit button.
 *  `on`: the part the step is about (else both); `target`: what lights up in it. */
export function guideSteps(parts, upright, edit) {
	const both = parts.length > 1, [first, second] = upright ? ["Top", "Bottom"] : ["Left", "Right"];
	const all = [
		{ on: "buttons", title: both ? `${first}: Buttons` : "Buttons", text: "Tap a button to use it in the game, for example to turn on your lights. The button lights up while something is switched on." },
		{ on: "info", title: both ? `${second}: Info` : "Info", text: "Here you can see live information about you and your ship." },
		{ target: "#page_tabs", title: "Different pages for different situations", text: `There are pages for walking, flying and more. Tap a name to open one.${both ? " Buttons and Info have separate pages." : ""} If “Follow game” is on, Starboard switches them for you while you play.` },
		{ target: "#swipe_bar", title: "More than one page", text: "If you see “Page 1 of 2” here, swipe left or right to see the other page." },
		{ target: "#touch_edit", needsEdit: true, title: "Make it yours", text: "Tap “Edit” to change this page on your PC. You can add, move or delete things there, and you'll see the changes on this screen right away. “+ Page” adds another page." },
	];
	return all.filter(step => (!step.on || parts.includes(step.on)) && (edit || !step.needsEdit));
}

/** Opens the guide over `main`, which holds the parts' frames ({part, frame}). */
export function openGuide(main, frames, edit) {
	if (main.querySelector(".guide")) return;
	const steps = guideSteps(frames.map(({ part }) => part), innerHeight > innerWidth, edit);
	const make = (tag, name, text = "") => Object.assign(document.createElement(tag), { className: name, textContent: text });
	const box = make("div", "guide"), card = make("section", "guide-card"), title = make("h2", ""), text = make("p", ""), row = make("div", "guide-actions");
	const count = make("span", "guide-count"), skip = make("button", "", "Skip"), back = make("button", "", "Back"), next = make("button", "primary", "Next");
	const lights = frames.map(() => make("div", "guide-light"));
	let index = 0;
	card.setAttribute("role", "dialog");
	card.setAttribute("aria-label", "How this screen works");
	row.append(count, skip, back, next);
	card.append(title, text, row);
	box.append(...lights, card);
	main.append(box);

	const place = () => {  // the pages in the frames load and change under it
		const step = steps[index], shown = [];
		frames.forEach(({ part, frame }, number) => {
			const light = lights[number], target = step.target && frame.contentDocument && frame.contentDocument.querySelector(step.target);
			const rect = step.on ? step.on === part && { left: 4, top: 4, width: frame.offsetWidth - 8, height: frame.offsetHeight - 8 } : target && target.getBoundingClientRect();
			light.hidden = !rect || !rect.width;
			if (light.hidden) return;
			shown.push(frame);
			Object.assign(light.style, { left: `${frame.offsetLeft + rect.left}px`, top: `${frame.offsetTop + rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
		});
		const over = step.on && shown.length ? shown[0] : main;  // in the middle of its part, or of the screen
		card.style.left = `${(step.on ? over.offsetLeft : 0) + over.offsetWidth / 2}px`;
		card.style.top = `${(step.on ? over.offsetTop : 0) + over.offsetHeight / 2}px`;
	};
	const go = number => {
		if (number >= steps.length) return end();
		index = Math.max(0, number);
		title.textContent = steps[index].title;
		text.textContent = steps[index].text;
		count.textContent = `${index + 1} of ${steps.length}`;
		back.hidden = index === 0;
		skip.hidden = index === steps.length - 1;
		next.textContent = skip.hidden ? "Done" : "Next";
		place();
	};
	const timer = setInterval(place, 250);
	const end = () => {
		clearInterval(timer);
		box.remove();
		localStorage.setItem(SEEN_KEY, "1");
	};
	skip.addEventListener("click", end);
	back.addEventListener("click", () => go(index - 1));
	next.addEventListener("click", () => go(index + 1));
	go(0);
}

export const guideDue = () => localStorage.getItem(SEEN_KEY) === null;
/** Shows it again: at once where the window is open, else when it opens. */
export const guideAgain = () => localStorage.removeItem(SEEN_KEY);

// The tour's steps and geometry, pure (tests/js/look.test.mjs); shown by tour.js.

/** The steps in order. `targets`: the controls lit up together; `tryIt`: they can be used during the step. */
export function tourSteps(phone) {
	const steps = [
		{ view: "home", targets: phone ? ["#sidebar"] : ["#nav_open", ".view-steps"], title: "Getting around",
			text: phone ? "The bar at the bottom switches between Home, Buttons, Info, Overlay and Settings." : "The menu opens any view: Buttons, Info, Overlay and Settings. The arrows step through them one by one." },
		{ view: "home", targets: ["#demo_button", ".lights"], title: "Connected or not",
			text: "The two lights show whether the game and the overlay are connected. Without the game, Demo plays a made-up flight in every view. It is playing now." },
		{ view: "buttons", targets: ["#canvas_wrap"], title: "Buttons",
			text: "One tap does the action in the game and the button shows its state. Risky ones like Eject need several taps." },
		{ view: "buttons", targets: phone ? ["#page_select", "#page_follow"] : ["#page_tabs", "#page_follow"], title: "Pages that follow you",
			text: "Each seat has its own page. With Follow game on, the page changes when you sit down or stand up. The green dot marks where you are." },
		{ view: "buttons", targets: ["#edit_start"], desktop: true, title: "Make it yours",
			text: "The pencil opens edit mode: add buttons and tiles, move them, resize them or remove them. It works the same way in Info." },
		{ view: "info", targets: ["#canvas_wrap"], title: "Info",
			text: "Live values of you and your ship: health, shields, fuel, speed and more. These pages follow you too." },
		{ view: "overlay", targets: ["#ovt_stage"], title: "The in-game overlay",
			text: "These panels lie over the game itself. Add tiles below the picture and drag them into place; click a panel for its own settings. In the game, F9 hides the overlay and F10 edits it." },
		{ view: "settings", targets: ["#settings_game"], title: "Settings: game connection",
			text: "Starboard reads the game through its telemetry. If the light stays amber in the game, check the passphrase here." },
		{ view: "settings", targets: ["#settings_look"], tryIt: true, title: "Settings: look",
			text: "Four designs and nine colour themes, in any combination. Try them now. “Open as a window” keeps these choices open over every view." },
		{ view: "settings", targets: ["#settings_lan"], desktop: true, title: "Settings: tablet and phone",
			text: "Turn on access and restart Starboard. Then open the link shown here on a device in your home network." },
		{ view: "settings", targets: ["#settings_tour"], title: "That's it",
			text: "You can start this tour again here at any time. Fly safe!" },
	];
	return steps.filter(step => !phone || !step.desktop);
}

/** The box around all rects plus an edge, cut to `bounds`; null when nothing is left. */
export function union(rects, bounds, edge) {
	if (!rects.length) return null;
	const box = {
		left: Math.max(bounds.left, Math.min(...rects.map(r => r.left)) - edge), top: Math.max(bounds.top, Math.min(...rects.map(r => r.top)) - edge),
		right: Math.min(bounds.right, Math.max(...rects.map(r => r.right)) + edge), bottom: Math.min(bounds.bottom, Math.max(...rects.map(r => r.bottom)) + edge),
	};
	return box.right - box.left > 4 && box.bottom - box.top > 4 ? box : null;
}

/** Where the card goes: below the lit area, above it, right or left of it, else in its lower part. Always on screen. */
export function placeCard(area, card, screen, gap = 14) {
	const fit = (value, size, room) => Math.max(gap, Math.min(value, room - size - gap));
	if (!area) return { left: fit((screen.width - card.width) / 2, card.width, screen.width), top: fit((screen.height - card.height) / 2, card.height, screen.height) };
	const across = fit((area.left + area.right - card.width) / 2, card.width, screen.width);
	const down = fit((area.top + area.bottom - card.height) / 2, card.height, screen.height);
	if (area.bottom + gap * 2 + card.height <= screen.height) return { left: across, top: area.bottom + gap };
	if (area.top - gap * 2 - card.height >= 0) return { left: across, top: area.top - gap - card.height };
	if (area.right + gap * 2 + card.width <= screen.width) return { left: area.right + gap, top: down };
	if (area.left - gap * 2 - card.width >= 0) return { left: area.left - gap - card.width, top: down };
	return { left: across, top: screen.height - card.height - gap * 2 };
}

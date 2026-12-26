// The tour's steps and geometry, pure (tests/js/look.test.mjs); shown by tour.js.

/** The last version with big changes. Raise it with the next one and rewrite newsSteps(): after the update the short tour opens once. */
export const NEWS = "0.6";
/** Its new tiles: first in their lists, marked "New". */
export const NEW_TILES = { info: ["flight_display"], overlay: ["flight_display"] };
/** The tiles' ids with the new ones first. */
export const newFirst = (ids, list) => [...NEW_TILES[list].filter(id => ids.includes(id)), ...ids.filter(id => !NEW_TILES[list].includes(id))];

/** Which tour comes by itself. `seen`: what the last one left ("1" before 0.5.0, null: none yet), `setup`: the setup was just finished. */
export function tourDue(seen, setup) {
	if (seen === null) return setup ? "full" : null;
	return seen === NEWS ? null : "news";
}

const CUSTOM = { view: "info", edit: true, art: "combine", targets: ["#library .tile.custom"], desktop: true, title: "Custom tiles",
	text: "Put several tiles into one, such as food and water. In edit mode, hold a tile over another and drop it on “Combine”, or add an empty “Custom tile” and drop tiles into it. Inside, you can still move and resize each one." };
const MAP = { view: "map", targets: ["#view_map"], title: "Map",
	text: "The star systems and where you are: the last place the game named, and your jump while you are in quantum travel. Pick a planet to see its landing zone, stations and moons." };
const HISTORY = { view: "history", targets: ["#view_history"], title: "History",
	text: "Your play sessions, saved on this PC: a graph of each, with its contracts, ship kills, quantum jumps and balance changes. The ones you see now are made up." };

const KEYS = { view: "settings", targets: ["#settings_keys"], title: "Choose your keys",
	text: "Set the keys that hide and edit the overlay. If you changed the game's camera key, enter it here too, so the overlay still hides in third person. A new key works right away." };

const forDevice = (steps, phone) => steps.filter(step => !phone || !step.desktop);

/** The short tour after an update with big changes: only what is new. */
export function newsSteps(phone) {
	return forDevice([
		{ view: "home", targets: phone ? ["#sidebar"] : ["#nav_open", ".view-steps"], title: `New in Starboard ${NEWS}`,
			text: "A window for a second touchscreen, a Flight display and custom tiles that are easier to build. Here are the big changes in a minute." },
		{ view: "settings", targets: ["#settings_touch"], desktop: true, title: "Touchscreen window",
			text: "Buttons, info or both side by side on a second screen such as the Corsair Xeneon Edge. Taps there don't take you out of the game. No such screen? Preview shows it in a window." },
		{ view: "info", edit: true, live: NEW_TILES.info, targets: ["#library .tile.new"], desktop: true, title: "Flight display",
			text: "Speed, altitude and heading on scales around the horizon, with a “Too low” warning. In the list it is marked “New”." },
		{ view: "overlay", targets: ["#ovt_tiles .tile.new"], title: "In the overlay too",
			text: "The Flight display also lies over the game, marked “New” in the list. Game performance can now show a graph with the highest, lowest and 1% low FPS." },
		CUSTOM,
		{ view: "settings", targets: ["#settings_tour"], title: "That's it",
			text: "The full tour of Starboard starts here, at any time. This short one and the full list of changes are under “What's new”. Fly safe!" },
	], phone);
}

/** The steps in order. `keys`: the texts of the keys that hide and edit the overlay, "" without one. `targets`: the controls lit up together; `tryIt`: they can be used during the step. */
export function tourSteps(phone, keys = { toggle: "F9", edit: "F10" }) {
	const inGame = [keys.toggle && `${keys.toggle} hides the overlay`, keys.edit && `${keys.edit} edits it`].filter(Boolean).join(" and ");
	const steps = [
		{ view: "home", targets: phone ? ["#sidebar"] : ["#nav_open", ".view-steps"], title: "Getting around",
			text: phone ? "The bar at the bottom switches between Home, Buttons, Info, Overlay, Map, History and Settings." : "The menu opens any view: Buttons, Info, Overlay, Map, History and Settings. The arrows step through them one by one." },
		{ view: "home", targets: ["#demo_button", ".lights"], title: "Connected or not",
			text: "The two lights show whether the game and the overlay are connected. Without the game, Demo plays a made-up flight in every view. It is playing now." },
		{ view: "buttons", targets: ["#canvas_wrap"], title: "Buttons",
			text: "One tap does the action in the game and the button shows its state. Risky ones like Eject need several taps." },
		{ view: "buttons", targets: phone ? ["#page_select", "#page_follow"] : ["#page_tabs", "#page_follow"], title: "Pages that follow you",
			text: "Each seat has its own page. With Follow game on, the page changes when you sit down or stand up. The green dot marks where you are." },
		{ view: "buttons", targets: ["#edit_start"], desktop: true, title: "Make it yours",
			text: "The pencil opens edit mode: add buttons and tiles, move them, resize them or remove them. It works the same way in Info." },
		{ view: "info", targets: ["#canvas_wrap"], title: "Info",
			text: "Live values of you and your ship: health, shields, fuel, speed, a flight graph, your last activity and more. These pages follow you too." },
		CUSTOM,
		{ view: "overlay", targets: ["#ovt_stage"], title: "The in-game overlay",
			text: "These panels lie over the game itself. Add tiles below the picture and drag them into place; click a panel for its own settings." + (inGame ? ` In the game, ${inGame}.` : "") },
		MAP,
		HISTORY,
		{ view: "settings", targets: ["#settings_game"], title: "Settings: game connection",
			text: "Starboard reads the game through its telemetry. If the light stays amber in the game, check the passphrase here." },
		KEYS,
		{ view: "settings", targets: ["#settings_look"], tryIt: true, title: "Settings: look",
			text: "Four designs and nine colour themes, in any combination. Try them now. “Open as a window” keeps these choices open over every view." },
		{ view: "settings", targets: ["#settings_lan"], desktop: true, title: "Settings: tablet and phone",
			text: "Turn on access and restart Starboard. Then open the link shown here on a device in your home network." },
		{ view: "settings", targets: ["#settings_tour"], title: "That's it",
			text: "You can start this tour again here at any time. Fly safe!" },
	];
	return forDevice(steps, phone);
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

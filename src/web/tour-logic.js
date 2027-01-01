// The tour's steps and geometry, pure (tests/js/look.test.mjs); shown by tour.js.

/** The last version with big changes. Raise it with the next one and rewrite newsSteps(): after the update the short tour opens once. */
export const NEWS = "0.8";
/** Its new tiles: first in their lists, marked "New". */
export const NEW_TILES = { info: [], overlay: [] };
/** The tiles' ids with the new ones first. */
export const newFirst = (ids, list) => [...NEW_TILES[list].filter(id => ids.includes(id)), ...ids.filter(id => !NEW_TILES[list].includes(id))];

/** Which tour comes by itself. `seen`: what the last one left ("1" before 0.5.0, null: none yet), `setup`: the setup was just finished. */
export function tourDue(seen, setup) {
	if (seen === null) return setup ? "full" : null;
	return seen === NEWS ? null : "news";
}

const CUSTOM = { view: "info", edit: true, art: "combine", targets: ["#library .tile.custom"], desktop: true, title: "Custom tiles",
	text: "You can combine several tiles into one, for example food and water. In edit mode, drag a tile onto another one and drop it on “Combine”. You can also add an empty “Custom tile” and drag tiles into it." };
const MAP = { view: "map", targets: ["#view_map"], title: "Map",
	text: "The map shows the star systems and the last place you visited. Choose a planet to see its landing zone, stations and moons." };
const HISTORY = { view: "history", open: "[data-mode=sessions]", targets: ["#view_history"], title: "History",
	text: "Starboard remembers your play sessions, including contracts, kills, lost ships, quantum jumps and money. All of this stays on your PC. The sessions you see right now are only examples." };

const blueprints = phone => ({ view: "history", open: "[data-mode=blueprints]", targets: ["#view_history"], title: "Blueprints",
	text: `This list shows the blueprints you've received and which contract they came from. ${phone ? "You can choose a group at the top" : "You can choose a group on the left, or click a heading to sort the list"}. If a wipe ever takes your blueprints, you can tell Starboard here.` });

const KEYS = { view: "settings", targets: ["#settings_keys"], title: "Choose your keys",
	text: "Here you can choose which keys hide and edit the overlay. The overlay also hides when you switch to third person. If you changed the camera key in your game, enter it here too." };

const forDevice = (steps, phone) => steps.filter(step => !phone || !step.desktop);

/** The short tour after an update with big changes: only what is new. */
export function newsSteps(phone) {
	return forDevice([
		{ view: "home", targets: phone ? ["#sidebar"] : ["#nav_open", ".view-steps"], title: `New in Starboard ${NEWS}`,
			text: "Starboard now remembers more of what happens while you play. Here's a quick look at the most important changes." },
		{ view: "history", open: "[data-mode=all]", targets: [phone ? "#view_history .hist-events" : "#view_history"], title: "Destroyed ships",
			text: "The history now also shows ships you lost and ships that were destroyed near you. If the game says who did it, you can see that too. The entries you see right now are only examples." },
		blueprints(phone),
		{ view: "buttons", targets: phone ? ["#page_select"] : ["#page_tabs [data-page=salvage]"], title: "Salvage page",
			text: "There's a new button page for salvaging. If “Follow game” is on, it opens by itself when you switch to salvage mode." },
		{ view: "settings", targets: ["#settings_lan"], desktop: true, title: "Tablet and phone",
			text: "It's now easier to use Starboard on a tablet or phone. When access is turned on, a QR code appears here. Scan it with the camera of your device." },
		{ view: "help", targets: ["#help_tour"], title: "That's it",
			text: "If you want to see everything Starboard can do, you can start the full tour here at any time. Fly safe!" },
	], phone);
}

/** The first part: things to do yourself, on a copy of the user's pages (practice.js). `done`: the task the step waits for, `yes`: what then stands in place of the text,
 *  `result`: what is lit then; `edit`: starts in edit mode; `last`: only the last visible target is lit; `side`: the card goes to the right edge; `choice`: the end, or on with tourSteps(). */
export function practiceSteps(phone, { toggle = "" } = {}) {
	const click = phone ? "Tap" : "Click", tile = ["#canvas", "#canvas_wrap .popover"];
	const steps = [
		{ view: "buttons", targets: [], title: "Welcome to Starboard",
			text: `Let's go through the basics together. You'll use a copy of your pages, so you can ${click.toLowerCase()} and change anything. Nothing is saved, and nothing is sent to your game.` },
		{ view: "buttons", done: "press", targets: ["#canvas .widget"], title: "Buttons",
			text: `These buttons control your game, so you don't have to remember all the keys. ${click} any button to try it.`,
			yes: "That's all it takes. Buttons for things like lights or landing gear light up while they're switched on." },
		{ view: "buttons", done: "page", result: ["#canvas .widget"], targets: phone ? ["#page_select"] : ["#page_tabs"], title: "Pages",
			text: `You need different buttons on foot than in a ship, so there are several pages. ${phone ? "Choose" : "Click"} another one.`,
			yes: "While you play, Starboard can switch pages for you. For example, it opens the ship page when you sit down in the pilot seat. You can turn this on and off with “Follow game”." },
		{ view: "buttons", done: "info", result: ["#canvas .widget"], last: true, menu: true, targets: ["#nav_open", "#sidebar [data-view=info]"], title: "Info pages",
			text: phone ? "Starboard can also show live values from your game. Tap “Info” at the bottom." : "Starboard can also show live values from your game. Open the menu and click “Info”.",
			yes: "Here you can see things like your health, your fuel or where you are. The values you see right now are only examples." },
		{ view: "info", done: "edit", result: ["#canvas"], desktop: true, targets: ["#edit_start"], title: "Edit mode",
			text: "You can change every page to your liking. Click the pencil to start.",
			yes: "You're now in edit mode. You can move, resize and delete the tiles on this page. Below it is a list of all the tiles you can add." },
		{ view: "info", edit: true, done: "add", result: ["#canvas .widget.selected", "#canvas_wrap .popover"], desktop: true, side: true, targets: ["#library_tiles"], title: "Add a tile",
			text: "Click any tile in this list to add it to your page.",
			yes: "The tile is now on your page. Its settings open next to it, so you can choose what it shows." },
		{ view: "info", edit: true, done: "move", desktop: true, targets: tile, title: "Move a tile",
			text: "Drag any tile to a different place on the page.",
			yes: "If there's another tile in the way, it moves aside." },
		{ view: "info", edit: true, done: "size", desktop: true, targets: tile, title: "Resize a tile",
			text: "Every tile has a small blue corner at the bottom right. Drag it to change the size. A tile can only grow if there's free space next to it.",
			yes: "The text grows with the tile. Some tiles also show more details when they're bigger." },
		{ view: "info", edit: true, done: "remove", desktop: true, targets: tile, title: "Delete a tile",
			text: "Click a tile to open its settings, then click the bin.",
			yes: "The tile is gone. If you delete something by accident, click “Undo” at the top." },
		{ view: "info", edit: true, done: "finish", result: ["#canvas .widget"], desktop: true, targets: ["#edit_done"], title: "Leave edit mode",
			text: "When you're happy with your page, click “Done”.",
			yes: "You don't have to save anything, Starboard does that for you. You can edit your button pages in the same way." },
		...toggle ? [{ view: "overlay", done: "keys", desktop: true, targets: ["#ovt_stage"], title: "The overlay",
			text: `The overlay shows tiles on top of your game. This is a preview of it. You can hide the overlay with ${toggle}. Try it now, then press ${toggle} again to bring it back.`,
			yes: `${toggle} also works while you're playing.` }] : [],
		{ view: "home", targets: [], choice: true, title: "Those are the basics",
			text: `Do you want to see what else Starboard can do? You can also do this later: open “Help” ${phone ? "in Settings" : "in the menu"} and ${click.toLowerCase()} “Show the tour”.` },
	];
	return forDevice(steps, phone).map(step => ({ ...step, practice: true }));
}

/** The rest, only to look at. `keys`: the texts of the keys that hide and edit the overlay, "" without one. `targets`: the controls lit up together; `tryIt`: they can be used during the step; `open`: the part of the page the step is about, opened by its button. */
export function tourSteps(phone, keys = { toggle: "F9", edit: "F10" }) {
	const inGame = [keys.toggle && `${keys.toggle} hides the overlay`, keys.edit && `${keys.edit} edits it`].filter(Boolean).join(" and ");
	const steps = [
		{ view: "home", targets: ["#demo_button", ".lights"], title: "Connection and demo",
			text: "These two lights show whether Starboard is connected to your game and whether the overlay is running. If you want to look around without the game, click “Demo”. It fills Starboard with example values." },
		CUSTOM,
		{ view: "overlay", targets: ["#ovt_stage"], title: "The in-game overlay",
			text: "Here you choose what the overlay shows. Add tiles from the list below, drag them where you want them, and click one to change its settings." + (inGame ? ` In the game, ${inGame}.` : "") },
		MAP,
		HISTORY,
		blueprints(phone),
		{ view: "settings", targets: ["#settings_game"], title: "Game connection",
			text: "If your game is running but Starboard doesn't connect, check your passphrase here." },
		KEYS,
		{ view: "settings", targets: ["#settings_look"], tryIt: true, title: "Design and colours",
			text: "You can change how Starboard looks. Go ahead and try a few designs and colours." },
		{ view: "settings", targets: ["#settings_lan"], desktop: true, title: "Tablet and phone",
			text: "You can also use Starboard on a tablet or phone in your home network. Turn on access and restart Starboard. A QR code then appears here, and you scan it with the camera of your device." },
		{ view: "help", targets: ["#help_tour"], title: "That's it",
			text: "If you want to see the tour again, you can start it here. This page also helps you when something doesn't work. Fly safe!" },
	];
	return forDevice(steps, phone);
}

/** The explanation a page gets the first time it is opened (first-look.js), null for the others. */
export function firstLook(view, phone, { toggle = "", edit = "" } = {}) {
	const keys = [toggle && `${toggle} hides and shows the overlay`, edit && `${edit} lets you move the tiles right in the game`].filter(Boolean).join(", and ");
	return {
		overlay: { title: "The Overlay page", text: [
			"Here you set up the tiles that appear on top of your game. Add tiles from the list and drag them where you want them in the picture. If you click a tile in the picture, you can change its settings.",
			...keys && !phone ? [`While you're playing, ${keys}.`] : [],
		] },
		map: { title: "The Map page", text: [
			"The map shows the star systems and the last place you visited.",
			phone ? "Move it with one finger and zoom with two. Tap a planet to see its landing zone, stations and moons." : "Drag the map to move it and use the mouse wheel to zoom. Click a planet to see its landing zone, stations and moons.",
		] },
		history: { title: "The History page", text: [
			"Starboard remembers your play sessions, including contracts, kills, lost ships, quantum jumps and money. They appear here after you've played.",
			"Under “Blueprints” you find all the blueprints you've received.",
			"All of this stays on your PC.",
		] },
	}[view] || null;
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

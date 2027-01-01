// What the Help page says, pure (tests/js/help.test.mjs); shown by help.js.
// Written for people who don't know Starboard yet: ordinary sentences, and a button that leads to the right place.

/** The connection to the game in words. `state`: GET /api/setup/connection (`debug`: false without its third switch), null while asking, "gone" when Starboard's server doesn't answer. */
export function connectionHelp(state, debug = null) {
	if (state === null) return { state: "idle", title: "Checking the connection…", text: "" };
	if (state === "gone") return { state: "bad", title: "Starboard isn't responding", text: "Its server isn't running. Close Starboard and open it again." };
	if (state === "none") return { state: "warn", title: "Starboard isn't connected to your game yet", text: "It needs the passphrase from your game's options.", setup: true };
	if (state === "wrong") return { state: "bad", title: "The passphrase is wrong", text: "It doesn't match the one in your game. This happens if you clicked “Regenerate” in the game. Copy the new passphrase and enter it again.", setup: true };
	if (state === "off") {
		return { state: "warn", title: "Starboard can't reach your game", text: "If Star Citizen isn't running, everything is fine: Starboard connects when you start it. If it is running, check that “Game Telemetry” is set to Yes in the game's options.", setup: true };
	}
	if (debug === false) {
		return { state: "warn", title: "Connected, but some values are missing", text: "“Game Telemetry Debug Info” is set to No in the game's options. Set it to Yes to see FPS, ping and server values.", setup: true };
	}
	return { state: "good", title: "Starboard is connected to your game", text: "" };
}

const CONTACT = "d4ngrs.starboard@gmail.com";

/** Problems and their answers. `go`: where the button leads ({label, view, card} {label, setup} or {label, copy}); `keys`: the overlay's keys as text, "" without one. */
export function problems({ toggle = "", camera = "" } = {}) {
	return [
		{ title: "My buttons do nothing", text: [
			"First look at the connection at the top of this page. Buttons only work while Starboard is connected to your game.",
			"Then check the game's options: “Game Telemetry Actions” has to be set to Yes.",
			"Some buttons only work in the right place. You can only lower the landing gear from the pilot seat, for example. If the game refuses a button, Starboard shows you a short message.",
		], go: { label: "Open the setup guide", setup: true } },
		{ title: "I don't see any values", text: [
			"First look at the connection at the top of this page.",
			"Some values only appear when they make sense. Ship values, for example, stay empty until you sit in a ship.",
			"If only FPS, ping and server values are missing, set “Game Telemetry Debug Info” to Yes in the game's options.",
		], go: { label: "Open the setup guide", setup: true } },
		{ title: "I can't see the overlay in the game", text: [
			"The light at the top right shows whether the overlay is running. Normally it starts together with the game.",
			...toggle ? [`You may have hidden it. Press ${toggle} in the game to bring it back.`] : [],
			`The overlay hides while you're in third person.${camera ? ` Starboard notices this by your camera key, which is set to ${camera}. If you use a different key in the game, change it in Settings.` : ""}`,
			"If it shows in third person and hides in first person, click “Reset to first person” on the Overlay page.",
		], go: { label: "Open the Overlay page", view: "overlay" } },
		{ title: "Why does Starboard switch pages by itself?", text: [
			"This is “Follow game”. When you sit down in a ship or stand up, Starboard opens the page that fits.",
			"If you don't want this, click “Follow game” next to the page names. When you choose a page yourself, it switches off as well, and you can turn it back on there.",
		], go: { label: "Open Buttons", view: "buttons" } },
		{ title: "How do I add a page?", text: [
			"The pages you see at the top, such as “On foot” or “Pilot”, belong to a situation in the game. You can change what's on them, but you can't add new ones.",
			"On a phone or a second touchscreen, each of them can have more than one page, and you swipe between them. To add one, click the pencil, choose “Phone” or “Touchscreen”, and click “+ Page”.",
		], go: { label: "Open Buttons", view: "buttons" } },
		{ title: "I changed something by accident", text: [
			"While you're still in edit mode, click “Undo” at the top. You can click it several times.",
			"To start over, click “Reset page” in edit mode. The page then looks like it did when you installed Starboard.",
		] },
		{ title: "How do I use Starboard on my tablet or phone?", text: [
			"Turn on access in Settings under “Tablet and phone” and click “Restart now”. Then scan the QR code there with the camera of your tablet or phone.",
			"Both devices have to be in the same home network.",
		], go: { label: "Open these settings", view: "settings", card: "settings_lan" } },
		{ title: "Icons are missing or look wrong", text: [
			"Starboard copies its icons from your game. After a game update, they may have to be copied again. Click “Extract again” in Settings under “Setup”.",
		], go: { label: "Open these settings", view: "settings", card: "settings_setup" } },
		{ title: "My problem isn't listed here", text: [
			`You can write an email to ${CONTACT}. Please describe what you did and what happened.`,
		], go: { label: "Copy the address", copy: CONTACT } },
	];
}

/** What each page is for, in the menu's order. */
export const PAGES = [
	["buttons", "Buttons for things you would normally do with a key, such as landing gear, lights or doors. There are separate pages for walking and flying."],
	["info", "Live information about you and your ship, for example health, fuel, speed and location. You decide which tiles you want to see."],
	["overlay", "The overlay shows tiles on top of the game while you play. Here you choose the tiles and where they appear."],
	["map", "A map of the star systems. It shows the last place you visited, and you can look up planets, moons and stations."],
	["history", "Your past play sessions with their flights, contracts, kills and money, and a list of your blueprints. All of this stays on your PC."],
	["settings", "The connection to your game, colours, keys, and Starboard on other devices."],
];

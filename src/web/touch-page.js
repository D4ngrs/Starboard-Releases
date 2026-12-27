// The page of the touchscreen window: the web app's Buttons and Info view, each in a frame of its own (?panel=...), so both
// can be there at once. ?show=both|buttons|info. ?preview=wide|tall: the whole page as on a Xeneon Edge, scaled to the window.
import { api, token } from "./core.js";
import { touchControls } from "./touch-screen.js";
import { guideDue, openGuide } from "./touch-guide.js";
import { applyDesign, applyTheme, currentDesign, currentTheme } from "./look.js";

const params = new URLSearchParams(location.search), show = params.get("show"), preview = params.get("preview");
const parts = ["buttons", "info"].includes(show) ? [show] : ["buttons", "info"];
const applyLook = () => { applyTheme(currentTheme()); applyDesign(currentDesign()); };  // for the background, which is drawn here
applyLook();
addEventListener("storage", event => { if (["sb_theme", "sb_design"].includes(event.key)) applyLook(); });
const main = document.getElementById("touch_parts");
const frames = parts.map((part, number) => {
	const frame = document.createElement("iframe");
	const query = new URLSearchParams({ panel: part });
	if (number === 0) query.set("status", "1");  // the AFK countdown and the game's light: once is enough
	if (touchControls()) query.set("edit", "1");  // the app's window can open the page
	if (token) query.set("token", token);
	frame.src = `/?${query}`;
	frame.title = part === "info" ? "Info" : "Buttons";
	frame.addEventListener("load", corner);
	main.appendChild(frame);
	return { part, frame };
});

/** The part in the top right corner leaves room for the window's own buttons. */
function corner() {
	const at = innerWidth >= innerHeight ? frames.length - 1 : 0;
	frames.forEach(({ frame }, number) => frame.contentDocument.documentElement.classList.toggle("corner", number === at));
}
addEventListener("resize", corner);

const guide = () => { if (guideDue()) openGuide(main, frames, Boolean(touchControls())); };
guide();
addEventListener("storage", guide);  // "Show the guide again" in Settings

if (preview) {
	const [width, height] = preview === "tall" ? [720, 2560] : [2560, 720];
	document.body.classList.add("preview", preview);
	const fit = () => {
		const scale = Math.min(innerWidth / width, innerHeight / height);
		Object.assign(main.style, { width: `${width}px`, height: `${height}px`, transform: `translate(${(innerWidth - width * scale) / 2}px, ${(innerHeight - height * scale) / 2}px) scale(${scale})` });
	};
	addEventListener("resize", fit);
	fit();
}

// Closing takes two taps, as a finger easily lands there. Only in Starboard's own window; it opens again in Settings.
const close = document.getElementById("touch_close"), text = document.getElementById("touch_close_text");
let timer = null;
function ask(on) {
	clearTimeout(timer);
	close.classList.toggle("sure", on);
	text.textContent = on ? "Tap again to close" : "";
	if (on) timer = setTimeout(() => ask(false), 3000);
}
close.hidden = Boolean(preview) || !touchControls();  // the preview has its own title bar
close.addEventListener("click", async () => {
	if (!close.classList.contains("sure")) return ask(true);
	try {
		await api("/api/settings", { method: "POST", body: { touch_window: false } });
		await touchControls().apply();
	} catch (error) {
		text.textContent = "Couldn't close";
	}
});

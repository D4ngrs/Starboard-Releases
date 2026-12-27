// Shared by every view: server calls with the token, the telemetry socket, toasts, device class.
import { touchDevice } from "./touch-screen.js";

const params = new URLSearchParams(location.search);
export const token = params.get("token") || "";
export const tokenQuery = token ? `?token=${encodeURIComponent(token)}` : "";
export const GRID = 24;
/** "buttons" or "info" in a part of the touchscreen window (touch-page.js), which shows only that view; else "". */
export const panel = ["buttons", "info"].includes(params.get("panel")) ? params.get("panel") : "";

export function withToken(path) {
	if (!token) return path;
	return path + (path.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(token);
}

export function iconUrl(name) {
	return withToken(`/icons/${encodeURIComponent(name)}.png`);
}

/** JSON call to the server. Throws Error(message in plain words) on failure. */
export async function api(path, { method = "GET", body } = {}) {
	let response;
	try {
		response = await fetch(withToken(path), {
			method,
			headers: body === undefined ? {} : { "Content-Type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	} catch (error) {
		throw new Error("Couldn't reach Starboard");
	}
	let data = null;
	try { data = await response.json(); } catch (error) { data = null; }
	if (!response.ok) {
		const detail = data && typeof data.detail === "string" ? data.detail : "Something went wrong";
		throw new Error(detail);
	}
	return data;
}

/** Message at the bottom of the screen: a failure, or with `good` something that worked. The same message is never shown twice at once. */
export function toast(message, good = false) {
	const box = document.getElementById("toasts");
	if ([...box.children].some(item => item.textContent === message)) return;
	const item = document.createElement("div");
	item.className = good ? "toast good" : "toast";
	item.textContent = message;
	box.appendChild(item);
	setTimeout(() => item.classList.add("leaving"), 3600);
	setTimeout(() => item.remove(), 4000);
}

// Telemetry: the server's WebSocket stream, shared by all views.
const subscribers = [];
export let telemetry = null;
export let connected = false;

export function onTelemetry(callback) {
	subscribers.push(callback);
	if (telemetry) callback(telemetry);
}

const connectionSubscribers = [];
export function onConnection(callback) {
	connectionSubscribers.push(callback);
	callback(connected);
}

function setConnected(value) {
	connected = value;
	for (const callback of connectionSubscribers) callback(value);
}

export function connect() {
	const scheme = location.protocol === "https:" ? "wss" : "ws";
	const socket = new WebSocket(`${scheme}://${location.host}/ws${tokenQuery}`);
	socket.onopen = () => setConnected(true);
	socket.onmessage = event => {
		telemetry = JSON.parse(event.data);
		for (const callback of subscribers) {
			try { callback(telemetry); } catch (error) { console.error(error); }  // one view failing must not stop the others
		}
	};
	socket.onclose = () => {
		setConnected(false);
		setTimeout(connect, 3000);
	};
}

// Settings the views need (phone threshold, AFK display), from /api/settings.
export const settings = { phone_max_width: 600, afk_show_in_web: true };

export async function loadSettings() {
	try {
		Object.assign(settings, await api("/api/settings"));
	} catch (error) {
		toast(error.message);
	}
	updateDevice();
}

let shown = null;
export function isPhone() {
	return !panel && innerWidth < settings.phone_max_width;
}

/** Whose layouts this screen shows: "phone", "tablet" (also a PC), or one of the touchscreen's. */
export function ownDevice() {
	if (panel) return touchDevice(innerWidth, innerHeight);
	return isPhone() ? "phone" : "tablet";
}

/** Fires "devicechange" on window when the screen crosses the phone threshold, or a touchscreen is turned. */
export function updateDevice() {
	const now = ownDevice();
	if (shown !== null && now !== shown) window.dispatchEvent(new Event("devicechange"));
	shown = now;
	document.documentElement.classList.toggle("phone", isPhone());
	document.documentElement.classList.toggle("touch-panel", Boolean(panel));
}
window.addEventListener("resize", updateDevice);

export function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

// Shared by every view: server calls with the token, the telemetry socket, toasts, device class.

const params = new URLSearchParams(location.search);
export const token = params.get("token") || "";
export const tokenQuery = token ? `?token=${encodeURIComponent(token)}` : "";
export const GRID = 24;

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

/** Failure message at the bottom of the screen; the same message is never shown twice at once. */
export function toast(message) {
	const box = document.getElementById("toasts");
	if ([...box.children].some(item => item.textContent === message)) return;
	const item = document.createElement("div");
	item.className = "toast";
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

let phone = null;
export function isPhone() {
	return innerWidth < settings.phone_max_width;
}

/** Fires "devicechange" on window when the screen crosses the phone threshold. */
export function updateDevice() {
	const now = isPhone();
	if (phone !== null && now !== phone) window.dispatchEvent(new Event("devicechange"));
	phone = now;
	document.documentElement.classList.toggle("phone", now);
}
window.addEventListener("resize", updateDevice);

export function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

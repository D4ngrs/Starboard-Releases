// The bridge between Starboard's window and the web app's Settings (src/web/setup.js): window.starboard exists only
// in the app window, never in a browser, phone or tablet. main.js only answers the app's own pages.
const { contextBridge, ipcRenderer } = require("electron");

// The web app's top bar becomes the window's title bar (src/web/app.css, .in-app).
window.addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("in-app"));

contextBridge.exposeInMainWorld("starboard", {
	state: () => ipcRenderer.invoke("starboard:state"),
	onState: callback => ipcRenderer.on("starboard:state", (event, state) => callback(state)),
	restart: which => ipcRenderer.invoke("starboard:restart", which),
	stop: which => ipcRenderer.invoke("starboard:stop", which),
	start: which => ipcRenderer.invoke("starboard:start", which),
	openLogs: () => ipcRenderer.invoke("starboard:openLogs"),
	startHud: () => ipcRenderer.invoke("starboard:startHud"),
	firstStartTest: on => ipcRenderer.invoke("starboard:firstStartTest", on),
	quit: () => ipcRenderer.invoke("starboard:quit"),
	pickFile: options => ipcRenderer.invoke("starboard:pickFile", options),
	pickFolder: options => ipcRenderer.invoke("starboard:pickFolder", options),
	tasks: {
		status: () => ipcRenderer.invoke("starboard:tasks"),
		registerHud: () => ipcRenderer.invoke("starboard:registerHudTask"),
		setLoginStart: on => ipcRenderer.invoke("starboard:setLoginStart", on),
	},
	network: {
		allowed: () => ipcRenderer.invoke("starboard:networkAllowed"),
		allow: () => ipcRenderer.invoke("starboard:allowNetwork"),
	},
	update: {
		state: () => ipcRenderer.invoke("starboard:updateState"),
		onState: callback => ipcRenderer.on("starboard:update", (event, state) => callback(state)),
		check: () => ipcRenderer.invoke("starboard:updateCheck"),
		install: () => ipcRenderer.invoke("starboard:updateInstall"),
	},
	touch: {
		state: () => ipcRenderer.invoke("starboard:touchState"),
		onState: callback => ipcRenderer.on("starboard:touch", (event, state) => callback(state)),
		apply: () => ipcRenderer.invoke("starboard:touchApply"),
		preview: shape => ipcRenderer.invoke("starboard:touchPreview", shape),
		showApp: () => ipcRenderer.invoke("starboard:touchShowApp"),
	},
	importFrom: folder => ipcRenderer.invoke("starboard:importFrom", folder),
});

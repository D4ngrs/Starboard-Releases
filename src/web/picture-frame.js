// A picture of the game with a frame to drag on it: for the search areas and for teaching a symbol.
import { api, el, toast, withToken } from "./core.js";

/** A rectangle from two corners, as parts of the picture: [left, top, right, bottom], never outside it. */
export function areaFrom(x1, y1, x2, y2) {
	const round = value => Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000;
	return [round(Math.min(x1, x2)), round(Math.min(y1, y2)), round(Math.max(x1, x2)), round(Math.max(y1, y2))];
}

/** The zoom that shows an area with room around it: { scale, x, y }, x and y are the picture's left top corner in
 * parts of the stage. Never smaller than the stage, never past the picture's edge. */
export function zoomOn(area, room = 2.5, most = 12) {
	const scale = Math.max(1, Math.min(most, 1 / (room * Math.max(area[2] - area[0], area[3] - area[1], 0.001))));
	return keepInside({ scale, x: 0.5 - (area[0] + area[2]) / 2 * scale, y: 0.5 - (area[1] + area[3]) / 2 * scale });
}

export function keepInside({ scale, x, y }) {
	const cut = value => Math.max(1 - scale, Math.min(0, value));
	return { scale, x: cut(x), y: cut(y) };
}

/** onArea(area): a new frame was dragged; with null it was too small and the old one stays.
 * least: the smallest frame, as a part of the picture's width and height.
 * onPicture(): the shown picture changed (or there is none: `empty`). */
export function pictureFrame({ onArea, onPicture = () => {}, least = 0.008 }) {
	const stage = el("div", "scan-areas-stage empty"), image = el("img"), frame = el("div", "scan-areas-frame");
	const view = el("div", "scan-areas-view");
	let shown = null, address = null, area = null, zoom = { scale: 1, x: 0, y: 0 };
	image.alt = "";
	image.draggable = false;
	frame.hidden = true;
	view.append(image, frame);
	stage.append(view, el("p", "scan-areas-none", "No picture yet. Take one while the game runs, or choose a screenshot."));

	const zoomTo = next => {
		zoom = next;
		view.style.transform = `translate(${zoom.x * 100}%, ${zoom.y * 100}%) scale(${zoom.scale})`;
		view.style.setProperty("--zoom", zoom.scale);
	};

	const self = {
		element: stage,
		locked: false,
		get zoomed() { return zoom.scale > 1; },
		/** Show an area large, or the whole picture with null. */
		zoom(to, room) { zoomTo(to ? zoomOn(to, room) : { scale: 1, x: 0, y: 0 }); },
		get empty() { return stage.classList.contains("empty"); },
		/** The picture itself, as a file to send. */
		get file() { return shown; },
		/** A file, the last picture taken for a page of the overlay ("newest": of any), or null for none. */
		async show(source) {
			let file = source instanceof Blob ? source : null;
			if (typeof source === "string") {
				const response = await fetch(withToken(source === "newest" ? "/api/overlay/screenshot-newest" : `/api/overlay/screenshot/${source}`), { cache: "no-store" }).catch(() => null);
				if (response && response.ok) file = await response.blob();
			}
			if (address) URL.revokeObjectURL(address);
			shown = file;
			address = file ? URL.createObjectURL(file) : null;
			if (address) image.src = address;
			else image.removeAttribute("src");
			stage.classList.toggle("empty", !file);
			onPicture();
		},
		place(next) {
			area = next;
			frame.hidden = !area;
			if (!area) return;
			const [left, top, right, bottom] = area.map(value => `${value * 100}%`);
			Object.assign(frame.style, { left, top, width: `calc(${right} - ${left})`, height: `calc(${bottom} - ${top})` });
		},
	};
	image.addEventListener("load", () => {
		const dialog = stage.closest("dialog");
		if (dialog) dialog.style.setProperty("--ratio", image.naturalWidth / image.naturalHeight);
	});
	image.addEventListener("error", () => {
		if (!shown) return;
		shown = null;
		stage.classList.add("empty");
		onPicture();
	});
	stage.addEventListener("wheel", event => {
		if (self.empty) return;
		event.preventDefault();
		const box = stage.getBoundingClientRect();
		const px = (event.clientX - box.left) / box.width, py = (event.clientY - box.top) / box.height;
		const scale = Math.max(1, Math.min(12, zoom.scale * (event.deltaY < 0 ? 1.25 : 0.8)));
		zoomTo(keepInside({ scale, x: px - (px - zoom.x) / zoom.scale * scale, y: py - (py - zoom.y) / zoom.scale * scale }));
	}, { passive: false });
	stage.addEventListener("pointerdown", event => {
		if (event.button || self.empty || self.locked) return;
		event.preventDefault();
		const before = area, box = image.getBoundingClientRect();
		const at = e => [(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height];
		const start = at(event);
		let drawn = null;
		const move = e => { drawn = areaFrom(...start, ...at(e)); self.place(drawn); };
		stage.setPointerCapture(event.pointerId);
		stage.addEventListener("pointermove", move);
		stage.addEventListener("lostpointercapture", () => {
			stage.removeEventListener("pointermove", move);
			if (!drawn) return;
			const fits = drawn[2] - drawn[0] >= least && drawn[3] - drawn[1] >= least;
			if (!fits) self.place(before);
			onArea(fits ? drawn : null, before);
		}, { once: true });
	});
	return self;
}

export function button(text, action, name = "") {
	const item = el("button", name, text);
	item.type = "button";
	item.addEventListener("click", action);
	return item;
}

/** Let the overlay take a picture of the game. With one monitor the game comes to the front for it and Starboard comes
 *  back. -> whether a new picture arrived. */
export async function takeGamePicture() {
	const before = (await api("/api/hud/control", { method: "POST", body: { screenshot: true } })).pictures;
	for (let i = 0; i < 40; i++) {
		await new Promise(done => setTimeout(done, 300));
		if ((await api("/api/hud/control")).pictures !== before) return true;
	}
	return false;
}

export const NO_PICTURE = "No picture came. Is a character in the game? You can also choose a screenshot";

/** "Take picture" and "Choose a picture" for a frame. say(text) reports what goes on. */
export function pictureButtons(target, say) {
	const file = el("input");
	file.type = "file";
	file.accept = "image/*";
	file.hidden = true;
	file.addEventListener("change", async () => {
		const chosen = file.files[0];
		file.value = "";
		if (chosen) await target.show(chosen);
	});
	const take = button("Take picture", async () => {
		try {
			const control = await api("/api/hud/control");
			if (!control.running) return toast("Pictures are taken by the overlay: start it with the game, or choose a picture");
			say("Taking the picture…");
			take.disabled = true;
			if (await takeGamePicture()) await target.show("newest");
			else say(NO_PICTURE);
		} catch (error) {
			toast(error.message);
		} finally {
			take.disabled = false;
		}
	});
	return [take, button("Choose a picture", () => file.click()), file];
}

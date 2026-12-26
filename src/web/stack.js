// The one layout of every tile that shows a symbol or a number with a line or two under it. All sizes come from the tile's
// own box, mostly its height, never from its content or a neighbour: so tiles of one height match by themselves, and
// their numbers and captions stand on the same lines (user, 2026-12-24). A text that is too long gets smaller by itself.
// Pure: Node tests import it.
import { getDesign } from "./gauges.js";
import { partShown } from "./tile-text.js";

const LEAST = 7.5;  // px: a smaller second line is left out (its place stays)
/** How wide a character is, as a part of the font size. */
export const charWidth = mono => { const design = getDesign(); return design === "terminal" ? 0.6 : design === "holo" ? (mono ? 0.84 : 0.62) : mono && design !== "clean" ? 0.6 : 0.54; };
const between = (low, value, high) => Math.max(low, Math.min(high, value));
const tenth = value => Math.round(value * 10) / 10;

/** The sizes for a box of width x height px with so many lines (0 to 2) under the main zone. */
export function stackSizes(width, height, lines) {
	const line = between(8, height * 0.135, 26), sub = line * 0.8;
	const under = lines ? height * 0.04 + line * 1.2 + (lines > 1 ? sub * 1.35 : 0) : 0;
	const zone = Math.min(lines ? Math.min(height * 0.66, height - under - 2) : height * 0.8, 210);
	return { zone, line, sub, gap: height * 0.04 };
}

/** Font size for a text: `size`, or less when it (or `chars` characters, so that short ones match) is wider than the box. */
export function fitText(text, size, width, chars, mono = false) {
	const capitals = /[A-Z]{2}/.test(text) && charWidth(mono) !== 0.6 ? 1.25 : 1;  // wider than digits, but in a font of one width
	return tenth(Math.min(size, width / (Math.max(chars, String(text).length * capitals) * charWidth(mono))));
}

/** Which of a tile's stacked parts a widget shows: `stack` lists their keys from the top, null for one that is always there. */
const shownKeys = (widget, tile) => tile.stack.filter(key => key === null || partShown(widget, tile.parts.find(part => part.key === key)));
export const linesOf = (widget, tile) => tile && tile.stack ? Math.max(0, shownKeys(widget, tile).length - 1) : 0;

/** Has a tile a symbol on top? */
const topped = (widget, tile) => Boolean(tile && tile.stack && !["value", null].includes(shownKeys(widget, tile)[0])) || Boolean(tile && tile.stack && tile.symbol);

/** Tiles standing in one row of a custom tile keep room for as many lines, and numbers stand in the middle of the symbols
 * beside them (`topped`), so what they show is on the same height. */
export function lineUp(parts, tiles) {
	const own = parts.map(part => linesOf(part, tiles[part.tile]));
	return parts.map(part => {
		const row = parts.map((_, i) => i).filter(i => parts[i].box.y === part.box.y && parts[i].box.h === part.box.h);
		return { ...part, lines: Math.max(...row.map(i => own[i])), topped: row.some(i => topped(parts[i], tiles[parts[i].tile])) };
	});
}

/** The layout. items: one per key of the tile's `stack`: { draw(size) } for a symbol, { text, color, cls } for a text (already
 * escaped). The first one shown is the main one, the others stand under it. box: { width, height } in px. */
export function stack(widget, tile, items, box, { style = "" } = {}) {
	const keys = shownKeys(widget, tile), [main, ...under] = keys.map(key => items[tile.stack.indexOf(key)]);
	const { width, height } = box, room = Math.max(widget.lines || 0, under.length), { zone, line, sub, gap } = stackSizes(width, height, room);
	const text = (item, size, high, name) => `<div class="${name}${item.mono === false ? "" : " num"}${item.cls ? ` ${item.cls}` : ""}" style="height:${tenth(high)}px;line-height:${tenth(high)}px;font-size:${size}px${item.color ? `;color:${item.color}` : ""}">${item.text}</div>`;
	let html = "";
	if (main) {
		const alone = !room, plain = String(main.text ?? "").replace(/&[a-z]+;/g, "x");
		const size = fitText(plain, zone * (alone ? 0.6 : 0.42), width, 2, true), high = widget.topped ? zone : Math.min(zone, size * 1.3);
		html = main.draw ? `<div class="s-main" style="height:${tenth(zone)}px">${main.draw(tenth(Math.min(zone, width)))}</div>`
			: text(main, size, high, "s-main s-big");
	}
	under.forEach((item, i) => {
		const plain = String(item.text ?? "").replace(/&[a-z]+;/g, "x"), second = i > 0;
		const size = second ? fitText(plain, sub, width, 9) : fitText(plain, line, width, 6, item.mono !== false);
		html += text(second && size < LEAST ? { ...item, text: "" } : item, size, second ? sub * 1.35 : line * 1.2, second ? "s-sub" : "s-line").replace('style="', `style="${second ? "" : `margin-top:${tenth(gap)}px;`}`);
	});
	const missing = room - under.length;  // room kept for the neighbours' lines
	const kept = missing > 0 ? (under.length ? 0 : gap + line * 1.2) + (room > 1 ? sub * 1.35 : 0) : 0;
	return `<div class="g-stack" style="width:${tenth(width)}px;height:${tenth(height)}px${kept ? `;padding-bottom:${tenth(kept)}px` : ""}${style ? `;${style}` : ""}">${html}</div>`;
}

// Display options of info tiles. Each tile lists the parts you can show or hide (`parts` in tiles.js:
// { key, label, on }), where on is the default: true, false, or "auto" (shown while the tile is at least twice as
// wide as tall, e.g. text beside a badge). The tile's HTML marks each part's elements with the class p-<key>;
// a hidden part's key goes on the widget as hide-<key>, and CSS hides it.
// A widget stores only its differences from the defaults, as parts: { key: true | false | "auto" }.
// Older layouts have one setting, text: "auto" | "show" | "hide"; it counts for the part "text".

export const AUTO_MODES = [["auto", "Auto"], ["show", "Show"], ["hide", "Hide"]];

function oldText(widget) {
	if (!widget.text) return undefined;
	return widget.text === "auto" ? "auto" : widget.text === "show";
}

/** The part's setting on this widget: true, false or "auto". */
export function partValue(widget, part) {
	let value = widget.parts ? widget.parts[part.key] : undefined;
	if (value === undefined && part.key === "text") value = oldText(widget);
	return value === undefined ? part.on : value;
}

export function partShown(widget, part) {
	const value = partValue(widget, part);
	if (value === "auto") return widget.colspan >= 2 * widget.rowspan;
	return Boolean(value);
}

/** Keys of the tile's parts that this widget hides. */
export function hiddenParts(widget, tile) {
	return ((tile && tile.parts) || []).filter(part => !partShown(widget, part)).map(part => part.key);
}

/** Set one part, keeping only differences from the defaults (and moving the older text setting over). */
export function setPart(widget, part, value) {
	const parts = { ...(widget.parts || {}) };
	const old = oldText(widget);
	if (old !== undefined && parts.text === undefined) parts.text = old;
	delete widget.text;
	parts[part.key] = value;
	if (value === part.on) delete parts[part.key];
	if (Object.keys(parts).length) widget.parts = parts;
	else delete widget.parts;
}

/** Put the widget's hide-<key> classes on its element (after a render, or while resizing changes an Auto part). */
export function applyParts(element, widget, tile) {
	for (const name of [...element.classList]) if (name.startsWith("hide-")) element.classList.remove(name);
	for (const key of hiddenParts(widget, tile)) element.classList.add(`hide-${key}`);
}

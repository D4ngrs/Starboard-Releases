// The star map's drawing and words, for the Map page (map.js) and the Map tile. Pure: tests/js/map.test.mjs.
// Places come from GET /api/map: { id, name, kind, parent, system, at: [x, y, z] } in metres from their star. Where the
// player is comes with every message (src/star_map.py): { system, place, name, here, since, jump }.

const part = (key, label, on = true) => ({ key, label, on });
export const MAP_PARTS = [part("text", "Where you are"), part("names", "Names on the map", false), part("orbits", "Orbits"), part("gateways", "Gateways", false)];
export const SYSTEMS = [["stanton", "Stanton"], ["pyro", "Pyro"], ["nyx", "Nyx"]];
const nameOf = system => (SYSTEMS.find(([id]) => id === system) || [])[1] || "";
const esc = value => String(value).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const short = name => name.replace(/^([A-Z]{3}-L\d) .*/, "$1").replace(/^(Wikelo) Emporium (.*) Station$/, "$1 $2").replace(/^People's Service Station/, "Station");  // on the map; in full beside it

/** The places as a map by id, with what lies at each. */
export function atlas(places) {
	const byId = new Map(places.map(place => [place.id, place]));
	const children = id => places.filter(place => place.parent === id);
	/** What stands for a place on the system map: a moon, a city or a station at a planet is the planet. */
	const anchor = id => {
		let place = byId.get(id);
		while (place && place.parent && place.parent !== place.system) place = byId.get(place.parent);
		return place || null;
	};
	return { places, byId, children, anchor };
}

export const farApart = (a, b) => Math.hypot(...a.at.map((value, i) => value - b.at[i]));
export function distance(metres) {
	const [size, unit, digits] = metres >= 1e9 ? [1e9, "Gm", 1] : metres >= 1e6 ? [1e6, "Mm", 0] : [1e3, "km", 0];
	return `${(metres / size).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${unit}`;
}
function ago(seconds) {
	const minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
	return minutes < 1 ? "just now" : hours < 1 ? `${minutes} min ago` : days < 1 ? `${hours} h ago` : days < 2 ? "yesterday" : `${days} days ago`;
}
const countdown = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Where the player is, in two lines. now: seconds. */
export function whereText(where, { byId, anchor }, now) {
	if (!where || !where.system) return { title: "Position not known yet", note: "It appears with the first place the game names" };
	const { jump } = where, left = jump && jump.left != null ? `${distance(jump.left)} left` : "";
	if (jump && jump.on) return { title: jump.name ? `To ${jump.name}` : "Quantum travel", note: [left, jump.eta_s != null ? countdown(jump.eta_s) : ""].filter(Boolean).join(" · ") };
	if (jump) return { title: jump.name ? `On the way to ${jump.name}` : "Between two places", note: ["Jump ended early", left].filter(Boolean).join(", ") + (!jump.to && byId.has(jump.from) ? `. Last at ${byId.get(jump.from).name}` : "") };
	const place = byId.get(where.place), near = place && anchor(place.id), system = nameOf(where.system);
	if (!place) return { title: system, note: "Place not known yet" };
	if (!where.here) return { title: `Near ${near.name}`, note: `${place === near ? "Last known" : `Last at ${place.name},`} ${ago(now - where.since)}` };
	const around = [place, byId.get(place.parent)].filter(one => one && one.kind !== "star" && one.name !== where.name).map(one => one.name);
	return { title: where.name || place.name, note: [...around, ...(near !== place && !around.includes(near.name) ? [near.name] : []), system].join(", ") };
}

/** Which places the map shows: planets and cities of their own always; the rest when asked for or when the player has to do with it. */
export function shownPlaces({ places, anchor }, system, options, also = []) {
	const wanted = new Set(also.map(id => id && anchor(id)).filter(Boolean).map(place => place.id));
	return places.filter(place => place.system === system && place.parent === system && (["planet", "city"].includes(place.kind)
		|| place.kind === "gateway" && options.gateways || place.kind === "station" && options.stations || wanted.has(place.id)));
}

/** Directions are real. Distances from the star are pressed together, so the inner planets don't sit on each other.
 * rim (the tile): the planets fill the room, and a gateway further out stands this many px from the edge instead of making all smaller. */
const SQUEEZE = 0.6;
export function projection(shown, { width, height, edge, side = edge, orbits = false, rim = null, view = { zoom: 1, x: 0, y: 0 } }) {
	const inner = shown.filter(place => place.kind !== "gateway"), sized = rim != null && inner.length ? inner : shown;
	const reach = Math.max(1, ...sized.map(({ at }) => Math.hypot(at[0], at[1])));
	const unit = ({ at }) => { const far = Math.hypot(at[0], at[1]), by = far ? (far / reach) ** SQUEEZE / far : 0; return [at[0] * by, at[1] * by]; };
	// As large as the places allow, and the orbits when they are drawn.
	const units = sized.map(unit), most = i => Math.max(0.05, ...units.map(one => Math.abs(one[i])));
	const orbit = orbits ? Math.max(0.05, ...shown.filter(place => place.kind === "planet").map(place => Math.hypot(...unit(place)))) : 0.05;
	const radius = Math.max(10, Math.min((width / 2 - side) / most(0), (height / 2 - edge) / most(1), (Math.min(width, height) / 2 - 4) / orbit)) * view.zoom;
	const centre = [width / 2 - view.x, height / 2 - view.y];
	const at = place => {
		const [x, y] = unit(place).map(value => value * radius);
		const keep = rim != null && place.kind === "gateway" ? Math.min(1, (width / 2 - rim) / Math.max(1, Math.abs(x)), (height / 2 - rim) / Math.max(1, Math.abs(y))) : 1;
		return [centre[0] + x * keep, centre[1] - y * keep];
	};
	return { at, centre, radius };
}

/** The names, the important ones first, each where it covers nothing: below, above, right or left of its dot, moved in from the edge if need be. Without room its `brief` one is tried, else it stays away. */
export function placeNames(items, { width, height, size, blocked = [] }) {
	const taken = [...blocked, ...items.map(({ x, y, r }) => [x - r, y - r, x + r, y + r])], made = [];
	const free = box => box[0] >= 0 && box[1] >= 0 && box[2] <= width && box[3] <= height && !taken.some(other => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1]);
	const put = ({ id, x, y, r }, text, must) => {
		const wide = text.length * size * 0.56, high = size * 1.1, gap = 4;
		const middle = Math.max(0, Math.min(width - wide, x - wide / 2));
		const spots = [[middle, y + r + gap], [middle, y - r - gap - high], [x + r + gap + 2, y - high / 2], [x - r - gap - 2 - wide, y - high / 2]].map(([left, top]) => [left, top, left + wide, top + high]);
		const box = spots.find(free) || (must ? spots[0] : null);
		if (!box) return false;
		taken.push(box);
		return made.push({ id, text, x: (box[0] + box[2]) / 2, y: box[1] + size * 0.88 });
	};
	for (const item of items) if (!(item.brief && put(item, item.text, false))) put(item, item.brief || item.text, item.must);
	return made;
}

const n = value => value.toFixed(1);
/** The map as SVG. options: orbits, gateways, stations, names; route: lists of ids; selected: an id; buttons: the places can be picked. */
export function mapSvg({ width, height, atlas: book, system, where, options, route = [], selected = null, view, buttons = false, font = 13 }) {
	const { byId, anchor } = book, mine = where && where.system === system ? where : null, jump = mine && mine.jump;
	const paths = options.route ? route.map(ids => ids.map(anchor).filter(place => place && place.system === system)).filter(ids => ids.length > 1) : [];
	const shown = shownPlaces(book, system, options, [selected, mine && mine.place, jump && jump.from, jump && jump.to, ...paths.flat().map(place => place.id)]);
	const u = buttons ? 1 : Math.max(0.55, Math.min(1.1, Math.min(width, height) / 300));  // everything smaller in a tile
	const room = buttons ? { edge: options.names ? 34 : 20, side: options.names ? Math.min(width * 0.2, 58) : 20 } : { edge: 15 * u, rim: 15 * u };
	const { at, centre, radius } = projection(shown, { width, height, ...room, orbits: options.orbits, view });
	const spot = id => { const place = id && anchor(id); return place && place.system === system ? at(place) : null; };
	let svg = "";
	const ring = ([x, y], r, name) => `<circle class="${name}" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;
	if (options.orbits) for (const place of shown) if (place.kind === "planet") svg += ring(centre, Math.hypot(at(place)[0] - centre[0], at(place)[1] - centre[1]), "map-orbit");
	svg += ring(centre, 10 * u, "map-star");
	for (const ids of paths) svg += `<path class="map-route" d="M${ids.map(place => at(place).map(n).join(" ")).join("L")}"/>`;
	const from = jump && spot(jump.from), to = jump && spot(jump.to), now = from && to ? from.map((value, i) => value + (to[i] - value) * jump.done) : null;
	if (now) svg += `<path class="map-way" d="M${from.map(n).join(" ")}L${to.map(n).join(" ")}"/><path class="map-done" d="M${from.map(n).join(" ")}L${now.map(n).join(" ")}"/>`;
	if (to) svg += ring(to, 13 * u, "map-target");
	const last = mine && (jump ? !to && jump.from : mine.place), home = last && spot(last);  // a jump to a place that isn't on the map: where it began
	if (home) svg += ring(home, 13 * u, `map-you${mine.here && !jump ? "" : " old"}`);
	const chosen = selected && anchor(selected), dots = [];
	for (const place of shown.toSorted((a, b) => (a.kind === "planet") - (b.kind === "planet"))) {  // planets on top
		const [x, y] = at(place), round = place.kind === "planet", r = (round ? 7 : 4.5) * u, on = chosen === place;
		const dot = round ? `<circle class="map-dot" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>` : `<path class="map-dot ${place.kind}" d="M${n(x)} ${n(y - r * 1.25)}l${n(r * 1.25)} ${n(r * 1.25)} ${n(-r * 1.25)} ${n(r * 1.25)} ${n(-r * 1.25)} ${n(-r * 1.25)}z"/>`;
		svg += buttons ? `<g class="map-place${on ? " on" : ""}" role="button" tabindex="0" data-id="${place.id}" aria-label="${esc(place.name)}"><circle cx="${n(x)}" cy="${n(y)}" r="18" fill="transparent"/>${dot}</g>` : dot;
		const marked = home && place === anchor(last) || to && place === anchor(jump.to);
		dots.push({ id: place.id, text: short(place.name), brief: !buttons && place.kind === "gateway" ? place.name.replace(/ Gateway$/, "") : null, x, y, r: marked ? 14 * u : r + 1, must: on, rank: on ? 0 : marked ? 1 : { planet: 2, city: 3, gateway: 4 }[place.kind] || 5 });
	}
	if (now) svg += ring(now, 5 * u, "map-now");
	if (options.names) {
		const size = Math.round(font * Math.max(0.9, Math.min(1, u))), star = 10 * u, inside = dots.filter(({ x, y }) => x > -20 && y > -20 && x < width + 20 && y < height + 20);
		const blocked = [[centre[0] - star, centre[1] - star, centre[0] + star, centre[1] + star]];
		for (const { id, text, x, y } of placeNames(inside.sort((a, b) => a.rank - b.rank), { width, height, size, blocked })) {
			svg += `<text class="${chosen && chosen.id === id ? "on" : ""}" x="${n(x)}" y="${n(y)}" font-size="${size}" text-anchor="middle">${esc(text)}</text>`;
		}
	}
	return `<svg class="map-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="${buttons ? "group" : "img"}" aria-label="Map of ${nameOf(system)}">${svg}</svg>`;
}

/** What the page tells about a place: rows of { label, text } or { label, places }. */
export function placeRows(id, book, where) {
	const { byId, children, anchor } = book, place = byId.get(id), near = anchor(id), rows = [], jump = where && where.jump, me = where && !jump && byId.get(where.place);
	if (jump && jump.to && anchor(jump.to) === near) {
		if (jump.left != null) rows.push({ label: jump.on ? "Your jump" : "Your jump ended early", text: `${distance(jump.left)} left` });
	} else if (jump && jump.from && anchor(jump.from) === near) rows.push({ label: "You left from", text: byId.get(jump.from).name });
	else if (me && anchor(me.id) === near) rows.push({ label: where.here ? "You are here" : "You were last here", text: where.here && where.name || me.name });
	else if (me && me.system === place.system) rows.push({ label: "From you", text: distance(farApart(me, place)) });
	const inside = children(id), of = (...kinds) => inside.filter(one => kinds.includes(one.kind));
	if (place.kind === "gateway") {
		const [system] = SYSTEMS.find(([, name]) => place.name.startsWith(name)) || [];
		if (system) rows.push({ label: "Leads to", system });
	}
	if (place.parent !== place.system) rows.push({ label: "Belongs to", places: [byId.get(place.parent)].filter(Boolean) });
	for (const [label, places] of [["Landing zone", of("city")], ["Stations", of("station")], ["In orbit", of("moon", "planet")]]) if (places.length) rows.push({ label: places.length === 1 && label === "Stations" ? "Station" : label, places });
	return rows;
}

/** The list of a system's places, sorted from the star outwards: [heading, places]. */
export function placeList(book, system) {
	const far = place => Math.hypot(...place.at), own = book.places.filter(place => place.system === system && place.parent === system).sort((a, b) => far(a) - far(b));
	return [["Planets", ["planet"]], ["Landing zones", ["city"]], ["Gateways", ["gateway"]], ["Stations", ["station"]]].map(([heading, kinds]) => [heading, own.filter(place => kinds.includes(place.kind))]).filter(([, places]) => places.length);
}

/** Zoom by a factor and keep what is under the pointer there. from: the pointer, counted from the middle. */
const MOST = 6;
export function zoomed(view, by, from = [0, 0], radius = Infinity) {
	const zoom = Math.max(1, Math.min(MOST, view.zoom * by)), k = zoom / view.zoom;
	return moved({ zoom, x: (view.x + from[0]) * k - from[0], y: (view.y + from[1]) * k - from[1] }, 0, 0, radius);
}
/** Never further than the edge of the map. At full view it stands still. */
export function moved(view, dx, dy, radius = Infinity) {
	if (view.zoom <= 1.001) return { zoom: 1, x: 0, y: 0 };
	const most = radius * view.zoom, keep = value => Math.max(-most, Math.min(most, value));
	return { zoom: view.zoom, x: keep(view.x - dx), y: keep(view.y - dy) };
}

/** The Map tile: the map with where you are under it, or beside it in a flat tile. */
export function mapTile({ width, height, data, where, show, now }) {
	if (!data.book.places.length) return null;
	const said = whereText(where, data.book, now), scale = Math.max(0.85, Math.min(1.4, Math.min(width / 250, height / 170))), title = Math.round(15 * scale), note = Math.round(12 * scale);
	const lines = Math.ceil((title + note) * 1.35), beside = show.text && width > height * 1.9, text = show.text && (beside || height - lines - 6 > 50);
	const mapW = text && beside ? Math.round(Math.min(width * 0.55, height * 1.2)) : width, mapH = text && !beside ? height - lines - 6 : height;
	const map = mapSvg({ width: mapW, height: mapH, atlas: data.book, system: where && where.system || "stanton", where, options: show, font: Math.round(12 * scale) });
	return `<div class="g-map${beside ? " beside" : ""}" style="width:${width}px;height:${height}px">${map}${text ? `<div class="map-said"><b style="font-size:${title}px">${esc(said.title)}</b><span style="font-size:${note}px">${esc(said.note)}</span></div>` : ""}</div>`;
}

/** Where the player is while there is nothing to show yet: for sizing the tile. */
export const SAMPLE_WHERE = { system: "stanton", place: "everus-harbor", name: "Everus Harbor", here: true, since: 0, jump: null };

/** The places, loaded once, and where the player is. */
export class MapData {
	constructor(load, clock = () => Date.now()) {
		Object.assign(this, { load, clock, book: atlas([]), where: null, reading: false, error: null, failed: false, triedAt: -Infinity, loading: null });
	}

	follow(where) {
		if (where) this.where = where;
	}

	/** Loads what is missing, and asks again while the server is still reading it. Resolves when that is done. */
	want() {
		if (this.book.places.length || this.loading || this.clock() - this.triedAt < 3000) return this.loading || Promise.resolve();
		this.triedAt = this.clock();
		this.loading = this.load().then(({ places, reading, error }) => {
			Object.assign(this, { reading, error, failed: false });
			if (places.length) this.book = atlas(places);
		}, () => { this.failed = true; }).then(() => { this.loading = null; });
		return this.loading;
	}
}

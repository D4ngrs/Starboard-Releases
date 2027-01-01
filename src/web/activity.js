// The Activity tile: how many ship kills, contracts and quantum jumps, the money, and a list of them, newest first.
// The server counts and keeps them (src/activity.py). The tile's own setting is the widget's `activity` ({ period }),
// the rest are its parts. Pure: Node tests import it.

const part = (key, label, on = true) => ({ key, label, on });
export const ACTIVITY_PARTS = [part("kills", "Ship kills"), part("losses", "Ships lost"), part("around", "Destroyed nearby", false), part("contracts", "Contracts"), part("jumps", "Quantum jumps"), part("money", "Money"),
	part("counts", "Counts"), part("list", "List"), part("icon", "Symbols"), part("text", "Names"), part("time", "Time")];
export const PERIODS = [["session", "This session"], ["today", "Today"], ["week", "Last 7 days"]];
export const periodOf = widget => (widget && widget.activity && widget.activity.period) || "session";

/** The default isn't stored. */
export function setPeriod(widget, period) {
	if (period === "session") delete widget.activity;
	else widget.activity = { period };
}

/** Each kind: the part that shows it, its game icon, what the list says without a name of its own, and what it adds to one. */
const KINDS = {
	kill: { part: "kills", icon: "guns", name: "Ship destroyed" },
	kill_likely: { part: "kills", icon: "guns", name: "Ship destroyed", note: "likely", color: "var(--ink-subtle)" },
	ship_lost: { part: "losses", icon: "mode-scm", name: "Ship lost", note: "lost", color: "var(--bad)" },
	wreck: { part: "around", icon: "guns", name: "Ship destroyed", note: "nearby", color: "var(--ink-subtle)" },
	contract_done: { part: "contracts", icon: "contract", name: "Contract completed" },
	contract_failed: { part: "contracts", icon: "contract", name: "Contract failed", note: "failed", color: "var(--bad)" },
	contract_left: { part: "contracts", icon: "contract", name: "Contract abandoned", note: "abandoned", color: "var(--ink-subtle)" },
	quantum: { part: "jumps", icon: "quantum-travel", name: "Quantum jump" },
	balance: { part: "money", icon: "uec", name: "Balance" },
};
const GOOD = "var(--good)", MUTED = "var(--ink-muted)";
const esc = value => String(value).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const whole = value => Math.round(value).toLocaleString();

/** "+12,400", "−350"; short: "+1.2M", for large ones that would need too much room. */
export function money(value, short = false) {
	const size = Math.abs(value), sign = value > 0 ? "+" : value < 0 ? "−" : "";
	if (short) for (const [from, unit] of [[1e9, "B"], [1e6, "M"], [1e4, "K"]]) {
		if (size >= from) return sign + (size / (unit === "K" ? 1e3 : from)).toLocaleString(undefined, { maximumFractionDigits: 1 }) + unit;
	}
	return sign + whole(size);
}

/** The time of an event; from another day with its weekday. */
export function when(t, today) {
	const date = new Date(t * 1000), time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	return t >= today ? time : `${date.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

const wide = (text, size) => text.length * size * 0.57;

/** The text's size: larger in a large tile. In a smaller one it stays, until a usual line (a name of 22 letters and its time)
 * or two lines below the counts no longer fit; then it shrinks a little. Longer names are cut off. */
function textScale(width, height, period, show) {
	const large = Math.min(width / 390, height / 170), line = (show.icon ? 23 : 0) + 150 + (show.time ? (period === "week" ? 70 : 43) : 0);
	const high = show.counts && show.list && height >= 90 ? 105 : 44;  // the counts with two lines, or only one of them
	return large >= 1 ? Math.min(1.5, large) : Math.max(0.85, Math.min(1, width / line, height / high));
}

/** The tile, as large as its place. show: which ACTIVITY_PARTS; icon(name, color, size): an icon's HTML. */
export function drawActivity({ width, height, data, period, show, icon }) {
	const scale = textScale(width, height, period, show), px = value => Math.round(value * scale);
	const counts = data.counts[period], net = counts.earned - counts.spent;
	const cells = [["kills", "guns", "Ship kills", whole(counts.kill)], ["contracts", "contract", "Contracts", whole(counts.contract_done)],
		["jumps", "quantum-travel", "Jumps", whole(counts.quantum)], ["money", "uec", "aUEC", money(net), net > 0 ? GOOD : ""]].filter(([key]) => show[key]);
	let top = "", used = 0;
	if (show.counts && cells.length) {
		// The counts may be a little smaller than the list, if that keeps them in one row.
		const inRow = (size, short) => {
			const at = value => Math.round(value * size), name = show.text ? at(11) : 0;
			return cells.reduce((sum, [key, , label, value]) => sum + (show.icon ? at(18) + at(6) : 0) + Math.max(wide(label, name), wide(key === "money" && short ? money(net, true) : value, at(20))) + at(12), -at(12)) <= width;
		};
		const sizes = [1, 0.95, 0.9, 0.85].map(by => Math.max(0.85, scale * by)), own = sizes.find(size => inRow(size, false)) || sizes.find(size => inRow(size, true)) || scale;
		const px = value => Math.round(value * own);
		const gap = px(12), symbol = px(18) + px(6), most = Math.max(...cells.map(([key, , , value]) => wide(key === "money" ? money(net, true) : value, 1)));
		const big = Math.min(px(20), Math.floor(width / most)), least = most * big;
		// Too narrow for one of them: without the names, then without the symbols, then smaller.
		const names = show.text && (show.icon ? symbol : 0) + Math.max(...cells.map(([, , name]) => wide(name, px(11)))) <= width, icons = show.icon && symbol + least <= width, iconW = icons ? symbol : 0;
		// All in one row if they fit, the money shortened if need be; else two beside each other, else one.
		const need = short => cells.map(([key, , name, value]) => iconW + Math.max(names ? wide(name, px(11)) : 0, wide(key === "money" && short ? money(net, true) : value, big)));
		const row = short => need(short).reduce((sum, one) => sum + one + gap, -gap) <= width, half = short => Math.max(...need(short)) * 2 + gap <= width;
		const short = !row(false) && (row(true) || !half(false));
		const across = row(short) ? cells.length : half(short) ? 2 : 1;
		const lineH = big * 1.2 + (names ? px(11) * 1.35 : 0), lines = Math.min(Math.ceil(cells.length / across), Math.max(1, Math.floor((height + px(8)) / (lineH + px(8)))));
		cells.splice(lines * across);  // only whole lines
		used = lines * lineH + (lines - 1) * px(8);
		top = `<div class="act-counts" style="grid-template-columns:repeat(${across},${across === cells.length && across > 2 ? "auto" : "1fr"});gap:${px(8)}px ${gap}px">${cells.map(([key, symbol, name, value, color]) => `<div class="act-count" title="${name}" style="gap:${px(6)}px">${icons ? icon(symbol, MUTED, px(18)) : ""}<div><b style="font-size:${big}px${color ? `;color:${color}` : ""}">${key === "money" && short ? money(net, true) : value}</b>${names ? `<span style="font-size:${px(11)}px">${name}</span>` : ""}</div></div>`).join("")}</div>`;
	}
	let list = "";
	const rowH = px(22), space = used ? px(9) : 0, rows = Math.floor((height - used - 2 * space - 2) / rowH);
	if (show.list && rows >= (used ? 2 : 1) && width >= 90) {
		const since = data.since[period], size = px(13);
		const events = data.events.filter(([t, kind]) => t >= since && KINDS[kind] && show[KINDS[kind].part]);
		if (data.sample) events.splice(rows);  // only for sizing the tile
		const lines = events.map(([t, kind, value, text]) => {
			const { icon: symbol, name, note, color } = KINDS[kind], amount = kind === "balance";
			const said = text ? `${esc(text)}${note ? ` <i style="color:${color}">${note}</i>` : ""}` : name;
			return `<div class="act-row" data-key="${t} ${kind}" style="height:${rowH}px;gap:${px(8)}px">${show.icon ? icon(symbol, color || MUTED, px(15)) : ""}<span>${said}</span>${amount ? `<b${value > 0 ? ` style="color:${GOOD}"` : ""}>${money(value)}</b>` : ""}${show.time ? `<time style="font-size:${px(11)}px">${when(t, data.since.today)}</time>` : ""}</div>`;
		}).join("") + (data.sample && events.length < rows ? `<div class="act-row" style="height:${rowH}px"><span class="act-none act-more">More show up as they happen</span></div>` : "");
		list = `<div class="act-list${used ? " under" : ""}" style="height:${rows * rowH}px;font-size:${size}px${used ? `;margin-top:${space}px;padding-top:${space}px` : ""}">${lines || `<div class="act-row" style="height:${rowH}px"><span class="act-none">Nothing yet</span></div>`}</div>`;
	}
	return `<div class="g-activity" style="width:${width}px;height:${height}px">${top}${list}</div>`;
}

const KEPT = new WeakMap();  // where keepPlace put a tile's list: that isn't someone moving it
/** Draw a tile's content anew (change) with the same entries in view: new ones come in above, and it starts at the top again. */
export function keepPlace(box, change) {
	const list = box.querySelector(".act-list"), from = list ? list.scrollTop : 0;
	if (!from) return change();
	const rows = [...list.children], first = rows[Math.floor(from / rows[0].offsetHeight)];
	const key = first && first.dataset.key, rest = from % rows[0].offsetHeight;
	const result = change(), next = box.querySelector(".act-list");
	if (!next) return result;
	const at = [...next.children].findIndex(row => row.dataset.key === key);
	next.scrollTop = at < 0 ? from : at * next.children[0].offsetHeight + rest;
	KEPT.set(box, next.scrollTop);
	return result;
}

const BACK_MS = 60000;
/** The list scrolls by itself with a wheel or a finger. Here: dragging it with the mouse, and back to the newest entry
 * when nobody has moved it for a minute. busy() -> true while the page is being edited. */
export function initListScroll(canvas, busy) {
	const timers = new WeakMap();
	let drag = null;
	canvas.addEventListener("scroll", event => {
		const list = event.target;
		if (!list.matches || !list.matches(".act-list")) return;
		const box = list.closest(".tile-fit");
		if (!box || KEPT.get(box) === list.scrollTop) return;  // drawn anew since, or by keepPlace
		KEPT.delete(box);
		clearTimeout(timers.get(box));
		const back = () => {
			const now = box.querySelector(".act-list");  // drawn anew since
			if (now) now.scrollTop = 0;  // not smoothly: that stands still in a window that isn't drawn
		};
		if (list.scrollTop > 0) timers.set(box, setTimeout(back, BACK_MS));
	}, true);
	canvas.addEventListener("pointerdown", event => {
		const list = event.pointerType === "mouse" && event.button === 0 && !busy() && event.target.closest(".act-list");
		if (!list || list.scrollHeight <= list.clientHeight) return;
		drag = { list, y: event.clientY, id: event.pointerId };
		canvas.setPointerCapture(event.pointerId);
	});
	canvas.addEventListener("pointermove", event => {
		if (!drag || event.pointerId !== drag.id) return;
		if (!event.buttons || !drag.list.isConnected) drag = null;
		else {
			drag.list.scrollTop -= event.clientY - drag.y;
			drag.y = event.clientY;
		}
	});
	for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(end, () => { drag = null; });
}

const NONE = { kill: 0, contract_done: 0, contract_failed: 0, contract_left: 0, quantum: 0, earned: 0, spent: 0 };

/** What the server has, loaded again when its key (in every message) changes. */
export class ActivityData {
	constructor(load) {
		this.load = load;
		this.wanted = null;
		this.triedAt = -Infinity;
		Object.assign(this, { key: null, since: { session: 0, today: 0, week: 0 }, counts: { session: NONE, today: NONE, week: NONE }, events: [] });
	}

	follow(key) {
		if (key) this.wanted = key;
	}

	/** Call when the tile is drawn: loads what is new, one request at a time, at most one a second. */
	async want(at = Date.now()) {
		if (!this.wanted || this.wanted === this.key || this.loading || at - this.triedAt < 1000) return;
		this.loading = true;
		this.triedAt = at;
		try {
			Object.assign(this, await this.load());
		} catch { /* tried again */ } finally {
			this.loading = false;
		}
	}
}

/** Made-up activity for edit mode, while there is none: three rounds of the same kinds with other names, and counts that match them.
 * sample: a line below them says that there will be more. */
export function sampleActivity(now = Date.now() / 1000) {
	const kinds = ["balance", "contract_done", "kill", "kill", "quantum", "balance", "contract_failed", "kill", "quantum", "balance", "contract_done", "kill"];
	const names = {
		balance: [45000, -11100, 7800, 32500, -28400, 12000, 18000, -6200, 15800],
		contract_done: ["Patrol Dangerous Sector", "Small Cargo Haul", "Bounty", "Medium Cargo Haul", "Clear Out Pirates", "Recover Lost Cargo"],
		contract_failed: ["Protect Vital Asset", "Bounty", "Defend Outpost"],
		kill: ["Gladius", "Cutlass Black", "Arrow", "Glaive", "Buccaneer", "Gladius", "Constellation Andromeda", "Avenger Titan", "Hornet F7C", "Cutlass Red", "Freelancer", "Sabre"],
		quantum: ["Orison", "Everus Harbor", "Lorville", "Port Tressler", "Area18", "Baijini Point"],
	};
	const events = Array.from({ length: 36 }, (_, i) => {
		const kind = kinds[i % kinds.length], one = names[kind].shift();
		return [now - 240 - i * 540, kind, kind === "balance" ? one : null, kind === "balance" ? null : one];
	});
	const counts = { ...NONE };
	for (const [, kind, value] of events) {
		if (kind !== "balance") counts[kind]++;
		else if (value > 0) counts.earned += value;
		else counts.spent -= value;
	}
	const start = events.at(-1)[0];
	return { since: { session: start, today: start, week: start }, counts: { session: counts, today: counts, week: counts }, events, sample: true };
}

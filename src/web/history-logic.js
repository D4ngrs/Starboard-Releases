// The History page's counting, words and drawing (history.js shows them). Pure: tests/js/history.test.mjs.
// Events come from GET /api/history/page as [t, kind, value, text, new balance, about], oldest first.
import { scaleOf } from "./graph.js";

const DAY_S = 86400;
/** group: what the filter calls it; icon: the game's; name: what it says without a text of its own; note: at its end. */
export const KINDS = {
	kill: { group: "kills", icon: "guns", name: "Ship destroyed", note: "Ship kill" },
	kill_likely: { group: "kills", icon: "guns", name: "Ship destroyed", note: "Likely your kill" },
	assist: { group: "kills", icon: "guns", name: "Ship destroyed", note: "Likely assist" },
	ship_lost: { group: "losses", icon: "mode-scm", name: "Ship lost", note: "Lost", color: "var(--bad)" },
	wreck: { group: "around", icon: "guns", name: "Ship destroyed", note: "Destroyed nearby", color: "var(--ink-subtle)" },
	contract_done: { group: "contracts", icon: "contract", name: "Contract", note: "Completed" },
	blueprint: { group: "blueprints", icon: "crafting", name: "Blueprint", note: "Blueprint received" },
	contract_failed: { group: "contracts", icon: "contract", name: "Contract", note: "Failed", color: "var(--bad)" },
	contract_left: { group: "contracts", icon: "contract", name: "Contract", note: "Abandoned" },
	quantum: { group: "jumps", icon: "quantum-travel", name: "Quantum jump", note: "Quantum jump" },
	quantum_end: { group: "flight", icon: "quantum", name: "Quantum travel ended", note: "Quantum travel ended" },
	balance: { group: "money", icon: "uec", name: "Balance" },
	ship: { group: "flight", icon: "mode-scm", name: "Ship", note: "Boarded" },
	ship_left: { group: "flight", icon: "exit", name: "Ship", note: "Left" },
	take_off: { group: "flight", icon: "landing-gear-up", name: "Ship", note: "Take-off" },
	landed: { group: "flight", icon: "ship-landing", name: "Ship", note: "Landed" },
	downed: { group: "health", icon: "health", name: "Downed" },
	dead: { group: "health", icon: "health", name: "Dead", color: "var(--bad)" },
};
export const GROUPS = [["all", "All events"], ["kills", "Ship kills"], ["losses", "Ships lost"], ["around", "Destroyed nearby"], ["contracts", "Contracts"], ["blueprints", "Blueprints"], ["jumps", "Quantum jumps"], ["money", "Balance"], ["flight", "Flight"], ["health", "Health"]];
const person = (name, party, nobody) => name ? name + (party ? " (party)" : "") : party ? "a party member" : nobody;
/** What an event says at its end. about: of a destroyed ship, as far as the game's log tells: how, by, by_party, owner, owner_party. */
export function noteOf(kind, about = {}) {
	const { how } = about, by = person(about.by, about.by_party, ""), lost = kind === "ship_lost";
	if (kind === "assist") return `Destroyed by ${by}, likely with your help`;
	if (!lost && kind !== "wreck") return KINDS[kind].note || KINDS[kind].name;
	if (how === "self") return lost ? "Your ship, self-destructed" : by ? `Likely destroyed by ${by}` : "Self-destructed";
	const way = { player: ` by ${by || "a player"}`, npc: " by an NPC", npc_likely: ", likely by an NPC", owner: lost ? " by yourself" : " by its owner", crash: ` in a crash${by ? ` with ${by}` : ""}` }[how] || "";
	return `${lost ? "Your ship, destroyed" : "Destroyed"}${way}`;
}
const NEAR_S = 60;
/** A ship that someone of the party destroyed becomes a likely assist (kind "assist") if the player was firing just before,
 * and no other enemy ship was destroyed around then: with several, nobody knows which one the player hit. */
export function withAssists(events) {
	const enemies = events.filter(([, kind, , , , about]) => ["kill", "kill_likely", "wreck"].includes(kind) && !(about && about.owner_party));
	return events.map(event => {
		const [t, kind, , , , about] = event;
		const helped = kind === "wreck" && about && about.fired && about.by_party && !about.owner_party && ["player", "self"].includes(about.how)
			&& !enemies.some(other => other !== event && Math.abs(other[0] - t) <= NEAR_S);
		return helped ? [t, "assist", ...event.slice(2)] : event;
	});
}
/** Blueprints stand under the contract that gave them (its about: { blueprints: [names] }); their own rows, marked `under`,
 * then only show when asked for. One whose contract isn't among the events keeps its row. */
export function withBlueprints(events) {
	const under = new Map(), at = (t, ended) => Math.abs(t - ended) < 0.01;
	const placed = events.map(event => {
		const [, kind, , text, , about] = event;
		const from = kind === "blueprint" && about && about.ended && events.find(([t, other]) => other === "contract_done" && at(t, about.ended));
		if (!from) return event;
		under.set(from, [...(under.get(from) || []), text]);
		return [...event.slice(0, 5), { ...about, under: true }];
	});
	return placed.map(event => under.has(event) ? [...event.slice(0, 5), { ...event[5], blueprints: under.get(event) }] : event);
}
/** What the list draws: without the blueprints that stand under their contract, unless only blueprints are shown. */
export const rowsOf = (events, group) => group === "blueprints" ? events : events.filter(([, kind, , , , about]) => !(kind === "blueprint" && about && about.under));

/** The small words behind an event's name. */
export function detailOf(kind, about) {
	if (!about) return "";
	if (kind === "blueprint") return about.contract ? `Contract: ${about.contract}` : "";
	if (about.blueprints) return `${about.blueprints.length > 1 ? "Blueprints" : "Blueprint"}: ${about.blueprints.join(", ")}`;
	return ownerOf(about) && `Owner: ${ownerOf(about)}`;
}

/** Whose ship it was, if it was a player's and the log tells. */
export const ownerOf = (about = {}) => person(about.owner, about.owner_party, "");
export const PERIODS = [["7", "Last 7 days"], ["30", "Last 30 days"], ["365", "Last 12 months"], ["0", "Everything saved"]];
export const ofGroup = (events, group) => events.filter(([, kind]) => KINDS[kind] && (group === "all" || KINDS[kind].group === group));

/** Midnight of the day `days` before t (seconds); not days × 24 hours, because of summer time. */
export function dayStart(t, days = 0) {
	const date = new Date(t * 1000);
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() - days).getTime() / 1000;
}
/** Where a period begins; "0": at the very beginning. */
export const periodStart = (period, now) => Number(period) ? dayStart(now, Number(period) - 1) : 0;

export const eventsOf = (session, events) => events.filter(([t]) => t >= session.began && t <= session.ended);

export function countsOf(events) {
	const count = kind => events.filter(event => event[1] === kind).length;
	return { kills: count("kill"), assists: count("assist"), lost: count("ship_lost"), contracts: count("contract_done"), blueprints: count("blueprint"), jumps: count("quantum"), money: events.reduce((sum, [, kind, value]) => sum + (kind === "balance" ? value : 0), 0) };
}

/** The ships flown, in order. */
export const shipsOf = events => [...new Set(events.filter(([, kind, , text]) => text && ["ship", "ship_left", "take_off", "landed"].includes(kind)).map(event => event[3]))];

/** "2 h 41 min", "35 min". */
export function duration(seconds) {
	const minutes = Math.max(0, Math.round(seconds / 60)), hours = Math.floor(minutes / 60);
	return !hours ? `${minutes} min` : `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}

export const clock = t => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
/** "Today", "Yesterday", "Mon, 21 Dec"; from another year with the year. */
export function dayName(t, now) {
	if (t >= dayStart(now)) return "Today";
	if (t >= dayStart(now, 1)) return "Yesterday";
	const date = new Date(t * 1000), year = date.getFullYear() === new Date(now * 1000).getFullYear() ? {} : { year: "numeric" };
	return `${date.toLocaleDateString("en-GB", { weekday: "short" })}, ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...year })}`;
}

/** Seconds played for each day from `from` to now, or for each week (from Monday) when that would be more than 31 bars. */
export function playTime(sessions, from, now) {
	const first = from || (sessions.length ? Math.min(...sessions.map(session => session.began)) : now);
	const weekly = now - dayStart(first) > 31 * DAY_S;
	const start = weekly ? dayStart(first, (new Date(first * 1000).getDay() + 6) % 7) : dayStart(first);
	const bars = [];
	for (let at = start; at <= now;) {
		const next = dayStart(at, weekly ? -7 : -1);
		bars.push({ from: at, to: next, played: sessions.reduce((sum, { began, ended }) => sum + Math.max(0, Math.min(ended, next) - Math.max(began, at)), 0) });
		at = next;
	}
	return { weekly, bars };
}

/** The balance as steps, [t, value]: what it was before the first change, then what it became. */
export function balanceLine(events, from, to) {
	const changes = events.filter(([, kind, , , balance]) => kind === "balance" && balance != null);
	if (!changes.length) return [];
	const line = [[from, changes[0][4] - changes[0][2]]];
	for (const [t, , , , balance] of changes) line.push([t, line.at(-1)[1]], [t, balance]);
	return [...line, [to, line.at(-1)[1]]];
}

/** What a session's graph can show. at: the column in a sample; the balance comes from the events. */
export const MEASURES = [
	{ key: "balance", label: "Balance", unit: "aUEC", least: 1000, far: true },
	{ key: "speed", label: "Speed", unit: "m/s", at: 1, least: 20 },
	{ key: "altitude", label: "Altitude", unit: "m", at: 2, least: 100, far: true },
	{ key: "g", label: "G force", unit: "G", at: 3, least: 2, digits: 1 },
];
export const reading = (value, { unit, digits = 0 }) => `${Number(value).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${unit}`;
/** "1.55M", "42K": as many digits as tell the lines of a scale apart. */
function brief(value) {
	const [from, unit] = [[1e9, "B"], [1e6, "M"], [1e4, "K"]].find(([least]) => Math.abs(value) >= least) || [1, ""];
	return (value / (unit === "K" ? 1e3 : from)).toLocaleString(undefined, { maximumFractionDigits: 3 }) + unit;
}

/** Runs of [t, value]; a gap where nothing was recorded (on foot, or out of the game). */
export function runsOf(samples, at, step) {
	const runs = [];
	let last = null;
	for (const sample of samples) {
		if (sample[at] == null) continue;
		if (last === null || sample[0] - last > Math.max(1.5, step * 2.5)) runs.push([]);
		runs.at(-1).push([sample[0], sample[at]]);
		last = sample[0];
	}
	return runs;
}

const LEFT = 52, FOOT = 20, HEAD = 8;
/** Round times for the axis, at most `most`: [t, text]. */
export function timeTicks(from, to, most, now) {
	const long = to - from > 2 * DAY_S, by = (long ? [1, 2, 7, 14, 30, 60, 90, 180, 365] : [1 / 288, 1 / 144, 1 / 96, 1 / 48, 1 / 24, 1 / 12, 1 / 8, 1 / 4, 1 / 2]).find(days => (to - from) / (days * DAY_S) <= most) || 730;
	const ticks = [];
	for (let i = 0, t = dayStart(from); t <= to && i < 1000; i++, t = long ? dayStart(from, -by * i) : dayStart(from) + i * by * DAY_S) {
		if (t >= from) ticks.push([t, long ? dayName(t, now).replace(/^\w+, /, "") : clock(t)]);
	}
	return ticks;
}

/** A line over time as SVG. runs: [[t, value], …] each; marks: times of events. The values' scale is at the left, two lines of it. */
export function lineChart({ width, height, runs, from, to, kind, marks = [], now }) {
	const all = runs.flat().map(point => point[1]), scale = scaleOf({ ...kind, key: kind.far ? "altitude" : kind.key }, Math.min(...all), Math.max(...all), null, 2);
	const right = width - 8, bottom = height - FOOT;
	const x = t => LEFT + (t - from) / (to - from || 1) * (right - LEFT), y = value => bottom - (value - scale.low) / (scale.high - scale.low) * (bottom - HEAD);
	const at = ([t, value]) => `${x(t).toFixed(1)} ${y(value).toFixed(1)}`;
	const svg = `<svg class="hist-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${kind.label} over time">`
		+ scale.ticks.map(value => `<path class="hist-grid" d="M${LEFT} ${y(value).toFixed(1)}H${right}"/><text x="${LEFT - 8}" y="${(y(value) + 4).toFixed(1)}" text-anchor="end">${brief(value)}</text>`).join("")
		+ timeTicks(from, to, Math.max(2, Math.floor((right - LEFT) / 110)), now).filter(([t]) => x(t) < right - 22).map(([t, text]) => `<text x="${x(t).toFixed(1)}" y="${height - 4}" text-anchor="${x(t) < LEFT + 20 ? "start" : "middle"}">${text}</text>`).join("")
		+ marks.map(t => `<path class="hist-mark" data-t="${t}" d="M${x(t).toFixed(1)} ${bottom}v-6"/>`).join("")
		+ runs.map(run => `<path class="hist-line" d="M${run.map(at).join("L")}${run.length === 1 ? "h1" : ""}"/>`).join("")
		+ `<g class="hist-cursor" hidden><path d="M0 ${HEAD}V${bottom}"/><circle r="4"/></g></svg>`;
	return { svg, x, y, timeAt: px => from + (px - LEFT) / (right - LEFT) * (to - from) };
}

/** The point of a line that holds at time t: the last one before it. null in a gap. */
export function pointAt(runs, t) {
	const run = runs.find(one => t >= one[0][0] && t <= one.at(-1)[0]);
	return run ? run.findLast(point => point[0] <= t) : null;
}

/** Play time as bars. Returns the SVG; every bar has its number in data-i, on a target as high as the chart. */
export function barChart({ width, height, bars, weekly, now }) {
	const most = Math.max(...bars.map(bar => bar.played), 3600), hours = scaleOf({ key: "hours", least: 1 }, 0, most / 3600, null, 2);
	const right = width - 8, bottom = height - FOOT, room = (right - LEFT) / bars.length, wide = Math.min(24, Math.max(2, room - 2));
	const y = value => bottom - value / hours.high * (bottom - HEAD), every = Math.ceil(bars.length / Math.max(2, Math.floor((right - LEFT) / 80)));
	return `<svg class="hist-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Play time per ${weekly ? "week" : "day"}">`
		+ hours.ticks.map(value => `<path class="hist-grid" d="M${LEFT} ${y(value).toFixed(1)}H${right}"/><text x="${LEFT - 8}" y="${(y(value) + 4).toFixed(1)}" text-anchor="end">${value.toLocaleString()} h</text>`).join("")
		+ bars.map((bar, i) => {
			const middle = LEFT + (i + 0.5) * room, top = y(bar.played / 3600), round = Math.min(4, wide / 2, bottom - top);
			const label = (bars.length - 1 - i) % every || middle < LEFT + 14 ? "" : `<text x="${middle.toFixed(1)}" y="${height - 4}" text-anchor="${middle > right - 24 ? "end" : "middle"}">${dayName(bar.from, now).replace(/^\w+, /, "")}</text>`;
			const drawn = bar.played ? `<path class="hist-bar" d="M${(middle - wide / 2).toFixed(1)} ${bottom}V${(top + round).toFixed(1)}q0 ${-round} ${round} ${-round}h${(wide - 2 * round).toFixed(1)}q${round} 0 ${round} ${round}V${bottom}z"/>` : "";
			return `<g data-i="${i}"><rect x="${(middle - room / 2).toFixed(1)}" y="0" width="${room.toFixed(1)}" height="${bottom}" fill="transparent"/>${drawn}</g>${label}`;
		}).join("") + "</svg>";
}

const separator = () => (1.5).toLocaleString().includes(",") ? ";" : ",";
const two = value => String(value).padStart(2, "0");
export const timeCell = t => { const d = new Date(t * 1000); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`; };
const csvCell = value => { const text = value == null ? "" : String(value); return /[",;\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; };
/** Rows as a table for a spreadsheet. */
export const ownTable = (rows, comma = separator()) => "\ufeff" + rows.map(row => row.map(csvCell).join(comma)).join("\r\n") + "\r\n";

/** The shown events as a table for a spreadsheet, newest first. Where the comma is the decimal sign, spreadsheets expect semicolons. */
export function csvOf(events, comma) {
	const rows = events.toReversed().map(([t, kind, value, text, balance, about]) => [timeCell(t), kind === "balance" ? "Balance" : noteOf(kind, about), text, ownerOf(about), kind === "balance" ? value : null, balance]);
	return ownTable([["Time", "Event", "Name", "Owner", "Change (aUEC)", "New balance (aUEC)"], ...rows], comma);
}

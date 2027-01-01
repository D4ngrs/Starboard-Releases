// The blueprint list's groups, filters, order and export (blueprints.js shows them). Pure: tests/js/blueprints.test.mjs.
// A blueprint: { name, t, contract, type, size, grade, class }; the last four are the game's words, or null.
import { ownTable, timeCell } from "./history-logic.js";

/** Which types belong where: [group, [[part, types]…]], by the first that fits. In this order they are shown. `whole`: the
 * part isn't divided by type. This ammo is for hand weapons; a ship's would belong to the ship components. */
const GROUPS = [
	["Armor", [["Backpacks", /backpack|ammo carrier/], ["Flight suits", /flight|racing/], ["Light", /^light/], ["Medium", /^medium/], ["Heavy", /heavy/], ["Undersuits", /undersuit/], ["Other", /worksuit|helmet|armor/]]],
	["Medical", [["", /medical|medgel/]]],
	["Ship components", [
		["Weapons", /cannon|canon\b|repeater|gatling|scattergun|turret|\bpdc|laser beam|emp generator|burst generator/],
		["Missiles and bombs", /(missile|bomb|torpedo) rack|rocket pod|(missile|torpedo) launcher|explosive bomb/],
		["Power plants", /power plant/], ["Shields", /shield/], ["Coolers", /cooler/], ["Quantum drives", /quantum|jump module/], ["Radars", /radar|sensor/], ["Life support", /life support/],
		["Mining", /mining (laser|module)/], ["Salvage and tractor", /salvage|scraper|(tractor|towing) beam|field emitter/], ["Refueling", /fuel/], ["Other", /mount|computer|storage/],
	]],
	["Weapons", [["Ammo", /magazine|battery|\bammo|plasma round|^rocket$/, "whole"], ["Secondary", /pistol/], ["Primary", /rifle|smg|lmg|hmg|shotgun|crossbow|launcher|railgun/], ["Knives and grenades", /knife|grenade|mine/]]],
	["Tools", [["", /utility|multi-tool|extinguisher|gadget/]]],
];
const ORDER = ["Weapons", "Armor", "Ship components", "Medical", "Tools", "Other"];
const WITHIN = { Weapons: ["Primary", "Secondary", "Ammo", "Knives and grenades"], Armor: ["Light", "Medium", "Heavy", "Backpacks", "Flight suits", "Undersuits", "Other"] };

/** Where a blueprint belongs: ["Ship components", "Weapons", "Laser Repeater"]. */
export function pathOf({ type }) {
	const what = (type || "").toLowerCase();
	for (const [group, parts] of GROUPS) for (const [part, words, whole] of parts) if (what && words.test(what)) return !part ? [group, type] : whole ? [group, part] : [group, part, type];
	return ["Other"];
}
const inside = (one, path) => { const own = pathOf(one); return path.every((name, i) => own[i] === name); };
const rank = (list, name) => list && list.includes(name) ? list.indexOf(name) : 99;
const compare = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true });

/** The groups to choose from, [{ path, name, count, depth }]: all top ones that have any, and inside those on the way to
 * the chosen one (`open`; null: everywhere) what they consist of. A single part says nothing new and is left out. */
export function groupsOf(list, open = null) {
	const rows = [], add = (path, own, depth) => {
		const names = [...new Set(own.map(one => pathOf(one)[path.length]).filter(Boolean))];
		if (path.length && names.length < 2) {
			if (names.length) add([...path, names[0]], own, depth);  // but what is inside may differ
			return;
		}
		const wanted = path.length ? WITHIN[path[0]] && path.length === 1 ? WITHIN[path[0]] : (GROUPS.find(([group]) => group === path[0])?.[1] || []).map(([part]) => part) : ORDER;
		for (const name of names.toSorted((a, b) => rank(wanted, a) - rank(wanted, b) || compare(a, b))) {
			const next = [...path, name], its = own.filter(one => pathOf(one)[path.length] === name);
			rows.push({ path: next, name, count: its.length, depth });
			if (!open || next.every((step, i) => open[i] === step)) add(next, its, depth + 1);
		}
	};
	add([], list, 0);
	return rows;
}

export const sizeOf = one => one.size == null ? "" : `S${one.size}`;
/** "S1 A Military", "Ballistic": what tells items of a type apart. */
export const detailsOf = one => [sizeOf(one), one.grade, one.class].filter(Boolean).join(" ");

const FACETS = [["size", "Size", sizeOf], ["grade", "Grade", one => one.grade || ""], ["class", "Class", one => one.class || ""]];
/** The filters that make sense in a group: [{ key, label, values }], each with at least two values. Across all groups none do. */
export const facetsOf = (list, path) => !path.length ? [] : FACETS.map(([key, label, of]) => ({ key, label: key === "class" && path[0] === "Weapons" ? "Damage" : label,
	values: [...new Set(list.map(of).filter(Boolean))].toSorted(compare) })).filter(facet => facet.values.length > 1);

/** Those with every word of the search in the name, the group, the details or the contract. */
export function searched(list, search = "") {
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	return list.filter(one => { const text = [one.name, ...pathOf(one), one.type, detailsOf(one), one.contract].join(" ").toLowerCase(); return words.every(word => text.includes(word)); });
}
/** What the player still has, and what a wipe took: { now, before }. wipes: [{ at }], each about everything received
 * before `at`. One received again since (`again`: [[t, contract], …]) counts, from then on. */
export function afterWipes(list, wipes = []) {
	const now = [], before = [], since = Math.max(0, ...wipes.map(wipe => wipe.at));
	for (const one of list) {
		const got = [[one.t, one.contract], ...(one.again || [])].find(([t]) => t >= since);
		if (got) now.push({ ...one, t: got[0], contract: got[1] });
		else before.push(one);
	}
	return { now, before };
}
export const inGroup = (list, path) => list.filter(one => inside(one, path));
/** chosen: { size: "S1", … }, any of them missing. */
export const matching = (list, chosen) => list.filter(one => FACETS.every(([key, , of]) => !chosen[key] || of(one) === chosen[key]));

/** By "name", "type" or "source" (the contract), else newest first. `reverse` turns the order around, but those without a
 * type or source always come last. */
export function sorted(list, order = "new", reverse = false) {
	const turn = reverse ? -1 : 1, key = { type: "type", source: "contract" }[order], byName = (a, b) => compare(a.name, b.name);
	const by = { name: byName, source: (a, b) => compare(a.contract, b.contract),
		type: (a, b) => compare(pathOf(a).join(" "), pathOf(b).join(" ")) || compare(a.size, b.size) || compare(a.grade, b.grade) || compare(a.class, b.class) }[order] || ((a, b) => b.t - a.t);
	return list.toSorted((a, b) => (key ? Number(!a[key]) - Number(!b[key]) : 0) || turn * by(a, b) || byName(a, b));
}

export const blueprintCsv = (list, comma) => ownTable([["Received", "Blueprint", "Group", "Type", "Size", "Grade", "Class", "Source"],
	...list.map(one => [timeCell(one.t), one.name, pathOf(one)[0], one.type, one.size, one.grade, one.class, one.contract])], comma);

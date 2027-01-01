// The blueprint list: groups, filters, order and export.
import assert from "node:assert/strict";
import { afterWipes, blueprintCsv, detailsOf, facetsOf, groupsOf, inGroup, matching, pathOf, searched, sorted } from "../../src/web/blueprint-logic.js";

const path = type => pathOf({ type }).slice(0, 2).join("/");
for (const [type, wanted] of Object.entries({ "Assault Rifle": "Weapons/Primary", "Grenade Launcher": "Weapons/Primary", Crossbow: "Weapons/Primary", Pistol: "Weapons/Secondary", Battery: "Weapons/Ammo", Magazine: "Weapons/Ammo", Rocket: "Weapons/Ammo",
	Grenade: "Weapons/Knives and grenades", "Laser Mine": "Weapons/Knives and grenades", "Light Armor": "Armor/Light", "Super Heavy Armor": "Armor/Heavy", "Heavy Utility": "Armor/Heavy", "Light Backpack": "Armor/Backpacks", "Racing Flight Suit": "Armor/Flight suits",
	"Laser Repeater": "Ship components/Weapons", "Missile Rack": "Ship components/Missiles and bombs", "Missile Launcher": "Ship components/Missiles and bombs", "Rocket Pod": "Ship components/Missiles and bombs", "Power Plant": "Ship components/Power plants", "Mining Laser": "Ship components/Mining",
	"Fuel Nozzle": "Ship components/Refueling", "Jump Module": "Ship components/Quantum drives", "Weapon Mount": "Ship components/Other", "MedGel Refill": "Medical/MedGel Refill", "Extinguisher Refill": "Tools/Extinguisher Refill", Manipulator: "Other" })) assert.equal(path(type), wanted, type);
assert.deepEqual([pathOf({ type: null }), pathOf({ type: "Laser Repeater" })], [["Other"], ["Ship components", "Weapons", "Laser Repeater"]]);

const names = found => found.map(item => item.name);
const one = (name, type, t, size = null, grade = null, group = null, contract = null) => ({ name, type, t, size, grade, class: group, contract });
const list = [one("Attrition-1", "Laser Repeater", 1, 1), one("Attrition-10", "Laser Repeater", 2, 10), one("NDB", "Neutron Repeater", 3, 3), one("FR-66", "Shield Generator", 4, 1, "A", "Military", "Patrol"),
	one("FR-76", "Shield Generator", 5, 2, "A", "Military"), one("Surveyor", "Radar", 6, 2, "C", "Industrial"), one("S71", "Assault Rifle", 7, null, null, "Ballistic"), one("Refill", "MedGel Refill", 8), one("Odd", null, 9)];
const shown = (...how) => groupsOf(list, ...how).map(({ name, count, depth }) => `${"-".repeat(depth)}${name} ${count}`);
assert.deepEqual(shown([]), ["Weapons 1", "Ship components 6", "Medical 1", "Other 1"]);
assert.deepEqual(shown(["Ship components"]), ["Weapons 1", "Ship components 6", "-Weapons 3", "-Shields 2", "-Radars 1", "Medical 1", "Other 1"]);
assert.deepEqual(shown(["Ship components", "Weapons", "Laser Repeater"]).slice(1, 5), ["Ship components 6", "-Weapons 3", "--Laser Repeater 2", "--Neutron Repeater 1"]);
assert.deepEqual([shown().length, shown(["Weapons"]).length, groupsOf([], []).length], [9, 4, 0]);  // everything unfolded; a single part isn't shown

assert.deepEqual(groupsOf([one("a", "Battery", 1), one("b", "Magazine", 2), one("c", "Pistol", 3)]).map(row => row.name), ["Weapons", "Secondary", "Ammo"]);  // ammo isn't divided
assert.deepEqual(names(searched([one("a", "Battery", 1)], "ammo battery")), ["a"]);
const wiped = wipes => { const { now, before } = afterWipes(list, wipes); return [now.length, names(before)]; };
assert.deepEqual([wiped(), wiped([{ at: 3 }]), wiped([{ at: 2 }, { at: 4 }])], [[9, []], [7, ["Attrition-1", "Attrition-10"]], [6, ["Attrition-1", "Attrition-10", "NDB"]]]);
const back = afterWipes([{ ...one("a", "SMG", 1), again: [[4, "Old"], [6, "New"]] }], [{ at: 5 }]).now[0];
assert.deepEqual([back.t, back.contract], [6, "New"]);  // received again since
assert.deepEqual(facetsOf(list, []), []);
const ship = inGroup(list, ["Ship components"]);
assert.deepEqual(facetsOf(ship, ["Ship components"]).map(({ label, values }) => [label, ...values]), [["Size", "S1", "S2", "S3", "S10"], ["Grade", "A", "C"], ["Class", "Industrial", "Military"]]);
assert.deepEqual(facetsOf(inGroup(list, ["Ship components", "Shields"]), ["Ship components", "Shields"]).map(facet => facet.key), ["size"]);
assert.equal(facetsOf([one("a", "SMG", 1, null, null, "Laser"), one("b", "SMG", 1, null, null, "Ballistic")], ["Weapons"])[0].label, "Damage");
assert.deepEqual([names(matching(ship, { size: "S2", class: "Military" })), names(matching(ship, { size: null, grade: "C" }))], [["FR-76"], ["Surveyor"]]);
assert.deepEqual([names(searched(list, " s1 MILITARY")), names(searched(list, "patrol")), names(searched(list, "ship component weapon")).length, searched(list, "").length], [["FR-66"], ["FR-66"], 3, 9]);
assert.deepEqual([detailsOf(list[3]), detailsOf(list[0]), detailsOf(list[7])], ["S1 A Military", "S1", ""]);

assert.deepEqual([names(sorted(list))[0], names(sorted(list, "new", true))[0], names(sorted(list, "name")).slice(0, 2), names(sorted(list, "source"))[0]], ["Odd", "Attrition-1", ["Attrition-1", "Attrition-10"], "FR-66"]);
for (const reverse of [false, true]) assert.equal(names(sorted(list, "type", reverse)).at(-1), "Odd");
assert.deepEqual(blueprintCsv([list[3], one('A "B"', null, 1)], ",").split("\r\n").slice(0, 2).map(line => line.replace(/^\d{4}-.{14}/, "T")), ["\ufeffReceived,Blueprint,Group,Type,Size,Grade,Class,Source", "T,FR-66,Ship components,Shield Generator,1,A,Military,Patrol"]);
console.log("blueprints ok");

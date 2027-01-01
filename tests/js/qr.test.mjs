// Run by tests/test_snap_js.py with Node. The QR code for phones (src/web/qr.js). The codes were compared with two other programs
// and read back by a scanner on 2026-12-27: 312 texts of 3 to 106 characters. The fingerprints keep them as they were then.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { qrCode, qrSvg } from "../../src/web/qr.js";

const print = text => createHash("sha256").update(qrCode(text).map(row => row.map(Number).join("")).join("\n")).digest("hex").slice(0, 16);
const link = "http://192.168.178.123:8000/?token=" + "Ab3-_xYz".repeat(4);
const known = { "abc": "40b3c149a28134eb", [link]: "19feb8ceac3eedbf", ["a".repeat(106)]: "b475c4d26c17d543" };
for (const [text, value] of Object.entries(known)) assert.equal(print(text), value, text);
assert.deepEqual([qrCode("abc").length, qrCode(link).length], [21, 37]);
assert.equal(qrCode("a".repeat(107)), null);  // too long: the link itself stays
assert.equal(qrSvg("a".repeat(107)), "");
assert.ok(qrSvg(link).includes('viewBox="0 0 45 45"'));  // with its light border
console.log("qr ok");

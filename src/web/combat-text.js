// Text for the Combat tiles, kept apart from tiles.js so Node tests can load it without a browser.

/** Hit sides as text: one or two in full ("Left", "Front + Left"), three as letters in the order L R F B
 * ("L+R+F"), all four "All shields". A bubble shield is "Shields"; two-face ships have at most "Front + Back". */
export function hitSides(sides, faceCount) {
	if (!sides.length) return "";
	if (sides.length <= 2) return sides.join(" + ");
	if (sides.length >= faceCount && faceCount === 4) return "All shields";
	return ["Left", "Right", "Front", "Back"].filter(side => sides.includes(side)).map(side => side[0]).join("+");
}

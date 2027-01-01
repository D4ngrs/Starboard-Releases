// A QR code as rows of true and false: text up to 106 characters (UTF-8 bytes), error correction M. Pure (tests/js/qr.test.mjs).
const SIZES = [[10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27]];  // versions 1 to 6: check bytes per block, blocks, data bytes per block

const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) {
	EXP[i] = EXP[i + 255] = x;
	LOG[x] = i;
	x = x << 1 ^ (x > 127 ? 0x11d : 0);
}

/** Reed-Solomon: the check bytes of a block. */
function checkBytes(data, count) {
	let generator = [1];
	for (let i = 0; i < count; i++) {
		const next = [...generator, 0];
		generator.forEach((value, at) => { if (value) next[at + 1] ^= EXP[LOG[value] + i]; });
		generator = next;
	}
	const rest = [...data, ...Array(count).fill(0)];
	for (let i = 0; i < data.length; i++) {
		const lead = rest[i];
		if (lead) generator.forEach((value, at) => { rest[i + at] ^= EXP[LOG[value] + LOG[lead]]; });
	}
	return rest.slice(data.length);
}

function codewords(bytes, [check, blocks, size]) {
	const bits = [...(4).toString(2).padStart(4, "0"), ...bytes.length.toString(2).padStart(8, "0"), ...bytes.flatMap(byte => [...byte.toString(2).padStart(8, "0")])];
	bits.push(..."0".repeat(Math.min(4, blocks * size * 8 - bits.length)));
	while (bits.length % 8) bits.push("0");
	const data = [];
	for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
	for (let pad = 0xec; data.length < blocks * size; pad ^= 0xec ^ 0x11) data.push(pad);
	const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * size, (i + 1) * size)), checks = parts.map(part => checkBytes(part, check));
	const woven = [parts, checks].flatMap(group => group[0].flatMap((_, at) => group.map(part => part[at])));
	return woven.flatMap(byte => [...byte.toString(2).padStart(8, "0")].map(Number));
}

const MASKS = [
	(r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2,
	(r, c) => r * c % 2 + r * c % 3, (r, c) => (r * c % 2 + r * c % 3) % 2, (r, c) => ((r + c) % 2 + r * c % 3) % 2,
];

/** How hard a code is to read; the mask with the lowest value is used. */
function penalty(code) {
	const size = code.length, lines = [...code, ...code.map((_, c) => code.map(row => row[c]))].map(line => line.map(Number).join(""));
	let sum = 0;
	for (const line of lines) {
		for (const run of line.match(/0{5,}|1{5,}/g) || []) sum += run.length - 2;
		for (let i = 0; i + 11 <= size; i++) if (["10111010000", "00001011101"].includes(line.slice(i, i + 11))) sum += 40;
	}
	for (let r = 1; r < size; r++) for (let c = 1; c < size; c++) if (code[r][c] === code[r - 1][c] && code[r][c] === code[r][c - 1] && code[r][c] === code[r - 1][c - 1]) sum += 3;
	const dark = code.flat().filter(Boolean).length / size / size * 100;
	return sum + Math.floor(Math.abs(dark - 50) / 5) * 10;
}

/** The code's rows without the light border it needs around it (four modules), or null when the text is too long. */
export function qrCode(text) {
	const bytes = [...new TextEncoder().encode(text)], index = SIZES.findIndex(([, blocks, size]) => bytes.length + 2 <= blocks * size);
	if (index < 0) return null;
	const size = index * 4 + 21, code = Array.from({ length: size }, () => Array(size).fill(null));
	const square = (row, col, reach, dark) => {
		for (let r = -reach; r <= reach; r++) for (let c = -reach; c <= reach; c++) if (code[row + r]?.[col + c] !== undefined) code[row + r][col + c] = dark(Math.max(Math.abs(r), Math.abs(c)));
	};
	for (const [row, col] of [[3, 3], [3, size - 4], [size - 4, 3]]) square(row, col, 4, ring => ring !== 2 && ring !== 4);
	if (index) square(size - 7, size - 7, 2, ring => ring !== 1);
	for (let i = 8; i < size - 8; i++) code[6][i] = code[i][6] = i % 2 === 0;
	// The places of the format, twice: 15 bits that say which mask and which error correction.
	const format = Array.from({ length: 15 }, (_, i) => [
		i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i],
		i < 8 ? [8, size - 1 - i] : [size - 15 + i, 8],
	]);
	for (const [r, c] of format.flat()) code[r][c] = false;
	code[size - 8][8] = true;
	const bits = codewords(bytes, SIZES[index]), free = [];
	for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
		if (right === 6) right--;
		for (let i = 0; i < size; i++) for (const c of [right, right - 1]) if (code[up ? size - 1 - i : i][c] === null) free.push([up ? size - 1 - i : i, c]);
	}
	const masked = MASKS.map((mask, number) => {
		const one = code.map(row => [...row]);
		free.forEach(([r, c], at) => { one[r][c] = Boolean((bits[at] || 0) ^ (mask(r, c) === 0)); });
		let rest = number << 10;
		for (let bit = 14; bit >= 10; bit--) if (rest >> bit & 1) rest ^= 0x537 << bit - 10;
		const value = (number << 10 | rest) ^ 0x5412;
		format.forEach((places, i) => { for (const [r, c] of places) one[r][c] = Boolean(value >> i & 1); });
		return one;
	});
	const scores = masked.map(penalty);
	return masked[scores.indexOf(Math.min(...scores))];
}

/** The code as a drawing: dark on light with its border, whatever the page's colours are. */
export function qrSvg(text) {
	const code = qrCode(text);
	if (!code) return "";
	const size = code.length + 8;
	const path = code.flatMap((row, r) => row.map((dark, c) => dark ? `M${c + 4} ${r + 4}h1v1h-1z` : "")).join("");
	return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code with the link"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`;
}

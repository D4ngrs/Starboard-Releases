// The performance tiles: the number and its caption in the shared layout (stack.js), beside it details as far as there is
// room, and for the FPS a graph. Pure: Node tests import it.
import { charWidth, stackSizes } from "./stack.js";
import { getDesign } from "./gauges.js";
import { TIMES, runsOf, scaleOf } from "./graph.js";

export const FPS_SECONDS = 60;  // unless chosen otherwise
export const fpsSeconds = widget => { const seconds = widget && widget.graph && widget.graph.seconds; return TIMES.some(([one]) => one === seconds) ? seconds : FPS_SECONDS; };
export function setFpsSeconds(widget, seconds) {
	if (seconds === FPS_SECONDS) delete widget.graph;
	else widget.graph = { seconds };
}

/** Highest, lowest and "1% low" (the mean of the slowest 1 % of the values, one at least), or null without any.
 * The game sends an averaged frame time, so a single stutter shows less here than in a tool that sees every frame. */
export function fpsStats(samples, from) {
	const seen = samples.filter(([t, fps]) => t >= from && fps > 0).map(([, fps]) => fps).sort((a, b) => a - b);
	if (!seen.length) return null;
	const slow = seen.slice(0, Math.max(1, Math.ceil(seen.length / 100)));
	return { high: seen.at(-1), low: seen[0], low1: slow.reduce((sum, fps) => sum + fps, 0) / slow.length };
}

/** Sample values for edit mode: ten minutes around 72 FPS with a drop now and then. */
export const sampleFps = () => ({ now: 600, samples: Array.from({ length: 2400 }, (_, i) => [i / 4, 72 + 7 * Math.sin(i / 23) + 4 * Math.sin(i / 7) - (i % 170 < 3 ? 12 + i % 170 * 7 : 0)]) });

/** The last seconds as runs of [x, y] in a box, the scale from 0. data: { now, samples: [t, fps] }. The overlay's graph uses it too. */
export function fpsRuns({ width, height, data, seconds }) {
	const start = data.now - seconds, x = t => (t - start) / seconds * (width - 2) + 1, seen = data.samples.filter(([t]) => t >= start);
	const high = Math.max(...seen.map(([, fps]) => fps), 0), scale = scaleOf({ key: "fps", least: 30 }, 0, high), y = fps => 2 + (height - 4) * (1 - fps / scale.high);
	return runsOf(seen, 1, start, Math.max(0.25, seconds / width * 2)).map(run => run.map(([t, fps]) => [x(t).toFixed(1), y(fps).toFixed(1)]));
}

/** The info tile's line of the last seconds. */
export function fpsLine({ width, height, data, seconds }) {
	const steps = getDesign() === "terminal", one = value => value.toFixed(1);
	let body = `<path d="M0 ${one(height - 1.5)}H${width}" stroke="var(--line)"/>`;
	for (const points of fpsRuns({ width, height, data, seconds })) {
		const line = points.map(([px, py], i) => !i ? `M${px} ${py}` : steps ? `H${px}V${py}` : `L${px} ${py}`).join("") + (points.length < 2 ? "h1" : "");
		body += `<path d="${line}V${one(height - 2)}H${points[0][0]}Z" fill="var(--accent)" fill-opacity=".1"/><path d="${line}" fill="none" stroke="var(--accent)" stroke-width="1.6" stroke-linejoin="round"/>`;
	}
	return `<svg class="g-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">${body}</svg>`;
}

const LEAST = 9, SPACE = 1.45;  // px: the smallest text of the rows; their height as a part of it
const listOf = (rows, columns, width, size) => {
	const each = Math.ceil(rows.length / columns), parts = Array.from({ length: columns }, (_, i) => rows.slice(i * each, (i + 1) * each)).filter(part => part.length);
	return parts.map(part => `<div class="s-list" style="width:${width}px;font-size:${size.toFixed(1)}px;line-height:${(size * SPACE).toFixed(1)}px">${part.map(([name, value]) => `<span>${name}</span><b>${value}</b>`).join("")}</div>`);
};
/** A column's width: its longest name, a gap and its longest value (`usual`: the length it normally has, so nothing jumps). */
const listWidth = (rows, size) => Math.ceil((Math.max(...rows.map(([name]) => name.length)) + Math.max(...rows.map(([, value, , usual = 0]) => Math.max(value.length, usual)))) * size * charWidth(false) + size);

/** Where everything goes. main(box): the number's HTML; rows: [name, value, part, usual length], the ones the player switched on
 * first; graph(box): its HTML, or null. Of all ways to arrange them (graph beside or below, rows in one or two columns, their text
 * down to 9 px) the one that shows most: first the graph, then as many rows as possible, then the largest. So whatever is switched on is seen,
 * down to a size where there is no room at all; what is left out then is named in data-left (the tile's settings say so). */
export function besides({ width, height, main, rows = [], graph = null, asked = 0 }) {
	const ways = [];
	const tryRows = (top, place) => {
		const number = Math.min(width, Math.max(44, Math.round(stackSizes(1, top, 1).zone))), usual = Math.max(LEAST, Math.min(20, top * 0.115));
		for (const columns of [1, 2]) for (const size of new Set([usual, Math.max(LEAST, usual * 0.85), LEAST])) {
			const gap = Math.round(size * 1.3), most = Math.min(rows.length, columns * Math.floor(top * 0.94 / (size * SPACE)));
			for (let count = most; count >= 0; count--) {
				const column = count ? listWidth(rows.slice(0, count), size) : 0, used = Math.min(columns, count), list = used * (column + gap);
				const line = place === "beside" ? Math.floor(width - number - list - gap) : 0;
				if (count && number + list > width || place === "beside" && line < 60) continue;
				const share = place === "beside" ? line / width : place === "below" ? (height - top) / height : 0;
				ways.push({ top, place, columns: used, size, gap, count, column, line, number, score: (place ? 1000 : 0) + count * 100 + size / 20 * 40 + number / height * 30 + share * 20 - used * 3 });
				break;
			}
		}
	};
	tryRows(height, null);
	if (graph) {
		tryRows(height, "beside");
		for (const part of [0.7, 0.62, 0.55, 0.48]) if (width >= 60 && height * (1 - part) >= 28) tryRows(Math.round(height * part), "below");
	}
	if (height >= width * 1.3 && (graph || asked)) {  // high and narrow: number, rows and graph under each other
		const size = Math.max(LEAST, Math.min(16, width * 0.115)), low = graph && width >= 60 ? Math.round(height * 0.25) : 0;
		for (let count = rows.length; count > 0; count--) {
			const column = listWidth(rows.slice(0, count), size) - Math.round(size * 0.5), top = Math.floor(height - count * size * SPACE - (low ? low + 8 : 0) - 4);
			if (column > width || top < 50) continue;
			ways.push({ top, place: "column", columns: 1, size, gap: 0, count, column: Math.max(column, Math.round(width * 0.8)), line: low, number: width, score: (low ? 1000 : 0) + count * 100 + 50 });
			break;
		}
	}
	const { top, place, columns, size, gap, count, column, line, number } = ways.reduce((best, way) => way.score > best.score ? way : best);
	const left = shown => {
		const seen = new Set(rows.slice(0, shown).map(row => row[2]));
		const keys = [...new Set([...(graph && (!place || place === "column" && !line) ? ["graph"] : []), ...rows.map(row => row[2])])].filter(key => key && !seen.has(key));
		return keys.length ? ` data-left="${keys.join(" ")}"` : "";
	};
	const box = shown => `<div class="g-stack g-beside"${left(shown)} style="width:${width}px;height:${height}px">`;
	if (place === "column") return `${box(count)}<div>${main({ width, height: top })}</div>${listOf(rows.slice(0, count), 1, column, size).join("")}${line ? `<div style="margin-top:8px">${graph({ width, height: line })}</div>` : ""}</div>`;
	if (!count && !place && asked && height >= 90) {  // narrow: up to two of them under the number
		const below = rows.slice(0, Math.min(asked, 2)), under = Math.max(LEAST, Math.min(20, height * 0.115)), wide = listWidth(below, under) - under * 0.5;
		if (wide <= width) {
			const deep = below.length * under * SPACE, across = Math.ceil(Math.min(width, Math.max(wide, width * 0.7)));
			return `${box(below.length)}<div>${main({ width, height: Math.floor(height - deep - 2) })}</div>${listOf(below, 1, across, under).join("")}</div>`;
		}
	}
	const beside = place === "beside" ? graph({ width: line, height: Math.round(height * 0.72) }) : "", list = count ? listOf(rows.slice(0, count), columns, column, size).join("") : "";
	const head = list || beside ? number : width;
	return `${box(count)}<div class="s-row" style="height:${top}px;gap:${gap}px"><div>${main({ width: head, height: top })}</div>${beside}${list}</div>${place === "below" ? graph({ width, height: height - top - 4 }) : ""}</div>`;
}

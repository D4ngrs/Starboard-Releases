// Home background: a curved visor grid, slow star dust, orbits around the hero icon and a HUD frame (user's pick
// from a mockup). Drawn on one canvas behind Home, in the theme's accent colour;
// it runs only while Home is shown and the window is visible.
const STAR_COUNT = 70;
const CELL = 56;  // grid cell in px before the lens

let canvas = null, ctx = null, W = 0, H = 0, running = false, frameId = 0, accent = [54, 227, 255], tick = 0;
const stars = Array.from({ length: STAR_COUNT }, () => ({
	x: Math.random(), y: Math.random(), r: Math.random() * 1.1 + 0.3, s: Math.random() * 0.4 + 0.15, p: Math.random() * 6.28, twinkle: Math.random() < 0.15,
}));
const still = matchMedia("(prefers-reduced-motion: reduce)");

const rgba = a => `rgba(${accent[0]},${accent[1]},${accent[2]},${a})`;

function readAccent() {
	const probe = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
	const hex = /^#([0-9a-f]{6})$/i.exec(probe);
	if (hex) { const n = parseInt(hex[1], 16); accent = [n >> 16 & 255, n >> 8 & 255, n & 255]; }
}

function resize() {
	const dpr = devicePixelRatio || 1;
	W = canvas.clientWidth; H = canvas.clientHeight;
	canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// A square grid seen through a visor: points move outward the further they are from the centre, the same amount
// across and down, so the cells stay square and only bend toward the edges. Faint in the middle, clearer at the edges.
function drawGrid(t) {
	const cx = W / 2, cy = H / 2, half = Math.max(W, H) / 2, k = 0.16;
	const lens = (x, y) => { const u = (x - cx) / half, v = (y - cy) / half, f = 1 + k * (u * u + v * v); return [cx + (x - cx) * f, cy + (y - cy) * f]; };
	const drift = (t * 0.004) % CELL;
	const fade = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.12, cx, cy, half * 1.3);
	fade.addColorStop(0, rgba(0.012)); fade.addColorStop(0.45, rgba(0.075)); fade.addColorStop(1, rgba(0.19));
	ctx.strokeStyle = fade; ctx.lineWidth = 1;
	const line = (x0, y0, x1, y1) => {
		ctx.beginPath();
		for (let i = 0; i <= 32; i++) { const [x, y] = lens(x0 + (x1 - x0) * i / 32, y0 + (y1 - y0) * i / 32); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
		ctx.stroke();
	};
	const reach = half * 1.2;
	for (let x = cx - Math.ceil(reach / CELL) * CELL + drift; x <= cx + reach; x += CELL) line(x, cy - reach, x, cy + reach);
	for (let y = cy - Math.ceil(reach / CELL) * CELL; y <= cy + reach; y += CELL) line(cx - reach, y, cx + reach, y);
}

function drawStars(t) {
	for (const star of stars) {
		const x = ((star.x - t * 0.00024 * star.s) % 1 + 1) % 1 * W, y = ((star.y - t * 0.00012 * star.s) % 1 + 1) % 1 * H;
		let a = 0.25 + 0.25 * Math.sin(t * 0.003 * star.s + star.p);
		if (star.twinkle) a += 0.45 * Math.max(0, Math.sin(t * 0.0007 + star.p)) ** 12;
		ctx.fillStyle = `rgba(220,240,255,${a})`;
		ctx.beginPath(); ctx.arc(x, y, star.r, 0, 6.283); ctx.fill();
	}
}

function drawOrbits(t) {
	const icon = document.querySelector("#view_home .hero-icon");
	if (!icon) return;
	const r = icon.getBoundingClientRect(), c = canvas.getBoundingClientRect();
	const cx = r.left - c.left + r.width / 2, cy = r.top - c.top + r.height / 2;
	[[150, 60, 0.00025], [260, 100, -0.00016], [400, 150, 0.0001]].forEach(([rx, ry, speed], i) => {
		ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.25);
		ctx.strokeStyle = rgba(0.13 - i * 0.03); ctx.lineWidth = 1;
		ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, 6.283); ctx.stroke();
		const a = t * speed + i * 2;
		ctx.fillStyle = rgba(0.85); ctx.shadowColor = rgba(1); ctx.shadowBlur = 10;
		ctx.beginPath(); ctx.arc(Math.cos(a) * rx, Math.sin(a) * ry, 2.2, 0, 6.283); ctx.fill();
		ctx.restore();
	});
}

function drawFrame() {
	const m = 18, top = m;
	ctx.strokeStyle = rgba(0.28); ctx.lineWidth = 1.2;
	const bracket = (x, y, dx, dy) => { ctx.beginPath(); ctx.moveTo(x + dx * 26, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * 26); ctx.stroke(); };
	bracket(m, top, 1, 1); bracket(W - m, top, -1, 1); bracket(m, H - m, 1, -1); bracket(W - m, H - m, -1, -1);
	ctx.strokeStyle = rgba(0.16); ctx.lineWidth = 1;
	ctx.beginPath();
	for (let x = 80, i = 0; x < W - 80; x += 14, i++) { const l = i % 5 ? 4 : 9; ctx.moveTo(x, top); ctx.lineTo(x, top + l); ctx.moveTo(x, H - m); ctx.lineTo(x, H - m - l); }
	for (let y = top + 50, i = 0; y < H - 60; y += 14, i++) { const l = i % 5 ? 4 : 9; ctx.moveTo(m, y); ctx.lineTo(m + l, y); ctx.moveTo(W - m, y); ctx.lineTo(W - m - l, y); }
	ctx.stroke();
	ctx.fillStyle = rgba(0.35); ctx.font = "10px Consolas, monospace"; ctx.textAlign = "center";
	for (const [dx, n] of [[-60, "330"], [0, "000"], [60, "030"]]) ctx.fillText(n, W / 2 + dx, top + 22);
	ctx.beginPath(); ctx.moveTo(W / 2, top + 26); ctx.lineTo(W / 2 - 5, top + 34); ctx.lineTo(W / 2 + 5, top + 34); ctx.closePath(); ctx.fill();
}

function draw(t) {
	if (!running) return;
	if (tick++ % 60 === 0) readAccent();  // follows a theme change within a second
	if (canvas.clientWidth !== W || canvas.clientHeight !== H) resize();
	ctx.clearRect(0, 0, W, H);
	drawGrid(t); drawOrbits(t); drawStars(t); drawFrame();
	if (!still.matches && !document.hidden) frameId = requestAnimationFrame(draw);
}

function start() {
	if (running) return;
	running = true;
	readAccent(); resize();
	frameId = requestAnimationFrame(draw);
}

function stop() {
	running = false;
	cancelAnimationFrame(frameId);
}

export function initHomeBackground() {
	canvas = document.getElementById("home_bg");
	ctx = canvas.getContext("2d");
	document.addEventListener("viewchange", event => (event.detail === "home" ? start() : stop()));
	document.addEventListener("visibilitychange", () => { if (!document.hidden && running) { cancelAnimationFrame(frameId); frameId = requestAnimationFrame(draw); } });
	addEventListener("resize", () => { if (running) { resize(); if (still.matches) draw(performance.now()); } });
}

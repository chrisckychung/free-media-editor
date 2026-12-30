import { $, esc, msg, button, choose, input, stem } from "./kit";
import { drawLayers, type Layer } from "./draw";
import { checkImage } from "./validation";
import { corners, flood } from "./matte";
export type Cut = { src: ImageData; fg: ImageData; mask: Uint8ClampedArray; undo: Uint8ClampedArray[]; kind: string; crop: { x: number; y: number; w: number } | null; made: string };
type Item = { file: File; layers: Layer[]; cut?: Cut };
export const paper: Record<string, [number, number]> = { "3×4": [354, 472], "3.5×4.5": [413, 531], 정사각: [600, 600], 스티커: [370, 320] };
const tol = [22, 48, 90];
let worker: Worker | null = null, seq = 0;
const ui = { tool: "배경 누르기", brush: 1 };
async function load(it: Item): Promise<Cut> {
	await checkImage(it.file);
	const b = await createImageBitmap(it.file, { imageOrientation: "from-image" }), full = document.createElement("canvas");
	full.width = b.width; full.height = b.height;
	const f = full.getContext("2d", { willReadFrequently: true })!;
	f.drawImage(b, 0, 0);
	b.close();
	drawLayers(f, it.layers);
	const k = Math.min(1, 2400 / Math.max(full.width, full.height)), c = document.createElement("canvas");
	c.width = Math.round(full.width * k); c.height = Math.round(full.height * k);
	const g = c.getContext("2d", { willReadFrequently: true })!;
	g.imageSmoothingQuality = "high";
	g.drawImage(full, 0, 0, c.width, c.height);
	const src = g.getImageData(0, 0, c.width, c.height);
	return { src, fg: new ImageData(new Uint8ClampedArray(src.data), c.width, c.height), mask: new Uint8ClampedArray(c.width * c.height).fill(255), undo: [], kind: "", crop: null, made: "" };
}
function person(c: Cut, tell: (s: string) => void) {
	return new Promise<void>((ok, no) => {
		worker ??= new Worker(new URL("./cutout.worker.ts", import.meta.url), { type: "module" });
		const w = worker, id = ++seq;
		const got = ({ data: d }: MessageEvent) => {
			if (d.id !== id) return;
			if (d.load !== undefined) return tell(d.load > 1 ? "사람을 찾는 중입니다. 몇 초 걸립니다." : "인물용 AI를 받는 중 " + Math.round(d.load * 100) + "% · 처음 한 번만 받습니다.");
			w.removeEventListener("message", got);
			if (d.error) return no(Error(d.error));
			c.mask = d.mask;
			c.fg = d.fg;
			ok();
		};
		w.addEventListener("message", got);
		w.onerror = () => { worker = null; no(Error("이 기기에서는 인물용 AI를 쓸 수 없습니다. 브라우저를 최신 버전으로 올려 주세요.")); };
		tell("준비하는 중");
		w.postMessage({ id, image: c.src, base: new URL("./", document.baseURI.split("#")[0]).href });
	});
}
/** 배경을 아직 지우지 않은 사진이면 지운다 */
export async function prepare(it: Item, o: any, tell: (s: string) => void, again = false) {
	const c = (it.cut ??= await load(it));
	if (c.made === o.kind && !again) return c;
	c.mask = new Uint8ClampedArray(c.src.width * c.src.height).fill(255);
	c.fg = new ImageData(new Uint8ClampedArray(c.src.data), c.src.width, c.src.height);
	c.undo = [];
	c.crop = null;
	if (o.kind === "사람") await person(c, tell);
	else if (!corners(c.src, c.fg, c.mask, tol[o.tol])) c.kind = "못찾음";
	else c.kind = "";
	c.made = o.kind;
	return c;
}
/** 어깨가 폭을 채우고 머리 위에 조금 여백이 남게 잡는다 */
function frame(c: Cut, size: string, line = 0) {
	const { width: W, height: H } = c.src, [pw, ph] = paper[size], r = pw / ph;
	if (c.crop) return { ...c.crop, h: c.crop.w / r };
	let top = -1, l = W, rr = 0, hx = 0, hn = 0;
	for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (c.mask[y * W + x] > 128) {
		if (top < 0) top = y;
		if (x < l) l = x;
		if (x > rr) rr = x;
		if (y < top + H * 0.12) { hx += x; hn++; }
	}
	if (top < 0) { top = 0; l = 0; rr = W; }
	if (size === "스티커") {
		// 테두리를 두른 뒤에도 가장자리에 10px쯤 남도록 그림에 꼭 맞춘다
		let bot = top;
		for (let y = H - 1; y > top; y -= 2) { let on = false; for (let x = 0; x < W; x += 2) if (c.mask[y * W + x] > 128) { on = true; break; } if (on) { bot = y; break; } }
		const m = 12 + line, k = Math.min((pw - m * 2) / (rr - l + 1), (ph - m * 2) / (bot - top + 1)), w = pw / k;
		c.crop = { x: (l + rr) / 2 - w / 2, y: (top + bot) / 2 - w / r / 2, w };
		return { ...c.crop, h: w / r };
	}
	const mid = hn ? hx / hn : W / 2, half = Math.max(mid - l, rr - mid);
	let w = Math.min(half * 2, W * 1.1), h = w / r;
	const room = H - top;
	if (h * 0.92 > room) { h = room / 0.92; w = h * r; }
	c.crop = { x: mid - w / 2, y: top - h * 0.08, w };
	return { ...c.crop, h };
}
/** 테두리 두께. 크기에 비례한다 */
const edge = (o: any, w: number) => (o.line === "얇게" ? Math.max(2, w / 90) : o.line === "두껍게" ? Math.max(4, w / 42) : 0);
function outline(g: CanvasRenderingContext2D, v: HTMLCanvasElement, x: number, y: number, w: number, h: number, r: number, color: string) {
	const s = document.createElement("canvas"), q = s.getContext("2d")!;
	s.width = g.canvas.width; s.height = g.canvas.height;
	q.imageSmoothingQuality = "high";
	q.drawImage(v, x, y, w, h);
	q.globalCompositeOperation = "source-in";
	q.fillStyle = color;
	q.fillRect(0, 0, s.width, s.height);
	for (const k of [1, 0.55]) for (let i = 0; i < 32; i++) { const a = (i * Math.PI) / 16; g.drawImage(s, Math.cos(a) * r * k, Math.sin(a) * r * k); }
}
function layer(c: Cut) {
	const { width: W, height: H } = c.src, im = new ImageData(new Uint8ClampedArray(c.fg.data), W, H), v = document.createElement("canvas");
	for (let i = 0; i < c.mask.length; i++) im.data[i * 4 + 3] = (c.fg.data[i * 4 + 3] * c.mask[i]) / 255;
	v.width = W; v.height = H;
	v.getContext("2d")!.putImageData(im, 0, 0);
	return v;
}
/** JPG 머리글에 300dpi를 적어 인화할 때 크기가 맞게 한다 */
async function dpi(b: Blob) {
	const d = new Uint8Array(await b.arrayBuffer());
	if (d[2] === 0xff && d[3] === 0xe0 && d[6] === 0x4a) { d[13] = 1; d[14] = 1; d[15] = 44; d[16] = 1; d[17] = 44; }
	return d as BlobPart;
}
export async function finish(it: Item, o: any, format: string, quality: number) {
	const c = it.cut!, v = layer(c), out = document.createElement("canvas"), clear = o.bg === "투명", g = out.getContext("2d")!;
	const f = o.size === "원본" ? { x: 0, y: 0, w: v.width, h: v.height } : frame(c, o.size, edge(o, 370)), [W, H] = o.size === "원본" ? [v.width, v.height] : paper[o.size].map((n) => (o.size === "스티커" ? n : n * 2));
	out.width = W; out.height = H;
	if (!clear) { g.fillStyle = o.bg; g.fillRect(0, 0, W, H); }
	g.imageSmoothingQuality = "high";
	const at = [(-f.x * W) / f.w, (-f.y * H) / f.h, (v.width * W) / f.w, (v.height * H) / f.h] as const;
	if (edge(o, W)) outline(g, v, ...at, edge(o, W), o.lineColor);
	g.drawImage(v, ...at);
	const type = clear ? (format === "webp" ? "image/webp" : "image/png") : "image/" + format;
	const b = await new Promise<Blob | null>((ok) => out.toBlob(ok, type, quality));
	if (!b) throw Error("사진을 만들지 못했습니다.");
	const ext = b.type === "image/jpeg" ? "jpg" : b.type.slice(6);
	const list = [{ file: new File([b], stem(it.file.name) + (o.size === "스티커" ? "_스티커" : clear ? "_투명" : "_배경") + "." + ext, { type: b.type }), w: W, h: H }];
	if (o.sheet && ["3×4", "3.5×4.5"].includes(o.size)) {
		// 4×6인치(1800×1200) 사진 한 장에 300dpi 실제 크기로 늘어놓는다
		const s = document.createElement("canvas"), q = s.getContext("2d")!, [w, h] = paper[o.size], gap = 18;
		s.width = 1800; s.height = 1200;
		q.fillStyle = "#fff"; q.fillRect(0, 0, 1800, 1200);
		q.imageSmoothingQuality = "high";
		const nx = Math.floor((1800 - gap) / (w + gap)), ny = Math.floor((1200 - gap) / (h + gap)), x0 = Math.round((1800 - nx * w - (nx - 1) * gap) / 2), y0 = Math.round((1200 - ny * h - (ny - 1) * gap) / 2);
		q.strokeStyle = "#c8ccd0"; q.lineWidth = 1;
		for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = x0 + i * (w + gap), y = y0 + j * (h + gap); q.drawImage(out, x, y, w, h); q.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1); }
		const j = await new Promise<Blob | null>((ok) => s.toBlob(ok, "image/jpeg", 0.95));
		if (j) list.push({ file: new File([await dpi(j)], stem(it.file.name) + "_인화용_4x6.jpg", { type: "image/jpeg" }), w: 1800, h: 1200 });
	}
	return list;
}
export function cutPanel(c: HTMLElement, it: Item | undefined, o: any, changed: () => void, redo: () => void, redraw: () => void) {
	const colors: [string, string][] = [["투명", "투명"], ["흰색", "#ffffff"], ["하늘색", "#cfe3f5"], ["연회색", "#e6e8ea"]];
	const known = colors.some(([, v]) => v === o.bg) && !o.own;
	c.append(
		choose("어떤 사진인가요", [["사람 사진", "사람"], ["단색 배경 그림·로고", "그림"]], () => o.kind, (v) => { o.kind = v; redo(); }),
		choose("새 배경", [...colors, ["다른 색", "own"]], () => (known ? o.bg : "own"), (v) => { o.own = v === "own"; o.bg = v === "own" ? (/^#/.test(o.bg) ? o.bg : "#ffd84a") : v; redraw(); }),
	);
	if (o.kind === "사람") c.firstElementChild!.insertAdjacentHTML("beforeend", "<span class=note>처음 한 번만 AI 파일 약 28MB를 받습니다. 와이파이에서 쓰시면 좋습니다.</span>");
	if (!known) c.append(input("배경 색", "color", o.bg, (v) => { o.bg = v; changed(); }));
	c.append(choose("크기", ["원본", ["증명사진 3×4cm", "3×4"], ["3.5×4.5cm", "3.5×4.5"], "정사각", ["LINE 스티커 370×320", "스티커"]], () => o.size, (v) => { o.size = v; if (it?.cut) it.cut.crop = null; if (ui.tool === "자리 맞추기" || v !== "원본") ui.tool = v === "원본" ? "배경 누르기" : "자리 맞추기"; redraw(); }));
	c.append(choose("테두리", ["없음", "얇게", "두껍게"], () => o.line, (v) => { o.line = v; if (it?.cut && o.size === "스티커") it.cut.crop = null; redraw(); }));
	if (o.line !== "없음") c.append(input("테두리 색", "color", o.lineColor, (v) => { o.lineColor = v; changed(); }));
	if (o.size === "스티커") c.insertAdjacentHTML("beforeend", "<p class=note>가장자리를 10px쯤 비워 LINE 스티커 최대 크기로 맞춥니다. 올릴 때는 배경을 투명으로 두세요. LINE 규격은 2026년 12월 30일에 확인했습니다.</p>");
	const id = ["3×4", "3.5×4.5"].includes(o.size);
	if (id) c.append(input("4×6 사진 한 장에 여러 장 넣은 인화용도 만들기", "checkbox", o.sheet, (v) => { o.sheet = v; changed(); redraw(); }));
	if (id && o.sheet) c.insertAdjacentHTML("beforeend", "<p class=note>인화할 때 ‘여백 없음’이나 ‘용지에 맞춤’을 고르면 크기가 조금 달라질 수 있습니다. 실제 크기(100%)로 뽑고 자로 재 보세요.</p>");
	if (id)
		c.insertAdjacentHTML("beforeend", "<p class='note warn'><strong>여권 사진으로는 쓰지 마세요.</strong> 외교부는 배경을 지우거나 합성한 사진을 받지 않습니다. 다른 신분증이나 시험 원서도 제출할 곳의 사진 규정을 먼저 확인하세요. (2026년 12월 30일 확인)</p>");
	if (!it) return;
	c.append(choose("고치기", [...(o.size !== "원본" ? ["자리 맞추기"] : []), "배경 누르기", "지우개", "되살리기"], () => ui.tool, (v) => { ui.tool = v; redraw(); }));
	if (ui.tool === "배경 누르기") c.append(choose("지우는 범위", [["좁게", 0], ["보통", 1], ["넓게", 2]], () => o.tol, (v) => { o.tol = v; if (o.kind === "그림" && it.cut && !it.cut.undo.length) redo(); }));
	if (ui.tool === "지우개" || ui.tool === "되살리기") c.append(choose("붓 크기", [["작게", 0.4], ["보통", 1], ["크게", 2.5]], () => ui.brush, (v) => { ui.brush = v; }));
	const row = document.createElement("div");
	row.className = "line";
	row.append(button("되돌리기", () => { const k = it.cut; if (!k?.undo.length) return msg("되돌릴 것이 없습니다."); k.mask = k.undo.pop()!; changed(); redraw(); }), button("처음부터 다시 지우기", redo));
	c.append(row);
	const help: Record<string, string> = { "자리 맞추기": "사진을 끌어 옮기고, 아래 막대로 크기를 맞추세요.", "배경 누르기": "남아 있는 배경을 누르면 이어진 같은 색이 지워집니다.", 지우개: "지울 곳을 문지르세요.", 되살리기: "잘못 지워진 곳을 문지르세요." };
	c.insertAdjacentHTML("beforeend", "<p class=note>" + esc(help[ui.tool]) + "</p>");
}
export function cutEditor(stage: HTMLElement, it: Item, o: any, changed: () => void, again: boolean, busy: (b: boolean) => void) {
	stage.innerHTML = "<div class='canvas clear'><canvas aria-label='배경을 지우는 사진'></canvas></div><p class=note role=status></p><div class=line></div>";
	const v = $("canvas", stage) as HTMLCanvasElement, g = v.getContext("2d")!, note = $("[role=status]", stage), box = $(".canvas", stage);
	let c: Cut, view: HTMLCanvasElement, vg: CanvasRenderingContext2D;
	const fit = () => (o.size === "원본" ? { x: 0, y: 0, w: c.src.width, h: c.src.height } : frame(c, o.size, edge(o, 370)));
	const paint = () => {
		if (!view) return;
		const f = fit(), k = Math.min(1, 1400 / f.w), W = Math.round(f.w * k), H = Math.round(f.h * k);
		if (v.width !== W || v.height !== H) { v.width = W; v.height = H; box.style.setProperty("--ratio", String(W / H)); stage.style.setProperty("--ratio", String(W / H)); }
		g.clearRect(0, 0, W, H);
		if (o.bg !== "투명") { g.fillStyle = o.bg; g.fillRect(0, 0, W, H); }
		if (edge(o, W)) outline(g, view, -f.x * k, -f.y * k, view.width * k, view.height * k, edge(o, W), o.lineColor);
		g.drawImage(view, -f.x * k, -f.y * k, view.width * k, view.height * k);
	};
	busy(true);
	note.textContent = "사진을 여는 중";
	prepare(it, o, (s) => { note.textContent = s; }, again).then((r) => {
		if (!v.isConnected) return;
		c = r;
		view = layer(c);
		vg = view.getContext("2d")!;
		note.textContent = c.kind === "못찾음" ? "배경이 한 가지 색이 아니라서 자동으로 지우지 못했습니다. ‘배경 누르기’로 지울 곳을 직접 눌러 주세요." : "";
		if (o.size !== "원본") {
			const f = frame(c, o.size, edge(o, 370)), z = input("크기 맞추기", "range", 100, (n) => {
				const q = c.crop!, w = (f.w * 100) / Number(n), cx = q.x + q.w / 2, top = q.y;
				Object.assign(q, { x: cx - w / 2, w, y: top });
				paint();
				changed();
			}, { min: 40, max: 250, step: 1 });
			$(".line", stage).append(z);
		}
		paint();
		busy(false);
	}).catch((e) => { note.textContent = String(e.message || e); busy(false); });
	/** 바뀐 네모만 다시 칠한다 */
	const patch = (x0: number, y0: number, x1: number, y1: number) => {
		const W = c.src.width, H = c.src.height;
		x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
		if (x1 <= x0 || y1 <= y0) return;
		const im = new ImageData(x1 - x0, y1 - y0);
		for (let y = y0, j = 0; y < y1; y++) for (let x = x0; x < x1; x++, j += 4) {
			const i = y * W + x;
			im.data[j] = c.fg.data[i * 4]; im.data[j + 1] = c.fg.data[i * 4 + 1]; im.data[j + 2] = c.fg.data[i * 4 + 2];
			im.data[j + 3] = (c.fg.data[i * 4 + 3] * c.mask[i]) / 255;
		}
		vg.putImageData(im, x0, y0);
		paint();
	};
	const keep = () => { c.undo.push(c.mask.slice()); if (c.undo.length > 6) c.undo.shift(); };
	const at = (e: PointerEvent) => { const r = v.getBoundingClientRect(), f = fit(); return [f.x + ((e.clientX - r.left) / r.width) * f.w, f.y + ((e.clientY - r.top) / r.height) * f.h]; };
	const dab = (x: number, y: number) => {
		const W = c.src.width, H = c.src.height, r = Math.max(3, (Math.max(W, H) / 45) * ui.brush), back = ui.tool === "되살리기";
		for (let b = Math.max(0, Math.floor(y - r)); b < Math.min(H, y + r); b++) for (let a = Math.max(0, Math.floor(x - r)); a < Math.min(W, x + r); a++) {
			const d = Math.hypot(a - x, b - y) / r;
			if (d >= 1) continue;
			const i = b * W + a, s = Math.min(1, (1 - d) * 3);
			if (back) {
				const n = Math.max(c.mask[i], s * 255);
				if (n > c.mask[i]) for (let q = 0; q < 3; q++) c.fg.data[i * 4 + q] = c.src.data[i * 4 + q];
				c.mask[i] = n;
			} else c.mask[i] = Math.min(c.mask[i], (1 - s) * 255);
		}
		return r;
	};
	let last: number[] | null = null, hold: number[] | null = null;
	v.onpointerdown = (e) => {
		if (!view) return;
		e.preventDefault();
		const [x, y] = at(e);
		if (ui.tool === "자리 맞추기" && c.crop) { hold = [e.clientX, e.clientY, c.crop.x, c.crop.y]; v.setPointerCapture(e.pointerId); return; }
		if (ui.tool === "배경 누르기") {
			const px = Math.floor(x), py = Math.floor(y);
			if (px < 0 || py < 0 || px >= c.src.width || py >= c.src.height) return;
			if (!c.mask[py * c.src.width + px]) return msg("이미 지워진 곳입니다.");
			keep();
			flood(c.src, c.fg, c.mask, px, py, tol[o.tol]);
			patch(0, 0, c.src.width, c.src.height);
			return changed();
		}
		keep();
		v.setPointerCapture(e.pointerId);
		const r = dab(x, y);
		last = [x, y];
		patch(x - r, y - r, x + r, y + r);
	};
	v.onpointermove = (e) => {
		if (hold && c.crop) {
			const k = fit().w / v.getBoundingClientRect().width;
			c.crop.x = hold[2] - (e.clientX - hold[0]) * k;
			c.crop.y = hold[3] - (e.clientY - hold[1]) * k;
			return paint();
		}
		if (!last) return;
		const [x, y] = at(e), n = Math.max(1, Math.ceil(Math.hypot(x - last[0], y - last[1]) / (Math.max(c.src.width, c.src.height) / 150)));
		let r = 0;
		for (let i = 1; i <= n; i++) r = dab(last[0] + ((x - last[0]) * i) / n, last[1] + ((y - last[1]) * i) / n);
		patch(Math.min(x, last[0]) - r, Math.min(y, last[1]) - r, Math.max(x, last[0]) + r, Math.max(y, last[1]) + r);
		last = [x, y];
	};
	v.onpointerup = v.onpointercancel = () => { if (last || hold) changed(); last = hold = null; };
	return paint;
}

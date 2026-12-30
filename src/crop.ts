import { $, esc, plain, button, choose, input, msg } from "./kit";
import { checkImage } from "./validation";
import { drawLayers, type Layer } from "./draw";
import { drawTurned, turnedSize, whole, type Crop } from "./turn";
type Item = { file: File; layers: Layer[]; crop?: Crop };
let W = 1, H = 1; // 지금 보이는 사진의 원래 크기
export function setRatio(c: Crop, r: number, w = W, h = H) {
	c.ratio = r;
	if (!r) return;
	const [a, b] = turnedSize(w, h, c), bw = Math.min(a, b * r), bh = bw / r;
	Object.assign(c, { w: bw / a, h: bh / b, x: (1 - bw / a) / 2, y: (1 - bh / b) / 2 });
}
export function cropPanel(p: HTMLElement, it: Item, all: Item[], redraw: () => void, repaint: () => void) {
	const c = (it.crop ??= whole());
	const turn = (d: number) => () => { c.rot = (c.rot + d + 4) % 4; const r = c.ratio; Object.assign(c, { x: 0, y: 0, w: 1, h: 1 }); setRatio(c, r); redraw(); };
	p.append(
		choose("비율", [["자유롭게", 0], ["정사각", 1], ["가로 3:2", 1.5], ["가로 4:3", 4 / 3], ["가로 16:9", 16 / 9], ["세로 3:4", 0.75], ["세로 4:5", 0.8], ["세로 9:16", 9 / 16]], () => c.ratio, (v) => { setRatio(c, v); repaint(); }),
	);
	const row = document.createElement("div");
	row.className = "line";
	row.append(button("왼쪽으로 돌리기", turn(-1)), button("오른쪽으로 돌리기", turn(1)), button("좌우 뒤집기", () => { c.flip = !c.flip; c.x = 1 - c.x - c.w; repaint(); }));
	p.append(row, input("기울기 바로잡기", "range", c.tilt, (v) => { c.tilt = Number(v); repaint(); }, { min: -20, max: 20, step: 0.5 }));
	const end = document.createElement("div");
	end.className = "line";
	end.append(button("처음으로", () => { it.crop = whole(); redraw(); }));
	if (all.length > 1) end.append(button("다른 사진에도 똑같이", async () => {
		for (const t of all) {
			if (t === it) continue;
			t.crop = structuredClone(c);
			if (c.ratio) { const b = await createImageBitmap(t.file); setRatio(t.crop, c.ratio, b.width, b.height); b.close(); }
		}
		msg("넣었습니다. 사진마다 남길 부분이 맞는지 확인해 주세요.");
	}));
	p.append(end);
}
export function cropEditor(stage: HTMLElement, it: Item, changed: () => void) {
	stage.innerHTML = "<div class='canvas still'><canvas aria-label='자를 사진'></canvas></div><p class='note size'></p>";
	const v = $("canvas", stage) as HTMLCanvasElement, g = v.getContext("2d")!, box = $(".canvas", stage);
	const pic = document.createElement("canvas");
	let ready = false;
	const paint = () => {
		if (!ready) return;
		const c = it.crop!, [a, b] = turnedSize(W, H, c), k = Math.min(1, 1400 / Math.max(a, b));
		v.width = Math.round(a * k); v.height = Math.round(b * k);
		stage.style.setProperty("--ratio", String(a / b));
		drawTurned(g, pic, W, H, c, k);
		const x = c.x * v.width, y = c.y * v.height, w = c.w * v.width, h = c.h * v.height, u = Math.max(v.width, v.height) / 400;
		g.fillStyle = "#000a";
		g.beginPath(); g.rect(0, 0, v.width, v.height); g.rect(x, y, w, h); g.fill("evenodd");
		g.strokeStyle = "#fff8"; g.lineWidth = u * 0.6;
		g.beginPath();
		for (const i of [1, 2]) { g.moveTo(x + (w * i) / 3, y); g.lineTo(x + (w * i) / 3, y + h); g.moveTo(x, y + (h * i) / 3); g.lineTo(x + w, y + (h * i) / 3); }
		g.stroke();
		g.strokeStyle = "#ffd84a"; g.lineWidth = u * 1.6; g.strokeRect(x, y, w, h);
		g.fillStyle = "#ffd84a";
		for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { g.beginPath(); g.arc(x + w * i, y + h * j, u * 4.5, 0, 7); g.fill(); }
		$(".size", stage).textContent = "남길 크기 " + Math.round(a * c.w) + "×" + Math.round(b * c.h);
	};
	checkImage(it.file).then(() => createImageBitmap(it.file, { imageOrientation: "from-image" })).then((b) => {
		pic.width = W = b.width; pic.height = H = b.height;
		const q = pic.getContext("2d")!;
		q.drawImage(b, 0, 0); b.close();
		drawLayers(q, it.layers);
		ready = true;
		paint();
	}).catch((e) => { box.innerHTML = "<p class=note>" + esc(plain(e)) + "</p>"; });
	let how = "", from = [0, 0], old = whole();
	const at = (e: PointerEvent) => { const r = v.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
	v.onpointerdown = (e) => {
		if (!ready) return;
		e.preventDefault();
		const c = it.crop!, [x, y] = (from = at(e)), r = v.getBoundingClientRect(), nx = 26 / r.width, ny = 26 / r.height;
		old = { ...c };
		const l = Math.abs(x - c.x) < nx, R = Math.abs(x - c.x - c.w) < nx, t = Math.abs(y - c.y) < ny, b = Math.abs(y - c.y - c.h) < ny;
		const inX = x > c.x - nx && x < c.x + c.w + nx, inY = y > c.y - ny && y < c.y + c.h + ny;
		how = !inX || !inY ? "" : ((l ? "l" : R ? "r" : "") + (t ? "t" : b ? "b" : "")) || "m";
		if (c.ratio && how.length === 1 && how !== "m") how = "m";
		if (how) v.setPointerCapture(e.pointerId);
	};
	v.onpointermove = (e) => {
		if (!how) return;
		const c = it.crop!, [x, y] = at(e), dx = x - from[0], dy = y - from[1], min = 0.04;
		if (how === "m") { c.x = Math.max(0, Math.min(1 - old.w, old.x + dx)); c.y = Math.max(0, Math.min(1 - old.h, old.y + dy)); return paint(); }
		let l = old.x, t = old.y, r = old.x + old.w, b = old.y + old.h;
		if (how.includes("l")) l = Math.max(0, Math.min(r - min, l + dx));
		if (how.includes("r")) r = Math.min(1, Math.max(l + min, r + dx));
		if (how.includes("t")) t = Math.max(0, Math.min(b - min, t + dy));
		if (how.includes("b")) b = Math.min(1, Math.max(t + min, b + dy));
		if (c.ratio) {
			const [a, d] = turnedSize(W, H, c), q = (c.ratio * d) / a, left = how.includes("l"), top = how.includes("t");
			let w = r - l;
			w = Math.min(w, (top ? old.y + old.h : 1 - old.y) * q);
			const h = w / q;
			if (left) l = r - w; else r = l + w;
			if (top) t = b - h; else b = t + h;
		}
		Object.assign(c, { x: l, y: t, w: r - l, h: b - t });
		paint();
	};
	v.onpointerup = v.onpointercancel = () => { if (how) changed(); how = ""; };
	return paint;
}

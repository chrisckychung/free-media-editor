import exifr from "exifr";
import { checkImage } from "./validation";
import { drawLayers, outlined, light, wrap } from "./draw";
import { FONT } from "./font";
function canvas(w: number, h: number) {
	w = Math.max(1, Math.round(w));
	h = Math.max(1, Math.round(h));
	if (w * h > 40000000 || Math.max(w, h) > 30000)
		throw Error("결과가 너무 큽니다. 크기를 줄여 주세요.");
	return new OffscreenCanvas(w, h);
}
const ctx = (c: OffscreenCanvas) => {
	const g = c.getContext("2d")! as any;
	g.imageSmoothingQuality = "high";
	return g;
};
/** 많이 줄일 때 반씩 나눠 줄여 글자가 깨지지 않게 한다 */
function shrink(src: OffscreenCanvas, w: number, h: number) {
	let c = src;
	while (c.width > w * 2 && c.height > h * 2) {
		const n = canvas(c.width / 2, c.height / 2);
		ctx(n).drawImage(c, 0, 0, n.width, n.height);
		c = n;
	}
	return c;
}
function place(g: any, src: OffscreenCanvas, x: number, y: number, w: number, h: number, cover: boolean, enlarge = true) {
	let r = (cover ? Math.max : Math.min)(w / src.width, h / src.height);
	if (!enlarge && !cover) r = Math.min(1, r);
	const s = shrink(src, src.width * r, src.height * r);
	g.save();
	g.beginPath();
	g.rect(x, y, w, h);
	g.clip();
	g.drawImage(s, x + (w - src.width * r) / 2, y + (h - src.height * r) / 2, src.width * r, src.height * r);
	g.restore();
}
function resized(src: OffscreenCanvas, w: number, h: number) {
	const c = canvas(w, h);
	ctx(c).drawImage(shrink(src, w, h), 0, 0, c.width, c.height);
	return c;
}
async function load(it: any) {
	await checkImage(it.file);
	const tags = await exifr.parse(it.file, { gps: true, tiff: true, exif: true } as any).catch(() => null);
	const im = await createImageBitmap(it.file, { imageOrientation: "from-image" });
	const c = canvas(im.width, im.height);
	const g = ctx(c);
	g.drawImage(im, 0, 0);
	im.close();
	drawLayers(g, it.layers);
	const found: string[] = [];
	if (tags) {
		if ("latitude" in tags || Object.keys(tags).some((k) => /^GPS/i.test(k))) found.push("촬영 위치");
		if (tags.Make || tags.Model) found.push("기기 이름");
		if (Object.keys(tags).some((k) => /^(DateTimeOriginal|CreateDate|ModifyDate)$/i.test(k))) found.push("촬영 시각");
	}
	return { c, found };
}
function framed(c: OffscreenCanvas, o: any) {
	if (!o.frame || o.frame === "없음") return c;
	const line = Math.max(2, Math.round(Math.max(c.width, c.height) / 500));
	if (o.frame === "얇은 선") {
		const g = ctx(c);
		g.strokeStyle = "#9aa0a6";
		g.lineWidth = line * 2;
		g.strokeRect(0, 0, c.width, c.height);
		return c;
	}
	const p = Math.round(Math.min(c.width, c.height) * 0.06), out = canvas(c.width + p * 2, c.height + p * 2), g = ctx(out);
	g.fillStyle = o.bg;
	g.fillRect(0, 0, out.width, out.height);
	g.save();
	g.shadowColor = "#0005";
	g.shadowBlur = p * 0.6;
	g.shadowOffsetY = p * 0.15;
	g.beginPath();
	g.roundRect(p, p, c.width, c.height, p * 0.3);
	g.fillStyle = "#fff";
	g.fill();
	g.restore();
	g.beginPath();
	g.roundRect(p, p, c.width, c.height, p * 0.3);
	g.clip();
	g.drawImage(c, p, p);
	return out;
}
function label(g: any, text: string, x: number, y: number, size: number) {
	if (!text) return;
	g.font = "bold " + size + "px " + FONT;
	g.textBaseline = "middle";
	const w = g.measureText(text).width + size * 1.1, h = size * 1.7;
	g.fillStyle = "#17191ce6";
	g.beginPath();
	g.roundRect(x, y, w, h, size * 0.25);
	g.fill();
	g.fillStyle = "#fff";
	g.fillText(text, x + size * 0.55, y + h / 2 + size * 0.05);
}
async function encode(c: OffscreenCanvas, o: any) {
	const type = "image/" + o.format;
	if (o.format === "jpeg") {
		const n = canvas(c.width, c.height), g = ctx(n);
		g.fillStyle = o.bg;
		g.fillRect(0, 0, n.width, n.height);
		g.drawImage(c, 0, 0);
		c = n;
	}
	let q = o.quality, b = await c.convertToBlob({ type, quality: q });
	if (b.type !== type) throw Error("이 브라우저는 " + o.format.toUpperCase() + " 저장을 지원하지 않습니다. JPG를 골라 주세요.");
	while (o.target > 0 && o.format !== "png" && b.size > o.target * 1024 && q > 0.12) {
		q -= 0.08;
		b = await c.convertToBlob({ type, quality: q });
	}
	return { b, w: c.width, h: c.height, over: o.target > 0 && b.size > o.target * 1024 };
}
self.onmessage = async ({ data: { id, items, mode, o, logo } }) => {
	try {
		const out: any[] = [], found: string[] = [];
		const src: OffscreenCanvas[] = [];
		for (const it of items) {
			const a = await load(it);
			src.push(a.c);
			found.push(...a.found);
		}
		let c = src[0];
		if (mode === "size") {
			const { w, h, fit } = o;
			if (fit === "width") {
				const r = o.up ? w / c.width : Math.min(1, w / c.width);
				c = resized(c, c.width * r, c.height * r);
			} else {
				const n = canvas(w, h), g = ctx(n);
				if (fit === "pad" && !o.clear) {
					g.fillStyle = o.bg;
					g.fillRect(0, 0, w, h);
				}
				place(g, c, 0, 0, w, h, fit === "cut", o.up);
				c = n;
			}
		} else if (mode === "deco") c = framed(c, o);
		else if (mode === "compare") {
			if (src.length < 2) throw Error("사진이 두 장 필요합니다.");
			const [a, b] = src, side = o.dir === "좌우", gap = o.gap, W = o.width;
			let boxes: number[][], H: number;
			if (side) {
				const ra = a.width / a.height, rb = b.width / b.height, h = (W - gap) / (ra + rb);
				boxes = [[0, 0, h * ra, h], [h * ra + gap, 0, h * rb, h]];
				H = h;
			} else {
				const ha = (W * a.height) / a.width, hb = (W * b.height) / b.width;
				boxes = [[0, 0, W, ha], [0, ha + gap, W, hb]];
				H = ha + gap + hb;
			}
			c = canvas(W, H);
			const g = ctx(c);
			g.fillStyle = o.bg;
			g.fillRect(0, 0, c.width, c.height);
			boxes.forEach(([x, y, w, h], i) => {
				g.drawImage(shrink(src[i], w, h), x, y, w, h);
				const s = Math.max(16, W * 0.026);
				label(g, i ? o.right : o.left, x + s * 0.7, y + s * 0.7, s);
			});
		} else if (mode === "collage") {
			if (src.length < 2) throw Error("사진이 두 장 이상 필요합니다.");
			const gap = o.gap, W = o.width, n = src.length,
				cols = Math.min(n, o.cols || Math.ceil(Math.sqrt(n))), rows = Math.ceil(n / cols),
				cell = (W - gap * (cols + 1)) / cols, ch = cell / o.ratio;
			c = canvas(W, rows * (ch + gap) + gap);
			const g = ctx(c);
			g.fillStyle = o.bg;
			g.fillRect(0, 0, c.width, c.height);
			src.forEach((s, i) => {
				const row = Math.floor(i / cols), k = row === rows - 1 ? n - row * cols : cols,
					w = (W - gap * (k + 1)) / k;
				place(g, s, gap + (i % cols) * (w + gap), gap + row * (ch + gap), w, ch, true);
			});
		} else if (mode === "thumb") {
			const { w, h } = o, n = canvas(w, h), g = ctx(n);
			place(g, c, 0, 0, w, h, true);
			const text = o.title.trim();
			if (text) {
				const s = (Math.min(w, h) * o.scale) / 100, pad = Math.min(w, h) * 0.07;
				g.font = "bold " + s + "px " + FONT;
				g.textBaseline = "middle";
				const lines = wrap(g, text, w - pad * 2), lh = s * 1.32, th = lines.length * lh;
				const top = o.pos === "위" ? pad : o.pos === "가운데" ? (h - th) / 2 : h - pad - th;
				if (o.back === "어둡게") {
					g.fillStyle = "#0008";
					g.fillRect(0, 0, w, h);
				}
				if (o.back === "띠") {
					g.fillStyle = light(o.color) ? "#17191cdd" : "#ffffffe6";
					g.fillRect(0, top - pad * 0.55, w, th + pad * 1.1);
				}
				lines.forEach((l, i) => {
					const y = top + lh * (i + 0.5);
					if (o.back === "없음") outlined(g, l, pad, y, s, o.color);
					else {
						g.fillStyle = o.color;
						g.fillText(l, pad, y);
					}
				});
			}
			c = n;
		} else if (mode === "mark") {
			const g = ctx(c), base = Math.min(c.width, c.height), pad = base * 0.03;
			let w: number, h: number, im: ImageBitmap | null = null;
			g.globalAlpha = o.opacity / 100;
			if (o.kind === "로고") {
				if (!logo) throw Error("로고 그림을 골라 주세요.");
				await checkImage(logo);
				im = await createImageBitmap(logo);
				w = (c.width * o.scale * 3) / 100;
				h = (im.height * w) / im.width;
			} else {
				if (!o.text.trim()) throw Error("넣을 이름을 적어 주세요.");
				h = (base * o.scale) / 100;
				g.font = "bold " + h + "px " + FONT;
				w = g.measureText(o.text).width;
			}
			const [vy, vx] = o.pos.split(" "),
				x = vx === "왼쪽" ? pad : vx === "가운데" ? (c.width - w) / 2 : c.width - pad - w,
				y = vy === "위" ? pad : vy === "가운데" ? (c.height - h) / 2 : c.height - pad - h;
			if (im) g.drawImage(im, x, y, w, h);
			else {
				g.textBaseline = "top";
				g.shadowColor = "#000a";
				g.shadowBlur = h * 0.18;
				g.fillStyle = o.color;
				g.fillText(o.text, x, y);
			}
		} else if (mode === "split") {
			const n = o.by === "장수" ? o.count : Math.ceil(c.height / o.height), step = o.by === "장수" ? c.height / n : o.height;
			if (n > 100) throw Error("100장까지만 나눌 수 있습니다. 한 장의 높이를 늘려 주세요.");
			for (let i = 0; i < n; i++) {
				const a = Math.round(i * step), b = Math.min(c.height, Math.round((i + 1) * step));
				if (b <= a) continue;
				const part = canvas(c.width, b - a);
				ctx(part).drawImage(c, 0, -a);
				out.push(await encode(part, o));
			}
		}
		if (!out.length) out.push(await encode(c, o));
		for (const r of out) {
			const left = await exifr.parse(r.b, { gps: true } as any).catch(() => null);
			if (left && Object.keys(left).some((k) => /GPS|latitude|longitude|^Make$|^Model$|DateTimeOriginal/i.test(k)))
				throw Error("촬영 정보가 남아 있어 저장을 멈췄습니다.");
		}
		self.postMessage({ id, out, found: [...new Set(found)] });
	} catch (e) {
		self.postMessage({ id, error: String((e as Error).message || e) });
	}
};

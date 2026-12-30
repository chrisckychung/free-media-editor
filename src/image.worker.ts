import exifr from "exifr";
import { checkImage } from "./validation";
import { drawLayers, outlined, light, wrap } from "./draw";
import { FONT } from "./font";
import { drawTurned, turnedSize, whole } from "./turn";
import { reduce } from "./gif";
import { pdf } from "./pdf";
import { GifWriter } from "omggif";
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
/** 밝기, 대비, 선명함, 색온도. 자동은 사진마다 가장 어두운 곳과 밝은 곳을 찾아 펼친다 */
function tone(c: OffscreenCanvas, o: any) {
	const g = ctx(c), im = g.getImageData(0, 0, c.width, c.height), d = im.data as Uint8ClampedArray;
	let lo = 0, hi = 255, gamma = 1;
	if (o.auto) {
		const hist = new Uint32Array(256);
		let n = 0, sum = 0;
		for (let i = 0; i < d.length; i += 16) { const v = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; hist[v]++; n++; }
		for (let a = 0; lo < 90 && (a += hist[lo]) < n * 0.004; lo++);
		for (let a = 0; hi > 165 && (a += hist[hi]) < n * 0.004; hi--);
		for (let v = 0; v < 256; v++) sum += Math.min(1, Math.max(0, (v - lo) / (hi - lo))) * hist[v];
		gamma = Math.min(1.15, Math.max(0.6, Math.log(0.48) / Math.log(Math.min(0.95, Math.max(0.05, sum / n)))));
	}
	const k = 1 + o.contrast / 100, lift = o.bright / 100, table = new Float32Array(256);
	for (let v = 0; v < 256; v++) {
		let x = Math.min(1, Math.max(0, (v - lo) / (hi - lo))) ** gamma;
		x = lift >= 0 ? 1 - (1 - x) ** (1 + lift * 1.6) : x ** (1 - lift * 1.6);
		table[v] = ((x - 0.5) * k + 0.5) * 255;
	}
	const sat = 1 + o.color / 100 + (o.auto ? 0.08 : 0), warm = o.warm * 0.5;
	for (let i = 0; i < d.length; i += 4) {
		const R = table[d[i]] + warm, G = table[d[i + 1]] + warm * 0.15, B = table[d[i + 2]] - warm, y = R * 0.299 + G * 0.587 + B * 0.114;
		d[i] = y + (R - y) * sat;
		d[i + 1] = y + (G - y) * sat;
		d[i + 2] = y + (B - y) * sat;
	}
	g.putImageData(im, 0, 0);
	return c;
}
/** 위 그림의 아래쪽과 아래 그림의 위쪽이 겹치는 높이를 찾는다. 못 찾으면 0 */
function overlap(a: OffscreenCanvas, b: OffscreenCanvas) {
	const w = 48, rows = (c: OffscreenCanvas) => {
		const s = new OffscreenCanvas(w, c.height), g = s.getContext("2d")!;
		g.drawImage(c, 0, 0, w, c.height);
		const d = g.getImageData(0, 0, w, c.height).data, out = new Float32Array(w * c.height);
		for (let i = 0; i < out.length; i++) out[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
		return out;
	};
	const A = rows(a), B = rows(b), max = Math.min(a.height, b.height) - 1;
	let best = 0, low = 3.5;
	for (let k = max; k >= 24; k--) {
		const step = Math.max(1, Math.floor(k / 90));
		let sum = 0, n = 0, vary = 0;
		for (let y = 0; y < k; y += step) {
			const p = (a.height - k + y) * w, q = y * w;
			for (let x = 0; x < w; x += 2) { sum += Math.abs(A[p + x] - B[q + x]); if (x > 1) vary += Math.abs(B[q + x] - B[q + x - 2]); n++; }
			if (sum > low * 90 * 24 * 1.5) break;
		}
		const m = sum / n;
		if (vary / n > 0.4 && m < low - 0.05) { low = m; best = k; }
	}
	return best;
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
self.onmessage = async ({ data: { id, items, mode, o, logo } }: any) => {
	try {
		const out: any[] = [], found: string[] = [];
		const src: OffscreenCanvas[] = [];
		for (const it of items) {
			const a = await load(it);
			src.push(a.c);
			found.push(...a.found);
		}
		let c = src[0], joins: number[] = [];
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
		} else if (mode === "crop") {
			const k = items[0].crop || whole(), [W, H] = turnedSize(c.width, c.height, k), t = canvas(W, H);
			drawTurned(ctx(t), c, c.width, c.height, k);
			const n = canvas(W * k.w, H * k.h);
			ctx(n).drawImage(t, -Math.round(W * k.x), -Math.round(H * k.y));
			c = n;
		} else if (mode === "tone") c = tone(c, o);
		else if (mode === "gif") {
			if (src.length < 2) throw Error("사진이 두 장 이상 필요합니다.");
			const w = o.width, h = Math.round(o.shape ? w / o.shape : (w * c.height) / c.width);
			const shots = src.map((s) => { const n = canvas(w, h), g = ctx(n); g.fillStyle = o.bg; g.fillRect(0, 0, w, h); place(g, s, 0, 0, w, h, o.cover); return n; });
			const mid = o.fade ? 5 : 0, frames = shots.length * (1 + mid);
			if (frames * w * h * 1.6 > 240000000) throw Error("움짤이 너무 큽니다. 가로를 줄이거나 사진 수를 줄여 주세요.");
			const buf = new Uint8Array(frames * (w * h * 1.6 + 2000) + 4000), gif = new GifWriter(buf, w, h, { loop: 0 }), t = canvas(w, h), g = t.getContext("2d", { willReadFrequently: true })!;
			const add = (delay: number) => { const { pixels, palette } = reduce(g.getImageData(0, 0, w, h).data); gif.addFrame(0, 0, w, h, pixels as any, { palette, delay }); };
			shots.forEach((s, i) => {
				g.globalAlpha = 1;
				g.drawImage(s, 0, 0);
				add(Math.round(o.each * 100));
				for (let j = 1; j <= mid; j++) { g.globalAlpha = 1; g.drawImage(s, 0, 0); g.globalAlpha = j / (mid + 1); g.drawImage(shots[(i + 1) % shots.length], 0, 0); add(6); }
			});
			out.push({ b: new Blob([buf.slice(0, gif.end())], { type: "image/gif" }), w, h, over: false });
		} else if (mode === "pdf") {
			const pages: any[] = [];
			for (let s of src) {
				const k = Math.min(1, 2600 / Math.max(s.width, s.height));
				if (k < 1) s = resized(s, s.width * k, s.height * k);
				const { b, w, h } = await encode(s, { ...o, format: "jpeg", target: 0, bg: "#ffffff" }), jpg = new Uint8Array(await b.arrayBuffer());
				if (o.page === "사진 크기") pages.push({ jpg, w, h, W: w * 0.75, H: h * 0.75, x: 0, y: 0, dw: w * 0.75, dh: h * 0.75 });
				else {
					const wide = w > h, W = wide ? 841.89 : 595.28, H = wide ? 595.28 : 841.89, m = o.margin ? 28 : 0, z = Math.min((W - m * 2) / w, (H - m * 2) / h);
					pages.push({ jpg, w, h, W, H, x: (W - w * z) / 2, y: (H - h * z) / 2, dw: w * z, dh: h * z });
				}
			}
			out.push({ b: pdf(pages), w: 0, h: 0, pages: pages.length });
		} else if (mode === "split" && o.job === "붙이기") {
			if (src.length < 2) throw Error("사진이 두 장 이상 필요합니다.");
			const W = Math.max(...src.map((s) => s.width));
			const parts = src.map((s, i) => {
				const z = s.width === W ? s : resized(s, W, (s.height * W) / s.width), a = i ? Math.min(o.top, z.height - 1) : 0, b = i < src.length - 1 ? Math.min(o.bottom, z.height - a - 1) : 0;
				if (!a && !b) return z;
				const n = canvas(W, z.height - a - b);
				ctx(n).drawImage(z, 0, -a);
				return n;
			});
			joins = parts.map((s, i) => (!i ? 0 : Math.min(items[i].over ?? (o.find ? overlap(parts[i - 1], s) : 0), s.height - 1)));
			c = canvas(W, parts.reduce((n, s, i) => n + s.height - joins[i], 0));
			const g = ctx(c);
			let y = 0;
			parts.forEach((s, i) => { const k = joins[i]; g.drawImage(s, 0, k, W, s.height - k, 0, y, W, s.height - k); y += s.height - k; });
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
			if (r.b.type === "application/pdf" || r.b.type === "image/gif") continue;
			const left = await exifr.parse(r.b, { gps: true } as any).catch(() => null);
			if (left && Object.keys(left).some((k) => /GPS|latitude|longitude|^Make$|^Model$|DateTimeOriginal/i.test(k)))
				throw Error("촬영 정보가 남아 있어 저장을 멈췄습니다.");
		}
		self.postMessage({ id, out, found: [...new Set(found)], joins });
	} catch (e) {
		self.postMessage({ id, error: String((e as Error).message || e) });
	}
};

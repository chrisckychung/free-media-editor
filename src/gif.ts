/** 한 장면의 색을 최대 256개로 줄인다 (중앙값 분할) */
export function reduce(data: Uint8ClampedArray, max = 256) {
	const n = data.length / 4, cnt = new Uint32Array(32768), R = new Float64Array(32768), G = new Float64Array(32768), B = new Float64Array(32768);
	const key = new Uint16Array(n);
	for (let i = 0, j = 0; i < n; i++, j += 4) {
		const k = ((data[j] >> 3) << 10) | ((data[j + 1] >> 3) << 5) | (data[j + 2] >> 3);
		key[i] = k;
		cnt[k]++;
		R[k] += data[j]; G[k] += data[j + 1]; B[k] += data[j + 2];
	}
	const bins: number[] = [];
	for (let k = 0; k < 32768; k++) if (cnt[k]) bins.push(k);
	const ch = [(k: number) => k >> 10, (k: number) => (k >> 5) & 31, (k: number) => k & 31];
	type Box = { b: number[]; axis: number; score: number };
	const box = (b: number[]): Box => {
		let axis = 0, span = 0, total = 0;
		for (const k of b) total += cnt[k];
		for (let a = 0; a < 3; a++) {
			let lo = 31, hi = 0;
			for (const k of b) { const v = ch[a](k); if (v < lo) lo = v; if (v > hi) hi = v; }
			if (hi - lo > span) { span = hi - lo; axis = a; }
		}
		return { b, axis, score: b.length > 1 ? span * Math.sqrt(total) : 0 };
	};
	const boxes = [box(bins)];
	while (boxes.length < max) {
		let top = 0;
		for (let i = 1; i < boxes.length; i++) if (boxes[i].score > boxes[top].score) top = i;
		const x = boxes[top];
		if (!x.score) break;
		x.b.sort((p, q) => ch[x.axis](p) - ch[x.axis](q));
		let half = 0, sum = 0, cut = 1;
		for (const k of x.b) half += cnt[k];
		half /= 2;
		for (let i = 0; i < x.b.length - 1; i++) { sum += cnt[x.b[i]]; cut = i + 1; if (sum >= half) break; }
		boxes[top] = box(x.b.slice(0, cut));
		boxes.push(box(x.b.slice(cut)));
	}
	const map = new Uint8Array(32768), palette: number[] = [];
	boxes.forEach((x, i) => {
		let r = 0, g = 0, b = 0, c = 0;
		for (const k of x.b) { map[k] = i; r += R[k]; g += G[k]; b += B[k]; c += cnt[k]; }
		palette.push((Math.round(r / c) << 16) | (Math.round(g / c) << 8) | Math.round(b / c));
	});
	while (palette.length < 2 || palette.length & (palette.length - 1)) palette.push(0);
	const pixels = new Uint8Array(n);
	for (let i = 0; i < n; i++) pixels[i] = map[key[i]];
	return { pixels, palette };
}

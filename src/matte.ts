/** 상자 흐림. 채널 하나짜리 배열을 제자리에서 바꾼다 */
function blur(a: Float32Array, W: number, H: number, r: number) {
	const t = new Float32Array(Math.max(W, H));
	const line = (from: number, step: number, n: number) => {
		let s = 0;
		for (let i = -r; i <= r; i++) s += a[from + Math.min(n - 1, Math.max(0, i)) * step];
		for (let i = 0; i < n; i++) {
			t[i] = s / (2 * r + 1);
			s += a[from + Math.min(n - 1, i + r + 1) * step] - a[from + Math.max(0, i - r) * step];
		}
		for (let i = 0; i < n; i++) a[from + i * step] = t[i];
	};
	for (let y = 0; y < H; y++) line(y * W, 1, W);
	for (let x = 0; x < W; x++) line(x, W, H);
	return a;
}
/** 저해상도에서 온 마스크를 사진의 실제 윤곽에 맞춘다 (guided filter) */
export function soften(im: ImageData, mask: Uint8ClampedArray) {
	const { width: W, height: H, data } = im, n = W * H, r = Math.max(2, Math.round(Math.min(W, H) / 512 * 2));
	const I = new Float32Array(n), P = new Float32Array(n), IP = new Float32Array(n), II = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		I[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 255;
		P[i] = mask[i] / 255;
		IP[i] = I[i] * P[i];
		II[i] = I[i] * I[i];
	}
	const mi = blur(I.slice(), W, H, r), mp = blur(P.slice(), W, H, r);
	blur(IP, W, H, r);
	blur(II, W, H, r);
	for (let i = 0; i < n; i++) {
		const a = (IP[i] - mi[i] * mp[i]) / (II[i] - mi[i] * mi[i] + 0.0008);
		IP[i] = a;
		II[i] = mp[i] - a * mi[i];
	}
	blur(IP, W, H, r);
	blur(II, W, H, r);
	for (let i = 0; i < n; i++) if (mask[i] > 3 && mask[i] < 252) mask[i] = (IP[i] * I[i] + II[i]) * 255;
}
/** 머리카락 사이에 비친 옛 배경색을 걷어낸다 (blur-fusion 전경 추정) */
export function unmix(im: ImageData, mask: Uint8ClampedArray) {
	const { width: W, height: H, data } = im, n = W * H, out = new ImageData(new Uint8ClampedArray(data), W, H);
	const r = Math.max(4, Math.round(Math.min(W, H) / 60)), A = new Float32Array(n);
	for (let i = 0; i < n; i++) A[i] = mask[i] / 255;
	const wa = blur(A.slice(), W, H, r);
	for (let c = 0; c < 3; c++) {
		const f = new Float32Array(n), b = new Float32Array(n);
		for (let i = 0; i < n; i++) {
			f[i] = data[i * 4 + c] * A[i];
			b[i] = data[i * 4 + c] * (1 - A[i]);
		}
		blur(f, W, H, r);
		blur(b, W, H, r);
		for (let i = 0; i < n; i++) {
			const a = A[i];
			if (a <= 0 || a >= 0.995) continue;
			const F = f[i] / (wa[i] + 1e-5), B = b[i] / (1 - wa[i] + 1e-5);
			out.data[i * 4 + c] = F + a * (data[i * 4 + c] - a * F - (1 - a) * B);
		}
	}
	return out;
}
/** 누른 곳과 이어진 비슷한 색을 지우고, 경계는 반투명으로 다듬는다 */
export function flood(src: ImageData, fg: ImageData, mask: Uint8ClampedArray, x: number, y: number, tol: number) {
	const { width: W, height: H, data: d } = src, s = (y * W + x) * 4, B = [d[s], d[s + 1], d[s + 2]];
	const far = (i: number) => Math.hypot(d[i * 4] - B[0], d[i * 4 + 1] - B[1], d[i * 4 + 2] - B[2]);
	const seen = new Uint8Array(W * H), stack = [y * W + x], edge: number[] = [];
	const hit = (i: number) => d[i * 4 + 3] < 8 || far(i) <= tol;
	seen[stack[0]] = 1;
	let count = 0;
	while (stack.length) {
		const i = stack.pop()!, px = i % W;
		mask[i] = 0;
		count++;
		for (const j of [px ? i - 1 : -1, px < W - 1 ? i + 1 : -1, i - W, i + W]) {
			if (j < 0 || j >= W * H || seen[j]) continue;
			if (hit(j)) { seen[j] = 1; stack.push(j); }
			else { seen[j] = 2; edge.push(j); }
		}
	}
	for (const i of edge) {
		const px = i % W, py = (i / W) | 0;
		let D = 0;
		for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
			const u = px + a, v = py + b;
			if (u < 0 || v < 0 || u >= W || v >= H) continue;
			const j = v * W + u;
			if (seen[j] !== 1) D = Math.max(D, far(j));
		}
		const a = Math.min(1, far(i) / (D || 1));
		if (a > 0.92) continue;
		mask[i] = Math.min(mask[i], a * 255);
		for (let c = 0; c < 3; c++) fg.data[i * 4 + c] = (d[i * 4 + c] - (1 - a) * B[c]) / Math.max(a, 0.08);
	}
	return count;
}
/** 네 귀퉁이가 비슷한 색이면 거기서부터 지운다 */
export function corners(src: ImageData, fg: ImageData, mask: Uint8ClampedArray, tol: number) {
	const { width: W, height: H, data: d } = src;
	const pts = [[1, 1], [W - 2, 1], [1, H - 2], [W - 2, H - 2], [W >> 1, 1], [1, H >> 1], [W - 2, H >> 1]].map(([x, y]) => [Math.max(0, Math.min(W - 1, x)), Math.max(0, Math.min(H - 1, y))]);
	const col = (p: number[]) => { const i = (p[1] * W + p[0]) * 4; return [d[i], d[i + 1], d[i + 2]]; };
	const same = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= Math.max(tol, 30);
	const base = pts.map((p) => pts.filter((q) => same(col(p), col(q))).length), top = base.indexOf(Math.max(...base));
	if (base[top] < 3) return 0;
	let n = 0;
	for (const p of pts) if (same(col(p), col(pts[top])) && mask[p[1] * W + p[0]]) n += flood(src, fg, mask, p[0], p[1], tol);
	return n;
}

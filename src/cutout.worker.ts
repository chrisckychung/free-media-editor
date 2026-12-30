import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { soften, unmix } from "./matte";
let session: Promise<ort.InferenceSession> | null = null;
async function fetchAll(url: string, tell: (n: number) => void) {
	const r = await fetch(url);
	if (!r.ok || !r.body) throw Error();
	const total = Number(r.headers.get("content-encoding") ? 0 : r.headers.get("content-length")) || 12984781, parts: Uint8Array[] = [];
	let got = 0;
	for (const rd = r.body.getReader(); ; ) {
		const { done, value } = await rd.read();
		if (done) break;
		parts.push(value);
		got += value.length;
		tell(Math.min(1, got / total));
	}
	const all = new Uint8Array(got);
	let i = 0;
	for (const p of parts) { all.set(p, i); i += p.length; }
	return all;
}
function ready(base: string, tell: (n: number) => void) {
	session ??= (async () => {
		ort.env.wasm.numThreads = 1;
		ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href } as any;
		const model = await fetchAll(base + "models/portrait-v2.onnx", tell);
		return ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
	})().catch((e) => {
		console.warn(e);
		session = null;
		throw Error("인물용 AI를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.");
	});
	return session;
}
self.onmessage = async ({ data: { id, image, base } }: { data: { id: number; image: ImageData; base: string } }) => {
	try {
		const s = await ready(base, (n) => self.postMessage({ id, load: n }));
		self.postMessage({ id, load: 2 });
		const { width: W, height: H } = image, k = 512 / Math.min(W, H), cap = Math.min(1, 1024 / (Math.max(W, H) * k));
		const w = Math.max(32, Math.round((W * k * cap) / 32) * 32), h = Math.max(32, Math.round((H * k * cap) / 32) * 32);
		const a = new OffscreenCanvas(W, H), b = new OffscreenCanvas(w, h), g = b.getContext("2d", { willReadFrequently: true })!;
		a.getContext("2d")!.putImageData(image, 0, 0);
		g.fillStyle = "#fff";
		g.fillRect(0, 0, w, h);
		g.imageSmoothingQuality = "high";
		g.drawImage(a, 0, 0, w, h);
		const px = g.getImageData(0, 0, w, h).data, n = w * h, x = new Float32Array(n * 3);
		for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = px[i * 4 + c] / 127.5 - 1;
		const out = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", x, [1, 3, h, w]) });
		const m = out[s.outputNames[0]].data as Float32Array, small = new ImageData(w, h);
		let sum = 0;
		for (let i = 0; i < n; i++) {
			const v = Math.max(0, Math.min(1, (m[i] - 0.04) / 0.92));
			sum += v;
			small.data[i * 4] = small.data[i * 4 + 1] = small.data[i * 4 + 2] = v * 255;
			small.data[i * 4 + 3] = 255;
		}
		if (sum / n < 0.01) throw Error("사진에서 사람을 찾지 못했습니다. 그림이나 로고라면 ‘단색 배경 그림’을 골라 주세요.");
		g.putImageData(small, 0, 0);
		const big = a.getContext("2d", { willReadFrequently: true })! as OffscreenCanvasRenderingContext2D;
		big.imageSmoothingQuality = "high";
		big.drawImage(b, 0, 0, W, H);
		const up = big.getImageData(0, 0, W, H).data, mask = new Uint8ClampedArray(W * H);
		for (let i = 0; i < mask.length; i++) mask[i] = up[i * 4];
		soften(image, mask);
		const fg = unmix(image, mask);
		self.postMessage({ id, mask, fg }, { transfer: [mask.buffer, fg.data.buffer] });
	} catch (e) {
		self.postMessage({ id, error: String((e as Error).message || e) });
	}
};

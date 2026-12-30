import {
	Input,
	ALL_FORMATS,
	BlobSource,
	CanvasSink,
	Output,
	Mp4OutputFormat,
	WebMOutputFormat,
	BufferTarget,
	CanvasSource,
	canEncodeVideo,
	canEncodeAudio,
	AudioBufferSink,
	AudioBufferSource,
} from "mediabunny";
import { GifWriter } from "omggif";
import { block, wrap, outlined } from "./draw";
import { FONT } from "./font";
export type Mask = { x: number; y: number; w: number; h: number; s: number; e: number };
export type Caption = { text: string; pos: string; scale: number; color: string; s: number; e: number };
const open = (file: Blob) =>
	new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
const audioParams = { sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 };
async function capabilities(
	format: string,
	width: number,
	height: number,
	bitrate: number,
) {
	const video =
		format === "mp4"
			? "avc"
			: (await canEncodeVideo("vp9", { width, height, bitrate }))
				? "vp9"
				: "vp8";
	const audio =
		format === "mp4" && (await canEncodeAudio("aac", audioParams))
			? "aac"
			: (await canEncodeAudio("opus", audioParams))
				? "opus"
				: null;
	return {
		video: (await canEncodeVideo(video, { width, height, bitrate }))
			? video
			: null,
		audio,
	} as const;
}
/** 0이면 끝까지. 프레임 하나만큼 여유를 둬서 경계에서 비치지 않게 한다 */
const within = (a: { s: number; e: number }, t: number, pad = 0) => t >= a.s - pad && (!a.e || t <= a.e + pad);
/** source 좌표의 가림을 화면에 그린다. view = 원본에서 보여 줄 영역 */
export function drawMasks(
	g: CanvasRenderingContext2D, source: CanvasImageSource, masks: Mask[], kind: string, time: number,
	view: { cx: number; cy: number; cw: number; ch: number; w: number; h: number }, tile: HTMLCanvasElement,
) {
	const kx = view.w / view.cw, ky = view.h / view.ch;
	for (const m of masks) {
		if (!within(m, time, 0.05)) continue;
		const x = Math.floor((m.x - view.cx) * kx), y = Math.floor((m.y - view.cy) * ky),
			w = Math.ceil(m.w * kx) + 1, h = Math.ceil(m.h * ky) + 1;
		if (kind === "모자이크") {
			const k = block(m.w, m.h);
			tile.width = Math.max(1, Math.round(m.w / k));
			tile.height = Math.max(1, Math.round(m.h / k));
			tile.getContext("2d")!.drawImage(source, m.x, m.y, m.w, m.h, 0, 0, tile.width, tile.height);
			g.imageSmoothingEnabled = false;
			g.drawImage(tile, x, y, w, h);
			g.imageSmoothingEnabled = true;
		} else {
			g.fillStyle = "#111";
			g.fillRect(x, y, w, h);
		}
	}
}
export function drawCaptions(g: CanvasRenderingContext2D, list: Caption[], time: number, w: number, h: number) {
	for (const c of list) {
		if (!c.text.trim() || !within(c, time)) continue;
		g.save();
		const s = (Math.min(w, h) * c.scale) / 100;
		g.font = "bold " + s + "px " + FONT;
		g.textAlign = "center";
		g.textBaseline = "middle";
		const lines = wrap(g, c.text, w * 0.92), lh = s * 1.3, th = lh * lines.length;
		const top = c.pos === "위" ? h * 0.05 : c.pos === "가운데" ? (h - th) / 2 : h * 0.94 - th;
		lines.forEach((l, i) => {
			outlined(g, l, w / 2, top + lh * (i + 0.5), s, c.color);
		});
		g.restore();
	}
}
async function inspect(input: Input, o) {
	if (
		!["mp4", "webm", "gif", "png"].includes(o.format)
	)
		throw Error("저장 형식을 다시 골라 주세요.");
	if (!globalThis.VideoDecoder)
		throw Error("이 브라우저에서는 영상을 편집할 수 없습니다. 크롬이나 엣지, 사파리 최신 버전에서 열어 주세요.");
	const track = await input.getPrimaryVideoTrack();
	if (!track || !(await track.canDecode()))
		throw Error(
			"이 기기에서 열 수 없는 영상입니다. 코덱: " +
				((await track?.getCodec()) || "알 수 없음"),
		);
	const first = await track.getFirstTimestamp(),
		duration = (await track.computeDuration()) - first;
	const W = await track.getDisplayWidth(),
		H = await track.getDisplayHeight();
	if (
		!Number.isFinite(duration) ||
		duration <= 0 ||
		!W ||
		!H ||
		W * H > 40000000
	)
		throw Error("영상의 크기나 길이를 읽지 못했습니다.");
	const cw = o.cw || W,
		ch = o.ch || H,
		cx = o.cw ? o.cx : 0,
		cy = o.ch ? o.cy : 0;
	if (!!o.cw !== !!o.ch || cx + cw > W || cy + ch > H)
		throw Error("남길 화면 영역을 다시 지정해 주세요.");
	const w = o.w,
		h = o.h || 2 * Math.round((w * ch) / cw / 2),
		png = o.format === "png",
		gif = o.format === "gif",
		movie = !png && !gif;
	if (h < 1 || h > 4096 || (movie && (h % 2 || w % 2)))
		throw Error("영상 크기는 4096px까지 저장할 수 있습니다.");
	const end = o.end || duration,
		seconds = (end - o.start) / o.speed;
	const times: number[] = png
		? o.times.split(",").map((v) => (v.trim() ? Number(v) : NaN))
		: [];
	if (
		png
			? times.length > 100 ||
				times.some((v) => !Number.isFinite(v) || v < 0 || v >= duration)
			: end > duration + 0.001 || !(seconds > 0)
	)
		throw Error("자를 구간을 확인해 주세요. 원본은 " + duration.toFixed(1) + "초입니다.");
	const fps = png
		? 1
		: gif
			? o.fps
			: Math.min(
					60,
					Math.max(
						1,
						(await track.computePacketStats(100)).averagePacketRate || 30,
					),
				);
	const count = png ? times.length : Math.ceil(seconds * fps - 1e-6);
	if (
		!Number.isFinite(count) ||
		count < 1 ||
		count > 300000 ||
		(gif && count * (1024 + 2 * w * h) > 240000000)
	)
		throw Error(gif ? "움짤이 너무 큽니다. 구간을 짧게 하거나 크기를 줄여 주세요." : "영상이 너무 깁니다. 구간을 줄여 주세요.");
	const audioTrack =
		movie && !o.mute ? await input.getPrimaryAudioTrack() : null;
	if (o.targetMB && movie) {
		const room = (o.targetMB * 8388608 * 0.94) / seconds - (audioTrack ? 128000 : 0);
		if (room < 120000) throw Error("이 길이는 " + o.targetMB + "MB까지 줄일 수 없습니다. 구간을 자르거나 목표를 늘려 주세요.");
		o = { ...o, bitrate: Math.min(room * (o.trim || 1), 40000000) };
	}
	const bitrate = Math.round(o.bitrate ||
		Math.min(
			60000000,
			Math.max(150000, w * h * fps * 0.2 * 2 ** ((26 - o.crf) / 8)),
		),
	);
	const codecs = movie ? await capabilities(o.format, w, h, bitrate) : null;
	if (movie && !codecs?.video)
		throw Error(
			"이 기기에서는 이 크기로 저장할 수 없습니다. 크기를 줄이거나 다른 형식을 골라 주세요.",
		);
	if (audioTrack && (!codecs?.audio || !(await audioTrack.canDecode())))
		throw Error(
			"이 영상의 소리는 이 기기에서 처리할 수 없습니다. ‘소리 없애기’를 켜 주세요.",
		);
	const summary =
		o.format === "mp4" && audioTrack && codecs?.audio === "opus"
			? "이 브라우저에서 만든 MP4는 일부 앱에서 소리가 나지 않을 수 있습니다."
			: "";
	return {
		track,
		first,
		cw,
		ch,
		cx,
		cy,
		w,
		h,
		seconds,
		end,
		times,
		count,
		fps,
		bitrate,
		audioTrack,
		codecs,
		summary,
	};
}
function paint(
	g: CanvasRenderingContext2D,
	source: CanvasImageSource,
	p: Awaited<ReturnType<typeof inspect>>,
	o,
	t: number,
	tile: HTMLCanvasElement,
) {
	const { w, h, cx, cy, cw, ch } = p;
	g.fillStyle = "#000";
	g.fillRect(0, 0, w, h);
	g.drawImage(source, cx, cy, cw, ch, 0, 0, w, h);
	drawMasks(g, source, o.masks, o.maskKind, t, p, tile);
	drawCaptions(g, o.captions, t, w, h);
}
function gifFrame(g: CanvasRenderingContext2D) {
	const { width, height } = g.canvas,
		data = g.getImageData(0, 0, width, height).data;
	const pixels = new Uint8Array(width * height),
		palette: number[] = [],
		map = new Map<number, number>();
	for (let i = 0; i < pixels.length; i++) {
		const j = 4 * i,
			r = data[j],
			green = data[j + 1],
			b = data[j + 2];
		const key =
			r + green + b === 0
				? -1
				: 1 +
					Math.floor((r * 6) / 256) * 42 +
					Math.floor((green * 7) / 256) * 6 +
					Math.floor((b * 6) / 256);
		if (!map.has(key)) {
			map.set(key, palette.length);
			palette.push((r << 16) | (green << 8) | b);
		}
		pixels[i] = map.get(key)!;
	}
	while (palette.length < 2 || palette.length & (palette.length - 1))
		palette.push(0);
	return { pixels, palette };
}
export async function convert(
	file: File,
	o,
	signal: AbortSignal,
	progress: (fraction: number) => void,
) {
	const input = open(file),
		files: File[] = [];
	let output: Output | undefined,
		finished = false;
	const abort = () => {
		input.dispose();
		if (output && !finished) void output.cancel().catch(() => {});
	};
	signal.addEventListener("abort", abort, { once: true });
	try {
		signal.throwIfAborted();
		const p = await inspect(input, o);
		signal.throwIfAborted();
		const { w, h, count, fps, first, track, seconds, codecs, audioTrack } = p;
		const canvas = document.createElement("canvas"),
			tile = document.createElement("canvas");
		canvas.width = w;
		canvas.height = h;
		const g = canvas.getContext("2d", {
			willReadFrequently: o.format === "gif",
		})!;
		const sink = new CanvasSink(track, { poolSize: 2 });
		const target = new BufferTarget();
		const bytes =
			o.format === "gif"
				? new Uint8Array(1024 + count * (1024 + 2 * w * h))
				: null;
		const gif = bytes ? new GifWriter(bytes, w, h, { loop: o.loop }) : null;
		let video: CanvasSource | undefined, audio: AudioBufferSource | undefined;
		if (codecs?.video) {
			output = new Output({
				format:
					o.format === "mp4" ? new Mp4OutputFormat() : new WebMOutputFormat(),
				target,
			});
			video = new CanvasSource(canvas, {
				codec: codecs.video,
				bitrate: p.bitrate,
			});
			output.addVideoTrack(video);
			if (audioTrack && codecs.audio) {
				audio = new AudioBufferSource({ codec: codecs.audio, bitrate: 128000 });
				output.addAudioTrack(audio);
			}
			await output.start();
		}
		let i = 0,
			lastYield = performance.now();
		const png = o.format === "png";
		const timestamps = function* () {
			for (let n = 0; n < count; n++)
				yield first + (png ? p.times[n] : o.start + (n / fps) * o.speed);
		};
		for await (let frame of sink.canvasesAtTimestamps(timestamps())) {
			signal.throwIfAborted();
			if (!frame && png && p.times[i] === 0) {
				for await (const initial of new CanvasSink(track).canvases()) {
					frame = initial;
					break;
				}
			}
			if (!frame) throw Error("이 장면을 읽지 못했습니다.");
			const t = png ? 0 : i / fps,
				duration = Math.min(1 / fps, seconds - t);
			paint(g, frame.canvas, p, o, png ? p.times[i] : o.start + t * o.speed, tile);
			if (video) await video.add(t, duration);
			else if (gif) {
				const { pixels, palette } = gifFrame(g);
				gif.addFrame(0, 0, w, h, pixels, {
					palette,
					delay: Math.max(
						1,
						Math.round((t + duration) * 100) - Math.round(t * 100),
					),
				});
			} else {
				const blob = await new Promise<Blob>((resolve, reject) =>
					canvas.toBlob((b) =>
						b ? resolve(b) : reject(Error("PNG 생성 실패")),
					),
				);
				files.push(
					new File([blob], "result" + (i + 1) + ".png", { type: "image/png" }),
				);
			}
			progress((++i / count) * (audio ? 0.75 : 0.98));
			if (performance.now() - lastYield > 40) {
				await new Promise((resolve) => setTimeout(resolve, 0));
				lastYield = performance.now();
			}
		}
		if (i !== count) throw Error("영상 일부를 읽지 못했습니다. 다른 구간으로 해 보세요.");
		video?.close();
		if (audio && audioTrack) {
			const start = first + o.start,
				stop = first + p.end;
			let cursor = 0;
			const push = async (end: number, buffer?: AudioBuffer, timestamp = 0) => {
				while (cursor < end) {
					signal.throwIfAborted();
					const length = Math.min(end - cursor, 48000);
					const chunk = new AudioBuffer({
						numberOfChannels: 2,
						length,
						sampleRate: 48000,
					});
					if (buffer)
						for (let c = 0; c < 2; c++) {
							const a = buffer.getChannelData(
									Math.min(c, buffer.numberOfChannels - 1),
								),
								b = chunk.getChannelData(c);
							for (let j = 0; j < length; j++) {
								const k = Math.max(
										0,
										Math.min(
											a.length - 1,
											(start + ((cursor + j) * o.speed) / 48000 - timestamp) *
												buffer.sampleRate,
										),
									),
									l = Math.floor(k);
								b[j] =
									a[l] + (a[Math.min(l + 1, a.length - 1)] - a[l]) * (k - l);
							}
						}
					await audio!.add(chunk);
					cursor += length;
					progress(0.75 + (0.23 * cursor) / (seconds * 48000));
				}
			};
			for await (const { buffer, timestamp, duration } of new AudioBufferSink(
				audioTrack,
			).buffers(start, stop)) {
				const left = Math.round(((timestamp - start) * 48000) / o.speed),
					right = Math.round(
						((Math.min(stop, timestamp + duration) - start) * 48000) / o.speed,
					);
				if (right <= cursor) continue;
				await push(left);
				await push(right, buffer, timestamp);
			}
			await push(Math.round(seconds * 48000));
			audio.close();
		}
		signal.throwIfAborted();
		if (output) {
			await output.finalize();
			finished = true;
		}
		if (!png) {
			const data = bytes ? bytes.slice(0, gif.end()) : target.buffer;
			if (!data?.byteLength) throw Error("빈 결과");
			const result = new File([data], "result1." + o.format, {
				type: (gif ? "image/" : "video/") + o.format,
			});
			if (!gif) {
				const check = open(result);
				try {
					const stream = await check.getPrimaryVideoTrack();
					if (
						!stream ||
						(await stream.getDisplayWidth()) !== w ||
						(await stream.getDisplayHeight()) !== h ||
						(audio && !(await check.getPrimaryAudioTrack()))
					)
						throw Error("결과 영상을 확인하지 못했습니다. 다시 시도해 주세요.");
				} finally {
					check.dispose();
				}
			}
			files.push(result);
		}
		return { files, summary: p.summary };
	} finally {
		signal.removeEventListener("abort", abort);
		abort();
	}
}

import { AudioBufferSink, type InputAudioTrack } from "mediabunny";
const RATE = 48000;
export type Mix = { start: number; stop: number; speed: number; seconds: number; own: number; music: AudioBuffer | null; musicVolume: number };
/** 음악 파일을 48kHz로 풀어 둔다 */
export async function decodeMusic(f: Blob) {
	try {
		return await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await f.arrayBuffer());
	} catch {
		throw Error("이 음악 파일은 이 기기에서 열 수 없습니다. MP3나 M4A 파일로 해 보세요.");
	}
}
/** 원래 소리와 배경음악을 섞어 1초 단위로 내보낸다 */
export async function mixDown(track: InputAudioTrack | null, m: Mix, emit: (b: AudioBuffer) => Promise<unknown>, signal: AbortSignal, tell: (n: number) => void) {
	const total = Math.round(m.seconds * RATE), fade = Math.min(total / 2, RATE * 1.5);
	const song = m.music ? [m.music.getChannelData(0), m.music.getChannelData(Math.min(1, m.music.numberOfChannels - 1))] : null;
	let cursor = 0, out = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, Math.min(RATE, total)), sampleRate: RATE }), at = 0;
	const flush = async () => {
		if (!at) return;
		const base = cursor - at;
		let b = out;
		if (at < out.length) { b = new AudioBuffer({ numberOfChannels: 2, length: at, sampleRate: RATE }); for (const c of [0, 1]) b.copyToChannel(out.getChannelData(c).subarray(0, at), c); }
		if (song) for (const c of [0, 1]) {
			const d = b.getChannelData(c), s = song[c];
			for (let j = 0; j < d.length; j++) { const n = base + j; d[j] = Math.max(-1, Math.min(1, d[j] + s[n % s.length] * m.musicVolume * Math.min(1, (total - n) / fade))); }
		}
		await emit(b);
		signal.throwIfAborted();
		tell(cursor / total);
		out = new AudioBuffer({ numberOfChannels: 2, length: RATE, sampleRate: RATE });
		at = 0;
	};
	const push = async (end: number, buf?: AudioBuffer, stamp = 0) => {
		end = Math.min(end, total);
		while (cursor < end) {
			const n = Math.min(end - cursor, out.length - at);
			if (buf) for (const c of [0, 1]) {
				const a = buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)), d = out.getChannelData(c);
				for (let j = 0; j < n; j++) {
					const k = Math.max(0, Math.min(a.length - 1, (m.start + ((cursor + j) * m.speed) / RATE - stamp) * buf.sampleRate)), l = Math.floor(k);
					d[at + j] = (a[l] + (a[Math.min(l + 1, a.length - 1)] - a[l]) * (k - l)) * m.own;
				}
			}
			cursor += n;
			at += n;
			if (at === out.length) await flush();
		}
	};
	if (track) for await (const { buffer, timestamp, duration } of new AudioBufferSink(track).buffers(m.start, m.stop)) {
		const left = Math.round(((timestamp - m.start) * RATE) / m.speed), right = Math.round(((Math.min(m.stop, timestamp + duration) - m.start) * RATE) / m.speed);
		if (right <= cursor) continue;
		await push(left);
		await push(right, buffer, timestamp);
	}
	await push(total);
	await flush();
}

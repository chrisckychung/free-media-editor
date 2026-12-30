import { $, esc, msg, size, clock, button, choose, input, pickFiles, handoff, download, share, canShare, zip, stem, plain } from "./kit";
import { convert, drawMasks, drawCaptions, type Mask, type Caption } from "./native";
export const tasks: Record<string, [string, string]> = {
	cut: ["자르기", "아래 막대의 양 끝을 끌어 남길 부분을 정합니다."],
	gif: ["움짤 만들기", "짧은 구간을 GIF로 만듭니다. 3~6초가 적당합니다."],
	snap: ["장면을 사진으로", "원하는 장면에서 멈추고 ‘이 장면 사진으로’를 누르세요. 찍은 사진은 바로 화살표나 가리기로 이어집니다."],
	small: ["용량 줄이기", "올릴 곳의 제한에 맞춰 파일 크기를 정합니다."],
	speed: ["속도·소리", "빠르게 돌리거나 소리를 없앱니다."],
	crop: ["화면 자르기", "영상 위를 끌어서 남길 부분을 정합니다."],
	mask: ["가리기", "영상 위를 끌어서 덮습니다. 움직이는 얼굴이나 글자를 따라가지는 못하니, 움직이면 시간을 나눠 여러 번 덮어 주세요."],
	text: ["글자 넣기", "설명이나 자막을 넣고 나올 시간을 정합니다."],
};
const fresh = () => ({ format: "mp4", start: 0, end: 0, short: 0, gifw: 480, fps: 10, crf: 24, targetMB: 0, speed: 1, mute: false, cx: 0, cy: 0, cw: 0, ch: 0, maskKind: "검게", masks: [] as Mask[], captions: [] as Caption[] });
type Shot = { file: File; url: string; time: number };
let file: File | null = null, o = fresh(), task = "cut", shots: Shot[] = [], src = "";
export default function video(p: HTMLElement, sub: string) {
	const tile = document.createElement("canvas");
	let drag: Mask | null = null;
	if (Object.hasOwn(tasks, sub)) task = sub;
	if (task === "gif") o.format = "gif";
	else if (sub && o.format === "gif") o.format = "mp4";
	if (handoff.video) {
		const f = handoff.video;
		handoff.video = null;
		return open(f);
	}
	if (!p.querySelector(".player") || !file) build();
	else { tabs(); panel(); output(); draw(); }
	function open(f: File) {
		if (o.masks.length || o.captions.length || file) {
			const keep = { format: o.format, short: o.short, gifw: o.gifw, fps: o.fps, crf: o.crf, targetMB: o.targetMB, speed: o.speed, mute: o.mute };
			o = { ...fresh(), ...keep };
		}
		engine?.abort();
		file = f;
		URL.revokeObjectURL(src);
		src = URL.createObjectURL(f);
		shots.forEach((s) => URL.revokeObjectURL(s.url));
		shots = [];
		build();
	}
	function build() {
		p.innerHTML = "<nav class=tabs aria-label='영상 도구'></nav><p class='note about'></p>" +
			(file ? "<div class=work><div class=panel></div><div class=player><div class=screen><video playsinline preload=auto></video><canvas></canvas></div><div class=bar><div class=range></div><button type=button class='grip a' aria-label='시작 지점'></button><button type=button class='grip b' aria-label='끝 지점'></button><i class=head></i></div><div class='line times'></div><div class='line keys'></div></div></div><div class=shots></div><div class=save></div><div class=out aria-live=polite></div>" : "<div class=strip></div>");
		tabs();
		if (!file) {
			$(".strip", p).append(button("영상 고르기", () => pickFiles("video/*", false, ([f]) => open(f)), "main big"));
			$(".strip", p).insertAdjacentHTML("beforeend", "<span class=note>영상은 인터넷으로 보내지 않고 이 기기 안에서 바꿉니다. 처음에는 짧은 영상으로 해 보세요.</span>");
			p.ondragover = (e) => e.preventDefault();
			p.ondrop = (e) => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) open(f); };
			return;
		}
		player();
		panel();
		output();
	}
	function tabs() {
		const t = $(".tabs", p);
		t.replaceChildren();
		const on: Record<string, boolean> = { cut: o.start > 0 || o.end > 0, small: o.targetMB > 0 || o.short > 0, speed: o.speed !== 1 || o.mute, crop: o.cw > 0, mask: o.masks.length > 0, text: o.captions.some((c) => !!c.text.trim()) };
		for (const [k, [name]] of Object.entries(tasks)) {
			const a = document.createElement("a");
			a.href = "#video/" + k;
			a.innerHTML = name + (on[k] ? "<b aria-label='적용됨'></b>" : "");
			if (k === task) a.setAttribute("aria-current", "page");
			t.append(a);
		}
		const c = $("[aria-current]", t) as HTMLElement;
		requestAnimationFrame(() => { if (c) t.scrollLeft = c.offsetLeft - t.clientWidth / 2 + c.clientWidth / 2; });
		$(".about", p).textContent = tasks[task][1];
	}
	function el() { return $("video", p) as HTMLVideoElement; }
	function len() { const d = el()?.duration; return Number.isFinite(d) ? d : 0; }
	function end() { return o.end || len(); }
	function dirty() { const out = $(".out", p); if (out && !engine) { links.forEach((u) => URL.revokeObjectURL(u)); links = []; out.replaceChildren(); } tabs(); guess(); draw(); }
	function player() {
		const v = el(), bar = $(".bar", p), cv = $(".screen canvas", p) as HTMLCanvasElement;
		v.src = src;
		v.onloadedmetadata = () => {
			if (!v.videoWidth) return dead();
			// 길이가 적히지 않은 영상(브라우저 녹화 등)은 끝까지 찾아가 길이를 알아낸다
			if (!Number.isFinite(v.duration)) {
				v.ondurationchange = () => { if (Number.isFinite(v.duration)) { v.ondurationchange = null; v.currentTime = 0; lay(); } };
				v.currentTime = 1e7;
			}
			cv.width = v.videoWidth;
			cv.height = v.videoHeight;
			$(".screen", p).style.setProperty("--ratio", String(v.videoWidth / v.videoHeight));
			if (v.currentTime === 0) v.currentTime = Math.min(0.001, v.duration || 0.001);
			lay();
			panel();
			guess();
		};
		const dead = () => { $(".screen", p).innerHTML = "<p class=note>이 기기에서 열 수 없는 영상입니다. 휴대폰 기본 카메라로 찍은 영상이나 MP4 파일로 해 보세요.</p>"; };
		v.onerror = () => { if (v.getAttribute("src")) dead(); };
		v.ontimeupdate = v.onseeked = () => { lay(); draw(); };
		v.onplay = () => { const tick = () => { if (v.paused || !v.isConnected) return; if (v.currentTime >= end() - 0.02) { v.pause(); v.currentTime = o.start; return; } lay(); draw(); requestAnimationFrame(tick); }; tick(); keys(); };
		v.onpause = () => keys();
		let grab = "";
		bar.onpointerdown = (e: PointerEvent) => {
			if (!len()) return;
			e.preventDefault();
			const t = e.target as HTMLElement;
			grab = t.classList.contains("a") ? "a" : t.classList.contains("b") ? "b" : "h";
			v.pause();
			bar.setPointerCapture(e.pointerId);
			move(e);
		};
		const move = (e: PointerEvent) => {
			if (!grab) return;
			const r = bar.getBoundingClientRect(), t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * len();
			set(grab, t);
		};
		bar.onpointermove = move;
		bar.onpointerup = bar.onpointercancel = () => { if (grab && grab !== "h") dirty(); grab = ""; };
		p.querySelectorAll<HTMLElement>(".grip").forEach((g) => {
			g.onkeydown = (e) => {
				const d = e.key === "ArrowLeft" ? -0.1 : e.key === "ArrowRight" ? 0.1 : 0;
				if (!d) return;
				e.preventDefault();
				const a = g.classList.contains("a");
				set(a ? "a" : "b", (a ? o.start : end()) + d);
				dirty();
			};
		});
		overlay(cv);
		keys();
		film();
	}
	function set(which: string, t: number) {
		const v = el(), r = (x: number) => Math.round(x * 100) / 100;
		if (which === "a") o.start = r(Math.max(0, Math.min(t, end() - 0.1)));
		if (which === "b") { const e = r(Math.max(o.start + 0.1, t)); o.end = e >= len() - 0.02 ? 0 : e; }
		v.currentTime = which === "a" ? o.start : which === "b" ? Math.max(0, end() - 0.03) : Math.min(t, len() - 0.01);
		lay();
	}
	function lay() {
		const d = len(), bar = $(".bar", p);
		if (!d || !bar) return;
		const pc = (t: number) => (t / d) * 100 + "%";
		$(".a", bar).style.left = $(".range", bar).style.left = pc(o.start);
		$(".b", bar).style.left = pc(end());
		$(".range", bar).style.width = pc(end() - o.start);
		$(".head", bar).style.left = pc(el().currentTime);
		$(".times", p).innerHTML = "<strong>" + clock(el().currentTime) + "</strong><span>남길 구간 " + clock(o.start) + " ~ " + clock(end()) + " (" + (end() - o.start).toFixed(1) + "초)</span>";
	}
	/** 막대 뒤에 장면을 깔아 어디를 자르는지 보이게 한다 */
	async function film() {
		const mine = file, v = document.createElement("video"), c = document.createElement("canvas"), n = 10;
		v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = src;
		try {
			await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; setTimeout(no, 8000); });
			if (!Number.isFinite(v.duration)) return;
			c.height = 56; c.width = 56 * n;
			const g = c.getContext("2d")!;
			for (let i = 0; i < n; i++) {
				v.currentTime = (v.duration * (i + 0.5)) / n;
				await new Promise((ok, no) => { v.onseeked = ok; setTimeout(no, 4000); });
				const r = Math.max(56 / v.videoWidth, 56 / v.videoHeight), w = v.videoWidth * r, h = v.videoHeight * r;
				g.save(); g.beginPath(); g.rect(i * 56, 0, 56, 56); g.clip();
				g.drawImage(v, i * 56 + (56 - w) / 2, (56 - h) / 2, w, h);
				g.restore();
				if (mine !== file) return;
			}
			const bar = $(".bar", p);
			if (bar) bar.style.backgroundImage = "url(" + c.toDataURL("image/jpeg", 0.7) + ")";
		} catch {} finally { v.removeAttribute("src"); v.load(); }
	}
	function keys() {
		const v = el(), k = $(".keys", p);
		if (!k) return;
		const step = (d: number) => () => { v.pause(); v.currentTime = Math.min(len() - 0.01, Math.max(0, v.currentTime + d)); };
		k.replaceChildren(
			button(v.paused ? "재생" : "멈춤", () => {
				if (!v.paused) return v.pause();
				if (v.currentTime < o.start || v.currentTime >= end() - 0.05) v.currentTime = o.start;
				v.playbackRate = o.speed; v.muted = o.mute;
				return v.play();
			}),
			button("−1초", step(-1)), button("−0.1초", step(-0.1)), button("+0.1초", step(0.1)), button("+1초", step(1)),
			button("이 장면 사진으로", snap, "main"),
		);
	}
	async function snap() {
		const v = el();
		if (!v.videoWidth || v.readyState < 2) return msg("영상이 준비된 뒤에 다시 눌러 주세요.");
		const c = document.createElement("canvas"), cw = o.cw || v.videoWidth, ch = o.ch || v.videoHeight;
		c.width = cw; c.height = ch;
		const g = c.getContext("2d")!, t = v.currentTime, view = { cx: o.cw ? o.cx : 0, cy: o.cw ? o.cy : 0, cw, ch, w: cw, h: ch };
		g.drawImage(v, view.cx, view.cy, cw, ch, 0, 0, cw, ch);
		drawMasks(g, v, o.masks, o.maskKind, t, view, document.createElement("canvas"));
		drawCaptions(g, o.captions, t, cw, ch);
		const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
		if (!b) throw Error("이 장면을 사진으로 만들지 못했습니다.");
		const f = new File([b], stem(file!.name) + "_" + clock(t).replace(":", "분").replace(".", "초") + ".png", { type: "image/png" });
		shots.push({ file: f, url: URL.createObjectURL(f), time: t });
		roll();
	}
	function roll() {
		const s = $(".shots", p);
		s.replaceChildren();
		if (!shots.length) return;
		s.innerHTML = "<h3>찍은 장면 " + shots.length + "장</h3><div class=strip></div><div class=line></div>";
		shots.forEach((x, i) => {
			const f = document.createElement("figure");
			f.innerHTML = "<img src='" + x.url + "' alt='" + clock(x.time) + " 장면'><figcaption>" + clock(x.time) + "</figcaption>";
			$("figcaption", f).append(button("빼기", () => { URL.revokeObjectURL(x.url); shots.splice(i, 1); roll(); }));
			$(".strip", s).append(f);
		});
		const all = () => shots.map((x) => x.file), go = (to: string) => () => { handoff.images = all(); location.hash = "image/" + to; };
		$(".line", s).append(
			button("화살표·번호 넣기", go("deco"), "main"), button("가리기", go("mask")), button("크기 맞추기", go("size")),
			button(shots.length > 1 ? "ZIP으로 저장" : "사진 저장", () => (shots.length > 1 ? zip(all(), "영상_장면.zip") : download(shots[0].file.name, shots[0].file))),
		);
		if (canShare(all())) $(".line", s).append(button("사진 앱으로 보내기·공유", () => share(all())));
	}
	function draw() {
		const v = el(), c = $(".screen canvas", p) as HTMLCanvasElement;
		if (!v || !c || !c.width) return;
		const g = c.getContext("2d")!, W = c.width, H = c.height, u = Math.max(W, H) / 400;
		g.clearRect(0, 0, W, H);
		const full = { cx: 0, cy: 0, cw: W, ch: H, w: W, h: H };
		if (v.readyState >= 2) drawMasks(g, v, o.masks, o.maskKind, v.currentTime, full, tile);
		const k = o.cw ? { x: o.cx, y: o.cy, w: o.cw, h: o.ch } : { x: 0, y: 0, w: W, h: H };
		g.save();
		g.translate(k.x, k.y);
		drawCaptions(g, o.captions, v.currentTime, k.w, k.h);
		g.restore();
		if (o.cw) {
			g.fillStyle = "#000a";
			g.beginPath(); g.rect(0, 0, W, H); g.rect(k.x, k.y, k.w, k.h); g.fill("evenodd");
			g.lineWidth = u; g.strokeStyle = "#ffd84a"; g.strokeRect(k.x, k.y, k.w, k.h);
		}
		if (drag) { g.lineWidth = u; g.strokeStyle = "#ffd84a"; g.setLineDash([u * 3, u * 2]); g.strokeRect(drag.x, drag.y, drag.w, drag.h); g.setLineDash([]); }
	}
	function overlay(c: HTMLCanvasElement) {
		let from: number[] | null = null;
		const at = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return [Math.round(Math.min(c.width, Math.max(0, ((e.clientX - r.left) * c.width) / r.width))), Math.round(Math.min(c.height, Math.max(0, ((e.clientY - r.top) * c.height) / r.height)))]; };
		const on = () => task === "crop" || task === "mask";
		c.onpointerdown = (e) => {
			if (!on()) return;
			e.preventDefault();
			el().pause();
			from = at(e);
			c.setPointerCapture(e.pointerId);
		};
		c.onpointermove = (e) => {
			if (!from) return;
			const [x, y] = at(e);
			drag = { x: Math.min(x, from[0]), y: Math.min(y, from[1]), w: Math.abs(x - from[0]), h: Math.abs(y - from[1]), s: 0, e: 0 };
			draw();
		};
		c.onpointerup = () => {
			const d = drag;
			from = drag = null;
			if (d && d.w > 8 && d.h > 8) {
				if (task === "crop") Object.assign(o, { cx: d.x, cy: d.y, cw: d.w, ch: d.h });
				else o.masks.push(d);
				panel(); output(); dirty();
			} else draw();
		};
		c.onpointercancel = () => { from = drag = null; draw(); };
		c.onclick = () => { if (!on()) $(".keys button", p)?.click(); };
	}
	function when(a: { s: number; e: number }, again: () => void) {
		const d = document.createElement("div");
		d.className = "line";
		d.innerHTML = "<span class=note>나오는 시간 " + (a.s || a.e ? clock(a.s) + " ~ " + (a.e ? clock(a.e) : "끝") : "처음부터 끝까지") + "</span>";
		d.append(
			button("지금 장면부터", () => { const t = el().currentTime; if (a.e && t >= a.e) return msg("끝나는 시간보다 앞이어야 합니다."); a.s = t; again(); }),
			button("지금 장면까지", () => { const t = el().currentTime; if (t <= a.s) return msg("시작하는 시간보다 뒤여야 합니다."); a.e = t; again(); }),
		);
		return d;
	}
	function panel() {
		const c = $(".panel", p);
		if (!c) return;
		$(".screen", p).classList.toggle("aim", task === "crop" || task === "mask");
		c.replaceChildren();
		const again = () => { panel(); dirty(); lay(); };
		if (task === "cut" || task === "gif") {
			const sec = (l: string, k: "start" | "end") => input(l + " (초)", "number", (k === "start" ? o.start : end()).toFixed(2), (v) => { set(k === "start" ? "a" : "b", v); dirty(); }, { min: 0, max: Math.ceil(len()) || 86400, step: "any", inputmode: "decimal" });
			c.append(button("지금 장면부터", () => { const t = el().currentTime; if (t >= end() - 0.1) return msg("끝 지점보다 앞이어야 합니다."); o.start = t; again(); }), button("지금 장면까지", () => { const t = el().currentTime; if (t <= o.start + 0.1) return msg("시작 지점보다 뒤여야 합니다."); o.end = t; again(); }), sec("시작", "start"), sec("끝", "end"), button("구간 처음으로 되돌리기", () => { o.start = o.end = 0; again(); }));
		}
		if (task === "gif")
			c.append(choose("움짤 가로", [["320", 320], ["480", 480], ["640", 640], ["800", 800]], () => o.gifw, (v) => { o.gifw = v; dirty(); }), choose("움직임", [["가볍게", 7], ["보통", 10], ["부드럽게", 15]], () => o.fps, (v) => { o.fps = v; dirty(); }));
		if (task === "small")
			c.append(choose("목표 용량", [["정하지 않음", 0], ["10MB", 10], ["25MB", 25], ["50MB", 50], ["100MB", 100]], () => o.targetMB, (v) => { o.targetMB = v; again(); }),
				input("직접 입력 (MB)", "number", o.targetMB || "", (v) => { o.targetMB = v; dirty(); }, { min: 0.5, max: 4000, step: "any", inputmode: "decimal" }),
				choose("화면 크기", [["원본", 0], ["1080p", 1080], ["720p", 720], ["480p", 480]], () => o.short, (v) => { o.short = v; dirty(); }),
				...(o.targetMB ? [] : [choose("화질", [["높게", 20], ["보통", 24], ["낮게", 31]], () => o.crf, (v) => { o.crf = v; dirty(); })]));
		if (task === "speed")
			c.append(choose("빠르기", [["0.5배", 0.5], ["1배", 1], ["1.25배", 1.25], ["1.5배", 1.5], ["2배", 2], ["4배", 4], ["8배", 8]], () => o.speed, (v) => { o.speed = v; el().playbackRate = v; dirty(); }), input("소리 없애기", "checkbox", o.mute, (v) => { o.mute = v; el().muted = v; dirty(); }));
		if (task === "speed") c.insertAdjacentHTML("beforeend", "<p class=note>빠르게 돌리면 목소리 높낮이도 같이 올라갑니다.</p>");
		if (task === "crop") {
			const v = el(), fit = (r: number) => () => {
				const W = v.videoWidth, H = v.videoHeight, w = Math.min(W, H * r), h = w / r;
				Object.assign(o, { cw: Math.floor(w), ch: Math.floor(h), cx: Math.floor((W - w) / 2), cy: Math.floor((H - h) / 2) });
				again();
			};
			c.append(button("정사각형", fit(1)), button("가로 16:9", fit(16 / 9)), button("세로 9:16", fit(9 / 16)), button("세로 4:5", fit(4 / 5)), button("자르지 않기", () => { o.cw = o.ch = o.cx = o.cy = 0; again(); }));
			c.insertAdjacentHTML("beforeend", "<p class=note>" + (o.cw ? "남길 부분 " + o.cw + "×" + o.ch : "아직 자르지 않았습니다.") + "</p>");
		}
		if (task === "mask") {
			c.append(choose("방식", ["검게", "모자이크"], () => o.maskKind, (v) => { o.maskKind = v; dirty(); }));
			if (!o.masks.length) c.insertAdjacentHTML("beforeend", "<p class=note>아직 가린 곳이 없습니다.</p>");
			o.masks.forEach((m, i) => {
				const d = document.createElement("fieldset");
				d.innerHTML = "<legend>가린 곳 " + (i + 1) + "</legend>";
				d.append(when(m, again), button("지우기", () => { o.masks.splice(i, 1); again(); }));
				c.append(d);
			});
		}
		if (task === "text") {
			o.captions.forEach((x, i) => {
				const d = document.createElement("fieldset");
				d.innerHTML = "<legend>글자 " + (i + 1) + "</legend>";
				d.append(input("문구", "area", x.text, (v) => { x.text = v; dirty(); }, { rows: 2, maxlength: 200 }), choose("자리", ["위", "가운데", "아래"], () => x.pos, (v) => { x.pos = v; dirty(); }), choose("크기", [["작게", 5], ["보통", 7], ["크게", 10]], () => x.scale, (v) => { x.scale = v; dirty(); }), input("색", "color", x.color, (v) => { x.color = v; dirty(); }), when(x, again), button("지우기", () => { o.captions.splice(i, 1); again(); }));
				c.append(d);
			});
			c.append(button(o.captions.length ? "글자 하나 더" : "글자 넣기", () => { o.captions.push({ text: "", pos: "아래", scale: 7, color: "#ffffff", s: 0, e: 0 }); again(); [...c.querySelectorAll("textarea")].at(-1)?.focus(); }, o.captions.length ? "" : "main"));
		}
	}
	function dims() {
		const v = el(), cw = o.cw || v.videoWidth, ch = o.ch || v.videoHeight, even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
		if (o.format === "gif") { const w = Math.min(o.gifw, cw); return { w: even(w), h: even((w * ch) / cw) }; }
		const k = Math.min(1, o.short ? o.short / Math.min(cw, ch) : 1, 4096 / Math.max(cw, ch));
		return { w: even(cw * k), h: even(ch * k) };
	}
	function output() {
		const s = $(".save", p);
		if (!s || engine) return;
		s.replaceChildren(
			choose("저장 형식", [["MP4", "mp4"], ["WebM", "webm"], ["GIF 움짤", "gif"]], () => o.format, (v) => { o.format = v; dirty(); }),
			button("영상 만들기", run, "main"), button("다른 영상 고르기", () => pickFiles("video/*", false, ([f]) => open(f))),
		);
		s.insertAdjacentHTML("beforeend", "<p class='note guess'></p>");
		guess();
	}
	function guess() {
		const e = $(".guess", p), v = el();
		if (!e || !v?.videoWidth) return;
		const { w, h } = dims(), sec = (end() - o.start) / o.speed;
		$(".save .main", p).textContent = o.format === "gif" ? "움짤 만들기" : "영상 만들기";
		e.textContent = "원본 " + size(file!.size) + " · " + v.videoWidth + "×" + v.videoHeight + " → " + sec.toFixed(1) + "초 · " + w + "×" + h + (o.mute && o.format !== "gif" ? " · 소리 없음" : "") + (o.format === "gif" && sec > 10 ? " · 움짤로는 깁니다. 10초 안쪽으로 줄여 보세요." : "");
	}
	async function run() {
		const v = el();
		if (!file || engine) return;
		if (!len()) return msg("영상을 불러온 뒤에 눌러 주세요.");
		if (o.format !== "gif" && o.targetMB && !(o.targetMB >= 0.5)) return msg("목표 용량은 0.5MB부터 정할 수 있습니다.");
		if (file.size > 300 * 1048576 && !confirm("300MB가 넘는 영상입니다. 오래 걸리거나 화면이 꺼질 수 있습니다. 계속할까요?")) return;
		v.pause();
		dirty();
		const me = (engine = new AbortController()), s = $(".save", p), out = $(".out", p), conf = { ...structuredClone(o), ...dims(), loop: 0, trim: 1 };
		s.innerHTML = "<progress max=1 value=0></progress><span class=note>준비하는 중</span>";
		s.append(button("멈추기", () => me.abort()));
		p.classList.add("busy");
		for (const x of p.querySelectorAll<HTMLElement>(".panel,.player")) x.inert = true;
		const tick = (n: number) => { $("progress", s).value = n; $(".note", s).textContent = Math.floor(n * 100) + "% · 끝날 때까지 이 화면을 켜 두세요"; };
		try {
			let r = await convert(file, conf, me.signal, tick);
			const cap = o.targetMB * 1048576;
			if (o.format !== "gif" && cap && r.files[0].size > cap) {
				conf.trim = (cap / r.files[0].size) * 0.93;
				r = await convert(file, conf, me.signal, tick);
			}
			const f = new File([r.files[0]], stem(file.name) + "_편집." + o.format, { type: r.files[0].type }), u = URL.createObjectURL(f), fig = document.createElement("figure");
			links.push(u);
			fig.innerHTML = (o.format === "gif" ? "<img alt='완성한 움짤' src='" + u + "'>" : "<video controls playsinline src='" + u + "'></video>") + "<figcaption><span>" + size(file.size) + " → <strong>" + size(f.size) + "</strong></span></figcaption>";
			const line = document.createElement("div");
			line.className = "line";
			line.append(button(o.format === "gif" ? "움짤 저장" : "영상 저장", () => download(f.name, f), "main"));
			if (canShare([f])) line.append(button("사진 앱으로 보내기·공유", () => share([f])));
			out.append(fig, line);
			const tip = [cap && o.format !== "gif" && f.size > cap ? "목표보다 조금 커졌습니다. 화면 크기를 한 단계 줄여 보세요." : "", r.summary, o.masks.length ? "가린 곳이 빠짐없이 덮였는지 끝까지 재생해 확인한 뒤 올려 주세요." : ""].filter(Boolean).join(" ");
			if (tip) out.insertAdjacentHTML("beforeend", "<p class=note>" + esc(tip) + "</p>");
			out.scrollIntoView({ block: "nearest" });
		} catch (e) {
			out.innerHTML = "<p class=note>" + esc(me.signal.aborted ? "멈췄습니다." : "만들지 못했습니다. " + plain(e)) + "</p>";
		} finally {
			engine = null;
			p.classList.remove("busy");
			for (const x of p.querySelectorAll<HTMLElement>(".panel,.player")) x.inert = false;
			output();
		}
	}
}
let engine: AbortController | null = null, links: string[] = [];

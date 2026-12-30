import { $, esc, msg, size, button, choose, input, pickFiles, handoff, remember, download, share, canShare, zip, stem, plain, unique } from "./kit";
import { drawLayers, COVER, type Layer } from "./draw";
import { checkImage } from "./validation";
import { FONT } from "./font";
import { cropEditor, cropPanel } from "./crop";
import { type Crop } from "./turn";
import { cutEditor, cutPanel, finish, prepare, type Cut } from "./cutout";
export const modes: Record<string, [string, string]> = {
	size: ["크기 맞추기", "여러 장을 한 번에 같은 크기로 맞춥니다."],
	crop: ["자르기·돌리기", "노란 네모의 모서리나 변을 끌어 남길 부분을 정합니다. 네모 안쪽을 끌면 자리가 옮겨집니다."],
	tone: ["밝기·색", "어두운 사진을 밝게 하거나 색을 고칩니다. 고른 사진 모두에 똑같이 적용됩니다."],
	mask: ["가리기", "전화번호나 주문번호 위를 끌어서 덮습니다. 꼭 숨겨야 하는 정보는 ‘검게 가리기’가 안전합니다."],
	bg: ["배경 지우기", "사람이나 그림만 남기고 배경을 투명하게 하거나 한 가지 색으로 바꿉니다. 증명사진 크기로도 자를 수 있습니다."],
	deco: ["화살표·번호", "도구를 고르고 사진 위를 끌거나 누르세요. 번호와 글자는 한 번 누르면 놓입니다."],
	compare: ["전후 비교", "사진 두 장을 나란히 붙입니다. 순서를 바꾸면 자리도 바뀝니다."],
	collage: ["콜라주", "여러 장을 한 장으로 모읍니다."],
	thumb: ["썸네일", "사진 위에 제목을 얹습니다."],
	mark: ["워터마크", "블로그 이름이나 로고를 모든 사진에 한 번에 넣습니다."],
	split: ["나누기·붙이기", "긴 캡처를 여러 장으로 나누거나, 여러 장을 세로로 길게 붙입니다."],
	gif: ["사진 움짤", "사진 여러 장이 차례로 넘어가는 GIF를 만듭니다."],
	pdf: ["PDF로 묶기", "사진 여러 장을 PDF 파일 하나로 묶습니다. 사진 한 장이 한 쪽이 됩니다."],
	exif: ["촬영 정보 지우기", "사진 속에 숨어 있는 촬영 위치, 기기 이름, 촬영 시각을 지웁니다."],
};
type Item = { file: File; url: string; layers: Layer[]; undo: Layer[][]; cut?: Cut; crop?: Crop; over?: number };
let items: Item[] = [], active = 0, mode = "size", logo: File | null = null, results: File[] = [], links: string[] = [];
let worker: Worker | null = null, job = 0, timer: ReturnType<typeof setTimeout>;
const base = {
	common: { format: "auto", quality: 0.88, target: 0, bg: "#ffffff" },
	size: { w: 1200, h: 800, fit: "cut", up: true, clear: false },
	bg: { kind: "사람", bg: "투명", size: "원본", tol: 1, line: "없음", lineColor: "#ffffff", sheet: false },
	tone: { auto: true, bright: 0, contrast: 0, color: 0, warm: 0 },
	gif: { width: 480, each: 1, fade: false, shape: 0, cover: true },
	pdf: { page: "A4", margin: true },
	deco: { frame: "없음" },
	compare: { dir: "좌우", left: "전", right: "후", gap: 12, width: 1200 },
	collage: { cols: 0, ratio: 1, gap: 12, width: 1200 },
	thumb: { w: 1200, h: 800, title: "", pos: "아래", scale: 11, color: "#ffffff", back: "띠" },
	mark: { kind: "글자", text: "", pos: "아래 오른쪽", scale: 5, opacity: 80, color: "#ffffff" },
	split: { job: "나누기", by: "장수", count: 3, height: 1500, find: true, top: 0, bottom: 0 },
};
const saved = remember("image") || {};
const S: any = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }]));
S.thumb.title = "";
const pen = { type: "검게 가리기", deco: "화살표", color: "#e02d1b", thick: 1, text: "", zoom: 1, pan: false };
const editing = () => mode === "mask" || mode === "deco";
const joining = () => mode === "split" && S.split.job === "붙이기";
const group = () => ["compare", "collage", "gif", "pdf"].includes(mode) || joining();
const auto = () => !editing() && mode !== "bg" && mode !== "crop" && items.length <= 6;
export default function images(p: HTMLElement, sub: string) {
	let fresh = false, repaint = () => {}, waiting = false;
	const stamp = stamps, hold = (b: boolean) => { waiting = b; const m = $(".done .main", p); if (m) m.disabled = b; };
	const touched = () => { changed(); repaint(); };
	let chosen = -1, paint = () => {}, bw = 1, bh = 1;
	if (Object.hasOwn(modes, sub)) mode = sub;
	if (handoff.images.length) add(handoff.images.splice(0));
	else render();
	function add(files: File[]) {
		const good = files.filter((f) => f.type.startsWith("image/") || !f.type);
		if (good.length < files.length) msg("사진이 아닌 파일은 뺐습니다.");
		const first = items.length;
		for (const file of good) items.push({ file, url: URL.createObjectURL(file), layers: [], undo: [] });
		if (good.length) active = first;
		render();
	}
	function drop() {
		stop();
		results = [];
		links.forEach((u) => URL.revokeObjectURL(u));
		links = [];
	}
	function stop() {
		clearTimeout(timer);
		job++;
		worker?.terminate();
		worker = null;
	}
	/** 설정이 바뀌면 결과를 비우고, 몇 장 안 되면 바로 다시 만든다 */
	function changed() {
		drop();
		remember("image", S);
		show("");
		if (auto() && ready(false)) timer = setTimeout(() => run(), 350);
	}
	function ready(tell: boolean) {
		const no = !items.length ? "사진을 먼저 골라 주세요."
			: mode === "compare" && items.length !== 2 ? "전후 비교는 사진 두 장으로 만듭니다. 지금 " + items.length + "장입니다."
			: mode === "collage" && items.length < 2 ? "콜라주는 사진이 두 장 이상 필요합니다."
			: (mode === "gif" || joining()) && items.length < 2 ? "사진이 두 장 이상 필요합니다."
			: mode === "mark" && S.mark.kind === "글자" && !S.mark.text.trim() ? "넣을 이름을 적어 주세요."
			: mode === "mark" && S.mark.kind === "로고" && !logo ? "로고 그림을 골라 주세요."
			: mode === "thumb" && !S.thumb.title.trim() ? "제목을 적어 주세요." : "";
		if (tell && no) msg(no);
		else if (no && items.length && $(".out", p)) $(".out", p).innerHTML = "<p class=note>" + esc(no) + "</p>";
		return !no;
	}
	function render() {
		drop();
		active = Math.min(active, Math.max(0, items.length - 1));
		p.innerHTML =
			"<nav class=tabs aria-label='이미지 도구'></nav><p class=note>" + modes[mode][1] + "</p><div class=strip></div><div class=work><div class=panel></div><div class=stage></div></div><div class=done></div><div class=out aria-live=polite></div>";
		const tabs = $(".tabs", p);
		for (const [k, [name]] of Object.entries(modes)) {
			const a = document.createElement("a");
			a.href = "#image/" + k;
			a.textContent = name;
			if (k === mode) a.setAttribute("aria-current", "page");
			tabs.append(a);
		}
		const n = document.createElement("a");
		n.href = "#names";
		n.textContent = "이름 바꾸기";
		tabs.append(n);
		requestAnimationFrame(() => {
			const c = $("[aria-current]", tabs);
			if (c) tabs.scrollLeft = c.offsetLeft - tabs.clientWidth / 2 + c.clientWidth / 2;
		});
		strip();
		panel();
		if (mode === "crop" && items.length) repaint = cropEditor($(".stage", p), items[active], changed);
		else if (mode === "bg" && items.length) {
			// 다른 도구에서 표시를 바꿨으면 처음부터 다시 지운다
			const it = items[active], key = JSON.stringify(it.layers);
			if (stamp.get(it) !== key) it.cut = undefined;
			stamp.set(it, key);
			repaint = cutEditor($(".stage", p), it, S.bg, touched, fresh, hold);
			fresh = false;
		} else if (editing() && items.length) editor();
		else $(".stage", p).remove();
		changed();
	}
	function strip() {
		const s = $(".strip", p);
		items.forEach((it, i) => {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "shot";
			b.setAttribute("aria-label", i + 1 + "번째 사진 " + it.file.name);
			b.setAttribute("aria-pressed", String(i === active));
			b.innerHTML = "<img alt='' src='" + it.url + "'><span>" + (i + 1) + (it.layers.length ? " ·" + it.layers.length : "") + "</span>";
			b.onclick = () => { active = i; render(); };
			s.append(b);
		});
		const choosePic = button(items.length ? "+ 사진" : "사진 고르기", () => pickFiles("image/*", true, add), items.length ? "shot plus" : "main big");
		s.append(choosePic);
		if (!items.length) {
			s.insertAdjacentHTML("beforeend", "<span class=note>PC에서는 사진을 이 화면에 끌어다 놓아도 됩니다.</span>");
			return;
		}
		const tools = document.createElement("div");
		tools.className = "line";
		const move = (d: number) => () => {
			const to = active + d;
			if (!items[to]) return;
			items.splice(to, 0, ...items.splice(active, 1));
			active = to;
			render();
		};
		if (items.length > 1) tools.append(button("← 앞으로", move(-1)), button("뒤로 →", move(1)));
		tools.append(
			button("이 사진 빼기", () => {
				URL.revokeObjectURL(items[active].url);
				items.splice(active, 1);
				render();
			}),
		);
		if (items.length > 1)
			tools.append(
				button("모두 비우기", () => {
					if (!confirm("고른 사진을 모두 비울까요? 원래 파일은 지워지지 않습니다.")) return;
					items.forEach((t) => URL.revokeObjectURL(t.url));
					items = [];
					render();
				}),
			);
		s.after(tools);
	}
	function panel() {
		const c = $(".panel", p), o = S[mode], again = () => { panel(); changed(); };
		c.replaceChildren();
		const pick = (l: string, list: any, k: string, redraw = false) =>
			choose(l, list, () => o[k], (v) => { o[k] = v; redraw ? again() : changed(); });
		const num = (l: string, k: string, min: number, max: number, unit = "") =>
			input(l + (unit ? " (" + unit + ")" : ""), "number", o[k], (v) => { o[k] = v; changed(); }, { min, max, step: 1, inputmode: "numeric" });
		const text = (l: string, k: string, attr = {}, type = "text") => input(l, type, o[k], (v) => { o[k] = v; changed(); }, attr);
		const color = (l: string, k: string, t = o) => input(l, "color", t[k], (v) => { t[k] = v; changed(); });
		const sizes = (list: [string, number, number][]) => {
			const now = list.find(([, w, h]) => w === o.w && h === o.h);
			c.append(choose("크기", [...list.map(([t, w, h]) => [t, w + "x" + h] as const), ["직접 입력", "x"]], () => (now && !o.own ? o.w + "x" + o.h : "x"), (v) => {
				o.own = v === "x";
				if (!o.own) [o.w, o.h] = v.split("x").map(Number);
				again();
			}));
			if (!now || o.own) c.append(num("가로", "w", 16, 8000, "px"), num("세로", "h", 16, 8000, "px"));
		};
		if (mode === "size") {
			c.append(choose("맞추는 방법", [["꽉 채워 자르기", "cut"], ["빈칸 넣기", "pad"], ["가로 폭만", "width"]], () => o.fit, (v) => { o.fit = v; again(); }));
			if (o.fit === "width") c.append(num("가로", "w", 16, 8000, "px"));
			else sizes([["블로그 1200×800", 1200, 800], ["정사각 1080", 1080, 1080], ["세로 1080×1350", 1080, 1350], ["가로 1280×720", 1280, 720]]);
			if (o.fit !== "cut") c.append(input("작은 사진도 키우기", "checkbox", o.up, (v) => { o.up = v; changed(); }));
			if (o.fit === "pad") {
				c.append(choose("빈칸", [["색으로", false], ["투명하게", true]], () => o.clear, (v) => { o.clear = v; again(); }));
				if (!o.clear) c.append(color("빈칸 색", "bg", S.common));
			}
		}
		if (mode === "compare")
			c.append(pick("배치", ["좌우", "위아래"], "dir"), text("첫 사진 이름표", "left", { maxlength: 20, placeholder: "비우면 안 넣음" }), text("둘째 사진 이름표", "right", { maxlength: 20, placeholder: "비우면 안 넣음" }), num("사이 간격", "gap", 0, 200, "px"), num("완성 가로", "width", 200, 6000, "px"));
		if (mode === "collage")
			c.append(pick("한 줄에", [["알아서", 0], ["1장", 1], ["2장", 2], ["3장", 3], ["4장", 4]], "cols"), pick("칸 모양", [["정사각", 1], ["가로 3:2", 1.5], ["세로 3:4", 0.75]], "ratio"), num("간격", "gap", 0, 200, "px"), num("완성 가로", "width", 200, 6000, "px"), color("간격 색", "bg", S.common));
		if (mode === "thumb") {
			c.append(text("제목", "title", { maxlength: 80, rows: 2, placeholder: "줄을 바꾸려면 Enter" }, "area"));
			sizes([["블로그 1200×800", 1200, 800], ["정사각 1080", 1080, 1080], ["유튜브 1280×720", 1280, 720]]);
			c.append(pick("글자 자리", ["위", "가운데", "아래"], "pos"), pick("글자 크기", [["작게", 8], ["보통", 11], ["크게", 14]], "scale"), pick("글자 배경", ["띠", "어둡게", "없음"], "back"), color("글자 색", "color"));
		}
		if (mode === "mark") {
			c.append(pick("넣을 것", ["글자", "로고"], "kind", true));
			if (o.kind === "글자") c.append(text("이름", "text", { maxlength: 60, placeholder: "예: 내 블로그 이름" }), color("글자 색", "color"));
			else {
				const b = button(logo ? "로고 바꾸기 · " + logo.name : "로고 그림 고르기", () => pickFiles("image/*", false, ([f]) => { logo = f; again(); }));
				c.append(b);
			}
			c.append(pick("자리", [["왼쪽 위", "위 왼쪽"], ["오른쪽 위", "위 오른쪽"], ["한가운데", "가운데 가운데"], ["왼쪽 아래", "아래 왼쪽"], ["오른쪽 아래", "아래 오른쪽"]], "pos"), pick("크기", [["작게", 3], ["보통", 5], ["크게", 8]], "scale"), pick("진하기", [["연하게", 40], ["보통", 80], ["진하게", 100]], "opacity"));
		}
		if (mode === "split") {
			c.append(pick("할 일", ["나누기", "붙이기"], "job", true));
			if (o.job === "붙이기") {
				c.append(input("겹친 부분 자동으로 찾기", "checkbox", o.find, (v) => { o.find = v; items.forEach((t) => { t.over = undefined; }); again(); }), num("둘째 장부터 위쪽 잘라내기", "top", 0, 2000, "px"), num("마지막 장 빼고 아래쪽 잘라내기", "bottom", 0, 2000, "px"));
				c.insertAdjacentHTML("beforeend", "<p class=note>휴대폰 캡처는 위쪽 시계 줄이나 아래쪽 메뉴 줄이 끼어들 수 있습니다. 그 높이만큼 잘라내면 겹친 부분도 더 잘 찾습니다. 자동으로 찾은 값이 틀리면 결과 아래에서 직접 고치세요.</p>");
			} else c.append(pick("나누는 기준", ["장수", "높이"], "by", true));
			if (o.job === "나누기") c.append(o.by === "장수" ? num("몇 장으로", "count", 2, 100) : num("한 장 높이", "height", 50, 10000, "px"));
		}
		if (mode === "crop" && items.length) cropPanel(c, items[active], items, () => render(), () => { changed(); repaint(); });
		if (mode === "tone") {
			const slide = (l: string, k: string) => input(l, "range", o[k], (v) => { o[k] = Number(v); changed(); }, { min: -50, max: 50, step: 1 });
			c.append(input("자동으로 맞추기", "checkbox", o.auto, (v) => { o.auto = v; changed(); }), slide("밝기", "bright"), slide("대비", "contrast"), slide("색 진하기", "color"), slide("차갑게 ↔ 따뜻하게", "warm"), button("모두 0으로", () => { Object.assign(o, { auto: false, bright: 0, contrast: 0, color: 0, warm: 0 }); again(); }));
		}
		if (mode === "gif") {
			c.append(pick("한 장이 머무는 시간", [["0.2초", 0.2], ["0.5초", 0.5], ["1초", 1], ["2초", 2]], "each"), pick("넘어가는 모습", [["바로", false], ["서서히", true]], "fade"), pick("가로", [["320", 320], ["480", 480], ["640", 640], ["800", 800]], "width"), pick("모양", [["첫 사진대로", 0], ["정사각", 1], ["가로 3:2", 1.5], ["세로 3:4", 0.75]], "shape"), pick("모양이 다른 사진은", [["꽉 채워 자르기", true], ["빈칸 넣기", false]], "cover"));
			c.insertAdjacentHTML("beforeend", "<p class=note>GIF는 색을 256개까지만 쓸 수 있어 사진은 색이 조금 거칠어집니다. 캐릭터 그림은 거의 티가 나지 않습니다.</p>");
		}
		if (mode === "pdf") {
			c.append(pick("종이", ["A4", "사진 크기"], "page", true));
			if (o.page === "A4") c.append(input("둘레에 여백 두기", "checkbox", o.margin, (v) => { o.margin = v; changed(); }));
		}
		if (mode === "bg") cutPanel(c, items[active], o, touched, () => { fresh = true; render(); }, () => render());
		if (editing() && items.length) toolbox(c);
		const more = document.createElement("details");
		more.innerHTML = "<summary>저장 형식과 용량</summary><div class=panel></div>";
		const q = S.common;
		$(".panel", more).append(
			choose("형식", [["원본대로", "auto"], ["JPG", "jpeg"], ["PNG", "png"], ["WebP", "webp"]], () => q.format, (v) => { q.format = v; changed(); }),
			choose("화질", [["높게", 0.94], ["보통", 0.88], ["낮게", 0.7]], () => q.quality, (v) => { q.quality = v; changed(); }),
			choose("한 장 용량", [["제한 없음", 0], ["1MB 이하", 1024], ["500KB 이하", 500], ["200KB 이하", 200]], () => q.target, (v) => { q.target = v; changed(); }),
		);
		more.insertAdjacentHTML("beforeend", "<p class=note>화질과 용량 제한은 JPG와 WebP에만 적용됩니다.</p>");
		c.append(more);
	}
	function toolbox(c: HTMLElement) {
		const it = items[active];
		const list = mode === "mask" ? [...COVER, "옮기기·지우기"] : ["화살표", "박스", "동그라미", "번호", "글자", "형광펜", "옮기기·지우기"];
		const now = () => (mode === "mask" ? pen.type : pen.deco);
		c.append(choose("도구", list, now, (v) => {
			if (mode === "mask") pen.type = v; else pen.deco = v;
			if (pen.pan) $(".toggle", p)?.click();
			chosen = -1;
			panel();
			paint();
		}));
		if (mode === "deco") {
			if (now() === "글자") c.append(input("넣을 글자", "area", pen.text, (v) => { pen.text = v; }, { rows: 2, maxlength: 200, placeholder: "글자를 적고 사진에서 놓을 곳을 누르세요" }));
			if (!["형광펜", "옮기기·지우기"].includes(now()))
				c.append(input("색", "color", pen.color, (v) => { pen.color = v; }), choose("굵기·크기", [["작게", 0.65], ["보통", 1], ["크게", 1.6]], () => pen.thick, (v) => { pen.thick = v; }));
			c.append(choose("사진 테두리", ["없음", "얇은 선", "여백과 그림자"], () => S.deco.frame, (v) => { S.deco.frame = v; changed(); }));
			if (S.deco.frame !== "없음") c.append(input("여백 색", "color", S.common.bg, (v) => { S.common.bg = v; changed(); }));
		}
		const row = document.createElement("div");
		row.className = "line";
		row.append(
			button("되돌리기", () => { if (it.undo.length) { it.layers = it.undo.pop()!; chosen = -1; render(); } else msg("되돌릴 것이 없습니다."); }),
			button("이 사진 모두 지우기", () => { if (it.layers.length) { it.undo.push(structuredClone(it.layers)); it.layers = []; chosen = -1; render(); } }),
		);
		if (items.length > 1)
			row.append(button("다른 사진에도 똑같이", () => {
				if (!it.layers.length) return msg("먼저 이 사진에 표시해 주세요.");
				if (!confirm("이 사진의 표시를 나머지 사진에도 같은 자리에 넣을까요? 다른 사진에 있던 표시는 바뀝니다.")) return;
				const W = bw, H = bh;
				Promise.all(items.map(async (t) => {
					if (t === it) return;
					const im = await createImageBitmap(t.file), kx = im.width / W, ky = im.height / H, k = Math.min(kx, ky);
					im.close();
					t.undo.push(structuredClone(t.layers));
					t.layers = it.layers.map((a) => ({ ...a, x: Math.round(a.x * kx), y: Math.round(a.y * ky), w: Math.max(1, Math.round(a.w * (a.type === "번호" ? k : kx))), h: Math.max(1, Math.round(a.h * (a.type === "번호" ? k : ky))), t: a.t * k, size: a.size * k }));
				})).then(() => { render(); msg("넣었습니다. 사진마다 자리가 맞는지 확인해 주세요."); });
			}));
		c.append(row);
	}
	function editor() {
		const it = items[active], stage = $(".stage", p);
		stage.innerHTML = "<div class=canvas><canvas aria-label='편집할 사진'></canvas></div><div class=line></div>";
		const c = $("canvas", stage) as HTMLCanvasElement, g = c.getContext("2d")!, box = $(".canvas", stage);
		const zoom = $(".line", stage);
		const del = button("고른 표시 지우기", () => {
			if (chosen < 0) return msg("‘옮기기·지우기’를 고르고 표시를 먼저 눌러 주세요.");
			it.undo.push(structuredClone(it.layers));
			it.layers.splice(chosen, 1);
			chosen = -1;
			render();
		});
		zoom.append(choose("크게 보기", [["화면에 맞춤", 1], ["2배", 2], ["4배", 4]], () => pen.zoom, (v) => { pen.zoom = v; c.style.width = v * 100 + "%"; }));
		zoom.append(del);
		const pan = button("사진 밀어서 옮겨 보기", () => hand(!pen.pan)), hand = (v: boolean) => {
			pen.pan = v;
			pan.setAttribute("aria-pressed", String(v));
			c.style.touchAction = v ? "auto" : "none";
			c.style.cursor = v ? "grab" : "crosshair";
		};
		pan.className = "toggle";
		zoom.append(pan);
		hand(pen.pan);
		c.style.width = pen.zoom * 100 + "%";
		let bmp: ImageBitmap | null = null, from: number[] | null = null, old: Layer | null = null, temp: Layer | null = null;
		checkImage(it.file).then(() => createImageBitmap(it.file, { imageOrientation: "from-image" })).then((b) => {
			if (!c.isConnected) return b.close();
			bmp = b;
			c.width = bw = b.width;
			c.height = bh = b.height;
			box.style.setProperty("--ratio", String(b.width / b.height));
			paint();
		}).catch((e) => { box.innerHTML = "<p class=note>" + esc(plain(e)) + "</p>"; });
		paint = () => {
			if (!bmp) return;
			g.drawImage(bmp, 0, 0);
			drawLayers(g, temp ? [...it.layers, temp] : it.layers);
			const a = it.layers[chosen];
			if (a) {
				const u = Math.max(bw, bh) / 300;
				g.save();
				g.setLineDash([u * 3, u * 2]);
				g.lineWidth = u;
				g.strokeStyle = "#17191c";
				g.strokeRect(a.x - u * 2, a.y - u * 2, a.w + u * 4, a.h + u * 4);
				g.restore();
			}
		};
		const at = (e: PointerEvent) => {
			const r = c.getBoundingClientRect();
			return [Math.round(Math.min(bw, Math.max(0, ((e.clientX - r.left) * bw) / r.width))), Math.round(Math.min(bh, Math.max(0, ((e.clientY - r.top) * bh) / r.height)))];
		};
		const tool = () => (mode === "mask" ? pen.type : pen.deco);
		const unit = () => Math.max(bw, bh) / 1000;
		const make = (x: number, y: number, u: number, v: number): Layer => ({
			type: tool(), color: pen.color, text: pen.text, t: Math.max(1, 7 * unit() * pen.thick), size: 42 * unit() * pen.thick,
			x: Math.min(x, u), y: Math.min(y, v), w: Math.max(1, Math.abs(x - u)), h: Math.max(1, Math.abs(y - v)), rx: u < x, ry: v < y,
		});
		const push = (a: Layer) => {
			it.undo.push(structuredClone(it.layers));
			it.layers.push(a);
			const tag = p.querySelectorAll(".shot span")[active];
			if (tag) tag.textContent = active + 1 + " ·" + it.layers.length;
			changed();
		};
		c.onpointerdown = (e) => {
			if (!bmp) return;
			if (pen.pan) {
				if (e.pointerType !== "mouse") return;
				const [x, y, l, t] = [e.clientX, e.clientY, box.scrollLeft, box.scrollTop];
				c.setPointerCapture(e.pointerId);
				slide = (n) => box.scrollTo(l + x - n.clientX, t + y - n.clientY);
				return;
			}
			e.preventDefault();
			from = at(e);
			const [x, y] = from, t = tool();
			if (t === "옮기기·지우기") {
				const pad = 14 * unit();
				chosen = it.layers.findLastIndex((a) => x >= a.x - pad && x <= a.x + a.w + pad && y >= a.y - pad && y <= a.y + a.h + pad);
				old = chosen >= 0 ? { ...it.layers[chosen] } : null;
				paint();
				if (!old) { from = null; return; }
				it.undo.push(structuredClone(it.layers));
			} else if (t === "번호") {
				const r = Math.max(6, 26 * unit() * pen.thick);
				push({ ...make(x, y, x, y), x: x - r, y: y - r, w: r * 2, h: r * 2 });
				from = null;
				return paint();
			} else if (t === "글자") {
				from = null;
				if (!pen.text.trim()) return msg("위 칸에 글자를 먼저 적어 주세요.");
				const a = make(x, y, x, y);
				g.save();
				g.font = "bold " + a.size + "px " + FONT;
				const lines = pen.text.split("\n");
				a.w = Math.max(...lines.map((l) => g.measureText(l).width));
				g.restore();
				a.h = lines.length * a.size * 1.3;
				push(a);
				return paint();
			}
			c.setPointerCapture(e.pointerId);
		};
		let slide: ((e: PointerEvent) => void) | null = null;
		c.onpointermove = (e) => {
			slide?.(e);
			if (!from) return;
			const [x, y] = at(e);
			if (old) Object.assign(it.layers[chosen], { x: Math.round(Math.max(0, Math.min(bw - old.w, old.x + x - from[0]))), y: Math.round(Math.max(0, Math.min(bh - old.h, old.y + y - from[1]))) });
			else temp = make(from[0], from[1], x, y);
			paint();
		};
		c.onpointerup = () => {
			slide = null;
			if (old) changed();
			else if (temp && Math.max(temp.w, temp.h) > 6 * unit()) push(temp);
			from = old = temp = null;
			paint();
		};
		c.onpointercancel = () => { from = old = temp = null; paint(); };
	}
	function show(state: string) {
		const d = $(".done", p), out = $(".out", p);
		if (!d) return;
		d.replaceChildren();
		out.replaceChildren();
		if (!items.length) return;
		if (state) {
			d.innerHTML = "<progress max=1 value=0></progress><span class=note>" + esc(state) + "</span>";
			d.append(button("멈추기", () => { drop(); show(""); }));
			return;
		}
		if (!results.length) {
			if (!auto()) d.append(button(group() ? "한 장으로 만들기" : items.length + "장 만들기", () => ready(true) && (mode === "bg" ? cutAll() : run()), "main"));
			if (waiting) hold(true);
			return;
		}
		const many = results.length > 1, name = { size: "크기", crop: "자름", tone: "보정", gif: "움짤", pdf: "PDF", bg: "배경", mask: "가림", deco: "표시", compare: "전후비교", collage: "콜라주", thumb: "썸네일", mark: "워터마크", split: "나눔", exif: "정보지움" }[mode];
		d.append(button(many ? results.length + "장 ZIP으로 저장" : mode === "pdf" ? "PDF 저장" : mode === "gif" ? "움짤 저장" : "사진 저장", () => (many ? zip(results, name + "_" + results.length + "장.zip") : download(results[0].name, results[0])), "main"));
		if (canShare(results)) d.append(button("사진 앱으로 보내기·공유", () => share(results)));
		if (mode !== "pdf" && mode !== "gif") d.append(button("이 결과로 이어서 편집", () => {
			const next = results;
			items.forEach((t) => URL.revokeObjectURL(t.url));
			items = [];
			active = 0;
			add(next);
			active = 0;
			render();
			msg("완성한 사진을 불러왔습니다. 위에서 다른 도구를 고르세요.");
		}));
		if (many) d.append(button("파일 이름 바꾸기", () => { handoff.names = results; location.hash = "names"; }));
		for (const [i, f] of results.entries()) {
			const u = URL.createObjectURL(f), fig = document.createElement("figure");
			links.push(u);
			if (f.type === "application/pdf") fig.innerHTML = "<figcaption><span>PDF " + esc(info[i] + " · " + size(f.size)) + "</span></figcaption>";
			else fig.innerHTML = "<img src='" + u + "' alt='완성한 사진 " + (i + 1) + "'><figcaption>" + esc(info[i] + " · " + size(f.size)) + "</figcaption>";
			if (many) $("figcaption", fig).append(button("저장", () => download(f.name, f)));
			out.append(fig);
		}
		if (joining()) {
			const row = document.createElement("div");
			row.className = "panel";
			joins.forEach((k, i) => { if (i) row.append(input(i + "번과 " + (i + 1) + "번 겹침 (px)", "number", k, (v) => { items[i].over = v; clearTimeout(timer); timer = setTimeout(() => run(), 900); }, { min: 0, max: 20000, step: 1, inputmode: "numeric" })); });
			out.append(row);
		}
		if (tail) out.insertAdjacentHTML("afterbegin", "<p class=note>" + esc(tail) + "</p>");
	}
	async function cutAll() {
		drop();
		const id = job, bad: string[] = [], q = S.common;
		info = [];
		show("0 / " + items.length);
		const say = (s: string) => { const n = $(".done .note", p); if (n && id === job) n.textContent = s; };
		const done: File[] = [];
		for (const [i, t] of items.entries()) {
			try {
				await prepare(t, S.bg, say);
				if (id !== job) return;
				const f = await finish(t, S.bg, q.format !== "auto" ? q.format : t.file.type === "image/png" ? "png" : "jpeg", q.quality);
				for (const x of f) {
					done.push(x.file);
					info.push(x.w + "×" + x.h + (x.file.type === "image/png" && S.bg.bg === "투명" ? " · 투명" : ""));
				}
			} catch (e) { bad.push(t.file.name + ": " + plain(e)); }
			if (id !== job) return;
			const bar = $(".done progress", p);
			if (bar) bar.value = (i + 1) / items.length;
			say(i + 1 + " / " + items.length);
		}
		results = unique(done);
		tail = bad.length ? "만들지 못한 사진: " + bad.join(" / ") : "";
		show("");
		if (!results.length && tail) $(".out", p).innerHTML = "<p class=note>" + esc(tail) + "</p>";
	}
	function run() {
		if (!ready(true)) return;
		if (mode === "mask") {
			const bare = items.filter((t) => !t.layers.some((a) => COVER.includes(a.type))).length;
			if (bare && !confirm("가린 곳이 없는 사진이 " + bare + "장 있습니다. 그대로 만들까요?")) return;
		}
		drop();
		const id = job, jobs = group() ? [items] : items.map((t) => [t]), done: File[] = [], bad: string[] = [], found = new Set<string>();
		info = [];
		show(group() ? "만드는 중" : "0 / " + jobs.length);
		const w = (worker = new Worker(new URL("./image.worker.ts", import.meta.url), { type: "module" }));
		let i = 0;
		const type = (f: File) => (mode === "size" && S.size.fit === "pad" && S.size.clear ? (S.common.format === "webp" ? "webp" : "png") : S.common.format !== "auto" ? S.common.format : f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpeg");
		const next = () => {
			if (i === jobs.length) {
				w.terminate();
				worker = null;
				results = unique(done);
				const lost = joining() && S.split.find && joins.some((k, n) => n && !k && items[n].over === undefined);
				tail = (lost ? "겹친 부분을 못 찾은 곳은 그대로 이어 붙였습니다. 아래 숫자로 맞춰 주세요. " : "") + (bad.length ? "만들지 못한 사진: " + bad.join(" / ") + " " : "") + (mode === "exif" && done.length ? (found.size ? "찾아서 지운 정보: " + [...found].join(", ") : "숨은 촬영 정보는 없었습니다.") : "");
				show("");
				if (!results.length && tail) $(".out", p).innerHTML = "<p class=note>" + esc(tail) + "</p>";
				return;
			}
			const t = jobs[i];
			w.postMessage({ id, mode, logo: mode === "mark" ? logo : null, items: t.map((x) => ({ file: x.file, layers: x.layers, crop: x.crop, over: x.over })), o: { ...S.common, ...(S[mode] || {}), format: type(t[0].file) } });
		};
		w.onmessage = ({ data }) => {
			if (data.id !== job) return;
			const f0 = jobs[i][0].file;
			if (data.error) bad.push((group() ? "" : f0.name + ": ") + data.error);
			else {
				joins = data.joins;
				data.found.forEach((x: string) => found.add(x));
				data.out.forEach((r: any, j: number) => {
					const ext = r.b.type === "image/jpeg" ? "jpg" : r.b.type.split("/")[1];
					const n = (mode === "compare" ? "전후비교" : mode === "collage" ? "콜라주" : mode === "gif" ? "사진움짤" : mode === "pdf" ? "사진묶음" : joining() ? "이어붙임" : stem(f0.name)) + (data.out.length > 1 ? "_" + String(j + 1).padStart(2, "0") : "") + "." + ext;
					done.push(new File([r.b], n, { type: r.b.type }));
					info.push(r.pages ? r.pages + "쪽" : r.w + "×" + r.h + (r.over ? " · 목표 용량보다 큼" : ""));
				});
			}
			i++;
			const bar = $(".done progress", p);
			if (bar) { bar.value = i / jobs.length; if (!group()) bar.nextSibling.textContent = i + " / " + jobs.length; }
			next();
		};
		w.onerror = () => { if (id !== job) return; drop(); show(""); msg("사진을 처리하지 못했습니다. 사진 수를 줄여 다시 해 보세요."); };
		next();
	}
	p.ondragover = (e) => e.preventDefault();
	p.ondrop = (e) => { e.preventDefault(); if (e.dataTransfer?.files.length) add([...e.dataTransfer.files]); };
}
let info: string[] = [], tail = "", joins: number[] = [];
const stamps = new WeakMap<object, string>();

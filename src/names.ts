import { $, esc, handoff, button, choose, input, pickFiles, zip } from "./kit";
let list: File[] = [];
const o = { base: "", date: "없음", start: 1, digits: 2, find: "", to: "", space: true };
export function rename(name: string, i: number) {
	const j = name.lastIndexOf("."), ext = j > 0 ? name.slice(j) : "";
	let b = o.base.trim() || (j > 0 ? name.slice(0, j) : name);
	if (o.find) b = b.replaceAll(o.find, () => o.to);
	const day = new Date(Date.now() + 32400000).toISOString().slice(0, 10);
	if (o.date !== "없음") b = (o.date === "20261230" ? day.replaceAll("-", "") : day) + "_" + b;
	if (o.digits) b += "_" + String(o.start + i).padStart(o.digits, "0");
	if (o.space) b = b.trim().replace(/\s+/g, "_");
	return (b + ext).normalize("NFC");
}
const bad = (n: string) =>
	/[<>:"/\\|?*\p{Cc}]/u.test(n) || /[. ]$/.test(n) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) || new TextEncoder().encode(n).length > 240;
export default function names(p: HTMLElement) {
	if (handoff.names.length) list = handoff.names.splice(0);
	p.innerHTML =
		"<h2>파일 이름 한꺼번에 바꾸기</h2><p class=note>사진이든 영상이든 여러 개를 골라 이름을 맞춥니다. 원래 파일은 그대로 남고, 새 이름을 붙인 파일이 ZIP으로 저장됩니다.</p><div class=pick></div><div class=panel></div><ol class=names></ol><div class=done></div>";
	$(".pick", p).append(button(list.length ? "파일 더 고르기" : "파일 고르기", () => pickFiles("", true, (f) => { list.push(...f); names(p); }), list.length ? "" : "main"));
	const panel = $(".panel", p);
	const today = new Date(Date.now() + 32400000).toISOString().slice(0, 10);
	panel.append(
		input("새 이름", "text", o.base, (v) => { o.base = v; show(); }, { placeholder: "비워 두면 원래 이름을 씁니다", maxlength: 80 }),
		choose("날짜", ["없음", ["" + today, "2026-12-30"], ["" + today.replaceAll("-", ""), "20261230"]], () => o.date, (v) => { o.date = v; show(); }),
		input("시작 번호", "number", o.start, (v) => { o.start = v; show(); }, { min: 0, max: 99999, step: 1 }),
		choose("번호 모양", [["1", 1], ["01", 2], ["001", 3], ["안 붙임", 0]], () => o.digits, (v) => { o.digits = v; show(); }),
	);
	const more = document.createElement("details");
	more.innerHTML = "<summary>글자 바꾸기</summary><div class=panel></div>";
	$(".panel", more).append(
		input("찾을 글자", "text", o.find, (v) => { o.find = v; show(); }),
		input("바꿀 글자", "text", o.to, (v) => { o.to = v; show(); }),
		input("띄어쓰기를 _로 바꾸기", "checkbox", o.space, (v) => { o.space = v; show(); }),
	);
	panel.after(more);
	function show() {
		const out = list.map((f, i) => rename(f.name, i)), up = out.map((n) => n.toUpperCase());
		let wrong = 0;
		$(".names", p).innerHTML = out.map((n, i) => {
			const e = bad(n) ? "쓸 수 없는 글자가 있거나 너무 깁니다" : up.indexOf(up[i]) !== up.lastIndexOf(up[i]) ? "이름이 겹칩니다" : "";
			if (e) wrong++;
			return "<li><span class=old>" + esc(list[i].name) + "</span><strong>" + esc(n) + "</strong>" + (e ? "<em>" + e + "</em>" : "") + "<button type=button aria-label='" + esc(list[i].name) + " 빼기'>빼기</button></li>";
		}).join("");
		p.querySelectorAll<HTMLButtonElement>(".names button").forEach((b, i) => { b.onclick = () => { list.splice(i, 1); names(p); }; });
		const d = $(".done", p);
		d.replaceChildren();
		if (!list.length) return;
		const b = button(list.length + "개 ZIP으로 저장", () => zip(list.map((f, i) => new File([f], out[i], { type: f.type })), (o.base.trim().replace(/[<>:"/\\|?*]/g, "") || "이름_바꾼_파일") + ".zip"), "main");
		b.disabled = wrong > 0;
		d.append(b);
	}
	show();
}

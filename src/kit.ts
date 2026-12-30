import { zipSync } from "fflate";
export const $ = (s: string, p: ParentNode = document) => p.querySelector(s) as any;
export const esc = (s: unknown = "") =>
	String(s ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
export { FONT } from "./font";
export const size = (n: number) =>
	n < 1048576 ? Math.max(1, Math.round(n / 1024)) + "KB" : (n / 1048576).toFixed(1) + "MB";
export const clock = (t: number) => {
	const s = Math.max(0, t || 0);
	return Math.floor(s / 60) + ":" + (s % 60).toFixed(1).padStart(4, "0");
};
let timer: ReturnType<typeof setTimeout>;
export function msg(s: unknown) {
	const t = $("#toast");
	t.textContent = plain(s);
	t.hidden = false;
	clearTimeout(timer);
	timer = setTimeout(() => (t.hidden = true), 5000);
}
export const plain = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^(\w*Error): /, "");
window.addEventListener("unhandledrejection", (e) => msg(e.reason));
export function download(name: string, b: Blob) {
	const a = document.createElement("a");
	a.href = URL.createObjectURL(b);
	a.download = name;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const touch = matchMedia("(pointer: coarse)").matches;
export const canShare = (files: File[]) => touch && !!navigator.canShare?.({ files });
export async function share(files: File[]) {
	try {
		await navigator.share({ files });
	} catch (e) {
		if ((e as Error).name !== "AbortError") msg("공유를 열지 못했습니다. 저장 버튼을 써 주세요.");
	}
}
/** 이름이 겹치면 _2, _3을 붙인다 */
export function unique(files: File[]) {
	const seen = new Set<string>();
	return files.map((f) => {
		const j = f.name.lastIndexOf("."),
			b = j > 0 ? f.name.slice(0, j) : f.name,
			x = j > 0 ? f.name.slice(j) : "";
		let n = f.name;
		for (let i = 2; seen.has(n.toUpperCase()); i++) n = b + "_" + i + x;
		seen.add(n.toUpperCase());
		return n === f.name ? f : new File([f], n, { type: f.type });
	});
}
export async function zip(files: File[], name: string) {
	const entries: Record<string, Uint8Array> = Object.create(null);
	for (const f of unique(files)) entries[f.name] = new Uint8Array(await f.arrayBuffer());
	download(name, new Blob([zipSync(entries, { level: 0 }) as BlobPart], { type: "application/zip" }));
}
export const stem = (n: string) => (n.lastIndexOf(".") > 0 ? n.slice(0, n.lastIndexOf(".")) : n);
export function button(text: string, fn: (e: MouseEvent) => unknown, cls = "") {
	const b = document.createElement("button");
	b.type = "button";
	b.textContent = text;
	b.className = cls;
	b.onclick = async (e) => {
		try {
			await fn(e);
		} catch (err) {
			msg(err);
		}
	};
	return b;
}
/** 여러 개 중 하나를 고르는 버튼 줄 */
export function choose(
	label: string,
	list: readonly (string | readonly [string, unknown])[],
	get: () => unknown,
	set: (v: any) => void,
) {
	const box = document.createElement("div");
	box.className = "field";
	box.innerHTML = "<span class=name>" + esc(label) + "</span><div class=seg role=group></div>";
	const seg = $(".seg", box);
	seg.setAttribute("aria-label", label);
	const paint = () =>
		[...seg.children].forEach((b: any, i) => {
			const v = typeof list[i] === "string" ? list[i] : list[i][1];
			b.setAttribute("aria-pressed", String(v === get()));
		});
	for (const x of list) {
		const [t, v] = typeof x === "string" ? [x, x] : x;
		seg.append(
			button(t, () => {
				set(v);
				paint();
			}),
		);
	}
	paint();
	return box;
}
export function input(
	label: string,
	type: string,
	value: unknown,
	set: (v: any) => void,
	attr: Record<string, unknown> = {},
) {
	const l = document.createElement("label");
	l.className = "field " + (type === "checkbox" ? "check" : "");
	const el = document.createElement(type === "area" ? "textarea" : "input") as HTMLInputElement;
	if (type !== "area") el.type = type;
	for (const [k, v] of Object.entries(attr)) el.setAttribute(k, String(v));
	if (type === "checkbox") el.checked = !!value;
	else el.value = String(value ?? "");
	const name = document.createElement("span");
	name.className = "name";
	name.textContent = label;
	l.append(...(type === "checkbox" ? [el, name] : [name, el]));
	el.oninput = () => {
		if (type === "checkbox") return set(el.checked);
		if (type === "number") {
			el.setCustomValidity("");
			if (el.validity.valid && Number.isFinite(el.valueAsNumber)) {
				el.removeAttribute("aria-invalid");
				set(el.valueAsNumber);
			} else el.setAttribute("aria-invalid", "true");
			return;
		}
		set(el.value);
	};
	return l;
}
/** 화면 사이로 파일을 넘긴다 */
export const handoff: { images: File[]; names: File[]; video: File | null } = {
	images: [],
	names: [],
	video: null,
};
const KEY = "media-editor:v1";
export function remember(name: string, value?: any) {
	try {
		const all = JSON.parse(localStorage.getItem(KEY) || "{}");
		if (value === undefined) return all[name];
		all[name] = value;
		localStorage.setItem(KEY, JSON.stringify(all));
	} catch {}
}
export function pickFiles(accept: string, multiple: boolean, fn: (f: File[]) => void) {
	const i = document.createElement("input");
	i.type = "file";
	i.accept = accept;
	i.multiple = multiple;
	i.style.display = "none";
	i.onchange = () => {
		const f = [...(i.files || [])];
		i.remove();
		if (f.length) fn(f);
	};
	document.body.append(i);
	i.click();
}

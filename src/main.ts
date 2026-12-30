import "./style.css";
import { $, handoff, pickFiles, msg } from "./kit";
import images, { modes } from "./images";
import video, { tasks } from "./video";
import names from "./names";
const NAME = "이미지·영상 편집툴";
function take(files: File[]) {
	const v = files.find((f) => f.type.startsWith("video/")), im = files.filter((f) => f.type.startsWith("image/"));
	if (im.length) { handoff.images = im; location.hash = "image/size"; }
	else if (v) { handoff.video = v; location.hash = "video/cut"; }
	else msg("사진이나 영상 파일을 골라 주세요.");
}
function home(p: HTMLElement) {
	if (p.innerHTML) return;
	const list = (kind: string, o: Record<string, [string, string]>, extra = "") =>
		"<ul>" + Object.entries(o).map(([k, [n]]) => "<li><a href='#" + kind + "/" + k + "'>" + n + "</a></li>").join("") + extra + "</ul>";
	p.innerHTML =
		"<section class=drop><h1>사진이나 영상을 골라 바로 고치세요</h1><button type=button class='main big'>파일 고르기</button><p class=note>파일은 이 기기 안에서만 바뀝니다. 인터넷으로 보내지 않습니다.</p></section><div class=jobs><section><h2>이미지</h2>" +
		list("image", modes, "<li><a href='#names'>이름 바꾸기</a></li>") + "</section><section><h2>영상</h2>" + list("video", tasks) + "</section></div>";
	$("button", p).onclick = () => pickFiles("image/*,video/*", true, take);
	p.ondragover = (e) => e.preventDefault();
	p.ondrop = (e) => { e.preventDefault(); if (e.dataTransfer?.files.length) take([...e.dataTransfer.files]); };
}
const pages: Record<string, [string, (p: HTMLElement, sub: string) => void]> = { home: ["", home], image: ["이미지", images], video: ["영상", video], names: ["이름 바꾸기", names] };
let last = "";
function route() {
	let [k, sub = ""] = location.hash.slice(1).split("/");
	if (!Object.hasOwn(pages, k)) k = "home";
	const main = $("main");
	for (const c of main.children) c.hidden = c.id !== "p-" + k;
	let p = $("#p-" + k);
	if (!p) { p = document.createElement("div"); p.id = "p-" + k; main.append(p); }
	for (const v of document.querySelectorAll("video")) if (!v.closest("#p-" + k)) v.pause();
	document.title = (pages[k][0] ? pages[k][0] + " · " : "") + NAME;
	for (const a of document.querySelectorAll("header nav a")) {
		if (a.getAttribute("href") === "#" + (k === "names" ? "image" : k)) a.setAttribute("aria-current", "page");
		else a.removeAttribute("aria-current");
	}
	if (last !== k) window.scrollTo(0, 0);
	last = k;
	pages[k][1](p, sub);
}
window.onhashchange = route;
route();
if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

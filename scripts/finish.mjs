// 라이선스 모음과 오프라인용 서비스 워커를 만든다
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const lock = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;
const media = lock["node_modules/mediabunny"], src = readFileSync(`public/mediabunny-${media.version}.tgz`);
if ("sha512-" + createHash("sha512").update(src).digest("base64") !== media.integrity) throw Error("mediabunny 원본이 설치본과 다릅니다");
const out = ["방구석 AI 이미지·영상 편집툴에 들어간 오픈소스", readFileSync("public/media-license.txt", "utf8")];
for (const name of Object.keys(pkg.dependencies)) {
	const p = "node_modules/" + name;
	out.push(`${name} ${lock[p].version} · ${lock[p].license}`);
	for (const f of readdirSync(p).filter((n) => /^(licen[sc]e|notice)(\.\w+)?$/i.test(n))) out.push(readFileSync(p + "/" + f, "utf8"));
}
writeFileSync("dist/THIRD_PARTY.txt", out.join("\n\n"));
const files = ["./", "./manifest.webmanifest", "./icons/icon-96.png", "./icons/icon-192.png", ...readdirSync("dist/assets").filter((f) => !f.endsWith(".wasm")).map((f) => "./assets/" + f)];
const build = createHash("sha256").update(readFileSync("dist/index.html")).digest("hex").slice(0, 8);
writeFileSync("dist/sw.js", `const NAME = "media-editor-${pkg.version}-${build}";
const BIG = "media-editor-model-v1"; // 인물용 AI는 처음 쓸 때 받아 두고 다시 받지 않는다
const FILES = ${JSON.stringify(files)};
self.addEventListener("install", (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith("media-editor-") && n !== NAME && n !== BIG).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
	const u = new URL(e.request.url);
	if (e.request.method !== "GET" || u.origin !== location.origin) return;
	if (/\\.(onnx|wasm)$/.test(u.pathname))
		return e.respondWith(caches.open(BIG).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; })));
	if (e.request.mode === "navigate" && !/\\.\\w+$/.test(u.pathname.replace(/index\\.html$/, "")))
		return e.respondWith(fetch(e.request).catch(() => caches.open(NAME).then((c) => c.match("./", { ignoreVary: true }))));
	e.respondWith(caches.open(NAME).then((c) => c.match(e.request, { ignoreVary: true })).then((r) => r || fetch(e.request)));
});
`);
console.log("done", files.length, "files cached");

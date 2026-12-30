const NAME = "media-editor-1.2.0-ffca4019";
const BIG = "media-editor-model-v1"; // 인물용 AI는 처음 쓸 때 받아 두고 다시 받지 않는다
const FILES = ["./","./manifest.webmanifest","./icons/icon-96.png","./icons/icon-192.png","./assets/cutout.worker-BhOt1F6m.js","./assets/image.worker-C8AeVZvO.js","./assets/index-BMu3hvg7.css","./assets/index-CUbHB06h.js","./assets/mediabunny-Ce5b-QIn.js","./assets/mediabunny-mp3-encoder-CI7Uo8Ot.js","./assets/rolldown-runtime-C_36Fl_j.js"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith("media-editor-") && n !== NAME && n !== BIG).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
	const u = new URL(e.request.url);
	if (e.request.method !== "GET" || u.origin !== location.origin) return;
	if (/\.(onnx|wasm)$/.test(u.pathname))
		return e.respondWith(caches.open(BIG).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; })));
	if (e.request.mode === "navigate" && !/\.\w+$/.test(u.pathname.replace(/index\.html$/, "")))
		return e.respondWith(fetch(e.request).catch(() => caches.open(NAME).then((c) => c.match("./", { ignoreVary: true }))));
	e.respondWith(caches.open(NAME).then((c) => c.match(e.request, { ignoreVary: true })).then((r) => r || fetch(e.request)));
});

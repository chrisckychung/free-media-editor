const NAME = "media-editor-1.0.0-6898b213";
const FILES = ["./","./manifest.webmanifest","./icons/icon-96.png","./icons/icon-192.png","./assets/image.worker-GJcU2q1A.js","./assets/index-CSlIfktp.js","./assets/index-D0yg4enj.css","./assets/mediabunny-C_g4rees.js","./assets/rolldown-runtime-Dl_DZoUm.js"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith("media-editor-") && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
	const u = new URL(e.request.url);
	if (e.request.method !== "GET" || u.origin !== location.origin) return;
	if (e.request.mode === "navigate" && !/\.\w+$/.test(u.pathname.replace(/index\.html$/, "")))
		return e.respondWith(fetch(e.request).catch(() => caches.open(NAME).then((c) => c.match("./", { ignoreVary: true }))));
	e.respondWith(caches.open(NAME).then((c) => c.match(e.request, { ignoreVary: true })).then((r) => r || fetch(e.request)));
});

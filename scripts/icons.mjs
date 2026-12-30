import { chromium } from "playwright";
const art = (pad, r) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${r}" fill="#17191c"/><g transform="translate(256 256) scale(${pad}) translate(-256 -256)"><rect x="76" y="112" width="300" height="240" rx="22" fill="#fff"/><path d="M98 326l78-104 52 62 34-40 92 82z" fill="#17191c"/><circle cx="306" cy="172" r="25" fill="#17191c"/><rect x="224" y="232" width="224" height="180" rx="22" fill="#ffd84a" stroke="#17191c" stroke-width="18"/><path d="M308 278l74 44-74 44z" fill="#cf2f1b" stroke="#cf2f1b" stroke-width="12" stroke-linejoin="round"/></g></svg>`;
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const shot = async (svg, w, h, path, clear = true) => {
	const p = await b.newPage({ viewport: { width: w, height: h } });
	await p.setContent(`<style>*{margin:0}svg{display:block;width:100%;height:100%}</style>` + svg);
	await p.screenshot({ path, omitBackground: clear });
	await p.close();
};
for (const s of [32, 96, 192, 512]) await shot(art(1.08, 100), s, s, `public/icons/icon-${s}.png`);
await shot(art(0.8, 0), 512, 512, "public/icons/icon-maskable-512.png");
await shot(art(1, 0), 180, 180, "public/apple-touch-icon.png");
await shot(`<body style="width:1200px;height:630px;background:#e9ebed;font-family:'Noto Sans CJK KR';display:flex;align-items:center;gap:70px;padding-left:90px;box-sizing:border-box;color:#17191c"><div style="width:320px;height:320px">${art(1.08, 100)}</div><div><div style="font-size:76px;font-weight:900;line-height:1.2;letter-spacing:-.04em">이미지·영상<br>편집툴</div><div style="font-size:32px;margin-top:22px;font-weight:500">설치 없이 바로 쓰는 무료 웹앱</div></div></body>`, 1200, 630, "public/og.png", false);
await b.close();

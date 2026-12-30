// 실제 브라우저에서 눌러 보는 점검. SITE=주소 node scripts/test.mjs
import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { strict as ok } from "node:assert";
const T = "test-out/", site = process.env.SITE || "http://127.0.0.1:4173/";
const srv = process.env.SITE ? null : spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], { stdio: "ignore", detached: true });
await new Promise((r) => setTimeout(r, 1500));
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const errors = [];
let fail = 0;
const step = async (name, fn) => { try { const r = await fn(); console.log("OK  ", name, r ?? ""); } catch (e) { fail++; console.log("FAIL", name, String(e.message || e).split("\n").slice(0, 4).join(" | ")); } };
const probe = (f) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,width,height:format=duration,size", "-of", "json", f]));
async function page(w, h, mobile) {
	const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!mobile, isMobile: !!mobile, deviceScaleFactor: 1, acceptDownloads: true });
	const p = await c.newPage();
	p.setDefaultTimeout(10000);
	p.on("pageerror", (e) => errors.push(String(e)));
	p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
	p.on("dialog", (d) => d.accept());
	await p.goto(site);
	return p;
}
const pick = async (p, sel, files) => { const [c] = await Promise.all([p.waitForEvent("filechooser"), p.locator(sel).first().click()]); await c.setFiles(files.map((f) => T + f)); };
const save = async (p, name, out) => { const [d] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name }).first().click()]); await d.saveAs(T + out); return d.suggestedFilename(); };
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const p = await page(390, 844, true);
await step("home", async () => { await p.screenshot({ path: T + "s-home.png", fullPage: true }); ok((await wide(p)) <= 0, "가로 넘침"); });
await step("size zip", async () => {
	await pick(p, ".drop button", ["p1.jpg", "p2.jpg", "p3.jpg"]);
	await p.locator(".out figure").nth(2).waitFor();
	await p.screenshot({ path: T + "s-size.png", fullPage: true });
	const n = await save(p, /ZIP으로 저장/, "size.zip");
	return n + " " + (await p.locator(".out figcaption").allInnerTexts()).join(",").replace(/\n/g, " ");
});
for (const k of ["compare", "collage", "thumb", "mark", "split", "exif"]) await step(k, async () => {
	await p.goto(site + "#image/" + k);
	if (k === "compare") { await p.locator(".out .note").waitFor(); await p.getByRole("button", { name: "이 사진 빼기" }).click(); }
	if (k === "thumb") await p.locator("#p-image textarea").fill("겨울 여행 준비물\n이것만 챙기세요");
	if (k === "mark") await p.getByPlaceholder("예: 내 블로그 이름").fill("방구석 AI 독학생");
	await p.locator(".out figure").first().waitFor();
	await p.waitForTimeout(500);
	await p.screenshot({ path: T + "s-" + k + ".png", fullPage: true });
	ok((await wide(p)) <= 0, "가로 넘침");
	return (await p.locator(".out").innerText()).replace(/\n/g, " ").slice(0, 160);
});
await step("mask", async () => {
	await p.goto(site + "#image/mask");
	const c = p.locator(".stage canvas"); await p.waitForTimeout(500);
	await c.scrollIntoViewIfNeeded();
	const r = await c.boundingBox();
	await p.mouse.move(r.x + r.width * 0.13, r.y + r.height * 0.03); await p.mouse.down(); await p.mouse.move(r.x + r.width * 0.6, r.y + r.height * 0.13, { steps: 4 }); await p.mouse.up();
	await p.screenshot({ path: T + "s-mask.png", fullPage: true });
	await p.getByRole("button", { name: /장 만들기/ }).click();
	await p.locator(".out figure").first().waitFor();
	ok((await wide(p)) <= 0, "가로 넘침");
});
await step("rename", async () => {
	await p.goto(site + "#names");
	await pick(p, ".pick button", ["p1.jpg", "p2.jpg"]);
	await p.getByLabel("새 이름").fill("겨울 여행");
	await p.screenshot({ path: T + "s-names.png", fullPage: true });
	const f = await save(p, /ZIP으로 저장/, "names.zip");
	return f + " " + (await p.locator(".names strong").allInnerTexts());
});
const d = await page(1280, 900);
await step("deco (PC)", async () => {
	await d.goto(site + "#image/deco");
	await pick(d, ".strip .main", ["p1.jpg"]);
	await d.waitForTimeout(500);
	const c = d.locator(".stage canvas"), r = await c.boundingBox(), P = (x, y) => [r.x + r.width * x, r.y + r.height * y];
	const drag = async (a, z) => { await d.mouse.move(...a); await d.mouse.down(); await d.mouse.move(...z, { steps: 4 }); await d.mouse.up(); };
	const tool = (n) => d.getByRole("group", { name: "도구" }).getByRole("button", { name: n, exact: true }).click();
	await drag(P(0.85, 0.8), P(0.6, 0.55));
	await tool("박스"); await drag(P(0.02, 0.02), P(0.6, 0.12));
	await tool("번호"); for (const x of [0.2, 0.3, 0.4]) await d.mouse.click(...P(x, 0.8));
	await tool("글자"); await d.locator("textarea").fill("여기를 누르세요"); await d.mouse.click(...P(0.62, 0.84));
	await tool("옮기기·지우기"); await drag(P(0.3, 0.8), P(0.3, 0.6));
	await d.screenshot({ path: T + "s-deco.png" });
	await d.getByRole("button", { name: "1장 만들기" }).click();
	await d.locator(".out figure").waitFor();
	return save(d, "사진 저장", "deco.jpg");
});
await step("long split", async () => {
	await d.goto(site + "#image/split"); await d.getByRole("button", { name: "이 사진 빼기" }).click();
	await pick(d, ".strip .main", ["long.png"]); await d.locator(".out figure").nth(2).waitFor();
	return (await d.locator(".out").innerText()).replace(/\n/g, " ");
});
await step("bad file", async () => {
	await d.goto(site + "#image/size"); await d.getByRole("button", { name: "이 사진 빼기" }).click();
	const [c] = await Promise.all([d.waitForEvent("filechooser"), d.locator(".strip .main").click()]);
	await c.setFiles({ name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not an image") });
	await d.locator(".out .note", { hasText: "만들지 못한" }).waitFor(); return d.locator(".out").innerText();
});
const hexAt = (f, x, y) => execFileSync("ffmpeg", ["-v", "error", "-i", f, "-vf", `format=rgba,crop=1:1:${x}:${y}`, "-frames:v", "1", "-f", "rawvideo", "-"]).toString("hex");
const only = async (q, f) => { await q.getByRole("button", { name: "이 사진 빼기" }).click(); await pick(q, ".strip .main", [f]); };
const idle = (q) => q.waitForFunction(() => { const n = document.querySelector(".stage [role=status]"), m = document.querySelector("#p-image .done .main"); return n && m && !m.disabled; }, null, { timeout: 60000 });
await step("배경: 사람 → 투명", async () => {
	await d.goto(site + "#image/bg"); await only(d, "person.jpg"); const t0 = Date.now(); await idle(d); const ms = Date.now() - t0;
	ok(!(await d.locator(".stage [role=status]").innerText()), await d.locator(".stage [role=status]").innerText());
	await d.screenshot({ path: T + "s-bg.png" });
	await d.locator(".done .main").click(); await d.locator(".out figure").waitFor(); const n = await save(d, "사진 저장", "cut.png");
	ok(hexAt(T + "cut.png", 20, 500).endsWith("00"), "배경이 남음"); ok(hexAt(T + "cut.png", 460, 250).endsWith("ff"), "얼굴이 지워짐"); return n + " " + ms + "ms";
});
await step("배경: 증명사진 하늘색", async () => {
	await d.getByRole("button", { name: "하늘색" }).click(); await d.getByRole("button", { name: "증명사진 3×4cm" }).click(); await idle(d); await d.screenshot({ path: T + "s-id.png", fullPage: true });
	await d.locator(".done .main").click(); await d.locator(".out figure").waitFor(); await save(d, "사진 저장", "id.jpg"); const s = probe(T + "id.jpg").streams[0]; ok(s.width === 708 && s.height === 944); return hexAt(T + "id.jpg", 5, 5);
});
await step("배경: 단색 그림, 안쪽 흰색 유지", async () => {
	await d.getByRole("button", { name: "투명", exact: true }).click(); await d.getByRole("button", { name: "원본", exact: true }).click(); await d.getByRole("button", { name: "단색 배경 그림·로고" }).click(); await idle(d); await only(d, "char.jpg"); await idle(d);
	const c = d.locator(".stage canvas"); await d.getByRole("button", { name: "지우개" }).click(); await idle(d); let r = await c.boundingBox(); await d.mouse.move(r.x + r.width / 2, r.y + r.height * 0.7); await d.mouse.down(); await d.mouse.move(r.x + r.width * 0.6, r.y + r.height * 0.7, { steps: 5 }); await d.mouse.up();
	await d.screenshot({ path: T + "s-char.png" });
	await d.locator(".done .main").click(); await d.locator(".out figure").waitFor(); await save(d, "사진 저장", "char.png");
	ok(hexAt(T + "char.png", 5, 5).endsWith("00")); ok(hexAt(T + "char.png", 316, 350).endsWith("ff"), "안쪽 흰색이 지워짐"); ok(hexAt(T + "char.png", 440, 560).endsWith("00"), "지우개");
	await d.getByRole("button", { name: "되돌리기" }).click(); await idle(d); await d.locator(".done .main").click(); await d.locator(".out figure").waitFor(); await save(d, "사진 저장", "char2.png"); ok(hexAt(T + "char2.png", 440, 560).endsWith("ff"), "되돌리기");
});
await step("투명 그림 → 크기 맞추기", async () => {
	await d.goto(site + "#image/size"); await only(d, "char.png"); await d.getByRole("button", { name: "빈칸 넣기" }).click(); await d.getByRole("button", { name: "투명하게" }).click(); await d.waitForTimeout(1200); await d.locator(".out figure").waitFor(); await save(d, "사진 저장", "pad.png"); ok(hexAt(T + "pad.png", 5, 5).endsWith("00"));
});
await step("배경: 휴대폰", async () => { await p.goto(site + "#image/bg"); while (await p.getByRole("button", { name: "이 사진 빼기" }).count()) await p.getByRole("button", { name: "이 사진 빼기" }).click(); await p.getByRole("button", { name: "사람 사진" }).click(); await pick(p, ".strip .main", ["person.jpg"]); await idle(p); await p.screenshot({ path: T + "s-bgm.png", fullPage: true }); ok((await wide(p)) <= 0, "가로 넘침"); });
// ---- v1.2에서 더한 기능
const clean = async (q) => { while (await q.getByRole("button", { name: "이 사진 빼기" }).count()) await q.getByRole("button", { name: "이 사진 빼기" }).click(); };
const shown = (q) => q.locator("#p-image .out figure").first().waitFor();
await step("새: 자르기·돌리기", async () => {
	await d.goto(site + "#image/crop"); await clean(d); await pick(d, ".strip .main", ["p1.jpg", "p2.jpg"]); await d.waitForTimeout(500);
	await d.getByRole("button", { name: "오른쪽으로 돌리기" }).click(); await d.waitForTimeout(400); await d.getByRole("button", { name: "정사각", exact: true }).click(); await d.getByLabel("기울기 바로잡기").fill("5");
	const r = await d.locator(".stage canvas").boundingBox(); await d.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await d.mouse.down(); await d.mouse.move(r.x + r.width / 2, r.y + r.height * 0.3, { steps: 3 }); await d.mouse.up();
	await d.screenshot({ path: T + "n-crop.png" }); await d.getByRole("button", { name: "다른 사진에도 똑같이" }).click(); await d.waitForTimeout(300);
	await d.locator(".done .main").click(); await shown(d); const s = await d.locator(".out figcaption").allInnerTexts(); ok(s[0].startsWith("1000×1000") && s[1].startsWith("900×900"), s.join()); await d.screenshot({ path: T + "n-crop2.png", fullPage: true }); return s.join(",").replace(/\n/g, " ");
});
await step("새: 자유 자르기 모서리", async () => {
	await d.getByRole("button", { name: "처음으로" }).click(); await d.waitForTimeout(500); const r = await d.locator(".stage canvas").boundingBox(); await d.mouse.move(r.x + 2, r.y + 2); await d.mouse.down(); await d.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 4 }); await d.mouse.up();
	const s = await d.locator(".size").innerText(); const m = s.match(/(\d+)×(\d+)/); ok(Math.abs(m[1] - 450) < 12 && Math.abs(m[2] - 700) < 12 || Math.abs(m[1] - 800) < 12, s); return s;
});
await step("새: 밝기", async () => { await d.goto(site + "#image/tone"); await clean(d); await pick(d, ".strip .main", ["dark.jpg"]); await shown(d); await save(d, "사진 저장", "tone.jpg"); const a = parseInt(hexAt(T + "dark.jpg", 500, 500).slice(2, 4), 16), b = parseInt(hexAt(T + "tone.jpg", 500, 500).slice(2, 4), 16); ok(b > a, a + "→" + b); await d.screenshot({ path: T + "n-tone.png", fullPage: true }); return a + "→" + b; });
await step("새: 사진 움짤", async () => { await d.goto(site + "#image/gif"); await clean(d); await pick(d, ".strip .main", ["p1.jpg", "p2.jpg", "person.jpg"]); await d.getByRole("button", { name: "서서히" }).click(); await shown(d); await d.waitForTimeout(600); await shown(d); const n = await save(d, "움짤 저장", "slide.gif"); const f = execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=nb_read_frames,width,height", "-of", "csv=p=0", T + "slide.gif"]).toString().trim(); ok(f.endsWith(",18"), f); return n + " " + f; });
await step("새: PDF", async () => { await d.goto(site + "#image/pdf"); await shown(d); await d.waitForTimeout(500); const n = await save(d, "PDF 저장", "a.pdf"); return n + " " + execFileSync("pdfinfo", [T + "a.pdf"]).toString().match(/Pages.*|Page size.*/g).join(" "); });
await step("새: 이어 붙이기(사진)", async () => {
	await d.goto(site + "#image/split"); await clean(d); await d.getByRole("button", { name: "붙이기", exact: true }).click(); await pick(d, ".strip .main", ["cap1.png", "cap2.png", "cap3.png"]); await shown(d); await d.waitForTimeout(500); await shown(d);
	const j = await d.locator(".out input").evaluateAll((e) => e.map((x) => x.value)); ok(j.join() === "300,500", j.join()); const s = await d.locator(".out figcaption").innerText(); ok(s.startsWith("800×3200"), s); await d.screenshot({ path: T + "n-join.png" }); return j.join() + " " + s;
});
await step("새: 스티커", async () => { await d.goto(site + "#image/bg"); await clean(d); await d.getByRole("button", { name: "단색 배경 그림·로고" }).click(); await d.getByRole("button", { name: "LINE 스티커" }).click(); await d.getByRole("button", { name: "두껍게" }).click(); await pick(d, ".strip .main", ["char.jpg"]); await idle(d); await d.screenshot({ path: T + "n-sticker.png" }); await d.locator(".done .main").click(); await shown(d); const n = await save(d, "사진 저장", "sticker.png"); const s = probe(T + "sticker.png").streams[0]; ok(s.width === 370 && s.height === 320); ok(hexAt(T + "sticker.png", 5, 160).endsWith("00")); return n; });
await step("새: 인화용", async () => { await d.getByRole("button", { name: "사람 사진" }).click(); await d.getByRole("button", { name: "하늘색" }).click(); await d.getByRole("group", { name: "테두리" }).getByRole("button", { name: "없음" }).click(); await d.getByRole("button", { name: "증명사진 3×4cm" }).click(); await d.getByLabel(/인화용도/).check(); await clean(d); await pick(d, ".strip .main", ["person.jpg"]); await idle(d); await d.locator(".done .main").click(); await d.locator(".out figure").nth(1).waitFor(); await save(d, /ZIP/, "id.zip"); execFileSync("unzip", ["-o", "-q", T + "id.zip", "-d", T + "idz"]); return execFileSync("sh", ["-c", "ls " + T + "idz; file " + T + "idz/*4x6*"]).toString().replace(/\n/g, " "); });
await d.goto(site + "#video/cut");
const vmake = async () => { await d.locator(".save .main").click(); await d.locator("#p-video .out figure, #p-video .out .note").first().waitFor({ timeout: 60000 }); return (await d.locator("#p-video .out").innerText()).replace(/\n/g, " "); };
await step("새: 영상 이어 붙이기", async () => { await d.goto(site + "#video/join"); await pick(d, "#p-video .main", ["v.mp4", "tall.mp4"]); await d.screenshot({ path: T + "n-vjoin.png" }); await d.getByRole("button", { name: "2개 하나로 합치기" }).click(); await d.locator("#p-video .times strong").waitFor({ timeout: 60000 }); await d.waitForTimeout(1500); const s = await d.locator(".times").innerText(); ok(s.includes("0:10.0"), s); return s.replace(/\n/g, " "); });
await step("새: 돌리기 + 배경음악 + 이름", async () => {
	await d.goto(site + "#video/cut"); await d.getByLabel("끝 (초)").fill("2");
	await d.goto(site + "#video/crop"); await d.getByRole("button", { name: "오른쪽으로 돌리기" }).click(); await d.waitForTimeout(400);
	await d.goto(site + "#video/speed"); await pick(d, "#p-video fieldset button", ["song.mp3"]); await d.getByText("song.mp3").waitFor(); await d.screenshot({ path: T + "n-sound.png", fullPage: true });
	await d.goto(site + "#video/text"); await d.getByRole("button", { name: "글자", exact: true }).click(); await d.getByLabel("이름").fill("방구석 AI 독학생"); await d.waitForTimeout(300); await d.screenshot({ path: T + "n-rot.png", fullPage: true });
	const t = await vmake(); await save(d, "영상 저장", "rot.mp4"); const r = probe(T + "rot.mp4"); ok(r.streams[0].width === 720 && r.streams[0].height === 1280 && r.streams.length === 2, JSON.stringify(r)); return t;
});
for (const x of ["MP3", "WAV"]) await step("새: 소리만 " + x, async () => { await d.goto(site + "#video/speed"); await d.getByRole("button", { name: "소리만 " + x }).click(); await d.locator("#p-video .out audio, #p-video .out .note").first().waitFor({ timeout: 40000 }); const n = await save(d, "소리 파일 저장", "s." + x.toLowerCase()); return n + " " + JSON.stringify(probe(T + "s." + x.toLowerCase())); });
await step("새: 폭 390", async () => { for (const h of ["#image/crop", "#image/tone", "#image/gif", "#image/split", "#video/join", "#video/speed", "#video/text", "#video/crop"]) { await p.goto(site + h); await p.waitForTimeout(400); ok((await wide(p)) <= 0, h); } });
const v = await page(390, 844, true);
await step("video load", async () => { await pick(v, ".drop button", ["v.mp4"]); await v.locator(".times strong").waitFor(); await v.waitForTimeout(2500); await v.screenshot({ path: T + "s-video.png", fullPage: true }); ok((await wide(v)) <= 0, "가로 넘침"); });
const make = async (n = 40000) => { await v.locator(".save .main").click(); await v.locator("#p-video .out figure, #p-video .out .note").first().waitFor({ timeout: n }); return (await v.locator("#p-video .out").innerText()).replace(/\n/g, " "); };
await step("cut", async () => { await v.getByLabel("시작 (초)").fill("2"); await v.getByLabel("끝 (초)").fill("5"); const t = await make(); await save(v, "영상 저장", "cut.mp4"); const r = probe(T + "cut.mp4"); ok(Math.abs(r.format.duration - 3) < 0.15, r.format.duration); return t + " " + JSON.stringify(r.streams); });
await step("snap → deco", async () => {
	await v.goto(site + "#video/snap"); await v.getByRole("button", { name: "이 장면 사진으로" }).click(); await v.getByRole("button", { name: "+1초" }).click(); await v.waitForTimeout(400); await v.getByRole("button", { name: "이 장면 사진으로" }).click();
	await v.locator(".shots figure").nth(1).waitFor(); await v.screenshot({ path: T + "s-snap.png", fullPage: true });
	const n = await save(v, "ZIP으로 저장", "snap.zip");
	await v.getByRole("button", { name: "화살표·번호 넣기" }).click(); await v.locator(".stage canvas").waitFor(); await v.waitForTimeout(400);
	await v.screenshot({ path: T + "s-snapdeco.png", fullPage: true }); ok((await v.locator(".shot img").count()) === 2); return n;
});
await step("back keeps video + mask + text + crop", async () => {
	await v.goto(site + "#video/mask"); const c = v.locator(".screen canvas"); await c.scrollIntoViewIfNeeded(); let r = await c.boundingBox();
	const drag = async (a, z) => { r = await c.boundingBox(); await v.mouse.move(r.x + r.width * a[0], r.y + r.height * a[1]); await v.mouse.down(); await v.mouse.move(r.x + r.width * z[0], r.y + r.height * z[1], { steps: 3 }); await v.mouse.up(); };
	await drag([0.3, 0.3], [0.5, 0.6]); await v.getByRole("button", { name: "모자이크" }).click();
	await v.goto(site + "#video/text"); await v.getByRole("button", { name: "글자 넣기", exact: true }).click(); await v.locator("textarea").last().fill("여기를 누르면 됩니다");
	await v.goto(site + "#video/crop"); await v.getByRole("button", { name: "정사각형" }).click(); await v.waitForTimeout(400); await v.screenshot({ path: T + "s-crop.png", fullPage: true });
	const t = await make(); await save(v, "영상 저장", "edit.mp4"); const s = probe(T + "edit.mp4").streams[0]; ok(s.width === s.height, JSON.stringify(s)); return t;
});
await step("speed 2x mute", async () => { await v.goto(site + "#video/speed"); await v.getByRole("button", { name: "2배", exact: true }).click(); await v.getByLabel("소리 없애기").check(); await make(); await save(v, "영상 저장", "fast.mp4"); const r = probe(T + "fast.mp4"); ok(r.streams.length === 1 && Math.abs(r.format.duration - 1.5) < 0.15, JSON.stringify(r)); });
await step("gif", async () => { await v.goto(site + "#video/gif"); const t = await make(); await save(v, "움짤 저장", "a.gif"); await v.screenshot({ path: T + "s-gif.png", fullPage: true }); const g = probe(T + "a.gif"); return t + JSON.stringify(g.streams); });
await step("target 1MB", async () => { await v.goto(site + "#video/cut"); await v.getByRole("button", { name: "구간 처음으로 되돌리기" }).click(); await v.goto(site + "#video/small"); await v.getByLabel("직접 입력 (MB)").fill("1"); const t = await make(); await save(v, "영상 저장", "small.mp4"); const s = +probe(T + "small.mp4").format.size; ok(s <= 1048576, s); return t; });
await step("impossible target", async () => { await v.getByRole("button", { name: "영상 만들기" }).waitFor(); await v.goto(site + "#video/gif"); await v.getByRole("button", { name: "800", exact: true }).click(); await v.getByRole("button", { name: "부드럽게" }).click(); return make(); });
await step("zoom pan", async () => {
	await d.goto(site + "#image/deco"); await d.getByRole("button", { name: "이 사진 빼기" }).click(); await pick(d, ".strip .main", ["p1.jpg"]); await d.waitForTimeout(400);
	await d.getByRole("button", { name: "4배" }).click(); await d.getByRole("button", { name: "사진 밀어서 옮겨 보기" }).click();
	const r = await d.locator(".canvas").boundingBox(); await d.mouse.move(r.x + 400, r.y + 300); await d.mouse.down(); await d.mouse.move(r.x + 100, r.y + 100, { steps: 3 }); await d.mouse.up();
	ok((await d.locator(".canvas").evaluate((e) => e.scrollLeft)) > 200); ok(!(await d.locator(".shot span").innerText()).includes("·"));
});
for (const w of [375, 430]) await step("width " + w, async () => { const q = await page(w, 800, true); for (const h of ["", "#image/size", "#image/deco", "#video/cut", "#names"]) { await q.goto(site + h); await q.waitForTimeout(150); ok((await wide(q)) <= 0, h); } await q.context().close(); });
await step("offline", async () => { await v.evaluate(() => navigator.serviceWorker.ready); await v.reload(); await v.waitForTimeout(800); await v.context().setOffline(true); await v.goto(site + "#image/size"); await v.reload(); await v.locator(".tabs a").first().waitFor({ timeout: 5000 }); await v.context().setOffline(false); });
await b.close(); if (srv) process.kill(-srv.pid);
const real = errors.filter((e) => !e.includes("ERR_FAILED") && !e.includes("ERR_INTERNET")); // 오프라인 점검 중 생기는 것은 뺀다
console.log("errors:", real); console.log(fail ? "실패 " + fail : "모두 통과"); process.exit(fail || real.length ? 1 : 0);

/** JPG 여러 장을 PDF 한 파일로 묶는다. page 크기와 자리는 pt */
export function pdf(pages: { jpg: Uint8Array; w: number; h: number; W: number; H: number; x: number; y: number; dw: number; dh: number }[]) {
	const enc = new TextEncoder(), parts: Uint8Array[] = [], at: number[] = [];
	let len = 0;
	const put = (d: string | Uint8Array) => { const b = typeof d === "string" ? enc.encode(d) : d; parts.push(b); len += b.length; };
	const obj = (n: number, head: string, body?: Uint8Array) => {
		at[n] = len;
		put(n + " 0 obj\n");
		if (body) { put(head.replace(">>", "/Length " + body.length + " >>") + "\nstream\n"); put(body); put("\nendstream"); }
		else put(head);
		put("\nendobj\n");
	};
	const f = (n: number) => n.toFixed(2);
	put("%PDF-1.4\n%\u00e2\u00e3\n");
	obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
	obj(2, "<< /Type /Pages /Count " + pages.length + " /Kids [" + pages.map((_, i) => 3 + i * 3 + " 0 R").join(" ") + "] >>");
	pages.forEach((p, i) => {
		const n = 3 + i * 3;
		obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(p.W)} ${f(p.H)}] /Resources << /XObject << /I ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
		obj(n + 1, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode >>`, p.jpg);
		obj(n + 2, "<< >>", enc.encode(`q ${f(p.dw)} 0 0 ${f(p.dh)} ${f(p.x)} ${f(p.H - p.y - p.dh)} cm /I Do Q`));
	});
	const start = len, count = 3 + pages.length * 3;
	put("xref\n0 " + count + "\n0000000000 65535 f \n");
	for (let i = 1; i < count; i++) put(String(at[i]).padStart(10, "0") + " 00000 n \n");
	put("trailer\n<< /Size " + count + " /Root 1 0 R >>\nstartxref\n" + start + "\n%%EOF\n");
	return new Blob(parts as BlobPart[], { type: "application/pdf" });
}

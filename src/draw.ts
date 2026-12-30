import { FONT } from "./font";
export type Layer = {
	type: string; x: number; y: number; w: number; h: number;
	color: string; t: number; text: string; size: number; rx?: boolean; ry?: boolean;
};
export const COVER = ["검게 가리기", "모자이크", "흐리게"];
export function wrap(g: any, text: string, max: number) {
	const lines: string[] = [];
	for (const row of text.split("\n")) {
		let line = "";
		for (const word of row.split(/(?<= )/)) {
			if (g.measureText(line + word).width <= max) {
				line += word;
				continue;
			}
			if (line.trim()) lines.push(line.trimEnd());
			line = "";
			for (const ch of word) {
				if (line && g.measureText(line + ch).width > max) {
					lines.push(line);
					line = "";
				}
				line += ch;
			}
		}
		lines.push(line.trimEnd());
	}
	return lines;
}
export function light(hex: string) {
	const n = parseInt(hex.slice(1), 16);
	return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) > 150;
}
/** 테두리를 둘러 어떤 배경에서도 읽히는 글자 */
export function outlined(g: any, text: string, x: number, y: number, size: number, color: string) {
	g.lineJoin = "round";
	g.lineWidth = size / 5;
	g.strokeStyle = light(color) ? "#17191c" : "#ffffff";
	g.strokeText(text, x, y);
	g.fillStyle = color;
	g.fillText(text, x, y);
}
export const block = (w: number, h: number) => Math.max(14, Math.round(Math.min(w, h) / 8));
export function drawLayers(g: any, layers: Layer[]) {
	let n = 0;
	for (const a of layers) {
		const { x, y, w, h, color, t, type } = a;
		if (type === "번호") n++;
		g.save();
		g.strokeStyle = g.fillStyle = color;
		g.lineWidth = t;
		g.lineCap = g.lineJoin = "round";
		if (type === "검게 가리기") {
			g.fillStyle = "#111111";
			g.fillRect(x, y, w, h);
		} else if (type === "모자이크" || type === "흐리게") {
			const k = block(w, h),
				c = new OffscreenCanvas(Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k)));
			c.getContext("2d")!.drawImage(g.canvas, x, y, w, h, 0, 0, c.width, c.height);
			g.imageSmoothingEnabled = type === "흐리게";
			g.imageSmoothingQuality = "high";
			g.drawImage(c, x, y, w, h);
		} else if (type === "박스") {
			g.beginPath();
			g.roundRect(x, y, w, h, Math.min(t * 2, w / 2, h / 2));
			g.stroke();
		} else if (type === "동그라미") {
			g.beginPath();
			g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7);
			g.stroke();
		} else if (type === "형광펜") {
			g.globalCompositeOperation = "multiply";
			g.fillStyle = "#ffe14a";
			g.fillRect(x, y, w, h);
		} else if (type === "화살표") {
			const x1 = a.rx ? x + w : x, y1 = a.ry ? y + h : y,
				x2 = a.rx ? x : x + w, y2 = a.ry ? y : y + h,
				len = Math.hypot(x2 - x1, y2 - y1), head = Math.min(t * 4.2, len * 0.6);
			g.translate(x2, y2);
			g.rotate(Math.atan2(y2 - y1, x2 - x1));
			g.beginPath();
			g.moveTo(-len, 0);
			g.lineTo(-head * 0.8, 0);
			g.stroke();
			g.beginPath();
			g.moveTo(0, 0);
			g.lineTo(-head, -head * 0.58);
			g.lineTo(-head, head * 0.58);
			g.closePath();
			g.fill();
		} else if (type === "번호") {
			const r = w / 2;
			g.beginPath();
			g.arc(x + r, y + r, r, 0, 7);
			g.fill();
			g.lineWidth = Math.max(1, r / 9);
			g.strokeStyle = "#ffffff";
			g.stroke();
			g.fillStyle = light(color) ? "#17191c" : "#ffffff";
			g.font = "bold " + r * 1.15 + "px " + FONT;
			g.textAlign = "center";
			g.textBaseline = "middle";
			g.fillText(String(n), x + r, y + r * 1.06);
		} else if (type === "글자") {
			g.font = "bold " + a.size + "px " + FONT;
			g.textBaseline = "top";
			a.text.split("\n").forEach((s, i) => {
				outlined(g, s, x, y + a.size * 0.12 + i * a.size * 1.3, a.size, color);
			});
		}
		g.restore();
	}
}

export type Crop = { rot: number; flip: boolean; tilt: number; ratio: number; x: number; y: number; w: number; h: number };
export const whole = (): Crop => ({ rot: 0, flip: false, tilt: 0, ratio: 0, x: 0, y: 0, w: 1, h: 1 });
/** 돌리고 뒤집은 크기 */
export const turnedSize = (w: number, h: number, c: Crop) => (c.rot % 2 ? [h, w] : [w, h]);
/** 돌리고 뒤집어 그린다. 살짝 기울일 때는 빈 귀퉁이가 생기지 않게 조금 키운다 */
export function drawTurned(g: any, src: any, w: number, h: number, c: Crop, k = 1) {
	const [W, H] = turnedSize(w, h, c), a = (c.tilt * Math.PI) / 180, s = Math.abs(Math.sin(a)), co = Math.cos(a), z = Math.max((W * co + H * s) / W, (W * s + H * co) / H);
	g.save();
	g.scale(k, k);
	g.beginPath();
	g.rect(0, 0, W, H);
	g.clip();
	g.translate(W / 2, H / 2);
	g.scale((c.flip ? -1 : 1) * z, z);
	g.rotate((c.flip ? -1 : 1) * a + ((c.flip ? -1 : 1) * c.rot * Math.PI) / 2);
	g.drawImage(src, -w / 2, -h / 2, w, h);
	g.restore();
}

import { imageSize } from "image-size";
const ok = ["jpg", "jpeg", "webp", "png", "gif", "bmp", "avif"];
export async function checkImage(f: Blob) {
	if (!f || f.size > 64 * 1024 ** 2) throw Error("사진 한 장은 64MB까지 쓸 수 있습니다.");
	let r: ReturnType<typeof imageSize>;
	try {
		r = imageSize(new Uint8Array(await f.slice(0, 2097152).arrayBuffer()));
	} catch {
		throw Error("열 수 없는 사진입니다. JPG나 PNG로 바꿔서 다시 골라 주세요.");
	}
	if (!r.width || !r.height || r.width * r.height > 40000000 || Math.max(r.width, r.height) > 30000)
		throw Error("사진이 너무 큽니다. 4천만 화소까지 쓸 수 있습니다.");
	if (!ok.includes(r.type || "")) throw Error("JPG, PNG, WebP 같은 사진 파일만 쓸 수 있습니다.");
}

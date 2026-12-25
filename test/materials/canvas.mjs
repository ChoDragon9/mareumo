// 시험 그림을 파일로 쓰기 위한 최소 PNG 쓰기 (시험 재료 전용)
import zlib from 'node:zlib'; import fs from 'node:fs'; import path from 'node:path';
export function writePng(file, img) {
  const { width: w, height: h, data } = img, raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(data.buffer, data.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return b; };
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 6;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
export const blank = (width, height) => ({ width, height, data: new Uint8Array(width * height * 4) });
export function set(img, x, y, c) { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= img.width || y >= img.height) return; const i = (y * img.width + x) * 4; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = c[3] ?? 255; }
export function blit(dst, src, dx, dy) { dx = Math.round(dx); dy = Math.round(dy); for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) { const i = (y * src.width + x) * 4, a = src.data[i + 3]; if (!a) continue; const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= dst.width || Y >= dst.height) continue; const j = (Y * dst.width + X) * 4, k = a / 255; for (let c = 0; c < 3; c++) dst.data[j + c] = src.data[i + c] * k + dst.data[j + c] * (1 - k); dst.data[j + 3] = Math.max(dst.data[j + 3], a); } }

// PNG 읽고 쓰기. Node에 든 압축 기능만 써요.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

/** 점마다 R, G, B, A 한 바이트씩 */
export interface Image { width: number; height: number; data: Uint8Array }

export class PngError extends Error {}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };

export const newImage = (width: number, height: number): Image => ({ width, height, data: new Uint8Array(width * height * 4) });

/** 파일 서명이 PNG인지 */
export const isPng = (buf: Uint8Array): boolean => buf.length >= 8 && SIGNATURE.equals(buf.subarray(0, 8));

export function encodePng(img: Image): Buffer {
  const { width: w, height: h, data } = img, raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(data.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const chunk = (type: string, body: Buffer) => {
    const b = Buffer.alloc(12 + body.length);
    b.writeUInt32BE(body.length, 0); b.write(type, 4, 'latin1'); body.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + body.length)) >>> 0, 8 + body.length);
    return b;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([SIGNATURE, chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export function decodePng(buf: Buffer): Image {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new PngError(`PNG가 아니에요${guessKind(buf)}`);
  let at = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, palette: Buffer | null = null, trns: Buffer | null = null, ended = false;
  const parts: Buffer[] = [];
  while (at + 12 <= buf.length) {
    const len = buf.readUInt32BE(at), name = buf.toString('latin1', at + 4, at + 8), body = buf.subarray(at + 8, at + 8 + len);
    if (body.length < len || at + 12 + len > buf.length) throw new PngError('파일이 중간에 잘렸어요');
    if (crc32(buf.subarray(at + 4, at + 8 + len)) >>> 0 !== buf.readUInt32BE(at + 8 + len)) throw new PngError(`파일이 깨졌어요 (${name} 부분)`);
    if (name === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); depth = body[8]; type = body[9]; interlace = body[12]; }
    else if (name === 'PLTE') palette = body; else if (name === 'tRNS') trns = body; else if (name === 'IDAT') parts.push(body);
    else if (name === 'IEND') { ended = true; break; }
    at += 12 + len;
  }
  if (!w || !h || !DEPTHS[type]?.includes(depth)) throw new PngError('머리 정보가 잘못됐어요');
  if (!ended || !parts.length) throw new PngError('파일이 중간에 잘렸어요');
  if (type === 3 && !palette) throw new PngError('색 목록이 없어요');
  if (w * h > 2 ** 28) throw new PngError(`그림이 너무 커요 (${w}×${h})`);
  let raw: Buffer;
  try { raw = inflateSync(Buffer.concat(parts)); } catch { throw new PngError('압축된 내용이 깨졌어요'); }

  const out = newImage(w, h), bits = CHANNELS[type] * depth, bpp = Math.max(1, bits >> 3);
  let pos = 0;
  const pass = (x0: number, y0: number, dx: number, dy: number) => {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy); if (pw <= 0 || ph <= 0) return;
    const stride = Math.ceil(pw * bits / 8); let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const filter = raw[pos], line = new Uint8Array(raw.subarray(pos + 1, pos + 1 + stride)); pos += stride + 1;
      if (line.length < stride) throw new PngError('그림 내용이 모자라요');
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        if (filter === 1) line[i] += a; else if (filter === 2) line[i] += b; else if (filter === 3) line[i] += (a + b) >> 1;
        else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        else if (filter !== 0) throw new PngError('그림 내용이 깨졌어요');
      }
      prev = line;
      for (let x = 0; x < pw; x++) put(line, x, ((y0 + y * dy) * w + x0 + x * dx) * 4);
    }
  };
  const sample = (line: Uint8Array, i: number): number => {
    if (depth === 8) return line[i]; if (depth === 16) return line[i * 2];
    return (line[(i * depth) >> 3] >> (8 - depth - ((i * depth) & 7))) & ((1 << depth) - 1);
  };
  const wide = (line: Uint8Array, i: number): number => (depth === 16 ? (line[i * 2] << 8) | line[i * 2 + 1] : sample(line, i));
  const D = out.data;
  const put = (line: Uint8Array, x: number, o: number) => {
    if (type === 3) { const i = sample(line, x); D[o] = palette![i * 3]; D[o + 1] = palette![i * 3 + 1]; D[o + 2] = palette![i * 3 + 2]; D[o + 3] = trns && i < trns.length ? trns[i] : 255; return; }
    const c = CHANNELS[type], s = x * c;
    if (type === 0 || type === 4) { const v = depth < 8 ? sample(line, s) * 255 / ((1 << depth) - 1) : sample(line, s); D[o] = D[o + 1] = D[o + 2] = v; D[o + 3] = type === 4 ? sample(line, s + 1) : trns && wide(line, s) === trns.readUInt16BE(0) ? 0 : 255; return; }
    D[o] = sample(line, s); D[o + 1] = sample(line, s + 1); D[o + 2] = sample(line, s + 2);
    D[o + 3] = type === 6 ? sample(line, s + 3) : trns && [0, 1, 2].every(k => wide(line, s + k) === trns!.readUInt16BE(k * 2)) ? 0 : 255;
  };
  if (interlace) for (const p of [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]) pass(p[0], p[1], p[2], p[3]);
  else pass(0, 0, 1, 1);
  return out;
}

function guessKind(b: Buffer): string {
  if (b[0] === 0xff && b[1] === 0xd8) return ' (JPEG 그림이에요. JPEG는 투명한 배경을 담지 못하니 PNG나 WebP로 다시 받아 주세요)';
  if (b.toString('latin1', 0, 3) === 'GIF') return ' (GIF 그림이에요. PNG나 WebP로 바꿔 주세요)';
  return '';
}

export const readPng = (file: string): Image => decodePng(readFileSync(file));
export function writePng(file: string, img: Image): void { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, encodePng(img)); }

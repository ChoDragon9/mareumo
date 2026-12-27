// WebP 그림 읽기. RIFF 조각(VP8X·ALPH·VP8 ·VP8L)을 보고 손실(VP8)은 vp8.ts로, 무손실(VP8L)과 알파는 vp8l.ts로 풀어요.
// 규격: WebP Container Specification. 해독 절차는 termdom(bikeshaving/termdom, MIT, Copyright (c) 2026 Brian Kim)의 imagecodecs.ts를 바탕으로 mareumo에 맞게 옮겼어요 (문서/2026-12-27_WebP_읽기.md).
import type { Image } from './png.ts';
import { MAX_PIXELS, decodeVp8lChunk, decodeVp8lImage, LosslessBits } from './vp8l.ts';
import { decodeVp8 } from './vp8.ts';
import { WebpError } from './webp-error.ts';

export { WebpError };

const u24 = (d: Uint8Array, at: number): number => d[at] | (d[at + 1] << 8) | (d[at + 2] << 16);
const u32 = (d: Uint8Array, at: number): number => (u24(d, at) | (d[at + 3] << 24)) >>> 0;

/** 파일 서명이 WebP인지 */
export const isWebp = (buf: Uint8Array): boolean => buf.length >= 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50;

/** WebP 파일 전체를 읽어 RGBA 그림으로 돌려줘요. 움직이는 WebP(ANIM/ANMF)는 아직 못 읽어요 */
export function decodeWebp(buf: Uint8Array): Image {
  if (!isWebp(buf)) throw new WebpError('WebP 파일이 아니에요');
  const declared = u32(buf, 4);
  if (declared + 8 > buf.length) throw new WebpError('파일이 중간에 잘렸어요');
  const end = 8 + declared;
  let alpha: Uint8Array | null = null, canvasW = 0, canvasH = 0;
  for (let at = 12; at + 8 <= end;) {
    const tag = String.fromCharCode(buf[at], buf[at + 1], buf[at + 2], buf[at + 3]), size = u32(buf, at + 4), bodyStart = at + 8, body = buf.subarray(bodyStart, bodyStart + size);
    if (!(size <= end - bodyStart) || body.length < size) throw new WebpError('파일이 중간에 잘렸어요');
    at = bodyStart + size + (size & 1);
    if (tag === 'VP8X' && size >= 10) {
      canvasW = u24(body, 4) + 1; canvasH = u24(body, 7) + 1;
      if (canvasW * canvasH > MAX_PIXELS) throw new WebpError(`그림이 너무 커요 (${canvasW}×${canvasH})`);
    } else if (tag === 'ALPH' && size > 0) alpha = body;
    else if (tag === 'ANIM' || tag === 'ANMF') throw new WebpError('움직이는 WebP는 아직 못 읽어요. 첫 장면을 PNG로 꺼내 주세요');
    else if (tag === 'VP8L') return decodeVp8lChunk(body);
    else if (tag === 'VP8 ') {
      const img = decodeVp8(body);
      if (alpha) { const values = decodeAlpha(alpha, img.width, img.height); for (let i = 0; i < values.length; i++) img.data[i * 4 + 3] = values[i]; }
      return img;
    }
  }
  throw new WebpError('WebP 안에 그림 조각(VP8, VP8L)이 없어요');
}

/** 손실 그림의 알파 조각. 압축하지 않았거나(method 0) 무손실 그림의 초록 채널로 담겼어요(method 1). 그 뒤 이웃과의 차이를 되돌려요 */
function decodeAlpha(chunk: Uint8Array, width: number, height: number): Uint8Array {
  const method = chunk[0] & 3, filter = (chunk[0] >> 2) & 3;
  // 앞에 붙은 두 비트(preprocessing)는 값이 어떻게 줄었는지 알려 주는 참고용이라 해독에는 쓰지 않아요
  let alpha: Uint8Array;
  if (method === 0) {
    if (chunk.length - 1 < width * height) throw new WebpError('알파 데이터가 그림보다 짧아요');
    alpha = chunk.slice(1, 1 + width * height);
  } else if (method === 1) {
    const argb = decodeVp8lImage(new LosslessBits(chunk.subarray(1)), width, height);
    alpha = new Uint8Array(argb.length);
    for (let i = 0; i < argb.length; i++) alpha[i] = argb[i] >> 8;
  } else throw new WebpError('이 방식으로 압축한 알파는 못 읽어요');
  if (filter === 0) return alpha;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x; let predicted: number;
    if (y === 0) predicted = x === 0 ? 0 : alpha[i - 1];
    else if (x === 0) predicted = alpha[i - width];
    else if (filter === 1) predicted = alpha[i - 1];
    else if (filter === 2) predicted = alpha[i - width];
    else { const v = alpha[i - 1] + alpha[i - width] - alpha[i - width - 1]; predicted = v < 0 ? 0 : v > 255 ? 255 : v; }
    alpha[i] += predicted;
  }
  return alpha;
}

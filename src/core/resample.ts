// 그림을 늘리거나 돌려요. 점 하나를 작은 점 16개로 나눠 원래 그림에서 읽고, 투명한 점의 색이 섞이지 않게 투명도를 곱해서 평균 내요.
import type { Pixels } from './outline.ts';

/** back(x, y): 새 그림의 자리 → 원래 그림의 자리 */
export function warp(src: Pixels, width: number, height: number, back: (x: number, y: number) => [number, number], fill: [number, number, number, number] = [0, 0, 0, 0]): Pixels {
  const out = { width, height, data: new Uint8Array(width * height * 4) }, N = 4;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const [u, v] = back(x + (i + 0.5) / N, y + (j + 0.5) / N), X = Math.floor(u), Y = Math.floor(v);
      if (X < 0 || Y < 0 || X >= src.width || Y >= src.height) { r += fill[0] * fill[3]; g += fill[1] * fill[3]; b += fill[2] * fill[3]; a += fill[3]; continue; }
      const s = (Y * src.width + X) * 4, w = src.data[s + 3]; r += src.data[s] * w; g += src.data[s + 1] * w; b += src.data[s + 2] * w; a += w;
    }
    if (a) { const o = (y * width + x) * 4; out.data[o] = Math.round(r / a); out.data[o + 1] = Math.round(g / a); out.data[o + 2] = Math.round(b / a); out.data[o + 3] = Math.round(a / (N * N)); }
  }
  return out;
}

export function scaleY(src: Pixels, by: number): Pixels { const h = Math.max(1, Math.round(src.height * by)); return warp(src, src.width, h, (x, y) => [x, y * src.height / h]); }

/** 시계 방향으로 degrees만큼 돌리고, 잘리지 않게 그림을 키워요. */
export function rotate(src: Pixels, degrees: number, fill?: [number, number, number, number]): Pixels {
  const r = degrees * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), w = Math.ceil(src.width * Math.abs(c) + src.height * Math.abs(s)), h = Math.ceil(src.width * Math.abs(s) + src.height * Math.abs(c));
  return warp(src, w, h, (x, y) => { const X = x - w / 2, Y = y - h / 2; return [X * c + Y * s + src.width / 2, -X * s + Y * c + src.height / 2]; }, fill);
}

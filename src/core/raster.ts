// 물체를 점으로 찍기. 참값 그림과 덮어 그린 그림이 같은 규칙을 쓰도록 물체마다 한 번만 찍어 두고 함께 써요 (나2).
import { EPS, eyeDir, toScreen, toTile, type Grid } from './coords.ts';
import { isFlat, type Box } from './occlude.ts';

/** 화면의 한 조각. depth는 눈 쪽으로 얼마나 가까운지예요 (클수록 앞). 비어 있는 점은 -Infinity */
export interface Layer { x: number; y: number; w: number; h: number; rgba: Uint8Array; depth: Float64Array }
export interface Rect { x: number; y: number; w: number; h: number }
export type RGB = [number, number, number];

export function screenRect(g: Grid, boxes: Box[]): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) for (const x of [b.lo[0], b.hi[0]]) for (const y of [b.lo[1], b.hi[1]]) for (const z of [b.lo[2], b.hi[2]]) {
    const [sx, sy] = toScreen(g, x, y, z); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  x0 = Math.floor(x0); y0 = Math.floor(y0); return { x: x0, y: y0, w: Math.ceil(x1) - x0, h: Math.ceil(y1) - y0 };
}

/** 점의 가운데를 지나는 보는 선이 상자를 지나는지, 어디로 나오는지 계산해서 찍어요. */
export function drawBoxes(g: Grid, boxes: Box[], color: RGB): Layer {
  const r = screenRect(g, boxes), L: Layer = { ...r, rgba: new Uint8Array(r.w * r.h * 4), depth: new Float64Array(r.w * r.h).fill(-Infinity) }, d = eyeDir(g);
  const unit = [g.W / 2, g.W / 2, g.zPx]; // 모서리 선의 굵기를 화면 1픽셀쯤으로 맞추는 값
  for (const b of boxes) {
    const q = screenRect(g, [b]), flat = isFlat(b);
    for (let py = q.y; py < q.y + q.h; py++) for (let px = q.x; px < q.x + q.w; px++) {
      const p = toTile(g, px + 0.5, py + 0.5); let lo = -Infinity, hi = Infinity, face = 2;
      for (let i = 0; i < 3; i++) {
        // 납작한 그림은 두께가 없어서 윗면 하나만 봐요. 같은 높이의 윗면 위에 놓였을 때 앞에 보이도록 아주 조금(소수 오차보다 작게) 띄워요
        if (flat && i === 2) { const t = (b.hi[2] - p[2]) / d[2] + EPS / 10; if (t < lo || t >= hi) { hi = -Infinity; break; } lo = -Infinity; hi = t; face = 2; continue; }
        if (d[i] === 0) { if (p[i] <= b.lo[i] || p[i] >= b.hi[i]) { hi = -Infinity; break; } continue; }
        lo = Math.max(lo, (b.lo[i] - p[i]) / d[i]); const t = (b.hi[i] - p[i]) / d[i]; if (t < hi) { hi = t; face = i; }
      }
      if (!(hi - lo > EPS)) continue;
      const i = (py - r.y) * r.w + px - r.x; if (hi <= L.depth[i]) continue;
      L.depth[i] = hi;
      let shade = face === 2 ? 1 : face === 1 ? 0.8 : 0.62;
      for (let k = 0; k < 3; k++) if (k !== face) { const v = p[k] + d[k] * hi; if (Math.min(v - b.lo[k], b.hi[k] - v) * unit[k] < 0.8) shade *= 0.72; }
      L.rgba[i * 4] = color[0] * shade; L.rgba[i * 4 + 1] = color[1] * shade; L.rgba[i * 4 + 2] = color[2] * shade; L.rgba[i * 4 + 3] = 255;
    }
  }
  return L;
}

export function unionRect(rects: Rect[]): Rect {
  const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y));
  return { x, y, w: Math.max(...rects.map(r => r.x + r.w)) - x, h: Math.max(...rects.map(r => r.y + r.h)) - y };
}

/** 순서대로 덮어 그려요. 반투명한 점은 섞어요. */
export function paint(view: Rect, layers: Layer[]): Uint8Array {
  const out = new Uint8Array(view.w * view.h * 4);
  for (const L of layers) for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const i = (y * L.w + x) * 4, a = L.rgba[i + 3]; if (!a) continue;
    const X = x + L.x - view.x, Y = y + L.y - view.y; if (X < 0 || Y < 0 || X >= view.w || Y >= view.h) continue;
    const o = (Y * view.w + X) * 4;
    if (a === 255) { out[o] = L.rgba[i]; out[o + 1] = L.rgba[i + 1]; out[o + 2] = L.rgba[i + 2]; out[o + 3] = 255; continue; }
    const s = a / 255, b = out[o + 3] / 255, t = s + b * (1 - s);
    for (let k = 0; k < 3; k++) out[o + k] = Math.round((L.rgba[i + k] * s + out[o + k] * b * (1 - s)) / t);
    out[o + 3] = Math.round(t * 255);
  }
  return out;
}

/** 점마다 가장 앞에 있는 것을 고른 참값 그림. 깊이가 있는 층(상자로 그린 것)만 넣어요. */
export function truth(view: Rect, layers: Layer[]): Uint8Array {
  const out = new Uint8Array(view.w * view.h * 4), best = new Float64Array(view.w * view.h).fill(-Infinity);
  for (const L of layers) for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const i = y * L.w + x; if (L.depth[i] === -Infinity) continue;
    const o = (y + L.y - view.y) * view.w + x + L.x - view.x; if (L.depth[i] <= best[o]) continue;
    best[o] = L.depth[i]; out.set(L.rgba.subarray(i * 4, i * 4 + 4), o * 4);
  }
  return out;
}

export function countDiff(a: Uint8Array, b: Uint8Array): number {
  let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) n++;
  return n;
}

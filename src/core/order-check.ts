// 장면 하나의 앞뒤 순서를 풀고, 직접 그려서 참값과 견주고, 상자로는 알 수 없는 겹침을 찾아요 (나1~나5, 나8, 나9).
import type { Grid } from './coords.ts';
import type { Box } from './occlude.ts';
import { anchorPoint, solveOrder, type OrderResult } from './order.ts';
import { countDiff, drawBoxes, paint, truth, unionRect, type Layer, type RGB, type Rect } from './raster.ts';

export interface Placed { id: string; boxes: Box[]; sprite?: { anchor: [number, number]; image: { width: number; height: number; data: Uint8Array } } }
export interface Unsure { a: string; b: string; pixels: number; from: string[] }
export interface Drawn { view: Rect; layers: Map<string, Layer>; boxLayers: Map<string, Layer>; truth: Uint8Array }

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function hue(i: number): RGB {
  const h = (i * 137.508) % 360, s = 0.55, l = 0.62 - (i % 3) * 0.07, a = s * Math.min(l, 1 - l);
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}

/** 그림의 anchor 픽셀이 상자의 앞 꼭짓점에 오게 놓아요. */
export function placeSprite(g: Grid, o: Placed): Layer {
  const s = o.sprite!, [ax, ay] = anchorPoint(g, o.boxes), { width: w, height: h, data } = s.image;
  return { x: Math.round(ax - s.anchor[0]), y: Math.round(ay - s.anchor[1]), w, h, rgba: data, depth: new Float64Array(0) };
}

export function drawAll(g: Grid, objects: Placed[], colorKey: (id: string) => string = id => id): Drawn {
  const sorted = [...objects].sort((a, b) => cmp(a.id, b.id)), layers = new Map<string, Layer>(), boxLayers = new Map<string, Layer>();
  const keys = [...new Set(sorted.map(o => colorKey(o.id)))];
  sorted.forEach(o => { const L = drawBoxes(g, o.boxes, hue(keys.indexOf(colorKey(o.id)))); boxLayers.set(o.id, L); layers.set(o.id, o.sprite ? placeSprite(g, o) : L); });
  const view = unionRect([...layers.values(), ...boxLayers.values()]);
  return { view, layers, boxLayers, truth: truth(view, [...boxLayers.values()]) };
}

/** 나2: 순서대로 덮어 그린 상자 그림이 참값과 몇 점이나 다른지 */
export const paintDiff = (d: Drawn, order: string[]): number => countDiff(paint(d.view, order.map(id => d.boxLayers.get(id)!)), d.truth);

/** 나8: 상자 윤곽 밖으로 나온 그림이, 가림 관계가 없는 다른 물체와 겹치는 곳 */
export function findUnsure(objects: Placed[], d: Drawn, r: OrderResult): Unsure[] {
  const ids = objects.map(o => o.id).sort(cmp), known = new Set<string>(), out: Unsure[] = [];
  const pairKey = (a: string, b: string) => (cmp(a, b) < 0 ? `${a}\0${b}` : `${b}\0${a}`);
  for (const p of r.pairs) known.add(pairKey(p.back, p.front));
  for (const [a, b] of r.overlaps) known.add(pairKey(a, b));
  const hasSprite = new Set(objects.filter(o => o.sprite).map(o => o.id));
  const inBox = (id: string, X: number, Y: number): boolean => { const L = d.boxLayers.get(id)!, x = X - L.x, y = Y - L.y; return x >= 0 && y >= 0 && x < L.w && y < L.h && L.depth[y * L.w + x] !== -Infinity; };
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = ids[i], b = ids[j]; if ((!hasSprite.has(a) && !hasSprite.has(b)) || known.has(pairKey(a, b))) continue;
    const A = d.layers.get(a)!, B = d.layers.get(b)!, x0 = Math.max(A.x, B.x), x1 = Math.min(A.x + A.w, B.x + B.w), y0 = Math.max(A.y, B.y), y1 = Math.min(A.y + A.h, B.y + B.h);
    let n = 0; const from = new Set<string>();
    for (let Y = y0; Y < y1; Y++) for (let X = x0; X < x1; X++) {
      if (!A.rgba[((Y - A.y) * A.w + X - A.x) * 4 + 3] || !B.rgba[((Y - B.y) * B.w + X - B.x) * 4 + 3]) continue;
      const outA = !inBox(a, X, Y), outB = !inBox(b, X, Y); if (!outA && !outB) continue;
      n++; if (outA) from.add(a); if (outB) from.add(b);
    }
    if (n) out.push({ a, b, pixels: n, from: [...from].sort(cmp) });
  }
  return out;
}

export interface OrderReport extends OrderResult { verdict: '합격' | '불합격' | '확인 필요'; unsure: Unsure[]; diffPixels: number | null; drawn: Drawn }

export function checkOrder(g: Grid, objects: Placed[]): OrderReport {
  const r = solveOrder(g, objects), drawn = drawAll(g, objects), unsure = findUnsure(objects, drawn, r);
  const failed = r.knots.length > 0 || r.overlaps.length > 0;
  return { ...r, unsure, drawn, diffPixels: r.order && !r.overlaps.length ? paintDiff(drawn, r.order) : null, verdict: failed ? '불합격' : unsure.length ? '확인 필요' : '합격' };
}

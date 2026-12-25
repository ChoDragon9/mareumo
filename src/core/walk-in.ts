// 사람을 바닥에 세워 보고, 어떤 순서로도 못 그리게 되는 자리를 찾아요 (기준표 나10).
// 훑지 않고 정확히 풀어요. 사람과 상자의 앞뒤가 바뀌는 자리는 x가 일정한 선, y가 일정한 선, x - y가 일정한 선뿐이라
// 이 선들로 바닥을 나누면 한 조각 안에서는 답이 같아요. 조각마다 한 자리만 세워 보면 빠짐이 없어요.
import { EPS, eyeDir, type Grid, type Vec3 } from './coords.ts';
import { bounds, boxesOverlap, boxHides, type Box } from './occlude.ts';
import { solveOrder, type Thing } from './order.ts';

/** 바닥의 한 조각: x와 y의 범위, 그리고 x - y의 범위 */
export interface Patch { x: [number, number]; y: [number, number]; diag: [number, number] }
export interface BadSpot { /** 사람이 선 자리의 가운데 */ at: [number, number]; /** 사람과 물고 물린 물체들 */ with: string[]; patch: Patch; /** 조각의 넓이(칸) */ area: number }
export interface WalkIn { size: Vec3; checked: number; bad: BadSpot[] }

export const standAt = (x: number, y: number, size: Vec3): Box => ({ lo: [x - size[0] / 2, y - size[1] / 2, 0], hi: [x + size[0] / 2, y + size[1] / 2, size[2]] });

/** 물체끼리의 앞뒤 관계를 미리 풀어 두고, 사람 하나를 끼웠을 때 순환이 생기는지 빠르게 답하는 함수를 만들어요. near를 주면 그 물체들만 봐요. */
export function makeSpotTester(g: Grid, things: Thing[], size: Vec3): (x: number, y: number, near?: number[]) => 'blocked' | string[] {
  const d = eyeDir(g), at = new Map(things.map((t, i) => [t.id, i])), n = things.length, after: number[][] = things.map(() => []), before: number[][] = things.map(() => []);
  for (const p of solveOrder(g, things).pairs) { after[at.get(p.back)!].push(at.get(p.front)!); before[at.get(p.front)!].push(at.get(p.back)!); }
  const reach = (from: number[], next: number[][]): Uint8Array => { const seen = new Uint8Array(n), stack = [...from]; for (const i of from) seen[i] = 1; while (stack.length) for (const j of next[stack.pop()!]) if (!seen[j]) { seen[j] = 1; stack.push(j); } return seen; };
  const around = things.map(t => bounds(t.boxes)), all = things.map((_, i) => i);
  return (x, y, near = all) => {
    const me = standAt(x, y, size), hiddenByMe: number[] = [], hidingMe: number[] = [];
    for (const i of near) {
      if (!boxHides(me, around[i], d) && !boxHides(around[i], me, d)) continue;
      let a = false, b = false;
      for (const q of things[i].boxes) { if (boxesOverlap(me, q)) return 'blocked'; if (!a && boxHides(me, q, d)) a = true; if (!b && boxHides(q, me, d)) b = true; }
      if (a) hiddenByMe.push(i); if (b) hidingMe.push(i);
    }
    if (!hiddenByMe.length || !hidingMe.length) return [];
    // 나를 가리는 것에서 출발해 앞으로만 가다가, 내가 가리는 것에 닿으면 순환이에요
    const forward = reach(hidingMe, after); if (!hiddenByMe.some(i => forward[i])) return [];
    const backward = reach(hiddenByMe, before), out: string[] = [];
    for (let i = 0; i < n; i++) if (forward[i] && backward[i]) out.push(things[i].id);
    return out.sort((p, q) => (p < q ? -1 : 1));
  };
}

interface Zone { x: [number, number]; y: [number, number]; diag: [number, number]; xs: number[]; ys: number[] }
/** 상자 하나와 사람의 앞뒤가 바뀔 수 있는 선들과, 그 선들이 뜻을 가지는 범위 */
function zoneOf(b: Box, size: Vec3, d: Vec3): Zone {
  const [a, w, h] = size, up = b.hi[2] / d[2], down = Math.max(0, (h - b.lo[2]) / d[2]);
  const lines = (lo: number, hi: number, half: number, moves: boolean) => (moves ? [lo - half - up, lo - half, hi + half, hi + half + down] : [lo - half, hi + half]);
  const xs = lines(b.lo[0], b.hi[0], a / 2, d[0] !== 0), ys = lines(b.lo[1], b.hi[1], w / 2, d[1] !== 0);
  const diag: [number, number] = d[0] !== 0 ? [b.lo[0] - a / 2 - b.hi[1] - w / 2, b.hi[0] + a / 2 - b.lo[1] + w / 2] : [-Infinity, Infinity];
  return { x: [xs[0], xs[xs.length - 1]], y: [ys[0], ys[ys.length - 1]], diag, xs, ys };
}

const tidy = (v: number[]) => { v.sort((p, q) => p - q); return v.filter((q, i) => !i || q - v[i - 1] > EPS); };
const WINDOW = 2; // 바닥을 이만한 칸씩 나눠, 가까운 물체의 선만 써요. 답은 같고 큰 지도에서 빨라져요

/** 바닥을 조각으로 나눠 조각마다 한 번씩 불러요. false를 돌려주면 멈춰요. area는 바닥 범위 */
export function eachPatch(g: Grid, things: Thing[], size: Vec3, area: { x: [number, number]; y: [number, number] }, visit: (x: number, y: number, near: number[], patch: Patch) => boolean | void): void {
  const d = eyeDir(g), zones = things.map(t => t.boxes.map(b => zoneOf(b, size, d)));
  const cross = (p: [number, number], q: [number, number]) => p[0] < q[1] + EPS && q[0] < p[1] + EPS;
  // 아주 넓은 바닥이면 물체와 관계가 있을 수 있는 창만 들러요
  const nx = Math.ceil((area.x[1] - area.x[0]) / WINDOW - EPS), ny = Math.ceil((area.y[1] - area.y[0]) / WINDOW - EPS), rooms = new Map<number, number[]>();
  const span = (z: [number, number], from: number, n: number) => [Math.max(0, Math.floor((z[0] - from) / WINDOW - EPS)), Math.min(n - 1, Math.floor((z[1] - from) / WINDOW + EPS))];
  zones.forEach((list, i) => { for (const z of list) { const [a, b] = span(z.x, area.x[0], nx), [c, e] = span(z.y, area.y[0], ny); for (let j = c; j <= e; j++) for (let k = a; k <= b; k++) { const key = j * nx + k, has = rooms.get(key); if (!has) rooms.set(key, [i]); else if (has[has.length - 1] !== i) has.push(i); } } });
  const keys = nx * ny <= 20000 ? Array.from({ length: nx * ny }, (_, i) => i) : [...rooms.keys()].sort((a, b) => a - b);
  for (const key of keys) {
    const X = area.x[0] + (key % nx) * WINDOW, Y = area.y[0] + Math.floor(key / nx) * WINDOW;
    const wx: [number, number] = [X, Math.min(X + WINDOW, area.x[1])], wy: [number, number] = [Y, Math.min(Y + WINDOW, area.y[1])], wd: [number, number] = [wx[0] - wy[1], wx[1] - wy[0]];
    const near: number[] = [], xs = [...wx], ys = [...wy], ds: number[] = [];
    for (const i of rooms.get(key) ?? []) { let any = false; for (const z of zones[i]) { if (!cross(z.x, wx) || !cross(z.y, wy) || !cross(z.diag, wd)) continue; any = true; for (const v of z.xs) if (v > wx[0] && v < wx[1]) xs.push(v); for (const v of z.ys) if (v > wy[0] && v < wy[1]) ys.push(v); for (const v of z.diag) if (v > wd[0] && v < wd[1]) ds.push(v); } if (any) near.push(i); }
    const spans = (raw: number[]): [number, number][] => {
      // 사람 폭에 딱 맞는 길은 폭이 0인 조각이에요. 선이 둘 이상 포개진 자리는 따로 세워 봐요
      const all = [...raw].sort((p, q) => p - q), v = tidy([...raw]), out: [number, number][] = [];
      for (let i = 0; i < v.length; i++) { let n = 0; for (const q of all) if (Math.abs(q - v[i]) <= EPS) n++; if (n > 1) { let s = 0, c = 0; for (const q of all) if (Math.abs(q - v[i]) <= EPS) { s += q; c++; } out.push([s / c, s / c]); } if (i + 1 < v.length) out.push([v[i], v[i + 1]]); }
      return out;
    };
    const xi = spans(xs), yi = spans(ys), di = tidy(ds);
    for (const b of yi) for (const a of xi) {
      const lo = a[0] - b[1], hi = a[1] - b[0], cuts = [lo, ...di.filter(v => v > lo + EPS && v < hi - EPS), hi];
      for (let k = 0; k + 1 < cuts.length; k++) {
        const m = (cuts[k] + cuts[k + 1]) / 2, x0 = Math.max(a[0], b[0] + m), x1 = Math.min(a[1], b[1] + m), x = (x0 + x1) / 2;
        if (visit(x, x - m, near, { x: a, y: b, diag: [cuts[k], cuts[k + 1]] }) === false) return;
      }
    }
  }
}

export const floorArea = (things: Thing[]): { x: [number, number]; y: [number, number] } => { const b = bounds(things.flatMap(t => t.boxes)); return { x: [Math.floor(b.lo[0]) - 1, Math.ceil(b.hi[0]) + 1], y: [Math.floor(b.lo[1]) - 1, Math.ceil(b.hi[1]) + 1] }; };

/** 조각의 넓이: 네모에서 대각선 띠 밖을 뺀 것 */
export function patchArea(p: Patch): number {
  const w = p.x[1] - p.x[0], h = p.y[1] - p.y[0]; if (w <= 0 || h <= 0) return 0;
  // x - y <= c 인 부분의 넓이
  const below = (c: number) => { const s = c - (p.x[0] - p.y[1]); if (s <= 0) return 0; const tri = (v: number) => (v > 0 ? v * v / 2 : 0); return Math.min(w * h, tri(s) - tri(s - w) - tri(s - h) + tri(s - w - h)); };
  return below(p.diag[1]) - below(p.diag[0]);
}

export function walkIn(g: Grid, things: Thing[], size: Vec3, opts: { area?: { x: [number, number]; y: [number, number] }; firstOnly?: boolean; only?: (x: number, y: number) => boolean } = {}): WalkIn {
  const test = makeSpotTester(g, things, size), bad: BadSpot[] = []; let checked = 0;
  eachPatch(g, things, size, opts.area ?? floorArea(things), (x, y, near, patch) => {
    const r = test(x, y, near); if (r === 'blocked' || (opts.only && !opts.only(x, y))) return; checked++;
    if (r.length) { bad.push({ at: [x, y], with: r, patch, area: patchArea(patch) }); if (opts.firstOnly) return false; }
  });
  return { size, checked, bad };
}

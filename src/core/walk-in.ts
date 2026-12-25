// 사람을 바닥 자리마다 세워 보고, 어떤 순서로도 못 그리게 되는 자리를 찾아요 (기준표 나10)
import { EPS, eyeDir, type Grid, type Vec3 } from './coords.ts';
import { bounds, boxesOverlap, boxHides, type Box } from './occlude.ts';
import { solveOrder, type Thing } from './order.ts';

export interface BadSpot { /** 사람이 선 자리의 가운데 */ at: [number, number]; /** 사람과 물고 물린 물체들 */ with: string[] }
export interface WalkIn { size: Vec3; step: number; checked: number; bad: BadSpot[] }

export const standAt = (x: number, y: number, size: Vec3): Box => ({ lo: [x - size[0] / 2, y - size[1] / 2, 0], hi: [x + size[0] / 2, y + size[1] / 2, size[2]] });

/** 세워 볼 자리의 가운데 좌표들. 간격은 사람 폭의 절반 이하이고, 물체에 딱 붙어 선 자리도 넣어요. */
export function spots(things: Thing[], size: Vec3, limit = 250000): { xs: number[]; ys: number[]; step: number } {
  const b = bounds(things.flatMap(t => t.boxes)), n = Math.max(2, Math.ceil(2 / Math.min(size[0], size[1]) - EPS)), step = 1 / n;
  const axis = (k: 0 | 1, flush: boolean) => {
    const lo = Math.floor(b.lo[k]) - 1, hi = Math.ceil(b.hi[k]) + 1, out: number[] = [];
    for (let i = 0; i <= (hi - lo) * n; i++) out.push(lo + i / n);
    if (flush) for (const t of things) for (const q of t.boxes) out.push(q.hi[k] + size[k] / 2, q.lo[k] - size[k] / 2);
    out.sort((p, q) => p - q); return out.filter((v, i) => !i || v - out[i - 1] > EPS);
  };
  let xs = axis(0, true), ys = axis(1, true); if (xs.length * ys.length > limit) { xs = axis(0, false); ys = axis(1, false); }
  return { xs, ys, step };
}

/** 물체끼리의 앞뒤 관계를 미리 풀어 두고, 사람 하나를 끼웠을 때 순환이 생기는지 빠르게 답하는 함수를 만들어요. */
export function makeSpotTester(g: Grid, things: Thing[], size: Vec3): (x: number, y: number) => 'blocked' | string[] {
  const d = eyeDir(g), at = new Map(things.map((t, i) => [t.id, i])), n = things.length, after: number[][] = things.map(() => []), before: number[][] = things.map(() => []);
  for (const p of solveOrder(g, things).pairs) { after[at.get(p.back)!].push(at.get(p.front)!); before[at.get(p.front)!].push(at.get(p.back)!); }
  const reach = (from: number[], next: number[][]): Uint8Array => { const seen = new Uint8Array(n), stack = [...from]; for (const i of from) seen[i] = 1; while (stack.length) for (const j of next[stack.pop()!]) if (!seen[j]) { seen[j] = 1; stack.push(j); } return seen; };
  const around = things.map(t => bounds(t.boxes));
  return (x, y) => {
    const me = standAt(x, y, size), hiddenByMe: number[] = [], hidingMe: number[] = [];
    for (let i = 0; i < n; i++) {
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

export function walkIn(g: Grid, things: Thing[], size: Vec3): WalkIn {
  const { xs, ys, step } = spots(things, size), test = makeSpotTester(g, things, size), bad: BadSpot[] = []; let checked = 0;
  for (const y of ys) for (const x of xs) { const r = test(x, y); if (r === 'blocked') continue; checked++; if (r.length) bad.push({ at: [x, y], with: r }); }
  return { size, step, checked, bad };
}

// 물고 물린 배치를 풀기 위해 자를 물체와 자를 곳을 찾아요 (기준표 나6, 나10).
// 자르면 가림 관계는 줄기만 해요. 그래서 새 묶음은 원래 묶음 안에서만 생기고, 묶음마다 따로 풀 수 있어요.
// 끝나는 까닭: 자를 면은 칸 경계와 다른 물체의 면뿐이라 개수가 정해져 있고, 다 자르면 남는 것은 한 격자의 칸들이라 늘 순서가 있어요.
import { EPS, type Grid, type Vec3 } from './coords.ts';
import type { Box } from './occlude.ts';
import { solveOrder, type Thing } from './order.ts';
import { makeSpotTester, standAt, type WalkIn } from './walk-in.ts';

export interface Piece { id: string; owner: string; boxes: Box[] }
export interface Cut {
  owner: string;
  /** boxes: 나눠 적은 상자끼리 떼기. plane: 상자 하나를 면으로 자르기 */
  kind: 'boxes' | 'plane';
  /** plane일 때 자르는 축과 자리 (장면 좌표, 칸) */
  axis?: 'x' | 'y' | 'z'; at?: number;
}
export interface CutPlan { cuts: Cut[]; pieces: Piece[]; order: string[] }

/** locked는 자르면 안 되는 것 (세워 본 사람) */
interface Part { owner: string; boxes: Box[]; locked?: boolean }
const AXES = ['x', 'y', 'z'] as const;
const inside = (v: number, b: Box, k: number) => v - b.lo[k] > EPS && b.hi[k] - v > EPS;
const name = (parts: Part[]): Thing[] => parts.map((p, i) => ({ id: `${p.owner}\0${String(i).padStart(6, '0')}`, boxes: p.boxes }));
const whole = (n: number) => Math.abs(n - Math.round(n)) <= EPS;

function slice(b: Box, k: number, v: number): [Box, Box] {
  const a: Box = { lo: [...b.lo] as Vec3, hi: [...b.hi] as Vec3 }, c: Box = { lo: [...b.lo] as Vec3, hi: [...b.hi] as Vec3 }; a.hi[k] = v; c.lo[k] = v; return [a, c];
}

/** 붙여서 다시 상자 하나가 되면 합쳐요. */
function joinBoxes(boxes: Box[]): Box[] {
  const out = [...boxes];
  for (let again = true; again;) {
    again = false;
    search: for (let i = 0; i < out.length; i++) for (let j = 0; j < out.length; j++) for (let k = 0; k < 3; k++) {
      const a = out[i], b = out[j]; if (i === j || Math.abs(a.hi[k] - b.lo[k]) > EPS) continue;
      if ([0, 1, 2].some(q => q !== k && (Math.abs(a.lo[q] - b.lo[q]) > EPS || Math.abs(a.hi[q] - b.hi[q]) > EPS))) continue;
      const hi = [...a.hi] as Vec3; hi[k] = b.hi[k]; out[i] = { lo: a.lo, hi }; out.splice(j, 1); again = true; break search;
    }
  }
  return out;
}

function knotted(g: Grid, list: Part[]): { members: number[]; links: number } {
  const t = name(list), at = new Map(t.map((v, i) => [v.id, i])), r = solveOrder(g, t), of = new Map<string, number>();
  r.knots.forEach((k, n) => k.forEach(id => of.set(id, n)));
  return { members: [...of.keys()].map(id => at.get(id)!).sort((a, b) => a - b), links: r.pairs.filter(p => of.has(p.back) && of.get(p.back) === of.get(p.front)).length };
}

/** 묶음이 없어질 때까지 한 번에 하나씩, 가장 많이 풀리는 곳을 잘라요. */
function untie(g: Grid, parts: Part[]): Part[] {
  for (let now = knotted(g, parts); now.members.length; now = knotted(g, parts)) {
    let best: { score: number[]; parts: Part[] } | null = null;
    const consider = (i: number, made: Box[][], split: boolean, taste: number[]) => {
      const next = [...parts.slice(0, i), ...made.map(boxes => ({ owner: parts[i].owner, boxes })), ...parts.slice(i + 1)], k = knotted(g, next), score = [k.members.length ? 1 : 0, split ? 0 : 1, k.members.length, k.links, ...taste];
      if (!best || less(score, best.score)) best = { score, parts: next };
    };
    const faces = now.members.flatMap(i => parts[i].boxes);
    for (const i of now.members) {
      const p = parts[i]; if (p.locked) continue;
      if (p.boxes.length > 1) { p.boxes.forEach((b, n) => consider(i, [[b], p.boxes.filter((_, m) => m !== n)], true, [n])); continue; }
      const [b] = p.boxes;
      for (let k = 0; k < 3; k++) {
        const spots = new Set<number>(); for (let v = Math.ceil(b.lo[k]); v <= b.hi[k]; v++) if (inside(v, b, k)) spots.add(v);
        for (const f of faces) for (const v of [f.lo[k], f.hi[k]]) if (inside(v, b, k) && !whole(v)) spots.add(v);
        for (const v of spots) consider(i, slice(b, k, v).map(q => [q]), false, [whole(v) ? 0 : 1, k === 2 ? 1 : 0, Math.abs(v - (b.lo[k] + b.hi[k]) / 2), k, v]);
      }
    }
    if (!best) throw new Error('자를 곳을 찾지 못했어요');
    parts = (best as { parts: Part[] }).parts;
  }
  return parts;
}

export function planCuts(g: Grid, things: Thing[], knots: string[][], walk?: WalkIn): CutPlan {
  const byId = new Map(things.map(t => [t.id, t])), used = new Set(byId.keys());
  let parts: Part[] = things.map(t => ({ owner: t.id, boxes: t.boxes }));
  for (const knot of knots) { const k = new Set(knot), mine = parts.filter(p => k.has(p.owner)); parts = [...parts.filter(p => !k.has(p.owner)), ...untie(g, mine)]; }
  // 사람이 섰을 때 묶이는 자리: 자르면 관계가 줄기만 하니 처음에 걸린 자리만 다시 보면 돼요
  const badSpots = (list: Part[]) => { const t = name(list), test = makeSpotTester(g, t, walk!.size), at = new Map(t.map((v, i) => [v.id, i])); return (x: number, y: number) => { const r = test(x, y); return r === 'blocked' ? [] : r.map(id => at.get(id)!); }; };
  if (walk) for (let test = badSpots(parts), i = 0; i < walk.bad.length;) {
    const [x, y] = walk.bad[i].at, hit = test(x, y); if (!hit.length) { i++; continue; }
    const mine = hit.map(n => parts[n]), rest = parts.filter(p => !mine.includes(p));
    parts = [...rest, ...untie(g, [...mine, { owner: '\0walker', boxes: [standAt(x, y, walk.size)], locked: true }]).filter(p => !p.locked)];
    test = badSpots(parts);
  }
  // 먼저 자른 것이 나중에 보니 필요 없었으면 도로 붙여요
  const fine = (list: Part[]) => { if (knotted(g, list).members.length) return false; if (!walk) return true; const test = badSpots(list); return walk.bad.every(b => !test(...b.at).length); };
  for (let again = true; again;) {
    again = false;
    search: for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) if (parts[i].owner === parts[j].owner) {
      const next = parts.filter((_, n) => n !== i && n !== j); next.splice(i, 0, { owner: parts[i].owner, boxes: joinBoxes([...parts[i].boxes, ...parts[j].boxes]) });
      if (fine(next)) { parts = next; again = true; break search; }
    }
  }
  const cuts: Cut[] = [], pieces: Piece[] = [], final: Thing[] = [];
  const front = (p: Part) => Math.max(...p.boxes.map(b => b.hi[0] + b.hi[1])), low = (p: Part) => Math.min(...p.boxes.map(b => b.lo[2]));
  for (const t of things) {
    const mine = parts.filter(p => p.owner === t.id).sort((a, b) => front(a) - front(b) || low(a) - low(b) || a.boxes[0].lo[0] - b.boxes[0].lo[0]);
    if (mine.length < 2) { final.push(t); continue; }
    cuts.push(...describe(t.id, t.boxes, mine));
    mine.forEach((p, i) => { let id = `${t.id}_${i + 1}`; while (used.has(id)) id += '_'; used.add(id); pieces.push({ id, owner: t.id, boxes: p.boxes }); final.push({ id, boxes: p.boxes }); });
  }
  const r = solveOrder(g, final); if (!r.order) throw new Error('자른 뒤에도 순서가 풀리지 않았어요');
  return { cuts, pieces, order: r.order };
}

function less(a: number[], b: number[]): boolean { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (Math.abs(d) > EPS) return d < 0; } return false; }

/** 최종 조각에서 실제로 남은 자르기만 말로 옮겨요. 원래 상자 안쪽에 생긴 면이면 plane, 아니면 상자끼리 뗀 것 */
function describe(owner: string, original: Box[], parts: Part[]): Cut[] {
  const out: Cut[] = [], seen = new Set<string>();
  for (const p of parts) for (const b of p.boxes) for (let k = 0; k < 3; k++) for (const v of [b.lo[k], b.hi[k]]) {
    const from = original.find(o => inside(v, o, k) && [0, 1, 2].every(q => b.lo[q] >= o.lo[q] - EPS && b.hi[q] <= o.hi[q] + EPS)); if (!from) continue;
    const key = `${k}:${v.toFixed(6)}`; if (!seen.has(key)) { seen.add(key); out.push({ owner, kind: 'plane', axis: AXES[k], at: v }); }
  }
  const split = original.length > 1 && original.some((_, i) => i > 0 && parts.findIndex(p => p.boxes.some(b => touches(b, original[i]))) !== parts.findIndex(p => p.boxes.some(b => touches(b, original[0]))));
  if (split) out.unshift({ owner, kind: 'boxes' });
  return out;
}
const touches = (part: Box, box: Box) => [0, 1, 2].every(q => part.lo[q] >= box.lo[q] - EPS && part.hi[q] <= box.hi[q] + EPS);

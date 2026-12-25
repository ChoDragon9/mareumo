// 물고 물린 배치를 풀기 위해 자를 물체와 자를 곳을 찾아요 (기준표 나6).
// 자르면 가림 관계는 줄기만 해요. 그래서 새 묶음은 원래 묶음 안에서만 생기고, 묶음마다 따로 풀 수 있어요.
// 끝나는 까닭: 자를 면은 칸 경계와 다른 물체의 면뿐이라 개수가 정해져 있고, 다 자르면 남는 것은 한 격자의 칸들이라 늘 순서가 있어요.
import { EPS, type Grid, type Vec3 } from './coords.ts';
import type { Box } from './occlude.ts';
import { solveOrder, type Thing } from './order.ts';

export interface Piece { id: string; owner: string; boxes: Box[] }
export interface Cut {
  owner: string;
  /** boxes: 나눠 적은 상자끼리 떼기. plane: 상자 하나를 면으로 자르기 */
  kind: 'boxes' | 'plane';
  /** plane일 때 자르는 축과 자리 (장면 좌표, 칸) */
  axis?: 'x' | 'y' | 'z'; at?: number;
}
export interface CutPlan { cuts: Cut[]; pieces: Piece[]; order: string[] }

interface Part { owner: string; boxes: Box[] }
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

export function planCuts(g: Grid, things: Thing[], knots: string[][]): CutPlan {
  const byId = new Map(things.map(t => [t.id, t])), cuts: Cut[] = [], done: Part[] = [], used = new Set(things.map(t => t.id));
  for (const knot of knots) {
    let parts: Part[] = knot.map(id => ({ owner: id, boxes: byId.get(id)!.boxes }));
    const knotted = (list: Part[]) => { const t = name(list), at = new Map(t.map((v, i) => [v.id, i])), r = solveOrder(g, t); return { members: r.knots.flat().map(id => at.get(id)!), links: r.knots.length ? r.pairs.filter(p => r.knots.some(k => k.includes(p.back) && k.includes(p.front))).length : 0 }; };
    for (let now = knotted(parts); now.members.length; now = knotted(parts)) {
      let best: { score: number[]; parts: Part[]; cut: Cut } | null = null;
      const consider = (i: number, made: Part[], cut: Cut, taste: number[]) => {
        const next = [...parts.slice(0, i), ...made, ...parts.slice(i + 1)], k = knotted(next), score = [k.members.length ? 1 : 0, ...(cut.kind === 'boxes' ? [0] : [1]), k.members.length, k.links, ...taste];
        if (!best || less(score, best.score)) best = { score, parts: next, cut };
      };
      const faces = now.members.flatMap(i => parts[i].boxes);
      for (const i of [...now.members].sort((a, b) => a - b)) {
        const p = parts[i];
        if (p.boxes.length > 1) { p.boxes.forEach((b, n) => consider(i, [{ owner: p.owner, boxes: [b] }, { owner: p.owner, boxes: p.boxes.filter((_, m) => m !== n) }], { owner: p.owner, kind: 'boxes' }, [n])); continue; }
        const [b] = p.boxes;
        for (let k = 0; k < 3; k++) {
          const spots = new Set<number>(); for (let v = Math.ceil(b.lo[k]); v <= b.hi[k]; v++) if (inside(v, b, k)) spots.add(v);
          for (const f of faces) for (const v of [f.lo[k], f.hi[k]]) if (inside(v, b, k) && !whole(v)) spots.add(v);
          for (const v of spots) { const [a, c] = slice(b, k, v); consider(i, [{ owner: p.owner, boxes: [a] }, { owner: p.owner, boxes: [c] }], { owner: p.owner, kind: 'plane', axis: AXES[k], at: v }, [whole(v) ? 0 : 1, k === 2 ? 1 : 0, Math.abs(v - (b.lo[k] + b.hi[k]) / 2), k, v]); }
        }
      }
      if (!best) throw new Error('자를 곳을 찾지 못했어요');
      const b: { parts: Part[]; cut: Cut } = best; parts = b.parts;
    }
    // 먼저 자른 것이 나중에 보니 필요 없었으면 도로 붙여요
    for (let again = true; again;) {
      again = false;
      search: for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) if (parts[i].owner === parts[j].owner) {
        const next = parts.filter((_, n) => n !== i && n !== j); next.splice(i, 0, { owner: parts[i].owner, boxes: joinBoxes([...parts[i].boxes, ...parts[j].boxes]) });
        if (!knotted(next).members.length) { parts = next; again = true; break search; }
      }
    }
    for (const id of knot) cuts.push(...describe(id, byId.get(id)!.boxes, parts.filter(p => p.owner === id)));
    done.push(...parts);
  }
  const pieces: Piece[] = [];
  for (const owner of [...new Set(done.map(p => p.owner))]) {
    const mine = done.filter(p => p.owner === owner);
    mine.forEach((p, i) => { let id = owner; if (mine.length > 1) { id = `${owner}_${i + 1}`; while (used.has(id)) id += '_'; used.add(id); } pieces.push({ id, owner, boxes: p.boxes }); });
  }
  const cutOwners = new Set(pieces.map(p => p.owner)), rest = things.filter(t => !cutOwners.has(t.id));
  const r = solveOrder(g, [...rest, ...pieces]);
  if (!r.order) throw new Error('자른 뒤에도 순서가 풀리지 않았어요');
  return { cuts, pieces: pieces.filter(p => p.id !== p.owner), order: r.order };
}

function less(a: number[], b: number[]): boolean { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (Math.abs(d) > EPS) return d < 0; } return false; }

/** 최종 조각에서 실제로 남은 자르기만 말로 옮겨요. 원래 상자 안쪽에 생긴 면이면 plane, 아니면 상자끼리 뗀 것 */
function describe(owner: string, original: Box[], parts: Part[]): Cut[] {
  if (parts.length < 2) return [];
  const out: Cut[] = [], seen = new Set<string>();
  for (const p of parts) for (const b of p.boxes) for (let k = 0; k < 3; k++) for (const v of [b.lo[k], b.hi[k]]) {
    const from = original.find(o => inside(v, o, k) && [0, 1, 2].every(q => b.lo[q] >= o.lo[q] - EPS && b.hi[q] <= o.hi[q] + EPS)); if (!from) continue;
    const key = `${k}:${v.toFixed(9)}`; if (!seen.has(key)) { seen.add(key); out.push({ owner, kind: 'plane', axis: AXES[k], at: v }); }
  }
  if (original.length > 1) out.unshift({ owner, kind: 'boxes' });
  return out;
}

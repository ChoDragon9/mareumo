import assert from 'node:assert/strict';
import { test } from 'node:test';
import { naturalZPx, type Grid, type Vec3 } from '../src/core/coords.ts';
import { planCuts } from '../src/core/cut.ts';
import { boxesOverlap, type Box } from '../src/core/occlude.ts';
import { checkOrder } from '../src/core/order-check.ts';
import { solveOrder, type Thing } from '../src/core/order.ts';
import { standAt, walkIn } from '../src/core/walk-in.ts';

const G: Grid = { view: 'diamond', W: 64, H: 32, zPx: naturalZPx('diamond', 64, 32) }, ME: Vec3 = [0.3, 0.3, 1.5];
type B6 = [number, number, number, number, number, number];
const thing = (id: string, ...b: B6[]): Thing => ({ id, boxes: b.map(([x, y, z, w, d, h]): Box => ({ lo: [x, y, z], hi: [x + w, y + d, z + h] })) });
const wall = thing('wall', [0, 0, 0, 1, 3, 2], [1, 2, 0, 2, 1, 2]);
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

test('나10 틀린 예: ㄱ자 벽만 있는 장면은 멈춰 있으면 합격, 사람이 칸 (1,1)에 서면 불합격', () => {
  assert.equal(checkOrder(G, [wall]).verdict, '합격'); assert.equal(checkOrder(G, [wall]).walk, null);
  const r = checkOrder(G, [wall], ME); assert.equal(r.verdict, '불합격'); assert.ok(r.walk!.bad.some(b => b.at[0] > 1.2 && b.at[0] < 1.8 && b.at[1] > 1.2 && b.at[1] < 1.8)); assert.deepEqual(r.walk!.bad[0].with, ['wall']);
});
test('나10 자르라는 대로 자르면 사람이 어디에 서도 풀려요', () => {
  const r = checkOrder(G, [wall], ME), p = planCuts(G, [wall], r.knots, r.walk!); assert.deepEqual(p.cuts, [{ owner: 'wall', kind: 'boxes' }]); assert.equal(checkOrder(G, p.pieces, ME).verdict, '합격');
});
test('나10 네모 벽만 있으면 어디에 서도 괜찮고, 막힌 자리에는 세우지 않아요', () => { const r = checkOrder(G, [thing('a', [0, 0, 0, 4, 1, 2]), thing('b', [2, 2, 0, 1, 3, 2])], ME); assert.equal(r.verdict, '합격'); assert.ok(r.walk!.checked > 100); assert.ok(r.walk!.step <= 0.15); });
test('나10 사람 폭에 딱 맞는 길도 세워 봐요', () => {
  // 폭 0.37칸짜리 골목에 폭 0.37칸 사람. 간격대로만 훑으면 지나쳐요
  const s = [thing('nook', [0, 0, 0, 3, 1, 2], [0, 1, 0, 1, 2.37, 2], [1, 1.37, 0, 2, 2, 2])], size: Vec3 = [0.37, 0.37, 1.5], r = walkIn(G, s, size); assert.ok(r.bad.some(b => Math.abs(b.at[1] - 1.185) < 1e-9 && b.at[0] > 1.1 && b.at[0] < 2.9));
});
test('나10 답을 하나씩 세워 본 결과와 견줘요 (무작위 장면), 자른 뒤에는 나쁜 자리가 없어요', () => {
  let withBad = 0;
  for (let seed = 0; seed < 40; seed++) {
    const r = random(seed * 11 + 5), list: Thing[] = [];
    for (let k = 0; k < 40 && list.length < 5; k++) { const x = r() * 5 | 0, y = r() * 5 | 0, w = 2 + (r() * 2 | 0), d = 2 + (r() * 2 | 0), h = 1 + r() * 2, kind = r(); const t = kind < 0.4 ? thing(`o${list.length}`, [x, y, 0, 1, d, h], [x + 1, y + d - 1, 0, w - 1, 1, h]) : kind < 0.6 ? thing(`o${list.length}`, [x, y, 0, w, 1, h], [x, y + 1, 0, 1, d - 1, h]) : thing(`o${list.length}`, [x, y, 0, 1, 1, h]); if (list.every(o => o.boxes.every(a => t.boxes.every(b => !boxesOverlap(a, b))))) list.push(t); }
    const size: Vec3 = [0.5, 0.5, 1.5], base = solveOrder(G, list), walk = walkIn(G, list, size), bad = new Map(walk.bad.map(b => [b.at.join(), b.with]));
    for (let k = 0; k < 60; k++) { const x = Math.round(r() * 24) / 4, y = Math.round(r() * 24) / 4, me = { id: '~me', boxes: [standAt(x, y, size)] }; if (list.some(o => o.boxes.some(b => boxesOverlap(b, me.boxes[0])))) continue; const knot = solveOrder(G, [...list, me]).knots.find(v => v.includes('~me')); assert.deepEqual(bad.get(`${x},${y}`) ?? [], knot ? knot.filter(v => v !== '~me') : []); }
    if (!walk.bad.length && !base.knots.length) continue; withBad++;
    const p = planCuts(G, list, base.knots, walk), cut = new Set(p.pieces.map(v => v.owner)), after = [...list.filter(t => !cut.has(t.id)), ...p.pieces]; assert.equal(solveOrder(G, after).knots.length, 0); assert.equal(walkIn(G, after, size).bad.length, 0);
  }
  assert.ok(withBad >= 15, `${withBad}`);
});

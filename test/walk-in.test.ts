import assert from 'node:assert/strict';
import { test } from 'node:test';
import { naturalZPx, type Grid, type Vec3 } from '../src/core/coords.ts';
import { planCuts } from '../src/core/cut.ts';
import { boxesOverlap, type Box } from '../src/core/occlude.ts';
import { checkOrder } from '../src/core/order-check.ts';
import { solveOrder, type Thing } from '../src/core/order.ts';
import { eachPatch, floorArea, makeSpotTester, patchArea, standAt, walkIn } from '../src/core/walk-in.ts';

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
test('나10 네모 벽만 있으면 어디에 서도 괜찮고, 막힌 자리에는 세우지 않아요', () => { const r = checkOrder(G, [thing('a', [0, 0, 0, 4, 1, 2]), thing('b', [2, 2, 0, 1, 3, 2])], ME); assert.equal(r.verdict, '합격'); assert.ok(r.walk!.checked > 20); });
test('나10 사람 폭에 딱 맞는 길도 세워 봐요', () => {
  // 폭 0.37칸짜리 골목에 폭 0.37칸 사람. 간격대로만 훑으면 지나쳐요
  const s = [thing('nook', [0, 0, 0, 3, 1, 2], [0, 1, 0, 1, 2.37, 2], [1, 1.37, 0, 2, 2, 2])], size: Vec3 = [0.37, 0.37, 1.5], r = walkIn(G, s, size); assert.ok(r.bad.some(b => Math.abs(b.at[1] - 1.185) < 1e-9 && b.at[0] > 1.1 && b.at[0] < 2.9));
});
/** 조각들에서 찾은 답: 이 자리가 나쁜 조각 안인가 */
const listed = (bad: ReturnType<typeof walkIn>['bad'], x: number, y: number) => bad.find(({ patch: p }) => x > p.x[0] && x < p.x[1] && y > p.y[0] && y < p.y[1] && x - y > p.diag[0] && x - y < p.diag[1])?.with ?? [];
for (const [name, grid] of [['마름모', G], ['네모 타일', { view: 'square', W: 32, H: 24, zPx: 20 } as Grid]] as const) test(`나10 무작위 자리에 하나씩 세워 본 답과 모두 같고, 자른 뒤에는 나쁜 자리가 없어요 (${name})`, () => {
  let withBad = 0, seenBad = 0;
  for (let seed = 0; seed < 40; seed++) {
    const r = random(seed * 11 + 5), list: Thing[] = [];
    for (let k = 0; k < 40 && list.length < 5; k++) { const x = r() * 5 | 0, y = r() * 5 | 0, w = 2 + (r() * 2 | 0), d = 2 + (r() * 2 | 0), h = 1 + r() * 2, kind = r(); const t = kind < 0.4 ? thing(`o${list.length}`, [x, y, 0, 1, d, h], [x + 1, y + d - 1, 0, w - 1, 1, h]) : kind < 0.6 ? thing(`o${list.length}`, [x, y, 0, w, 1, h], [x, y + 1, 0, 1, d - 1, h]) : kind < 0.75 ? thing(`o${list.length}`, [x, y, 2, w, 1, h]) : kind < 0.9 ? thing(`o${list.length}`, [x, y, 0, 1, 3, h], [x + 1, y, 0, w - 1, 1, h], [x + 1, y + 2, 0, w - 1, 1, h]) : thing(`o${list.length}`, [x, y, 0, 1, 1, h]); if (list.every(o => o.boxes.every(a => t.boxes.every(b => !boxesOverlap(a, b))))) list.push(t); }
    const size: Vec3 = [0.5, 0.4, 1.5], base = solveOrder(grid, list), walk = walkIn(grid, list, size), area = floorArea(list), test = makeSpotTester(grid, list, size), all = list.map((_, i) => i);
    for (let k = 0; k < 400; k++) { const x = area.x[0] + r() * (area.x[1] - area.x[0]), y = area.y[0] + r() * (area.y[1] - area.y[0]), q = test(x, y, all); if (q === 'blocked') { assert.deepEqual(listed(walk.bad, x, y), []); continue; } assert.deepEqual(listed(walk.bad, x, y), q); if (q.length) seenBad++; if (k < 40) { const me = { id: '~me', boxes: [standAt(x, y, size)] }, knot = solveOrder(grid, [...list, me]).knots.find(v => v.includes('~me')); assert.deepEqual(q, knot ? knot.filter(v => v !== '~me') : []); } }
    if (!walk.bad.length && !base.knots.length) continue; withBad++;
    const p = planCuts(grid, list, base.knots, walk), cut = new Set(p.pieces.map(v => v.owner)), after = [...list.filter(t => !cut.has(t.id)), ...p.pieces], again = makeSpotTester(grid, after, size); assert.equal(solveOrder(grid, after).knots.length, 0);
    for (let k = 0; k < 400; k++) { const q = again(area.x[0] + r() * (area.x[1] - area.x[0]), area.y[0] + r() * (area.y[1] - area.y[0])); assert.ok(q === 'blocked' || !q.length); }
  }
  assert.ok(withBad >= 12 && seenBad > 60, `${withBad} ${seenBad}`);
});
test('나10 대각선으로 좁은 띠도 찾아요 (검수 P19): 0.02칸짜리 띠', () => {
  // ㄱ자 벽 안쪽을 상자로 거의 다 막아, x - y가 아주 좁은 띠에서만 벽과 물고 물려요
  let found = 0; for (let gap = 0.02; gap < 0.5; gap += 0.03) { const s = [thing('wall', [0, 0, 0, 1, 3, 2], [1, 2, 0, 2, 1, 2]), thing('fill', [1, 0, 0, 2 - ME[0] - gap, 2, 0.2])], r = walkIn(G, s, ME); if (r.bad.some(b => b.with.includes('wall'))) found++; }
  assert.equal(found, 16);
});
test('조각 넓이를 모두 더하면 바닥 넓이예요', () => { let sum = 0; const a = floorArea([wall]); eachPatch(G, [wall], ME, a, (_x, _y, _n, p) => { sum += patchArea(p); }); assert.ok(Math.abs(sum - (a.x[1] - a.x[0]) * (a.y[1] - a.y[0])) < 1e-6, `${sum}`); });

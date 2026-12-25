import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { orderCommand } from '../src/commands/order.ts';
import { naturalZPx, type Grid } from '../src/core/coords.ts';
import { planCuts } from '../src/core/cut.ts';
import { boxesOverlap, type Box } from '../src/core/occlude.ts';
import { checkOrder, drawAll, placeSprite } from '../src/core/order-check.ts';
import { solveOrder, type Thing } from '../src/core/order.ts';
import { drawBoxes, paint, unionRect } from '../src/core/raster.ts';
import { freeName } from '../src/io/cut-files.ts';
import { newImage, writePng } from '../src/io/png.ts';
import { loadScene } from '../src/io/scene.ts';

const G: Grid = { view: 'diamond', W: 64, H: 32, zPx: naturalZPx('diamond', 64, 32) };
type B6 = [number, number, number, number, number, number];
const box = ([x, y, z, w, d, h]: B6): Box => ({ lo: [x, y, z], hi: [x + w, y + d, z + h] });
const thing = (id: string, ...b: B6[]): Thing => ({ id, boxes: b.map(box) });
const volume = (b: Box[]) => b.reduce((s, v) => s + (v.hi[0] - v.lo[0]) * (v.hi[1] - v.lo[1]) * (v.hi[2] - v.lo[2]), 0);
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** 자른 뒤의 장면이 원래와 같은 모양이고 순서가 풀리는지 */
function verify(things: Thing[]): number {
  const r = solveOrder(G, things); if (!r.knots.length) return 0;
  const plan = planCuts(G, things, r.knots), cutOwners = new Set(plan.pieces.map(p => p.owner)), after: Thing[] = [...things.filter(t => !cutOwners.has(t.id)), ...plan.pieces];
  const again = checkOrder(G, after); assert.equal(again.knots.length, 0); assert.equal(again.overlaps.length, 0); assert.equal(again.diffPixels, 0); assert.deepEqual(plan.order, again.order);
  for (const id of cutOwners) {
    const mine = plan.pieces.filter(p => p.owner === id), before = things.find(t => t.id === id)!.boxes; assert.ok(mine.length > 1); assert.ok(knotIds(r).has(id), '묶음에 없는 물체를 자르면 안 돼요');
    assert.ok(Math.abs(volume(mine.flatMap(p => p.boxes)) - volume(before)) < 1e-6); const all = mine.flatMap(p => p.boxes); all.forEach((a, i) => all.forEach((b, j) => assert.ok(i >= j || !boxesOverlap(a, b))));
  }
  // 깊이가 점마다 그대로인지: 잘라도 겉모습이 바뀌지 않아야 해요
  const a = drawAll(G, things), b = drawAll(G, after); assert.deepEqual(a.view, b.view);
  const depth = (d: typeof a) => { const m = new Float64Array(d.view.w * d.view.h).fill(-1e9); for (const L of d.boxLayers.values()) for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) { const o = (y + L.y - d.view.y) * d.view.w + x + L.x - d.view.x; m[o] = Math.max(m[o], L.depth[y * L.w + x]); } return m; };
  const da = depth(a), db = depth(b); for (let i = 0; i < da.length; i++) assert.ok(Math.abs(da[i] - db[i]) < 1e-6 || (da[i] < -1e8 && db[i] < -1e8));
  assert.ok(plan.cuts.length > 0); return plan.pieces.length;
}
const knotIds = (r: { knots: string[][] }) => new Set(r.knots.flat());

test('나6 ㄱ자 벽은 적어 둔 상자 둘로 떼기만 하면 풀려요', () => {
  const s = [thing('wall', [0, 0, 0, 1, 3, 2], [1, 2, 0, 2, 1, 2]), thing('crate', [1, 1, 0, 1, 1, 1])], p = planCuts(G, s, solveOrder(G, s).knots);
  assert.deepEqual(p.cuts, [{ owner: 'wall', kind: 'boxes' }]); assert.deepEqual(p.order, ['wall_1', 'crate', 'wall_2']); assert.equal(verify(s), 2);
});
test('나6 물고 물린 막대 셋은 상자 하나를 칸 경계에서 한 번만 잘라요', () => {
  const s = [thing('A', [0, 0, 1, 1, 2, 1]), thing('B', [1, 0, 0, 1, 1, 2]), thing('C', [0, 1, 0, 2, 1, 1])], p = planCuts(G, s, solveOrder(G, s).knots);
  assert.equal(p.cuts.length, 1); assert.equal(p.cuts[0].kind, 'plane'); assert.equal(p.cuts[0].at, 1); assert.equal(p.pieces.length, 2); verify(s);
});
test('나6 칸 경계가 상자 안에 없으면 다른 물체의 면에서 잘라요', () => {
  const k = 0.4, s = [thing('A', [0, 0, k, k, 2 * k, k]), thing('B', [k, 0, 0, k, k, 2 * k]), thing('C', [0, k, 0, 2 * k, k, k])]; assert.equal(solveOrder(G, s).knots.length, 1); assert.equal(verify(s), 2);
});
test('나6 조각 이름이 이미 있는 id와 겹치지 않아요', () => { const s = [thing('wall', [0, 0, 0, 1, 3, 2], [1, 2, 0, 2, 1, 2]), thing('crate', [1, 1, 0, 1, 1, 1]), thing('wall_1', [9, 9, 0, 1, 1, 1])]; assert.equal(new Set(planCuts(G, s, solveOrder(G, s).knots).order).size, 4); verify(s); });
test('나6 무작위로 꺾이고 쌓인 장면: 잘라서 다시 돌리면 늘 합격하고 겉모습이 그대로예요', () => {
  let found = 0;
  for (let seed = 0; seed < 400 && found < 60; seed++) {
    const r = random(seed * 97 + 3), list: Thing[] = [], n = () => 1 + r() * 3 | 0;
    for (let k = 0; k < 60 && list.length < 8; k++) {
      const x = r() * 6 | 0, y = r() * 6 | 0, z = r() * 3 | 0, w = 1 + n(), d = 1 + n(), h = n(), kind = r();
      const t = kind < 0.4 ? thing(`o${list.length}`, [x, y, z, 1, d, h], [x + 1, y + d - 1, z, w - 1, 1, h]) : kind < 0.55 ? thing(`o${list.length}`, [x, y, z, 1, d, h + 1], [x + w, y, z, 1, d, h + 1], [x, y, z + h + 1, w + 1, d, 1]) : thing(`o${list.length}`, [x, y, z, w, d, h]);
      if (list.every(o => o.boxes.every(a => t.boxes.every(b => !boxesOverlap(a, b))))) list.push(t);
    }
    if (verify(list)) found++;
  }
  assert.ok(found >= 40, `묶음이 있는 장면이 ${found}개뿐이에요`);
});
test('나6 그림까지 잘라요: 조각을 모으면 원래 그림과 똑같고, 사이에 물체를 끼우면 참값대로 가려져요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cut-')), wall = [box([2, 1, 0, 1, 3, 2]), box([3, 3, 0, 2, 1, 2])];
  // 상자 윤곽보다 위로 6픽셀 더 나온 장식이 있는 벽 그림
  const L = drawBoxes(G, wall, [200, 90, 60]), img = newImage(L.w + 8, L.h + 6); for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) img.data.set(L.rgba.subarray((y * L.w + x) * 4, (y * L.w + x) * 4 + 4), ((y + 6) * img.width + x + 4) * 4);
  for (let x = 40; x < 60; x++) for (let y = 0; y < 14; y++) if (!img.data[(y * img.width + x) * 4 + 3]) img.data.set([30, 200, 90, 255], (y * img.width + x) * 4);
  writePng(join(dir, 'wall.png'), img); const front = [(5 - 4) * 32 - L.x + 4, (5 + 4) * 16 - L.y + 6];
  writeFileSync(join(dir, 's.json'), JSON.stringify({ objects: [{ id: 'wall', at: [2, 1, 0], boxes: [{ from: [0, 0, 0], size: [1, 3, 2] }, { from: [1, 2, 0], size: [2, 1, 2] }], sprite: { file: 'wall.png', anchor: front } }, { id: 'crate', at: [3, 2, 0], boxes: [{ from: [0, 0, 0], size: [1, 1, 3] }] }] }));
  const res = orderCommand(join(dir, 's.json'), join(dir, 'out')); assert.equal(res.verdict, '불합격');
  const before = loadScene(join(dir, 's.json')), cut = loadScene(join(dir, 'out/cut/cut.json')), pieces = cut.objects.filter(o => o.sprite); assert.equal(pieces.length, 2);
  const whole = placeSprite(before.grid, before.objects[0]), parts = pieces.map(p => placeSprite(cut.grid, p)), view = unionRect([whole, ...parts]);
  assert.deepEqual(paint(view, parts), paint(view, [whole]));
  const again = orderCommand(join(dir, 'out/cut/cut.json'), null); assert.notEqual(again.verdict, '불합격');
  // 상자 색으로 그린 참값과 견줘서, 벽 조각 사이에 끼운 상자가 보여야 할 만큼만 보이는지
  const r = checkOrder(cut.grid, cut.objects), scenePx = paint(r.drawn.view, r.order!.map(id => r.drawn.layers.get(id)!)), C = r.drawn.boxLayers.get('crate')!, W = drawBoxes(G, wall, [1, 1, 1]); let seen = 0, want = 0;
  for (let y = 0; y < C.h; y++) for (let x = 0; x < C.w; x++) { const i = y * C.w + x; if (C.depth[i] === -Infinity) continue; const wx = x + C.x - W.x, wy = y + C.y - W.y, wd = wx >= 0 && wy >= 0 && wx < W.w && wy < W.h ? W.depth[wy * W.w + wx] : -Infinity; if (C.depth[i] > wd) want++; const o = ((y + C.y - r.drawn.view.y) * r.drawn.view.w + x + C.x - r.drawn.view.x) * 4; if (scenePx[o] === C.rgba[i * 4] && scenePx[o + 1] === C.rgba[i * 4 + 1] && scenePx[o + 2] === C.rgba[i * 4 + 2]) seen++; }
  assert.ok(want > 100); assert.equal(seen, want);
});
test('검수 P17: 조각 그림의 이름이 겹치지 않아요 (못 쓰는 글자, 대소문자)', () => { const taken = new Set<string>(); assert.deepEqual(['벽/1_1', '벽:1_1', 'Wall', 'wall', 'WALL'].map(v => freeName(v, taken)), ['벽-1_1.png', '벽-1_1-2.png', 'Wall.png', 'wall-2.png', 'WALL-3.png']); });

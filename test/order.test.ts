import assert from 'node:assert/strict';
import { test } from 'node:test';
import { naturalZPx, type Grid, type Vec3 } from '../src/core/coords.ts';
import { boxesOverlap, boxHides, type Box } from '../src/core/occlude.ts';
import { checkOrder, drawAll, paintDiff } from '../src/core/order-check.ts';
import { anchorPoint, solveOrder, type Thing } from '../src/core/order.ts';
import { drawBoxes } from '../src/core/raster.ts';
import { truth as oracle } from './materials/truth.mjs';

const G: Grid = { view: 'diamond', W: 64, H: 32, zPx: naturalZPx('diamond', 64, 32) }, SQ: Grid = { view: 'square', W: 32, H: 24, zPx: 20 };
type B6 = [number, number, number, number, number, number];
const box = ([x, y, z, w, d, h]: B6): Box => ({ lo: [x, y, z], hi: [x + w, y + d, z + h] });
const thing = (id: string, ...b: B6[]): Thing => ({ id, boxes: b.map(box) });
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = <T>(a: T[], r: () => number): T[] => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

/** 서로 겹치지 않는 상자를 무작위로 놓아요. tall이면 떠 있거나 쌓인 것도 섞어요. */
function randomScene(seed: number, n: number, tall: boolean): Thing[] {
  const r = random(seed), out: Thing[] = [];
  for (let k = 0; k < 200 && out.length < n; k++) {
    const b: B6 = [r() * 7 | 0, r() * 7 | 0, tall ? r() * 3 | 0 : 0, 1 + r() * 3 | 0, 1 + r() * 3 | 0, 0.4 + Math.round(r() * 8) / 4];
    if (r() < 0.3) { b[0] += 0.35; b[3] = 0.3; b[4] = 0.3; }
    const t = thing(`t${out.length}`, b); if (out.every(o => !boxesOverlap(o.boxes[0], t.boxes[0]))) out.push(t);
  }
  return out;
}

test('나1 긴 집과 사람: 집 먼저, 사람 나중. 나9는 이 쌍을 뒤집힌다고 적어요', () => {
  const r = solveOrder(G, [thing('man', [0.4, 2.2, 0, 0.3, 0.3, 1]), thing('house', [0, 1, 0, 4, 1, 2])]);
  assert.deepEqual(r.order, ['house', 'man']); assert.equal(r.yFlips.length, 1);
  assert.deepEqual([r.yFlips[0].back, r.yFlips[0].front], ['house', 'man']); assert.ok(Math.abs(r.yFlips[0].backY - 96) < 1e-9 && Math.abs(r.yFlips[0].frontY - 51.2) < 1e-9);
});
test('나9 바닥은 빼고 견줘요. 바닥으로 본 물체를 적어요', () => {
  const tiles = [[0, 0], [1, 0], [0, 1], [1, 1], [2, 0], [2, 1]].map(([x, y]) => thing(`t${x}${y}`, [x, y, -0.2, 1, 1, 0.2])), slab = thing('slab', [0, 2, -0.2, 6, 4, 0.2]), man = thing('man', [1.2, 0.3, 0, 0.3, 0.3, 1.5]), r = solveOrder(G, [...tiles, slab, man, thing('man2', [1, 3, 0, 0.3, 0.3, 1.5])]);
  assert.deepEqual(r.floor, ['slab', 't00', 't01', 't10', 't11', 't20', 't21']); assert.deepEqual(r.yFlips, [], '바닥 때문에 뒤집히는 쌍은 세지 않아요');
  assert.deepEqual(solveOrder(G, [slab, man]).floor, ['slab']); assert.deepEqual(solveOrder(G, tiles).floor, [], '바닥만 있으면 빼지 않아요'); assert.equal(solveOrder(G, [thing('house', [0, 1, 0, 4, 1, 2]), thing('p', [0.4, 2.2, 0, 0.3, 0.3, 1])]).yFlips.length, 1);
});
test('나9 한 칸 물체만 있으면 0쌍', () => { const list: Thing[] = []; for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) if ((x * 7 + y * 3) % 4) list.push(thing(`c${x}${y}`, [x, y, 0, 1, 1, 1 + (x + y) % 3])); const r = checkOrder(G, list); assert.equal(r.verdict, '합격'); assert.equal(r.yFlips.length, 0); });
test('나5 맞닿은 상자는 파고든 것이 아니에요', () => { const r = checkOrder(G, [thing('a', [0, 0, 0, 1, 1, 1]), thing('b', [1, 0, 0, 1, 1, 1])]); assert.equal(r.verdict, '합격'); assert.equal(r.overlaps.length, 0); });
test('나5 소수로 적어 0.1+0.2처럼 어긋난 맞닿음도 파고든 것이 아니에요', () => { const r = checkOrder(G, [{ id: 'a', boxes: [{ lo: [0, 0, 0], hi: [0.1 + 0.2, 1, 1] }] }, { id: 'b', boxes: [{ lo: [0.3, 0, 0], hi: [1, 1, 1] }] }]); assert.equal(r.verdict, '합격'); });
test('나1 쌓은 상자는 아래 먼저', () => assert.deepEqual(checkOrder(G, [thing('a_top', [0, 0, 1, 1, 1, 1]), thing('b_bottom', [0, 0, 0, 1, 1, 1])]).order, ['b_bottom', 'a_top']));
test('나4 틀린 예: ㄱ자 벽 안쪽의 상자는 불합격이고, 벽을 두 조각으로 나누면 합격', () => {
  const crate = thing('crate', [1, 1, 0, 1, 1, 1]), r = checkOrder(G, [thing('wall', [0, 0, 0, 1, 3, 2], [1, 2, 0, 2, 1, 2]), crate]);
  assert.equal(r.verdict, '불합격'); assert.equal(r.order, null); assert.deepEqual(r.knots, [['crate', 'wall']]);
  assert.equal(checkOrder(G, [thing('wall1', [0, 0, 0, 1, 3, 2]), thing('wall2', [1, 2, 0, 2, 1, 2]), crate]).verdict, '합격');
});
test('나4 틀린 예: 물고 물린 막대 셋의 id를 모두 적어요. 상관없는 물체는 끼지 않아요', () => {
  const r = checkOrder(G, [thing('A', [0, 0, 1, 1, 2, 1]), thing('B', [1, 0, 0, 1, 1, 2]), thing('C', [0, 1, 0, 2, 1, 1]), thing('far', [8, 8, 0, 1, 1, 1]), thing('behind', [-3, -3, 0, 1, 1, 9])]);
  assert.equal(r.verdict, '불합격'); assert.deepEqual(r.knots, [['A', 'B', 'C']]);
});
test('나4 묶음이 둘이면 둘 다 따로 적어요', () => {
  const at = (n: string, o: number): Thing[] => [thing(`A${n}`, [o, 0, 1, 1, 2, 1]), thing(`B${n}`, [o + 1, 0, 0, 1, 1, 2]), thing(`C${n}`, [o, 1, 0, 2, 1, 1])];
  assert.deepEqual(solveOrder(G, [...at('1', 0), ...at('2', 20)]).knots, [['A1', 'B1', 'C1'], ['A2', 'B2', 'C2']]);
});
test('나4 틀린 예: 막대 셋 앞에 선 나무는 적지 않아요', () => { const r = checkOrder(G, [thing('A', [0, 0, 1, 1, 2, 1]), thing('B', [1, 0, 0, 1, 1, 2]), thing('C', [0, 1, 0, 2, 1, 1]), thing('tree', [4, 4, 0, 1, 1, 2])]); assert.ok(r.pairs.some(p => p.front === 'tree')); assert.deepEqual(r.knots, [['A', 'B', 'C']]); });
test('나5 소수로 맞닿은 상자(기준표의 예)는 합격', () => { const r = checkOrder(G, [thing('a', [0.1, 0, 0, 0.2, 1, 1]), thing('b', [0.3, 0, 0, 1, 1, 1]), thing('c', [5 + 1.1 + 2.2, 0, 0, 1, 1, 1]), thing('d', [5, 0, 0, 3.3, 1, 1])]); assert.equal(r.verdict, '합격'); });
test('나11 러그 위의 탁자는 러그 먼저, 탁자 위의 천은 탁자 먼저', () => {
  const s = [thing('z_rug', [0, 0, 0, 3, 3, 0]), thing('table', [1, 1, 0, 1, 1, 1]), thing('zz_cloth', [1, 1, 1, 1, 1, 0])], r = checkOrder(G, s); assert.equal(r.verdict, '합격'); assert.deepEqual(r.order, ['z_rug', 'table', 'zz_cloth']); assert.equal(r.diffPixels, 0);
  const T = r.drawn.truth, L = r.drawn.layers.get('zz_cloth')!; let same = 0; for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) { const i = (y * L.w + x) * 4, o = ((y + L.y - r.drawn.view.y) * r.drawn.view.w + x + L.x - r.drawn.view.x) * 4; if (L.rgba[i + 3] && T[o] === L.rgba[i] && T[o + 1] === L.rgba[i + 1] && T[o + 2] === L.rgba[i + 2]) same++; } assert.equal(same, 1024, '천이 탁자 위에 다 보여야 해요');
});
test('나11 틀린 예: 같은 높이에 겹친 러그 둘은 확인 필요, 하나를 0.01 올리면 합격', () => {
  const r = checkOrder(G, [thing('a', [0, 0, 0, 2, 2, 0]), thing('b', [1, 1, 0, 2, 2, 0])]); assert.equal(r.verdict, '확인 필요'); assert.deepEqual(r.flatTies, [['a', 'b']]); assert.equal(r.overlaps.length, 0);
  const up = checkOrder(G, [thing('a', [0, 0, 0.01, 2, 2, 0]), thing('b', [1, 1, 0, 2, 2, 0])]); assert.equal(up.verdict, '합격'); assert.deepEqual(up.order, ['b', 'a']); assert.equal(up.diffPixels, 0);
  assert.equal(checkOrder(G, [thing('a', [0, 0, 0, 1, 1, 0]), thing('b', [1, 0, 0, 1, 1, 0])]).verdict, '합격', '맞닿은 러그는 괜찮아요');
});
test('나5 납작한 그림이 상자의 속을 가로지르면 파고든 거예요', () => { const r = checkOrder(G, [thing('box', [0, 0, 0, 2, 2, 1]), thing('sheet', [1, 1, 0.5, 2, 2, 0])]); assert.deepEqual(r.overlaps, [['box', 'sheet']]); assert.equal(r.knots.length, 0); });
test('나2 나3 납작한 그림이 섞인 무작위 장면', () => {
  for (let s = 0; s < 60; s++) { const r = random(s + 900), scene = randomScene(s * 7 + 2, 7, true); for (let k = 0; k < 3; k++) { const t = thing(`flat${k}`, [r() * 6 | 0, r() * 6 | 0, (k + 1) * 0.5 + 0.013 * k, 1 + r() * 3 | 0, 1 + r() * 3 | 0, 0]); if (scene.every(o => !boxesOverlap(o.boxes[0], t.boxes[0]))) scene.push(t); }
    const a = checkOrder(G, scene); assert.deepEqual(solveOrder(G, shuffle(scene, r)).order, a.order); if (a.order && !a.flatTies.length) assert.equal(a.diffPixels, 0); }
});
test('나5 틀린 예: 파고든 상자', () => { const r = checkOrder(G, [thing('a', [0, 0, 0, 2, 2, 1]), thing('b', [1, 1, 0, 2, 2, 1])]); assert.equal(r.verdict, '불합격'); assert.deepEqual(r.overlaps, [['a', 'b']]); });

for (const [name, g, tall] of [['마름모, 바닥에 놓인 물체', G, false], ['마름모, 떠 있거나 쌓인 물체', G, true], ['네모 타일', SQ, true]] as [string, Grid, boolean][]) {
  test(`나1 나2 나3 무작위 장면 (${name}): 모든 가림에서 뒤가 먼저, 참값과 다른 픽셀 0개, 섞어도 같은 결과`, () => {
    let solved = 0;
    for (let s = 0; s < 60; s++) {
      const scene = randomScene(s * 31 + 7, 9, tall), r = solveOrder(g, scene), again = solveOrder(g, shuffle(scene, random(s)));
      assert.deepEqual(again, r);
      if (!r.order) { assert.ok(tall, '바닥에 놓인 네모끼리는 늘 순서가 있어야 해요'); continue; }
      solved++; const at = new Map(r.order.map((id, i) => [id, i])); assert.equal(at.size, scene.length);
      for (const p of r.pairs) assert.ok(at.get(p.back)! < at.get(p.front)!);
      assert.equal(paintDiff(drawAll(g, scene), r.order), 0);
    }
    assert.ok(solved >= 40);
  });
}
test('나2 틀린 예: 가리는 쌍 하나를 뒤집거나 Y로만 정렬하면 다른 픽셀이 나와요', () => {
  const scene = [thing('house', [0, 1, 0, 4, 1, 2]), thing('man', [0.4, 2.2, 0, 0.3, 0.3, 1])], d = drawAll(G, scene);
  assert.equal(paintDiff(d, ['house', 'man']), 0); assert.ok(paintDiff(d, ['man', 'house']) > 50);
});
test('나2 따로 만든 참값 그리기(면을 하나씩 찍는 방법)와 견줘도 같아요', () => {
  for (let s = 0; s < 40; s++) {
    const scene = randomScene(s * 13 + 1, 8, true), r = solveOrder(G, scene); if (!r.order) continue;
    const T = oracle(scene.map((t, i) => { const [b] = t.boxes; return { x: b.lo[0], y: b.lo[1], z: b.lo[2], w: b.hi[0] - b.lo[0], d: b.hi[1] - b.lo[1], h: b.hi[2] - b.lo[2], color: [90 + i * 17, 220 - i * 15, 60 + (i * 53) % 150] }; }), 64);
    const at = new Map(scene.map((t, i) => [t.id, i])); assert.equal(T.diff(r.order.map(id => at.get(id))), 0);
  }
});
test('가림은 물체 둘이 파고들지 않는 한 양쪽이 동시에 성립하지 않아요', () => {
  const r = random(5), d: Vec3 = [1, 1, G.H / G.zPx]; let n = 0;
  for (let i = 0; i < 60000; i++) { const p = () => box([r() * 5, r() * 5, r() * 3, 0.2 + r() * 3, 0.2 + r() * 3, 0.2 + r() * 3]), a = p(), b = p(); if (boxesOverlap(a, b)) continue; n++; assert.ok(!(boxHides(a, b, d) && boxHides(b, a, d))); }
  assert.ok(n > 10000);
});
test('나1 아주 조금만 가려도 가림이에요', () => { const r = solveOrder(G, [thing('b', [0, 0, 0, 1, 1, 1]), thing('a', [1, 0.98, 0, 1, 1, 1])]); assert.deepEqual(r.pairs, [{ back: 'b', front: 'a' }]); assert.deepEqual(solveOrder(G, [thing('b', [0, 0, 0, 1, 1, 0.5]), thing('a', [1.02, -1, 0, 1, 1.03, 0.5])]).pairs, [{ back: 'b', front: 'a' }]); });
test('상관없는 물체끼리는 앞 꼭짓점의 화면 Y, 그다음 id 순이에요', () => assert.deepEqual(solveOrder(G, [thing('a', [9, 9, 0, 1, 1, 1]), thing('d', [0, 0, 0, 1, 1, 1]), thing('c', [20, -20, 0, 1, 1, 1]), thing('b', [-9, 14, 0, 1, 1, 1])]).order, ['c', 'd', 'b', 'a']));
test('나2 한 물체의 상자를 적는 순서를 바꿔도 그림이 같아요', () => { const a: B6 = [0, 0, 0, 1, 3, 2], b: B6 = [1, 2, 0, 2, 1, 2]; assert.deepEqual(drawAll(G, [thing('w', a, b)]).truth, drawAll(G, [thing('w', b, a)]).truth); });

test('나8 붙여 놓은 물체의 부드러운 가장자리 1px은 세지 않고, 몇 개를 뺐는지 적어요. 2px 넘게 나온 그림은 그대로 알려요 (검수 P29)', () => {
  // 상자 윤곽에서 grow px만큼 사방으로 번진 그림
  const soft = (id: string, b: [number, number, number, number, number, number], grow: number) => { const t = thing(id, b), L = drawBoxes(G, t.boxes, [200, 150, 90]), w = L.w + grow * 2, h = L.h + grow * 2, data = new Uint8Array(w * h * 4), [ax, ay] = anchorPoint(G, t.boxes); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let on = 0; for (let j = -grow; j <= grow; j++) for (let i = -grow; i <= grow; i++) { const X = x - grow + i, Y = y - grow + j; if (X >= 0 && Y >= 0 && X < L.w && Y < L.h && L.rgba[(Y * L.w + X) * 4 + 3]) on = 1; } if (on) data.set([200, 150, 90, 120], (y * w + x) * 4); } return { ...t, sprite: { anchor: [ax - L.x + grow, ay - L.y + grow] as [number, number], image: { width: w, height: h, data } } }; };
  // 화면에서 옆선이 딱 맞닿는 두 상자
  const pair = (grow: number) => checkOrder(G, [soft('a', [0, 1, 0, 1, 1, 1], grow), soft('b', [1, 0, 0, 1, 1, 1], grow)]), one = pair(1), two = pair(3); assert.equal(one.verdict, '합격', JSON.stringify(one.unsure)); assert.ok(one.softPixels > 5); assert.equal(two.verdict, '확인 필요'); assert.equal(two.unsure.length, 1);
});

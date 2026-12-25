import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { naturalZPx, toScreen, toTile, type Grid, type Vec3 } from '../src/core/coords.ts';
import { boxesOverlap, type Box } from '../src/core/occlude.ts';
import { anchorPoint, solveOrder, type Thing } from '../src/core/order.ts';
import { drawBoxes } from '../src/core/raster.ts';
import { checkMap } from '../src/core/map-check.ts';
import { placeSprite } from '../src/core/order-check.ts';
import { facing, groundCircle, walkDirection, World, type WorldObject } from '../src/core/world.ts';
import { buildGameFile } from '../src/game-file.ts';

const G: Grid = { view: 'diamond', W: 64, H: 32, zPx: naturalZPx('diamond', 64, 32) };
type B6 = [number, number, number, number, number, number];
const obj = (id: string, ...b: B6[]): WorldObject => ({ id, at: [0, 0, 0], boxes: b.map(([x, y, z, w, d, h]) => ({ from: [x, y, z], size: [w, d, h] })) });
const man = (id: string, x: number, y: number, s = 0.5): WorldObject => ({ id, at: [x, y, 0], boxes: [{ from: [-s / 2, -s / 2, 0], size: [s, s, 1.5] }] });
const asThing = (o: WorldObject): Thing => ({ id: o.id, boxes: o.boxes.map(b => ({ lo: [0, 1, 2].map(k => o.at[k] + b.from[k]) as Vec3, hi: [0, 1, 2].map(k => o.at[k] + b.from[k] + b.size[k]) as Vec3 })) });
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const HOUSE = obj('house', [2, 2, 0, 4, 1, 2]);
function town(seed: number, n: number, bent = 0): WorldObject[] { const r = random(seed), out: WorldObject[] = []; for (let k = 0; k < 400 && out.length < n; k++) { const x = r() * 12 | 0, y = r() * 12 | 0, w = 1 + r() * 3 | 0, d = 1 + r() * 3 | 0, h = 0.5 + r() * 2, o = r() < bent ? obj(`o${out.length}`, [x, y, 0, 1, d + 1, h], [x + 1, y + d, 0, w, 1, h]) : obj(`o${out.length}`, [x, y, 0, w, d, h]); if (out.every(q => asThing(q).boxes.every(a => asThing(o).boxes.every(b => !boxesOverlap(a, b))))) out.push(o); } return out; }
const wrongPairs = (order: string[], things: Thing[]) => { const at = new Map(order.map((id, i) => [id, i])); return solveOrder(G, things).pairs.filter(p => at.get(p.back)! > at.get(p.front)!).length; };

test('라1 같은 장면이면 order 명령과 같은 순서예요', () => { for (let s = 0; s < 30; s++) { const list = town(s, 14), w = new World(); for (const o of [...list].reverse()) w.put(o); assert.deepEqual(w.order().order, solveOrder(G, list.map(asThing)).order); } });
test('라2 캐릭터 여럿이 걷는 동안 매 순간 틀린 쌍이 0개예요. 같은 시험이 Y 정렬과 "앞인지"를 그대로 넣은 정렬은 잡아내요', () => {
  const list = town(3, 16), w = new World({ limit: [-1, -1, 14, 14] }), r = random(9), men: { id: string; d: [number, number] }[] = []; for (const o of list) w.put(o);
  for (let k = 0; men.length < 6 && k < 500; k++) { const m = man(`man${men.length}`, r() * 12, r() * 12); if (list.every(q => asThing(q).boxes.every(b => !boxesOverlap(asThing(m).boxes[0], b)))) { w.put(m); men.push({ id: m.id, d: [0, 0] }); } }
  let ySort = 0, naive = 0, frames = 0;
  for (let f = 0; f < 400; f++) {
    for (const m of men) { if (f % 25 === 0) { const a = r() * Math.PI * 2; m.d = [Math.cos(a) * 0.09, Math.sin(a) * 0.09]; } w.walk(m.id, ...m.d); }
    const things = w.ids().map(id => asThing(id.startsWith('man') ? { ...man(id, 0, 0), at: w.at(id) } : list.find(o => o.id === id)!)), a = w.order(); if (a.knots.length) continue; // 사람끼리 파고들면 순서가 없을 수 있어요
    frames++; assert.equal(wrongPairs(a.order, things), 0); assert.equal(a.order.length, things.length);
    if (wrongPairs([...things].sort((p, q) => anchorPoint(G, p.boxes)[1] - anchorPoint(G, q.boxes)[1]).map(t => t.id), things)) ySort++;
    const front = new Set(solveOrder(G, things).pairs.map(p => `${p.back}>${p.front}`)); if (wrongPairs([...things].sort((p, q) => (front.has(`${p.id}>${q.id}`) ? -1 : front.has(`${q.id}>${p.id}`) ? 1 : 0)).map(t => t.id), things)) naive++;
  }
  assert.ok(frames > 300, `${frames}`); assert.ok(ySort > 50, `Y 정렬이 틀린 화면 ${ySort}`); assert.ok(naive > 0, `비교를 그대로 넣은 정렬이 틀린 화면 ${naive}`);
});
test('라2 긴 집 둘레를 한 바퀴 도는 동안 순서가 맞고, Y 정렬은 어딘가에서 틀려요', () => {
  const w = new World().put(HOUSE).put(man('hero', 1.5, 1.5)); let y = 0; const path: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]], len = [5, 2, 5, 2];
  path.forEach((d, i) => { for (let s = 0; s < len[i] * 10; s++) { const [px, py] = w.at('hero'); w.moveTo('hero', px + d[0] / 10, py + d[1] / 10); const t = [asThing(HOUSE), asThing({ ...man('hero', 0, 0), at: w.at('hero') })]; assert.equal(wrongPairs(w.order().order, t), 0); if (wrongPairs([...t].sort((p, q) => anchorPoint(G, p.boxes)[1] - anchorPoint(G, q.boxes)[1]).map(v => v.id), t)) y++; } }); assert.ok(y > 5, `${y}`);
});
test('라3 못 푸는 순간에도 모든 물체가 한 번씩 들어간 순서와 묶음을 돌려줘요. 넣은 차례가 달라도 같은 답이에요', () => {
  for (let s = 0; s < 40; s++) { const list = [...town(s, 9, 0.6), obj('A', [20, 0, 1, 1, 2, 1]), obj('B', [21, 0, 0, 1, 1, 2]), obj('C', [20, 1, 0, 2, 1, 1]), obj('tail', [24, 4, 0, 1, 1, 1])], a = new World(), b = new World(); for (const o of list) a.put(o); for (const o of [...list].reverse()) b.put(o); const x = a.order(); assert.deepEqual(b.order(), x); assert.deepEqual([...x.order].sort(), list.map(o => o.id).sort()); assert.ok(x.knots.some(k => k.join() === 'A,B,C')); const bad = new Set(x.knots.flat()), at = new Map(x.order.map((id, i) => [id, i])); for (const p of solveOrder(G, list.map(asThing)).pairs) if (!bad.has(p.back) || !bad.has(p.front)) assert.ok(at.get(p.back)! < at.get(p.front)!, '묶음 밖의 순서는 여전히 맞아야 해요'); }
});

const WALL = obj('wall', [0, 0, 0, 4, 0.1, 2]);
test('라4 벽으로 여덟 방향에서 걸어가면 모두 막혀요', () => { const w = new World().put(obj('block', [0, 0, 0, 1, 1, 2])); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, m = w.slide(0.5 - Math.cos(a) * 3, 0.5 - Math.sin(a) * 3, [0.5, 0.5, 1.5], Math.cos(a) * 3, Math.sin(a) * 3); assert.equal(m.hits[0]?.id, 'block'); assert.ok(Math.max(Math.abs(m.x - 0.5), Math.abs(m.y - 0.5)) >= 0.75 - 1e-6, `${i} ${m.x},${m.y}`); } });
test('라4 한 번에 10칸을 움직여도 두께 0.1칸 벽 앞에서 멈춰요', () => { const w = new World().put(WALL), m = w.slide(2, 5, [0.2, 0.2, 0.2], 0, -10); assert.ok(Math.abs(m.y - 0.2) < 1e-9); const d = w.slide(1, 4, [0.2, 0.2, 0.2], 2, -10); assert.ok(d.y >= 0.2 - 1e-9 && Math.abs(d.x - 3) < 1e-9, `${d.x},${d.y}`); });
test('라4 무작위로 크게 움직여도 막힌 자리와 겹치지 않고, 지나온 길이 벽을 건너뛰지 않아요', () => {
  for (let s = 0; s < 20; s++) { const list = town(s + 50, 14), w = new World(), r = random(s), size: Vec3 = [0.4, 0.4, 1.5]; for (const o of list) w.put(o); let x = -2, y = -2; const boxes = list.flatMap(o => asThing(o).boxes), clash = (px: number, py: number, e = 1e-6) => boxes.some(b => px + 0.2 > b.lo[0] + e && px - 0.2 < b.hi[0] - e && py + 0.2 > b.lo[1] + e && py - 0.2 < b.hi[1] - e);
    for (let k = 0; k < 300; k++) { const dx = (r() - 0.5) * 12, dy = (r() - 0.5) * 12, m = w.slide(x, y, size, dx, dy); assert.ok(!clash(m.x, m.y), `${s} ${k}`);
      // 부딪히지 않았다면 곧은 길 전체가 비어 있어야 해요
      if (!m.hits.length) for (let t = 0; t <= 1; t += 0.02) assert.ok(!clash(x + dx * t, y + dy * t, 0.02)); x = m.x; y = m.y; } }
});
test('라5 이어진 벽 세 장을 비스듬히 밀며 걸어도 이음매에 걸리지 않아요', () => { for (const y0 of [1.25, 1.2500000001, 1.3]) { const w = new World().put(obj('a', [0, 0, 0, 1, 1, 2])).put(obj('b', [1, 0, 0, 1, 1, 2])).put(obj('c', [2, 0, 0, 1, 1, 2])); let x = 0.3, y = y0; for (let i = 0; i < 60; i++) { const m = w.slide(x, y, [0.5, 0.5, 1.5], 0.04, -0.04); assert.ok(Math.abs(m.x - x - 0.04) < 1e-9, `${i}번째 걸음에서 걸렸어요`); x = m.x; y = m.y; } assert.ok(Math.abs(y - 1.25) < 1e-9 && x > 2.6); } });
test('라5 ㄱ자 벽 구석으로 밀면 멈추고 떨리지 않아요', () => { const w = new World().put(obj('L', [0, 0, 0, 1, 4, 2], [1, 3, 0, 3, 1, 2])); let p = w.slide(3, 1, [0.5, 0.5, 1.5], -5, 5); const first = [p.x, p.y]; assert.ok(Math.abs(p.x - 1.25) < 1e-9 && Math.abs(p.y - 2.75) < 1e-9); for (let i = 0; i < 20; i++) { p = w.slide(p.x, p.y, [0.5, 0.5, 1.5], -0.1, 0.1); assert.deepEqual([p.x, p.y], first); } });
test('라4 머리 위의 다리와 납작한 러그, solid: false는 막지 않아요. 바닥 끝은 막아요', () => { const w = new World({ limit: [0, 0, 10, 10] }).put(obj('bridge', [0, 4, 1.6, 10, 1, 0.3])).put(obj('rug', [0, 6, 0, 10, 1, 0])).put({ ...obj('bush', [0, 7, 0, 10, 1, 1]), solid: false }); const m = w.slide(5, 1, [0.5, 0.5, 1.5], 0, 20); assert.ok(Math.abs(m.y - 9.75) < 1e-9); assert.equal(m.hits[0].id, ''); assert.ok(w.slide(5, 1, [0.5, 0.5, 1.8], 0, 20).y < 4, '키가 크면 다리에 걸려요'); });
test('파고든 채로 시작하면 걸어 나올 수 있고, 무엇에 끼었는지 알려요', () => { const w = new World().put(obj('box', [0, 0, 0, 2, 2, 2])), m = w.slide(1, 1, [0.5, 0.5, 1.5], 5, 0); assert.deepEqual(m.inside, ['box']); assert.equal(m.x, 6); });

test('라6 방향키 → 바닥 방향. 바닥에서는 빠르기가 같고 화면에서는 1 : 0.791 : 0.5로 보여요', () => {
  assert.deepEqual(walkDirection('diamond', 0, -1).map(v => +v.toFixed(6)), [-0.707107, -0.707107]); const look = (kx: number, ky: number) => { const d = walkDirection('diamond', kx, ky), a = toScreen(G, d[0], d[1]); assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-12); return { a, n: Math.hypot(...a) }; };
  const side = look(1, 0).n; assert.ok(Math.abs(look(1, -1).n / side - 0.790569) < 1e-5); assert.ok(Math.abs(look(0, -1).n / side - 0.5) < 1e-9);
  for (const [kx, ky] of [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]) { const { a } = look(kx, ky); assert.equal(Math.sign(Math.round(a[0])), kx); assert.equal(Math.sign(Math.round(a[1])), ky); } assert.deepEqual(walkDirection('diamond', 0, 0), [0, 0]);
});
test('라7 바닥의 여덟 방향은 화면에서 0, 26.565, 90, 153.435도와 반대쪽. 경계는 바닥에서 45도씩', () => {
  const want = [0, 26.565, 90, 153.435, 180, 206.565, 270, 333.435], dirs = [[1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]], name = ['오른쪽', '오른쪽 아래', '아래', '왼쪽 아래', '왼쪽', '왼쪽 위', '위', '오른쪽 위'];
  dirs.forEach(([x, y], i) => { const f = facing(G, x, y); assert.equal(f.index, i); assert.equal(f.name, name[i]); assert.ok(Math.abs(f.screenAngle - want[i]) < 0.001, `${f.screenAngle}`); });
  // 틀린 예: 화면을 45도씩 나누는 방법은 바닥 방향 (1, 0)에서 20도 돌아간 걸음을 다르게 읽어요
  const byScreen = (x: number, y: number) => { const [sx, sy] = toScreen(G, x, y); return ((Math.round(Math.atan2(sy, sx) / (Math.PI / 4)) % 8) + 8) % 8; }; let differ = 0; for (let a = 0; a < 360; a++) { const x = Math.cos(a * Math.PI / 180), y = Math.sin(a * Math.PI / 180), mine = facing(G, x, y).index, base = Math.round(((a + 45) % 360) / 45) % 8; assert.equal(mine, base); if (byScreen(x, y) !== mine) differ++; } assert.ok(differ > 40, `${differ}`);
});
test('라9 바닥의 원은 화면에서 타원', () => { const c = groundCircle(G, 2); for (let a = 0; a < 360; a += 7) { const [x, y] = toScreen(G, 2 * Math.cos(a * Math.PI / 180), 2 * Math.sin(a * Math.PI / 180)); assert.ok(Math.abs((x / c.rx) ** 2 + (y / c.ry) ** 2 - 1) < 1e-9); } });

/** 그림을 점마다 그려 보고 맨 앞의 id를 적은 참값 */
function idMap(w: World, list: Thing[]) { const top = new Map<string, string>(); for (const id of w.order().order) { const L = drawBoxes(G, list.find(t => t.id === id)!.boxes, [255, 255, 255]); for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.rgba[(y * L.w + x) * 4 + 3]) top.set(`${x + L.x},${y + L.y}`, id); } return top; }
test('라8 라11 가리는 물체와 고르기가 점마다 그려 본 답과 같아요', () => {
  for (let s = 0; s < 6; s++) { const list = town(s + 20, 12).map(o => o), hero = man('hero', 6.2, 6.3), w = new World(); for (const o of list) if (!asThing(o).boxes.some(b => boxesOverlap(b, asThing(hero).boxes[0]))) w.put(o); w.put(hero); const things = w.ids().map(id => asThing(id === 'hero' ? hero : list.find(o => o.id === id)!)), top = idMap(w, things);
    const L = drawBoxes(G, asThing(hero).boxes, [255, 255, 255]); let all = 0, seen = 0; const by = new Set<string>(); for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.rgba[(y * L.w + x) * 4 + 3]) { all++; const id = top.get(`${x + L.x},${y + L.y}`)!; if (id === 'hero') seen++; else by.add(id); } const h = w.hiders('hero'); assert.ok(Math.abs(h.visible - seen / all) < 1e-9); for (const id of by) assert.ok(h.by.some(v => v.id === id)); for (const v of h.by) assert.ok(solveOrder(G, things).pairs.some(p => p.back === 'hero' && p.front === v.id));
    for (const [k, id] of [...top].filter((_, i) => i % 97 === 0)) { const [x, y] = k.split(',').map(Number); assert.equal(w.pick(x + 0.5, y + 0.5).id, id); } assert.equal(w.pick(-5000, 0).id, null); }
  const w = new World(), p = w.pick(...toScreen(G, 3.5, 2.25, 1), 1); assert.ok(Math.abs(p.ground[0] - 3.5) < 1e-9 && Math.abs(p.ground[1] - 2.25) < 1e-9); assert.deepEqual(toTile(G, 0, 0), [0, 0, 0]);
});
test('라8 그림의 투명도를 주면 창으로 보이는 만큼 보여요', () => {
  const wall = asThing(obj('wall', [0, 2, 0, 4, 1, 3])), L = drawBoxes(G, wall.boxes, [255, 255, 255]), alpha = new Uint8Array(L.w * L.h); for (let i = 0; i < alpha.length; i++) { const x = i % L.w, y = i / L.w | 0; alpha[i] = L.rgba[i * 4 + 3] && !(x > 60 && x < 110 && y > 60 && y < 200) ? 255 : 0; } const [ax, ay] = anchorPoint(G, wall.boxes), plain = new World().put(obj('wall', [0, 2, 0, 4, 1, 3])).put(man('hero', 1.6, 1.6)), holed = new World().put({ ...obj('wall', [0, 2, 0, 4, 1, 3]), image: { width: L.w, height: L.h, alpha, anchor: [ax - L.x, ay - L.y] } }).put(man('hero', 1.6, 1.6)); assert.equal(plain.hiders('hero').visible, 0); assert.ok(holed.hiders('hero').visible > 0.2);
});
test('라12 겹쳐 보기: 상자 선, 번호, 막힌 자리, 가리는 물체', () => { const w = new World().put(HOUSE).put(obj('rug', [0, 0, 0, 1, 1, 0])).put(man('hero', 3, 1.5)), o = w.overlay('hero'); assert.equal(o.lines.length, 36); assert.deepEqual(o.labels.map(l => l.id), w.order().order); assert.deepEqual(o.labels.map(l => l.number), [1, 2, 3]); assert.deepEqual(o.blocked.map(b => b.id).sort(), ['hero', 'house']); assert.deepEqual(o.hiding, ['house']); assert.deepEqual(o.blocked.find(b => b.id === 'house')!.points[0], toScreen(G, 2, 2)); });
test('게임 파일: 저장소에 든 것이 지금 코드와 같고, 다른 파일 없이 돌고, Node 전용 기능을 쓰지 않아요', async () => {
  const text = buildGameFile(), file = new URL('../game/mareumo-game.mjs', import.meta.url); assert.equal(readFileSync(file, 'utf8'), text, 'npm run game으로 다시 만들어 주세요'); assert.doesNotMatch(text, /^\s*import |\brequire\(|\bprocess\.|\bBuffer\b|node:/m);
  const m = await import(file.href), w = new m.World(); for (const o of town(1, 12)) w.put(o); assert.deepEqual(w.order().order, solveOrder(G, town(1, 12).map(asThing)).order); const box: Box = asThing(HOUSE).boxes[0]; assert.ok(box);
});
test('라8 줄기만 상자이고 잎이 큰 나무 뒤도 찾아요. 정답은 그린 순서대로 점마다 덮어 본 것이에요 (검수 P24)', () => {
  const r = random(7), w = 160, h = 200, alpha = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (((x - 80) / 78) ** 2 + ((y - 70) / 68) ** 2 < 1 || (Math.abs(x - 80) < 8 && y > 100)) alpha[y * w + x] = 255;
  const tree = (id: string, x: number, y: number): WorldObject => ({ id, at: [x, y, 0], boxes: [{ from: [0, 0, 0], size: [0.25, 0.25, 2] }], image: { width: w, height: h, alpha, anchor: [80, 199] } }); let found = 0, outside = 0;
  for (let n = 0; n < 150; n++) {
    const world = new World({ tile: [64, 32] }), all = [tree('나무1', 4, 4), tree('나무2', 5.5, 2.5), obj('담', [2, 6, 0, 3, 0.3, 1]), man('사람', 1 + r() * 6, 1 + r() * 6)]; for (const o of all) world.put(o);
    const order = world.order().order, me = drawBoxes(G, asThing(all[3]).boxes, [1, 1, 1]), want: string[] = [];
    for (const id of order.slice(order.indexOf('사람') + 1)) { const o = all.find(q => q.id === id)!, t = asThing(o), [ax, ay] = anchorPoint(G, t.boxes), L = o.image ? { x: Math.round(ax - 80), y: Math.round(ay - 199), w, h, on: (i: number) => alpha[i] > 0 } : (() => { const d = drawBoxes(G, t.boxes, [1, 1, 1]); return { ...d, on: (i: number) => d.rgba[i * 4 + 3] > 0 }; })(); let hit = false; for (let y = 0; y < me.h && !hit; y++) for (let x = 0; x < me.w && !hit; x++) { const X = x + me.x - L.x, Y = y + me.y - L.y; if (me.rgba[(y * me.w + x) * 4 + 3] && X >= 0 && Y >= 0 && X < L.w && Y < L.h && L.on(Y * L.w + X)) hit = true; } if (hit) want.push(id); }
    const got = world.hiders('사람'); assert.deepEqual(got.by.map(v => v.id).sort(), want.sort(), `${n} ${JSON.stringify(got)} ${want} ${order} ${all[3].at}`); if (want.length) { found++; assert.ok(got.visible < 1); } if (want.some(id => id.startsWith('나무') && !solveOrder(G, all.map(asThing)).pairs.some(p => p.back === '사람' && p.front === id))) outside++;
  }
  assert.ok(found > 15 && outside > 5, `${found} ${outside}`);
});
test('라13 숫자가 아닌 자리와 0보다 작은 크기는 이름과 함께 알려요 (검수 P26)', () => {
  const world = new World({ tile: [64, 32] }); world.put(man('hero', 1, 1)); const was = world.at('hero');
  for (const go of [() => world.moveTo('hero', NaN, 1), () => world.walk('hero', Infinity, 0), () => world.walk('hero', 0, NaN), () => world.put({ id: 'hero', at: [1, 1, 0], boxes: [{ from: [0, 0, 0], size: [1, -1, 1] }] }), () => world.put({ id: 'hero', boxes: [{ from: [0, 0, 0], size: [1, 1, 1] }] } as any), () => world.put({ id: 'hero', at: [0, 0, 0], boxes: [{ from: [0, 0], size: [1, 1, 1] }] } as any)]) assert.throws(go, /hero.*(숫자|커야|0보다)/s);
  assert.deepEqual(world.at('hero'), was, '오류가 나면 있던 자리 그대로예요'); world.put({ id: '러그', at: [0, 0, 0], boxes: [{ from: [0, 0, 0], size: [1, 1, 0] }] });
});

test('라14 drawAt으로 놓은 그림은 order가 그린 자리와 픽셀까지 같아요. 뒤 꼭짓점에 놓으면 어긋나요 (검수 P30)', () => {
  const r = random(3); let off = 0; for (let n = 0; n < 40; n++) { const image = { width: 70, height: 90, data: new Uint8Array(70 * 90 * 4) }, anchor: [number, number] = [Math.round(r() * 60), 80], o = { ...obj('a', [0, 0, 0, 1 + r() * 3, 1 + r() * 3, 1], [0, 0, 1, 0.5, 0.5, 1]), at: [r() * 9, r() * 9, 0] as Vec3, anchor, file: 'a.png' }, w = new World({ tile: [64, 32] }).put(o), L = placeSprite(G, { ...asThing(o), sprite: { anchor, image } }), d = w.drawAt('a'); assert.deepEqual(d, { x: L.x, y: L.y, file: 'a.png' }); const [bx, by] = toScreen(G, ...o.at); if (Math.round(bx - anchor[0]) !== L.x || Math.round(by - anchor[1]) !== L.y) off++; }
  assert.equal(off, 40, '뒤 꼭짓점에 놓은 그림은 모두 틀려야 해요'); assert.throws(() => new World({ tile: [64, 32] }).put(HOUSE).drawAt('house'), /anchor/);
});
test('라15 World.from: 장면 파일과 물체 정보를 그대로 읽은 세계의 순서와 막힌 자리가 order, map과 같아요', () => {
  const props = { 집: { file: '집.png', anchor: [96, 140] as [number, number], boxes: [{ from: [0, 0, 0], size: [2, 3, 1.5] }] as any }, 덤불: { boxes: [{ from: [0, 0, 0], size: [1, 1, 0.5] }] as any, solid: false } }, scene = { view: 'diamond' as const, tile: [64, 32] as [number, number], map: { size: [12, 12] as [number, number] }, objects: [{ id: '집1', prop: '집', at: [1, 1, 0] as Vec3 }, { id: '집2', prop: '집', at: [6, 4, 0] as Vec3 }, { id: '덤불', prop: '덤불', at: [4, 8, 0] as Vec3 }, { id: '담', at: [0, 6, 0] as Vec3, boxes: [{ from: [0, 0, 0], size: [5, 0.3, 1] }] as any }] };
  for (const w of [World.from({ ...scene, props: 'props.json' }, { props }), World.from(scene, props), World.from({ ...scene, props })]) {
    const things = scene.objects.map((o: any) => asThing({ id: o.id, at: o.at, boxes: o.boxes ?? (props as any)[o.prop].boxes })); assert.deepEqual(w.order().order, solveOrder(G, things).order); assert.equal(w.drawAt('집1').file, '집.png');
    const m = checkMap({ grid: G, objects: things.map(t => ({ ...t, solid: t.id !== '덤불' })), size: [12, 12], walker: [0.5, 0.5, 1.5], start: [5, 3], targets: [] }, 4), r = random(5); let x = 5, y = 3; for (let i = 0; i < 300; i++) { const a = r() * 7, q = w.slide(x, y, [0.5, 0.5, 1.5], Math.cos(a), Math.sin(a)); x = q.x; y = q.y; assert.equal(m.floor.where(x, y), 1, `${x} ${y}`); }
  }
  assert.throws(() => World.from({ ...scene, props: 'props.json' }), /props.json/); assert.throws(() => World.from(scene, { 집: props.집 }), /덤불/); assert.throws(() => World.from({ ...scene, objects: [scene.objects[3], scene.objects[3]] }), /겹쳐요/);
});

// ---- 그림의 투명도 받기와 층 다시 쓰기 (검수 P40, P42) ----
/** 창이 하나 뚫린 벽 그림의 투명도: 가운데 세로 띠가 투명해요 */
function wallAlpha(w: number, h: number, hole: boolean) { const a = new Uint8Array(w * h).fill(255); if (hole) for (let y = 0; y < h; y++) for (let x = Math.floor(w * 0.35); x < Math.floor(w * 0.65); x++) a[y * w + x] = 0; return a; }
const SCENE = { tile: [64, 32] as [number, number], props: 'props.json', objects: [{ id: '벽', prop: 'wall', at: [3, 5, 0] as Vec3 }, { id: '돌', at: [8, 8, 0] as Vec3, boxes: [{ from: [0, 0, 0] as Vec3, size: [1, 1, 0.5] as Vec3 }] }] };
const PROPS = { props: { wall: { file: 'img/wall.png', anchor: [128, 190] as [number, number], boxes: [{ from: [0, 0, 0] as Vec3, size: [4, 0.5, 3] as Vec3 }] } } };
const HERO: WorldObject = { id: 'hero', at: [4.5, 4.2, 0], boxes: [{ from: [0, 0, 0], size: [0.5, 0.5, 1.5] }] };

test('P40 World.from에 그림의 투명도를 주면, 물체를 다시 넣지 않아도 그림의 점으로 가림을 재요', () => {
  const w = 144, h = 190, images = (hole: boolean) => ({ 'img/wall.png': { width: w, height: h, alpha: wallAlpha(w, h, hole) } });
  const solid = World.from(SCENE, PROPS, { images: images(false) }).put(HERO), open = World.from(SCENE, PROPS, { images: images(true) }).put(HERO), boxes = World.from(SCENE, PROPS).put(HERO);
  // 손으로 다시 넣은 것과 같은 답이에요
  const byHand = World.from(SCENE, PROPS); byHand.put({ id: '벽', at: [3, 5, 0], boxes: PROPS.props.wall.boxes, file: 'img/wall.png', anchor: [128, 190], image: { width: w, height: h, alpha: wallAlpha(w, h, true), anchor: [128, 190] } }).put(HERO);
  assert.deepEqual(open.hiders('hero'), byHand.hiders('hero')); assert.deepEqual(open.drawAt('벽'), boxes.drawAt('벽')); assert.deepEqual(open.order(), boxes.order());
  // 틀린 예: 창이 뚫린 그림과 막힌 그림은 답이 달라야 해요. 같으면 투명도를 안 읽은 거예요
  assert.ok(open.hiders('hero').visible > solid.hiders('hero').visible + 0.1, `${open.hiders('hero').visible} ${solid.hiders('hero').visible}`); assert.notEqual(open.hiders('hero').visible, boxes.hiders('hero').visible);
  // 창 자리를 누르면 벽이 아니라 뒤의 것이 골라져요
  const at = open.drawAt('벽'); assert.equal(open.pick(at.x + w / 2, at.y + h / 2).id === '벽', false); assert.equal(solid.pick(at.x + w / 2, at.y + h / 2).id, '벽');
});
test('P40 틀린 예: 크기가 안 맞는 투명도, anchor 없는 그림은 바로 알려요. 장면에 없는 그림은 그냥 둬요', () => {
  assert.throws(() => World.from(SCENE, PROPS, { images: { 'img/wall.png': { width: 144, height: 190, alpha: new Uint8Array(10) } } }), /가로 × 세로/);
  assert.throws(() => World.from(SCENE, { props: { wall: { ...PROPS.props.wall, anchor: undefined } } } as any, { images: { 'img/wall.png': { width: 2, height: 2, alpha: new Uint8Array(4) } } }), /anchor가 없어서/);
  assert.deepEqual(World.from(SCENE, PROPS, { images: { '없는.png': { width: 2, height: 2, alpha: new Uint8Array(4) } } }).ids(), ['벽', '돌']);
});

test('P42 그림으로 재는 물체는 움직여도 투명도를 한 번만 읽고, 답은 새로 만든 세계와 같아요', () => {
  const w = 30, h = 70; let reads = 0; const base = new Uint8Array(w * h).fill(255), counted = new Proxy(base, { get: (t, k) => { if (typeof k === 'string' && /^\d+$/.test(k)) reads++; const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v; } });
  const hero = (alpha: ArrayLike<number>, x: number, y: number): WorldObject => ({ ...HERO, at: [x, y, 0], anchor: [15, 78], image: { width: w, height: h, alpha, anchor: [15, 78] } }), images = { 'img/wall.png': { width: 144, height: 190, alpha: wallAlpha(144, 190, true) } };
  const world = World.from(SCENE, PROPS, { images }).put(hero(counted, 4.5, 4.2)), seen: number[] = [];
  for (let n = 0; n < 40; n++) {
    const x = 3.1 + n * 0.097, y = 4.2 + (n % 5) * 0.013; world.moveTo('hero', x, y); const got = world.hiders('hero'), fresh = World.from(SCENE, PROPS, { images }).put(hero(base, x, y)).hiders('hero');
    assert.deepEqual(got, fresh, `${n}`); assert.deepEqual(world.drawAt('hero'), World.from(SCENE, PROPS, { images }).put(hero(base, x, y)).drawAt('hero')); seen.push(got.visible);
  }
  assert.equal(reads, w * h, `투명도를 ${reads / (w * h)}번 읽었어요`);
  // 틀린 예: 자리가 바뀌면 답도 바뀌어야 해요. 늘 같은 답이면 옛 층을 옛 자리에 그대로 쓰는 거예요
  assert.ok(new Set(seen.map(v => v.toFixed(3))).size > 5, `${[...new Set(seen)]}`);
  // 같은 id로 다른 그림을 넣으면 새로 읽어요
  world.put(hero(new Uint8Array(w * h), 4.5, 4.2)); assert.equal(world.hiders('hero').visible, 0);
});
test('P42 상자로 재는 물체는 반 칸 아래로만 옮겨도 층을 다시 그려요 (자리만 옮기면 틀려요)', () => {
  const world = World.from(SCENE, PROPS).put(HERO);
  for (const [x, y] of [[4.5, 4.2], [4.513, 4.207], [4.9, 4.31], [5.77, 4.05]]) { world.moveTo('hero', x, y); assert.deepEqual(world.hiders('hero'), World.from(SCENE, PROPS).put({ ...HERO, at: [x, y, 0] }).hiders('hero')); }
});
test('게임 파일에 floorSpots가 들어 있어요', () => { assert.match(buildGameFile(), /export \{[^}]*floorSpots[^}]*\}/); assert.equal(readFileSync(new URL('../game/mareumo-game.mjs', import.meta.url), 'utf8'), buildGameFile(), 'npm run game으로 game/mareumo-game.mjs를 다시 만들어 주세요'); });

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { naturalZPx, type Vec3 } from '../src/core/coords.ts';
import { checkMap, type MapObject } from '../src/core/map-check.ts';
import type { Box } from '../src/core/occlude.ts';
import { World } from '../src/core/world.ts';
import { readPng } from '../src/io/png.ts';

const G = { view: 'diamond' as const, W: 64, H: 32, zPx: naturalZPx('diamond', 64, 32) }, MAN: Vec3 = [0.5, 0.5, 1.5];
const wall = (id: string, x: number, y: number, w: number, d: number, h = 1, z = 0, more: Partial<MapObject> = {}): MapObject => ({ id, boxes: [{ lo: [x, y, z], hi: [x + w, y + d, z + h] }], ...more });
const check = (objects: MapObject[], o: { start?: [number, number]; targets?: [string, number, number][]; walker?: Vec3; size?: [number, number]; step?: number } = {}) => checkMap({ grid: G, objects, size: o.size ?? [10, 10], walker: o.walker ?? MAN, start: o.start ?? [5, 2], targets: (o.targets ?? [['보물', 5, 8]]).map(([id, x, y]) => ({ id, at: [x, y] })) }, o.step ?? 0.5);
const door = (width: number, at = 4) => [wall('왼벽', 0, 5, at, 0.5), wall('오른벽', at + width, 5, 10 - at - width, 0.5)];
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

test('마2 폭 1칸 문은 합격, 막힌 벽은 불합격이고 목표 id를 적어요', () => {
  const ok = check(door(1)); assert.equal(ok.verdict, '합격', JSON.stringify({ ...ok, floor: 0, hidden: 0 })); assert.deepEqual(ok.unreachable, []);
  const no = check([wall('벽', 0, 5, 10, 0.5)], { targets: [['보물', 5, 8], ['가까운 것', 2, 2], ['열쇠', 1, 9]] }); assert.equal(no.verdict, '불합격'); assert.deepEqual(no.unreachable, ['보물', '열쇠']);
});
test('마2 마3 문이 사람보다 좁으면 불합격이고 틈의 폭을 적어요. 폭이 똑같으면 지나가요', () => {
  const no = check(door(0.4)); assert.equal(no.verdict, '불합격'); assert.deepEqual(no.unreachable, ['보물']); assert.equal(no.gaps.length, 1); assert.ok(Math.abs(no.gaps[0].width - 0.4) < 1e-9); assert.deepEqual([...no.gaps[0].between].sort(), ['오른벽', '왼벽']);
  for (const at of [4, 0.3 + 0.1, 3.3]) { const same = check(door(0.5, at)); assert.equal(same.verdict, '합격', `${at}`); assert.deepEqual(same.gaps, []); }
});
test('마3 지도 끝과 물체 사이, 다른 물체로 메워진 틈, 칸마다 나뉜 벽', () => {
  const edge = check([wall('상자', 0.3, 3, 2, 2)]); assert.equal(edge.verdict, '확인 필요'); assert.deepEqual(edge.gaps.map(g => g.between), [['지도 끝', '상자']]); assert.ok(Math.abs(edge.gaps[0].width - 0.3) < 1e-9);
  const filled = [wall('a', 2, 4, 1, 1), wall('b', 3.3, 4, 1, 1), wall('마개', 3, 4, 0.3, 1)]; assert.deepEqual(check(filled).gaps, []);
  const half = check([wall('a', 2, 4, 1, 2), wall('b', 3.3, 4, 1, 2), wall('마개', 3, 4, 0.3, 1)]).gaps; assert.equal(half.length, 1); assert.deepEqual(half[0].rect, [3, 5, 3.3, 6]);
  const split = check([wall('a', 2, 4, 1, 1), wall('a2', 2, 5, 1, 1), wall('b', 3.3, 4, 1, 2)]).gaps; assert.equal(split.length, 2, '물체가 다르면 따로 적어요');
});
test('마1 막힌 자리와 지도 밖에 놓인 시작과 목표', () => {
  const a = check([wall('상자', 4, 1, 2, 2)]); assert.equal(a.verdict, '불합격'); assert.deepEqual(a.misplaced, [{ id: '시작', why: '막힌 자리', by: ['상자'] }]);
  const b = check([], { start: [9.9, 5], targets: [['t', -3, 2]] }); assert.deepEqual(b.misplaced.map(p => [p.id, p.why]), [['시작', '지도 밖'], ['t', '지도 밖']]); assert.deepEqual(b.unreachable, []);
  assert.equal(check([wall('상자', 4, 7, 2, 0.75)]).misplaced.length, 0, '벽에 딱 붙은 자리는 막힌 자리가 아니에요');
});
test('마2 모서리만 맞닿은 벽 사이로는 못 지나가요', () => { const r = check([wall('a', 0, 5, 5, 0.5), wall('b', 5, 4.5, 5, 0.5)]); assert.deepEqual(r.unreachable, ['보물']); assert.equal(check([wall('a', 0, 5, 5, 0.5), wall('b', 5, 4.5, 5, 0.5)], { walker: [0.01, 0.01, 1] }).verdict, '불합격'); });
test('떠 있는 상판 밑: 사람 키보다 높으면 지나가고 낮으면 못 가요. solid false와 높이 0은 안 막아요', () => {
  assert.deepEqual(check([wall('상판', 0, 5, 10, 0.5, 0.3, 1.5)]).unreachable, []); assert.deepEqual(check([wall('상판', 0, 5, 10, 0.5, 0.3, 1.4)]).unreachable, ['보물']);
  assert.deepEqual(check([wall('덤불', 0, 5, 10, 0.5, 0.4, 0, { solid: false })]).unreachable, []); assert.deepEqual(check([wall('러그', 0, 5, 10, 0.5, 0)]).unreachable, []);
});
test('마4 갇힌 자리를 넓이와 함께 적어요', () => { const r = check([wall('위', 5, 5, 3, 0.2), wall('아래', 5, 7.8, 3, 0.2), wall('왼', 5, 5.2, 0.2, 2.6), wall('오', 7.8, 5.2, 0.2, 2.6)], { targets: [] }); assert.equal(r.pockets.length, 1); assert.ok(Math.abs(r.pockets[0].area - 2.1 * 2.1) < 1e-6, `${r.pockets[0].area}`); const [x, y] = r.pockets[0].at; assert.ok(x > 5.2 && x < 7.8 && y > 5.2 && y < 7.8); assert.deepEqual(r.unreachable, []); });
test('마5 마6 높은 벽 바로 뒤는 완전히 가려져요. 그림에 창이 있으면 그 자리는 빠져요', () => {
  const big = wall('성벽', 3, 5, 4, 0.5, 3), r = check([big], { start: [5, 8.5], targets: [['우물', 4.5, 4.25]], step: 0.25 }); assert.equal(r.verdict, '확인 필요'); assert.deepEqual(r.hiddenTargets, [{ id: '우물', by: ['성벽'] }]); assert.ok(r.hidden.full.length >= 1 && r.hidden.full[0].by.includes('성벽')); assert.ok(r.hidden.full[0].at[1] < 5);
  // 같은 벽에 큰 창이 뚫린 그림
  const w = 320, h = 320, data = new Uint8Array(w * h * 4).fill(255); for (let y = 120; y < 250; y++) for (let x = 60; x < 260; x++) data[(y * w + x) * 4 + 3] = 0;
  const open = check([{ ...big, sprite: { anchor: [288, 304], image: { width: w, height: h, data } } }], { start: [5, 8.5], targets: [['우물', 4.5, 4.25]], step: 0.25 }); assert.deepEqual(open.hiddenTargets, []);
  assert.deepEqual(check([wall('낮은 벽', 3, 5, 4, 0.5, 0.5)], { start: [5, 8.5] }).hidden.full, []);
});
test('마7 ㄱ자 벽 안쪽은 순서가 깨져요. 못 가는 안쪽이면 적지 않아요', () => {
  const bend = (id: string, closed: boolean): MapObject => ({ id, boxes: [{ lo: [4, 4, 0], hi: [4.3, 7, 1.5] }, { lo: [4.3, 6.7, 0], hi: [7, 7, 1.5] }, ...(closed ? [{ lo: [4.3, 4, 0], hi: [7, 4.3, 1.5] }, { lo: [6.7, 4.3, 0], hi: [7, 6.7, 1.5] }] as Box[] : [])] });
  const r = check([bend('ㄱ', false)], { targets: [] }); assert.equal(r.verdict, '불합격'); assert.ok(r.broken.every(b => b.with.includes('ㄱ')));
  const ring = check([bend('ㅁ', true)], { targets: [] }); assert.equal(ring.pockets.length, 1); assert.ok(ring.broken.every(b => ring.floor.where(...b.at) === 1), '갇힌 안쪽은 보지 않아요');
});

/** 정답을 따로 구해요: 0.1칸 배수로만 놓은 장면이라 0.05칸 격자로 훑으면 정확해요 */
function truth(objects: MapObject[], size: number, man: number, start: number[], at: number[]): boolean {
  const S = 0.05, n = Math.round(size / S) + 1, free = new Uint8Array(n * n), h = man / 2, i = (v: number) => Math.round(v / S);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const X = x * S, Y = y * S; free[y * n + x] = X >= h - 1e-9 && Y >= h - 1e-9 && X <= size - h + 1e-9 && Y <= size - h + 1e-9 && !objects.some(o => o.boxes.some(b => X > b.lo[0] - h + 1e-6 && X < b.hi[0] + h - 1e-6 && Y > b.lo[1] - h + 1e-6 && Y < b.hi[1] + h - 1e-6)) ? 1 : 0; }
  const s = i(start[1]) * n + i(start[0]), t = i(at[1]) * n + i(at[0]); if (!free[s] || !free[t]) return false; const seen = new Uint8Array(n * n), stack = [s]; seen[s] = 1;
  while (stack.length) { const c = stack.pop()!; if (c === t) return true; for (const q of [c % n ? c - 1 : -1, c % n < n - 1 ? c + 1 : -1, c - n, c + n]) if (q >= 0 && q < n * n && free[q] && !seen[q]) { seen[q] = 1; stack.push(q); } } return false;
}
test('마2 무작위 지도 60장: 촘촘히 훑은 정답과 같아요. 마8 게임 모듈로 걸어 다닌 자리는 모두 갈 수 있는 구역 안이에요', () => {
  let yes = 0, no = 0, steps = 0, moved = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const r = random(seed), q = (a: number, b: number) => Math.round((a + r() * (b - a)) * 10) / 10, man = [0.3, 0.5, 0.7][seed % 3], objects: MapObject[] = [];
    for (let i = 0; i < 40 && objects.length < 12; i++) { const long = q(1, 4.5), o = r() < 0.5 ? wall(`o${i}`, q(0, 7), q(0, 7), long, 0.3) : wall(`o${i}`, q(0, 7), q(0, 7), 0.3, long); if (!objects.some(p => [0, 1].every(k => o.boxes[0].lo[k] < p.boxes[0].hi[k] - 1e-6 && o.boxes[0].hi[k] > p.boxes[0].lo[k] + 1e-6))) objects.push(o); }
    const start: [number, number] = [q(0.4, 7.6), q(0.4, 7.6)], targets = [0, 1, 2].map(i => [`t${i}`, q(0.4, 7.6), q(0.4, 7.6)] as [string, number, number]), m = check(objects, { size: [8, 8], walker: [man, man, 1], start, targets, step: 4 });
    if (m.misplaced.some(p => p.id === '시작')) continue; for (const [id, x, y] of targets) { const can = truth(objects, 8, man, start, [x, y]); assert.equal(!m.unreachable.includes(id), can, `씨앗 ${seed} ${id}`); if (can) yes++; else no++; }
    const world = new World({ tile: [64, 32], limit: [0, 0, 8, 8] }); for (const o of objects) world.put({ id: o.id, at: [0, 0, 0], boxes: o.boxes.map(b => ({ from: b.lo, size: [b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]] as Vec3 })) });
    world.put({ id: '사람', at: [start[0] - man / 2, start[1] - man / 2, 0], boxes: [{ from: [0, 0, 0], size: [man, man, 1] }] });
    for (let i = 0, a = 0; i < 120; i++) { if (i % 6 === 0) a = Math.floor(r() * 16) * Math.PI / 8; const d = [0.03, 0.3, 2][i % 3], was = world.at('사람'); world.walk('사람', Math.cos(a) * d, Math.sin(a) * d); const p = world.at('사람'); steps++; if (Math.hypot(p[0] - was[0], p[1] - was[1]) > 1e-9) moved++; assert.equal(m.floor.where(p[0] + man / 2, p[1] + man / 2), 1, `씨앗 ${seed} ${i} ${p}`); }
  }
  assert.ok(yes > 30 && no > 10 && moved > steps * 0.3, `${yes} ${no} ${moved}/${steps}`);
});
test('명령줄 map: 종료 코드, 그림, 빠진 정보, 빈 지도', () => {
  const dir = mkdtempSync(join(tmpdir(), 'map-')), CLI = new URL('../bin/mareumo.js', import.meta.url).pathname, scene = { map: { size: [10, 10] }, walker: { size: MAN }, start: [5, 2], targets: [{ id: '보물', at: [5, 8] }], objects: [{ id: '벽', at: [0, 5, 0], boxes: [{ from: [0, 0, 0], size: [10, 0.5, 1] }] }] };
  const run = (s: object, ...a: string[]) => { writeFileSync(join(dir, 's.json'), JSON.stringify(s)); return spawnSync(process.execPath, [CLI, 'map', 's.json', ...a], { cwd: dir, encoding: 'utf8' }); };
  const bad = run(scene, '--out', 'o'); assert.equal(bad.status, 1, bad.stderr); assert.match(bad.stdout, /^불합격/); assert.match(bad.stdout, /- 보물/); const j = JSON.parse(readFileSync(join(dir, 'o/map.json'), 'utf8')); assert.deepEqual(j.unreachable, ['보물']); assert.equal(j.verdict, '불합격'); assert.ok(readPng(join(dir, 'o/map.png')).width > 300);
  assert.equal(run({ ...scene, objects: [] }, '--out', 'o2').status, 0); assert.ok(existsSync(join(dir, 'o2/map.png')));
  const none = run({ objects: scene.objects }); assert.equal(none.status, 3); assert.match(none.stdout, /고칠 곳이 3개/); assert.equal(run({ ...scene, start: [1] }).status, 3); assert.equal(run({ ...scene, targets: [{ at: [1, 1] }] }).status, 3); assert.equal(run({ ...scene, map: { size: [6400, 3200] } }).status, 3);
});

// ---- 가리는 물체를 흐리게 그리는 게임 (검수 P39) ----
import { mapCommand } from '../src/commands/map.ts';
import { InputError, parseScene } from '../src/io/scene.ts';

const HIDING = { tile: [64, 32], map: { size: [10, 10] }, walker: { size: MAN }, start: [5, 8.5], targets: [{ id: '우물', at: [4.5, 4.25] }], objects: [{ id: '성벽', at: [3, 5, 0], boxes: [{ from: [0, 0, 0], size: [4, 0.5, 3] }] }] };
test('P39 게임이 가리는 물체를 흐리게 그린다고 적으면, 가려지는 자리만 있는 지도는 합격이에요', () => {
  const big = wall('성벽', 3, 5, 4, 0.5, 3), input = { grid: G, objects: [big], size: [10, 10] as [number, number], walker: MAN, start: [5, 8.5] as [number, number], targets: [{ id: '우물', at: [4.5, 4.25] as [number, number] }] };
  const plain = checkMap(input, 0.25), faded = checkMap({ ...input, fade: true }, 0.25); assert.equal(plain.verdict, '확인 필요'); assert.equal(faded.verdict, '합격');
  // 가려지는 자리는 그대로 알려요. 세지 않을 뿐이에요
  assert.deepEqual(faded.hidden.full, plain.hidden.full); assert.deepEqual(faded.hiddenTargets, plain.hiddenTargets); assert.ok(faded.hidden.full.length >= 1);
});
test('P39 틀린 예: 흐리게 그려도 좁은 틈은 확인 필요, 못 가는 목표는 불합격이에요', () => {
  const big = wall('성벽', 3, 5, 4, 0.5, 3), base = { grid: G, size: [10, 10] as [number, number], walker: MAN, start: [5, 8.5] as [number, number], fade: true };
  const gap = checkMap({ ...base, objects: [big, wall('돌', 7.3, 5, 1, 0.5, 0.4)], targets: [] }, 0.25); assert.ok(gap.gaps.length >= 1); assert.equal(gap.verdict, '확인 필요');
  const shut = checkMap({ ...base, objects: [wall('긴 성벽', 0, 5, 10, 0.5, 3)], targets: [{ id: '우물', at: [4.5, 2] }] }, 0.25); assert.equal(shut.verdict, '불합격'); assert.deepEqual(shut.unreachable, ['우물']);
});
test('P39 장면의 hiders와 명령의 --hiders: 글과 종료 코드, 틀린 값', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fade-')), write = (name: string, o: object) => { const f = join(dir, name); writeFileSync(f, JSON.stringify(o)); return f; };
  const plain = mapCommand(write('a.json', HIDING), null); assert.equal(plain.verdict, '확인 필요'); assert.match(plain.text.join('\n'), /"hiders": "fade"/);
  const faded = mapCommand(write('b.json', { ...HIDING, hiders: 'fade' }), null); assert.equal(faded.verdict, '합격'); assert.match(faded.text[0], /흐리게 그린다고 하셔서 확인 필요로 세지 않았어요/); assert.equal((faded.json as any).hiders, 'fade'); assert.ok(faded.text.join('\n').includes('성벽 뒤'));
  assert.equal(mapCommand(join(dir, 'a.json'), null, { hiders: 'fade' }).verdict, '합격'); assert.equal(mapCommand(join(dir, 'b.json'), null, { hiders: 'solid' }).verdict, '확인 필요');
  assert.throws(() => mapCommand(join(dir, 'a.json'), null, { hiders: 'blur' }), (e: any) => e instanceof InputError && /fade.*solid/.test(e.message));
  assert.throws(() => parseScene({ ...HIDING, hiders: true }), (e: any) => e instanceof InputError && /hiders는/.test(e.message));
  const cli = spawnSync(process.execPath, [new URL('../bin/mareumo.js', import.meta.url).pathname, 'map', join(dir, 'a.json'), '--hiders', 'fade'], { encoding: 'utf8' }); assert.equal(cli.status, 0, cli.stdout + cli.stderr);
});
test('P39 장면의 floor 항목: 모르는 항목이라고 하지 않고, 모양이 틀리면 알려요', () => {
  assert.deepEqual(parseScene({ ...HIDING, floor: { file: '풀.png', cover: 4 } }).notes, []);
  for (const floor of [{ cover: 4 }, { file: '풀.png', cover: 0 }, { file: '풀.png', cover: 1.5 }, '풀.png']) assert.throws(() => parseScene({ ...HIDING, floor }), (e: any) => e instanceof InputError && /floor/.test(e.message), JSON.stringify(floor));
});

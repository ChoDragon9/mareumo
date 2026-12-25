import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fixOne } from '../src/commands/look.ts';
import { lookAt, type LookResult } from '../src/core/look.ts';
import { scaleY } from '../src/core/resample.ts';
import { readPng, writePng } from '../src/io/png.ts';
import { barrelFaces, boxFaces, houseFaces, mess, over, shadow, shot } from './materials/shapes.mjs';
import { drawMan, makeCam, scene } from './materials/figure.mjs';
import { diamond, prop } from './materials/things.mjs';

const ISO = 35.2643896828, dir = mkdtempSync(join(tmpdir(), 'look-')), CLI = new URL('../bin/mareumo.js', import.meta.url).pathname;
const things: Record<string, ReturnType<typeof boxFaces>> = { 상자: boxFaces(0, 0, 0, 1, 1, 1), 벽: boxFaces(0, 0, 0, 3, 1, 2), '지붕이 45도인 집': houseFaces(2, 3, 1.3), 타일: boxFaces(0, 0, 0, 2, 2, 0.001) };
const see = (img: any, W = 64, H = 32, kind: 'object' | 'floor' = 'object') => lookAt(img, W, H, kind);
const angles = (r: LookResult) => [r.left!.angle, r.right!.angle];
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

for (const [name, faces] of Object.entries(things)) for (const size of [46, 90, 210]) test(`다2 다3 다4 ${name} (변 ${size}px): 2:1은 합격, 30도는 불합격과 까닭`, () => {
  const ok = shot(faces, { size }, { ss: 2 }), r = see(ok.img); assert.equal(r.verdict, '합격', r.reason); for (const a of angles(r)) assert.ok(Math.abs(a - 26.565) < 0.35, `${a}`);
  const bad = see(shot(faces, { size, pitch: ISO }, { ss: 2 }).img); assert.equal(bad.verdict, '불합격'); assert.equal(bad.why, '내려다보는 각도가 다름'); for (const a of angles(bad)) assert.ok(Math.abs(a - 30) < 0.35, `${a}`);
  // 같은 30도 그림도 그 격자의 게임에서는 맞는 그림이에요
  assert.equal(see(shot(faces, { size, pitch: ISO }, { ss: 2 }).img, 256, 256 / Math.sqrt(3)).verdict, '합격');
});
test('다6 기준점은 앞 꼭짓점, 칸 수는 바닥 크기, 벽 높이는 세로 모서리 길이', () => {
  const size = 90.5097, s = shot(boxFaces(0, 0, 0, 2, 3, 1.5), { size }, { ss: 2 }), r = see(s.img, 128, 64), [x, y] = s.at([2, 3, 0]);
  assert.ok(Math.hypot(r.anchor![0] - x, r.anchor![1] - y) < 0.6, `${r.anchor} ${x},${y}`); assert.ok(Math.abs(r.cells![0] - 2) < 0.03 && Math.abs(r.cells![1] - 3) < 0.03, `${r.cells}`); assert.ok(Math.abs(r.height! - 1.5 * size * Math.cos(Math.PI / 6)) < 2, `${r.height}`);
});
test('다4 틀린 예: 기울어진 그림, 돌아간 물체, 원근', () => {
  const house = things['지붕이 45도인 집'], why = (cam: object, f = house) => { const r = see(shot(f, { size: 90, ...cam }, { ss: 2 }).img); return [r.verdict, r.why]; };
  assert.deepEqual(why({ roll: 4 }), ['불합격', '그림이 기울어짐']); assert.deepEqual(why({ roll: -4 }), ['불합격', '그림이 기울어짐']);
  assert.deepEqual(why({ yaw: 54 }), ['불합격', '물체가 바닥에서 돌아감']); assert.deepEqual(why({ yaw: 50 }, things.상자), ['불합격', '물체가 바닥에서 돌아감'], '5도만 돌아도 기울어짐이라고 하면 안 돼요 (검수 P7)');
  assert.deepEqual(why({ near: 9 }), ['불합격', '원근이 있음']); assert.deepEqual(why({ near: 6 }, things.상자), ['불합격', '원근이 있음']);
  assert.deepEqual(why({ yaw: 50 }, things.타일), ['불합격', '기울어졌거나 돌아갔는데 어느 쪽인지 모르겠음']); assert.deepEqual(why({ roll: 4 }, things.타일), ['불합격', '기울어졌거나 돌아갔는데 어느 쪽인지 모르겠음']);
});
test('다2 1.04도와 1.72도 사이는 확인 필요', () => { const deg = (d: number) => Math.asin(Math.tan((26.565 + d) * Math.PI / 180)) * 180 / Math.PI, at = (d: number) => see(shot(boxFaces(0, 0, 0, 3, 3, 1), { size: 200, pitch: deg(d) }, { ss: 2 }).img).verdict; assert.equal(at(0.9), '합격'); assert.equal(at(1.4), '확인 필요'); assert.equal(at(-1.4), '확인 필요'); assert.equal(at(1.9), '불합격'); });
test('다1 통, 나무, 사람은 판정 못 함. 여러 크기에서 한 번도 다른 답이 나오면 안 돼요', () => {
  for (let size = 20; size <= 260; size += 12) for (const pitch of [20, 30, 45]) { const r = see(shot(barrelFaces(0.45, 1), { size, pitch }).img); assert.equal(r.verdict, '판정 못 함', `통 ${size} ${pitch} ${r.reason}`); }
  for (const W of [32, 64, 128]) for (const k of ['tree', 'barrel']) assert.equal(see(prop(k, W).img, W, W / 2).verdict, '판정 못 함', `${k} ${W}`);
  const cam = makeCam(128); for (let d = 0; d < 8; d++) { const s = scene(200, 260, 100, 200, cam); drawMan(s, 0, 0, d * Math.PI / 4, d / 8); assert.equal(see(s.img, 128, 64).verdict, '판정 못 함', `사람 ${d}`); }
});
test('다1 한쪽 변만 잴 수 있는 얇은 벽은 합격이 아니라 확인 필요, 30도면 불합격', () => { const thin = boxFaces(0, 0, 0, 3, 0.12, 1.5); const r = see(shot(thin, { size: 60 }).img); assert.equal(r.verdict, '확인 필요'); assert.ok(r.oneSided && r.left && !r.right); assert.equal(see(shot(thin, { size: 60, pitch: ISO }).img).verdict, '불합격'); });
test('다1 32×16 격자의 한 칸짜리 도트 상자는 합격', () => { for (const h of [0.5, 0.8, 1]) { const r = see(shot(boxFaces(0, 0, 0, 1, 1, h), { size: 32 / Math.SQRT2 }).img, 32, 16); assert.equal(r.verdict, '합격', r.reason); } });
test('다7 흰 배경은 빼고 재고, 체크무늬 배경은 판정 못 함', () => { const s = shot(things['지붕이 45도인 집'], { size: 80 }, { ss: 2 }); const w = see(over(s.img, [255, 255, 255])); assert.equal(w.verdict, '합격'); assert.equal(w.background, 'removed'); assert.equal(see(over(s.img, (x: number, y: number) => ((x >> 3) + (y >> 3)) & 1 ? [204, 204, 204] : [255, 255, 255])).verdict, '판정 못 함'); });
test('다8 네 변에 모두 닿은 그림은 여백을 잘라 낸 그림이라 합격이고 알림만 (검수 P25)', () => { const r = see(shot(boxFaces(0, 0, 0, 1, 1, 1), { size: 45.2548 }, { pad: 0, ss: 2 }).img); assert.equal(r.verdict, '합격', r.reason); assert.equal(r.tight, true); });
test('다3 한쪽만 잰 짧은 변은 1.72도를 넘어도 확인 필요 (검수 P27)', () => { const r = see(shot(boxFaces(0, 0, 0, 1, 0.1, 1), { size: 60, pitch: ISO }, { ss: 2 }).img); assert.ok(r.oneSided, r.reason); assert.ok(r.left!.length < 52); assert.equal(r.verdict, '확인 필요'); });
test('다8 그림 끝에 닿은 물체는 확인 필요, 바닥 타일이면 합격', () => { const s0 = shot(things.상자, { size: 90 }, { pad: 0 }).img, s = { width: s0.width, height: s0.height + 20, data: new Uint8Array((s0.height + 20) * s0.width * 4) }; s.data.set(s0.data, 20 * s0.width * 4); const r = see(s); assert.equal(r.verdict, '확인 필요'); assert.ok(r.touches.includes('왼쪽') && r.touches.includes('아래')); assert.equal(see(diamond(128, 64, [90, 150, 80]), 128, 64, 'floor').verdict, '합격'); });
test('다5 박공지붕 집은 약한 원근으로 떨어지지 않아요 (검수 P8)', () => { for (const slope of [20, 28, 35, 45]) assert.equal(see(shot(houseFaces(2, 3, 1.2, slope), { size: 90 }, { ss: 2 }).img).verdict, '합격', `${slope}`); });
test('지저분한 그림: 풀, 돌, 그림자가 있어도 맞는 것을 불합격, 틀린 것을 합격이라고 하지 않아요', () => {
  const count: Record<string, number> = {};
  for (let s = 0; s < 14; s++) for (const [good, pitch] of [[true, 30], [false, ISO]] as const) for (const kind of ['grass', 'stone', 'shadow'] as const) {
    const size = [70, 110, 160][s % 3], f = shot(houseFaces(2, 3, 1.3), { size, pitch }, { pad: 30 }), p = f.at([1.4, 2, 0]), img = kind === 'shadow' ? shadow(f.img, p[0] + s, p[1], size * 2.2, size * 1.2, 60 + s * 12) : mess(f.img, [[f.at([0, 3, 0]), f.at([2, 3, 0])], [f.at([2, 3, 0]), f.at([2, 0, 0])]], random(s), kind);
    for (const v of [see(img), see(over(img, [255, 255, 255]))]) { count[v.verdict] = (count[v.verdict] ?? 0) + 1; assert.notEqual(v.verdict, good ? '불합격' : '합격', `${kind} ${s} ${v.reason}`); }
  }
  assert.ok(count['합격'] > 5 && count['불합격'] > 5, JSON.stringify(count));
});
test('--fix: 고친 그림을 다시 재면 합격하고 세로가 곧아요. 까닭을 모르거나 못 고치는 것은 손대지 않아요', () => {
  const f = (cam: object, faces = things['지붕이 45도인 집']) => { const img = shot(faces, { size: 90, ...cam }, { ss: 2 }).img, r = see(img); return fixOne(img, r, 64, 32, 'object')!; };
  for (const cam of [{ pitch: ISO }, { pitch: 45 }, { roll: 4 }, { roll: -3 }]) { const r = f(cam), again = see(r.image!); assert.ok(r.image, r.note); for (const a of angles(again)) assert.ok(Math.abs(a - 26.565) < 0.5, `${JSON.stringify(cam)} ${a}`); for (const v of [again.leanLeft, again.leanRight]) assert.ok(v === undefined || Math.abs(v) < 1.04); }
  assert.equal(f({ yaw: 54 }).image, null); assert.equal(f({ near: 9 }).image, null); assert.equal(f({ roll: 4 }, things.타일).image, null); assert.equal(fixOne(shot(things.상자, { size: 90 }).img, see(shot(things.상자, { size: 90 }).img), 64, 32, 'object'), null);
});
test('세로로 줄일 때 투명한 점의 색이 섞이지 않아요', () => { const img = { width: 2, height: 4, data: new Uint8Array(32) }; for (let i = 0; i < 4; i++) img.data.set([200, 100, 50, 255], i * 4); for (let i = 4; i < 8; i++) img.data.set([0, 0, 0, 0], i * 4); const s = scaleY(img, 0.25); assert.deepEqual([...s.data.slice(0, 4)], [200, 100, 50, 128]); });
test('명령줄 look: 여러 장, 저장한 물체 정보를 장면에서 불러 쓰기, 덮어쓰지 않기', () => {
  writePng(join(dir, 'house.png'), shot(things['지붕이 45도인 집'], { size: 45.2548 }, { ss: 2 }).img as any); writePng(join(dir, 'iso.png'), shot(things.상자, { size: 90, pitch: ISO }, { ss: 2 }).img as any); writePng(join(dir, 'barrel.png'), shot(barrelFaces(0.5, 1), { size: 90 }).img as any);
  const run = (...a: string[]) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: dir }), r = run('look', 'house.png', 'iso.png', 'barrel.png', '--tile', '64x32', '--out', 'o', '--save', 'props.json'); assert.equal(r.status, 1, r.stderr + r.stdout); assert.match(r.stdout, /^불합격: 그림 3장/); assert.ok(existsSync(join(dir, 'o/look.png')) && existsSync(join(dir, 'o/house.look.png'))); assert.equal(JSON.parse(readFileSync(join(dir, 'o/look.json'), 'utf8')).images.length, 3);
  const props = JSON.parse(readFileSync(join(dir, 'props.json'), 'utf8')).props; assert.deepEqual(Object.keys(props), ['house']); assert.deepEqual(props.house.boxes[0].size, [2, 3, null], '지붕 때문에 두 방법의 높이가 달라서 비워 둬요 (다6)');
  props.house.boxes[0].size[2] = 2.3; writeFileSync(join(dir, 'props.json'), JSON.stringify({ props }));
  assert.match(run('look', 'house.png', '--save', 'props.json').stdout, /이미 있는 이름/);
  writeFileSync(join(dir, 'town.json'), JSON.stringify({ props: 'props.json', objects: [{ id: 'h1', prop: 'house', at: [0, 0, 0] }, { id: 'h2', prop: 'house', at: [4, 0, 0] }] })); const t = run('order', 'town.json', '--out', 'town'); assert.equal(t.status, 0, t.stdout);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ props: 'props.json', objects: [{ id: 'h1', prop: 'hause', at: [0, 0, 0] }] })); assert.equal(run('order', 'bad.json').status, 3); assert.equal(run('look', 'house.png', '--view', 'square').status, 3); assert.equal(run('look', 'house.png', '--tile', 'big').status, 3); assert.equal(run('look', 'barrel.png').status, 3);
});
test('다6 턱이 있는 벽: 옆 모서리가 턱에서 끊기면 높이를 비워 둬요', () => {
  const step = [...boxFaces(0, 0, 0, 2, 2, 0.2), ...boxFaces(0.3, 0.3, 0.2, 1.7, 1.7, 2)], r = see(shot(step, { size: 90 }, { ss: 2 }).img); assert.equal(r.verdict, '합격', r.reason); assert.equal(r.height, undefined, JSON.stringify(r.heights)); assert.ok(r.heights!.side! < r.heights!.top);
});
/** 물체의 실루엣을 납작하게 눌러 만든 그림자를 뒤에 깔아요. bg가 없으면 투명 배경 */
function squash(img: any, by: number, alpha: number, dx: number, dy: number, bg: number[] | null) {
  const w = img.width, h = img.height, o = { width: w, height: h, data: new Uint8Array(w * h * 4) }; let y0 = h, y1 = 0; for (let i = 0; i < w * h; i++) if (img.data[i * 4 + 3]) { y0 = Math.min(y0, Math.floor(i / w)); y1 = Math.max(y1, Math.floor(i / w)); }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, sy = Math.round(y1 - (y1 + dy - y) / by), sx = x - dx, dark = sx >= 0 && sx < w && sy >= y0 && sy <= y1 && img.data[(sy * w + sx) * 4 + 3] > 127 ? alpha : 0, a = img.data[i + 3] / 255;
    if (bg) { for (let k = 0; k < 3; k++) o.data[i + k] = img.data[i + k] * a + bg[k] * (1 - dark) * (1 - a); o.data[i + 3] = 255; } else { const A = a + dark * (1 - a); for (let k = 0; k < 3; k++) o.data[i + k] = A ? img.data[i + k] * a / A : 0; o.data[i + 3] = 255 * A; } }
  return o;
}
test('검수 P20 눌린 실루엣 그림자: 맞는 그림을 불합격, 틀린 그림을 합격이라고 하지 않아요', () => {
  const n: Record<string, number> = {};
  for (const faces of [things.상자, things['지붕이 45도인 집'], boxFaces(0, 0, 0, 1, 1, 2.2, [128, 128, 135])]) for (const good of [true, false]) { const f = shot(faces, { size: 90, pitch: good ? 30 : ISO }, { pad: 30, ss: 2 }).img;
    for (const bg of [null, [255, 255, 255], [250, 248, 240], [0, 200, 80]]) for (const [by, alpha, dx, dy] of [[0.35, 0.68, -10, 8], [0.5, 0.55, 14, 12]]) { const r = see(squash(f, by, alpha, dx, dy, bg)), sure = !bg || bg[0] === 0; n[`${good} ${sure} ${r.verdict}`] = (n[`${good} ${sure} ${r.verdict}`] ?? 0) + 1; assert.notEqual(r.verdict, good ? '불합격' : '합격', `${bg} ${by} ${r.reason}`); if (sure) assert.equal(r.shadow, 'removed'); } }
  assert.equal(n['true true 합격'], 12, `투명하거나 색 있는 배경에서는 그림자를 빼고 합격이어야 해요 ${JSON.stringify(n)}`);
});
test('검수 P23 가장자리가 울퉁불퉁한 큰 그림: 맞는 그림을 불합격이라고 하지 않아요', () => {
  let ok = 0, caught = 0; for (let s = 0; s < 4; s++) for (const good of [true, false]) { const src = shot(boxFaces(0, 0, 0, 2, 3, 1.5), { size: 190, pitch: good ? 30 : ISO }, { pad: 20 }).img, r0 = random(s + 1), k = [0, 1, 2, 3, 4].map(() => [0.02 + r0() * 0.15, r0() * 6.3]), wob = (p: number, m: number) => k.reduce((v, [f, q], i) => v + Math.sin(p * f + q + m * i), 0) * 0.9, o = { ...src, data: new Uint8Array(src.data.length) };
    for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) { const X = Math.round(x + wob(y, 1)), Y = Math.round(y + wob(x, 2)); if (X >= 0 && Y >= 0 && X < src.width && Y < src.height) o.data.set(src.data.subarray((Y * src.width + X) * 4, (Y * src.width + X) * 4 + 4), (y * src.width + x) * 4); }
    const r = see(o); assert.notEqual(r.verdict, good ? '불합격' : '합격', `${s} ${r.reason}`); if (good && r.verdict === '합격') ok++; if (!good && r.verdict === '불합격') caught++; }
  assert.ok(ok >= 2 && caught >= 2, `${ok} ${caught}`);
});
test('검수 P21 원본을 덮어쓰지 않고, 이름이 겹치면 번호를 붙여요', () => {
  const at = mkdtempSync(join(tmpdir(), 'names-')), img = (pitch: number, w: number) => shot(boxFaces(0, 0, 0, w, 1, 1), { size: 45.2548, pitch }, { ss: 2 }).img as any, run = (...a: string[]) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: at });
  writePng(join(at, '마을/집.png'), img(ISO, 1)); writePng(join(at, '성/집.png'), img(ISO, 3)); const before = readFileSync(join(at, '마을/집.png'));
  const no = run('look', '마을/집.png', '--fix', '마을'); assert.equal(no.status, 3, no.stdout); assert.match(no.stderr + no.stdout, /원본/); assert.deepEqual(readFileSync(join(at, '마을/집.png')), before);
  run('look', '마을/집.png', '성/집.png', '--fix', '고침', '--out', '결과', '--save', 'props.json'); assert.ok(['고침/집.png', '고침/집-2.png', '결과/집.look.png', '결과/집-2.look.png'].every(f => existsSync(join(at, f))));
  const { props } = JSON.parse(readFileSync(join(at, 'props.json'), 'utf8')); assert.equal(props['집'].boxes[0].size[0], 1); assert.equal(props['집-2'].boxes[0].size[0], 3); assert.match(props['집-2'].file, /집-2\.png$/);
});
test('다9 밑그림을 다시 재면 각도, 기준점, 칸 수, 높이가 준 값과 같아요', () => {
  for (const [f, tile] of [['2x3x1.5', '64x32'], ['1x1x1', '128x64'], ['4x1x2', '64x32'], ['3x3x1', '256x148']]) { const out = join(dir, `g${f}`), r = spawnSync(process.execPath, [CLI, 'guide', '--footprint', f, '--tile', tile, '--out', out], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr);
    const j = JSON.parse(readFileSync(join(out, 'guide.json'), 'utf8')), [w, d, h] = f.split('x').map(Number), m = j.measured; assert.ok(Math.abs(m.cells[0] - w) < 0.05 && Math.abs(m.cells[1] - d) < 0.05 && Math.abs(m.height - h) < 0.05, JSON.stringify(m)); assert.ok(Math.hypot(m.anchor[0] - j.image.anchor[0], m.anchor[1] - j.image.anchor[1]) < 2); assert.ok(Math.max(readPng(join(out, 'guide.png')).width, readPng(join(out, 'guide.png')).height) > 700); }
  assert.equal(spawnSync(process.execPath, [CLI, 'guide', '--footprint', '2x3', '--out', dir]).status, 3);
});

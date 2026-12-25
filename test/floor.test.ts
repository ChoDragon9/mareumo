import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkFloor, fromSquare, insideTile } from '../src/core/floor.ts';
import { readPng, writePng } from '../src/io/png.ts';
import { boxFaces, shot } from './materials/shapes.mjs';

const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** 줄마다 폭을 정해 그린 마름모 */
const rows = (widths: number[], W = Math.max(...widths), color = [90, 150, 80]) => { const img = { width: W, height: widths.length, data: new Uint8Array(W * widths.length * 4) }; widths.forEach((n, y) => { for (let x = (W - n) / 2; x < (W + n) / 2; x++) img.data.set([...color, 255], (y * W + x) * 4); }); return img; };
const up = (a: number, b: number) => { const v: number[] = []; for (let i = a; i <= b; i += 4) v.push(i); return v; }, both = (a: number, b: number, twice: boolean) => [...up(a, b), ...up(a, b).reverse().slice(twice ? 0 : 1)];
/** 양 끝이 이어지는 네모 무늬. wrap이 false면 한쪽 끝을 잘라 안 이어지게 해요 */
function pattern(seed: number, wrap: boolean, S = 256) {
  const r = random(seed), waves = Array.from({ length: 9 }, () => [Math.ceil(r() * 6) * (r() < 0.5 ? -1 : 1), Math.round(r() * 6), r() * 6.28, 6 + r() * 16, Math.floor(r() * 3)]), k = wrap ? 1 : 0.83, img = { width: S, height: S, data: new Uint8Array(S * S * 4) };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const c = [96, 140, 80]; for (const [fx, fy, p, a, ch] of waves) { const v = Math.sin((fx * x + fy * y) / S * k * 2 * Math.PI + p) * a; c[ch] += v; c[(ch + 1) % 3] += v * 0.5; } img.data.set([...c.map(v => Math.max(0, Math.min(255, v))), 255], (y * S + x) * 4); }
  return img;
}
const seamless = (img: any, W: number, H: number) => checkFloor(img, 'diamond', W, H);

test('바1 바2 마스크 네 가지의 틈과 겹침이 기준표의 값과 같아요', () => {
  const a = seamless(rows(both(2, 62, true), 64), 64, 32); assert.equal(a.verdict, '합격'); assert.deepEqual([a.gap.pixels, a.overlap!.pixels], [0, 0]);
  const b = seamless(rows(both(4, 64, false)), 64, 32); assert.deepEqual([b.gap.pixels, b.overlap!.pixels], [0, 0]);
  const c = seamless(rows(both(4, 64, true)), 64, 32); assert.equal(c.verdict, '합격'); assert.equal(c.gap.pixels, 0); assert.equal(c.overlap!.percent, 6.25);
  const d = seamless(rows(both(2, 62, false)), 64, 32); assert.equal(d.verdict, '불합격'); assert.ok(Math.abs(d.gap.percent - 6.05) < 0.01, `${d.gap.percent}`);
});
test('바1 틀린 예: 테두리가 부드럽게 흐려진 타일은 겹쳐도 완전히 불투명해지지 않아요', () => { const img = rows(both(2, 62, true), 64); for (let y = 0; y < 32; y++) { const n = both(2, 62, true)[y]; for (const x of [(64 - n) / 2, (64 + n) / 2 - 1]) img.data[(y * 64 + x) * 4 + 3] = 128; } const r = seamless(img, 64, 32); assert.equal(r.verdict, '불합격'); assert.ok(r.gap.thinnest > 100); });
test('바3 이어지는 무늬 18장은 합격, 안 이어지는 무늬 18장은 확인 필요', () => {
  for (let s = 1; s <= 18; s++) { const ok = seamless(fromSquare(pattern(s, true), 128, 64), 128, 64), bad = seamless(fromSquare(pattern(s, false), 128, 64), 128, 64); assert.equal(ok.verdict, '합격', `${s} ${JSON.stringify(ok.seams)}`); assert.equal(bad.verdict, '확인 필요', `${s} ${JSON.stringify(bad.seams)}`); }
  assert.ok(seamless(rows(both(2, 62, true), 64), 64, 32).seams.every(s => s.seam === 0 && !s.stands), '단색 타일은 이음새가 없어요');
});
test('바3 --from square는 줄이기 전의 원본에서 재서, 64×32에서도 고운 무늬를 놓치지 않아요', () => {
  // 고운 풀: 점마다 다른 잡음을 조금 문질러요. 이어지지 않는 쪽은 큰 무늬에서 한 귀퉁이만 잘라요
  const fine = (seed: number, wrap: boolean) => { const S = 256, M = wrap ? S : S + 64, r = random(seed); let a = Float64Array.from({ length: M * M }, () => r() * 2 - 1); for (let n = 0; n < 6; n++) { const b = new Float64Array(M * M); for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) { let v = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) v += a[((y + j + M) % M) * M + (x + i + M) % M]; b[y * M + x] = v / 9; } a = b; } const img = { width: S, height: S, data: new Uint8Array(S * S * 4) }; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const v = a[y * M + x] * 160; img.data.set([96 + v, 140 + v, 70 + v, 255], (y * S + x) * 4); } return img; };
  for (let s = 1; s <= 6; s++) for (const wrap of [true, false]) { const src = fine(s, wrap), r = checkFloor(fromSquare(src, 64, 32), 'diamond', 64, 32, false, src); assert.equal(r.verdict, wrap ? '합격' : '확인 필요', `${s} ${wrap} ${JSON.stringify(r.seams)}`); }
});
test('바4 네모 무늬로 만든 타일은 틈과 겹침이 0이고, 자리와 색이 바닥 좌표와 맞아요', () => {
  for (const [W, H] of [[64, 32], [128, 64], [256, 148], [32, 16], [100, 58]]) { const t = fromSquare(pattern(3, true), W, H), r = seamless(t, W, H); assert.deepEqual([t.width, t.height, r.gap.pixels, r.overlap!.pixels], [W, H, 0, 0], `${W}x${H}`); }
  // 네 귀퉁이 색이 다른 무늬: (0, 0) 쪽은 마름모의 위, x가 큰 쪽은 오른쪽, y가 큰 쪽은 왼쪽에 와야 해요
  const S = 200, q = { width: S, height: S, data: new Uint8Array(S * S * 4) }; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) q.data.set([x < S / 2 ? 0 : 200, y < S / 2 ? 0 : 200, 0, 255], (y * S + x) * 4); const t = fromSquare(q, 64, 32), at = (x: number, y: number) => [...t.data.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 2)];
  assert.deepEqual(at(32, 5), [0, 0]); assert.deepEqual(at(54, 16), [200, 0]); assert.deepEqual(at(9, 16), [0, 200]); assert.deepEqual(at(32, 27), [200, 200]);
  let n = 0; for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) if (insideTile(64, 32, x, y)) n++; assert.equal(n, 64 * 32 / 2);
});
test('옆면이 있는 두꺼운 타일은 합격이고 겹친다고 하지 않아요. 네모 타일도 봐요', () => {
  const top = rows(both(2, 62, true), 64), thick = { width: 64, height: 44, data: new Uint8Array(64 * 44 * 4) }; for (let z = 12; z >= 0; z--) for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) if (top.data[(y * 64 + x) * 4 + 3]) thick.data.set(z ? [110, 80, 50, 255] : [90, 150, 80, 255], ((y + z) * 64 + x) * 4);
  const r = seamless(thick, 64, 32); assert.equal(r.verdict, '합격'); assert.equal(r.thick, true); assert.equal(r.overlap, null);
  const sq = checkFloor(pattern(2, true, 64), 'square', 64, 64); assert.equal(sq.verdict, '합격', JSON.stringify(sq.seams)); assert.equal(checkFloor(pattern(2, false, 64), 'square', 64, 64).verdict, '확인 필요');
});
test('명령줄 floor: 종료 코드, 만들기, 30도 타일은 look을 권해요, 원본을 덮어쓰지 않아요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'floor-')), CLI = new URL('../bin/mareumo.js', import.meta.url).pathname, run = (...a: string[]) => spawnSync(process.execPath, [CLI, 'floor', ...a], { cwd: dir, encoding: 'utf8' });
  writePng(join(dir, 'gap.png'), rows(both(2, 62, false)) as any); const g = run('gap.png', '--tile', '64x32', '--out', 'o'); assert.equal(g.status, 1, g.stderr); assert.match(g.stdout, /^불합격/); assert.ok(existsSync(join(dir, 'o/floor.png')));
  writePng(join(dir, '풀.png'), pattern(5, true) as any); const m = run('풀.png', '--from', 'square', '--tile', '128x64', '--out', 'made'); assert.equal(m.status, 0, m.stdout); const t = readPng(join(dir, 'made/풀.tile.png')); assert.deepEqual([t.width, t.height], [128, 64]); assert.equal(run('made/풀.tile.png').status, 0); const j = JSON.parse(readFileSync(join(dir, 'made/floor.json'), 'utf8')); assert.equal(j.verdict, '합격'); assert.equal(j.gap.pixels, 0);
  writePng(join(dir, 'iso.png'), shot(boxFaces(0, 0, 0, 1, 1, 0.001), { size: 90.5, pitch: 35.2643896828 }, { pad: 0 }).img as any); const iso = run('iso.png', '--tile', '128x64'); assert.equal(iso.status, 2, iso.stdout); assert.match(iso.stdout, /mareumo look/);
  const white = rows(both(2, 62, true), 64); for (let i = 0; i < white.data.length; i += 4) if (!white.data[i + 3]) white.data.set([255, 255, 255, 255], i); writePng(join(dir, 'white.png'), white as any); const w = run('white.png'); assert.equal(w.status, 2); assert.match(w.stdout, /투명하지 않아서/);
  assert.equal(run('풀.png', '--from', 'square').status, 3); assert.equal(run('gap.png', '--tile', '63x32').status, 3); assert.equal(run('gap.png', '--tile', '32x32').status, 3); assert.equal(run('no.png').status, 3);
});

// ---- 네모 무늬 손보기와 큰 타일 (검수 P37, P38) ----
import { floorCommand } from '../src/commands/floor.ts';
import { findSpots, mendSeams, patchSpots, squareSeams } from '../src/core/floor.ts';
import { toScreen } from '../src/core/coords.ts';
import { floorSpots } from '../src/core/world.ts';
import { InputError } from '../src/io/scene.ts';

/** 풀밭 같은 고운 무늬: 양 끝이 이어지는 큰 물결 위에 점마다 다른 잔무늬 */
function grass(seed: number, wrap: boolean, S = 256) { const img = pattern(seed, wrap, S), r = random(seed + 77); for (let i = 0; i < S * S; i++) { const n = (r() - 0.5) * 36; for (let k = 0; k < 3; k++) img.data[i * 4 + k] = Math.max(0, Math.min(255, img.data[i * 4 + k] + n)); } return img; }
/** 구석에 밝은 별 표시를 그려요 (AI 그림의 표시 흉내) */
function star(img: any, cx: number, cy: number, R = 12) { const out = { ...img, data: new Uint8Array(img.data) }; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (Math.sqrt(Math.abs(x)) + Math.sqrt(Math.abs(y)) <= Math.sqrt(R) * 1.05) { const i = ((cy + y) * img.width + cx + x) * 4; for (let k = 0; k < 3; k++) out.data[i + k] = Math.round(out.data[i + k] * 0.3 + 235 * 0.7); } return out; }

test('P37 안 이어지는 무늬를 이으면 이음새가 안쪽보다 튀지 않고, 가운데는 그대로예요', () => {
  for (const seed of [1, 2, 3]) {
    const src = grass(seed, false), before = squareSeams(src), out = mendSeams(src), after = squareSeams(out); assert.ok(before.some(s => s.stands), '시험 무늬가 안 이어져야 해요');
    for (const s of after) assert.ok(!s.stands, `${s.side}: ${s.seam} / ${s.worstInside}`);
    // 띠(한 변의 8분의 1) 밖은 한 점도 바뀌지 않아요
    for (let y = 40; y < 216; y += 7) for (let x = 40; x < 216; x += 5) for (let k = 0; k < 3; k++) assert.equal(out.data[(y * 256 + x) * 4 + k], src.data[(y * 256 + x) * 4 + k]);
    // 섞인 띠가 흐려지지 않아요: 띠 안의 이웃 차이 평균이 가운데의 80% 이상이에요 (그냥 섞으면 이 무늬에서는 70%쯤으로 떨어져요)
    const rough = (x0: number, x1: number) => { let s = 0, n = 0; for (let y = 60; y < 200; y++) for (let x = x0; x < x1; x++) { s += Math.abs(out.data[(y * 256 + x) * 4 + 1] - out.data[(y * 256 + x + 1) * 4 + 1]); n++; } return s / n; }; assert.ok(rough(8, 24) >= rough(100, 150) * 0.8, `${rough(8, 24)} / ${rough(100, 150)}`);
  }
});
test('P37 틀린 예: 이미 이어지는 무늬와 얼룩 없는 무늬는 손대지 않아요', () => {
  const ok = grass(5, true); assert.ok(squareSeams(ok).every(s => !s.stands)); assert.deepEqual(findSpots(ok), []);
  const dir = mkdtempSync(join(tmpdir(), 'mend-')), file = join(dir, '풀.png'); writePng(file, ok);
  const a = floorCommand(file, join(dir, 'a'), { from: 'square', tile: '64x32' }), b = floorCommand(file, join(dir, 'b'), { from: 'square', tile: '64x32', mend: '' }); assert.equal(a.verdict, '합격'); assert.equal(b.verdict, '합격');
  assert.ok(!b.files.some(f => f.endsWith('.mended.png'))); assert.match(b.text.join('\n'), /이을 이음새가 없어서/); assert.deepEqual(readPng(join(dir, 'b', '풀.tile.png')).data, readPng(join(dir, 'a', '풀.tile.png')).data);
});
test('P37 무늬 속의 표시를 찾아 알리고, --patch가 덮어요. 기준이 임시라 판정은 안 바꿔요', () => {
  const clean = grass(7, false, 512), marked = star(clean, 450, 452, 20), spots = findSpots(marked); assert.deepEqual(findSpots(clean), []); assert.equal(spots.length, 1); const [x, y, w, h] = spots[0].at; assert.ok(x <= 450 && x + w >= 450 && y <= 452 && y + h >= 452 && w < 80 && h < 80, `${spots[0].at}`); assert.ok(spots[0].z > 5);
  assert.deepEqual(findSpots(patchSpots(marked, spots)), []);
  const dir = mkdtempSync(join(tmpdir(), 'spot-')), file = join(dir, '풀.png'); writePng(file, marked);
  const a = floorCommand(file, join(dir, 'a'), { from: 'square', tile: '64x32' }); assert.equal(a.verdict, '확인 필요', '이 무늬는 양 끝이 안 이어져요'); assert.match(a.text.join('\n'), /둘레와 다른 얼룩이 1곳 있어요/); assert.match(a.text.join('\n'), /--patch/);
  const wrapped = join(dir, '이어짐.png'); writePng(wrapped, star(grass(7, true, 512), 450, 452, 20)); const even = floorCommand(wrapped, join(dir, 'w'), { from: 'square', tile: '64x32' }); assert.equal(even.verdict, '합격', even.text.join('\n')); assert.match(even.text.join('\n'), /얼룩이 1곳 있어요/);
  const only = floorCommand(file, join(dir, 'm'), { from: 'square', tile: '64x32', mend: '' }); assert.equal(only.verdict, '합격'); assert.doesNotMatch(only.text.join('\n'), /덮었어요/);
  const b = floorCommand(file, join(dir, 'b'), { from: 'square', tile: '64x32', mend: '', patch: '' }); assert.equal(b.verdict, '합격', b.text.join('\n')); assert.ok(b.files.includes(join(dir, 'b', '풀.mended.png'))); assert.match(b.text.join('\n'), /얼룩 1곳을 무늬의 다른 곳으로 덮었어요/); assert.match(b.text.join('\n'), /양 끝을 섞어 이었어요/);
  const mended = readPng(join(dir, 'b', '풀.mended.png')); assert.deepEqual(findSpots(mended), []); assert.ok(squareSeams(mended).every(s => !s.stands)); assert.deepEqual(readPng(file).data, marked.data, '받은 무늬는 그대로예요');
  assert.equal((b.json as any).mended.spots.length, 1);
});
test('P37 틀린 예: 옵션을 잘못 쓰면 입력 오류예요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'opt-')), file = join(dir, '풀.png'); writePng(file, grass(1, true, 64));
  for (const [o, said] of [[{ mend: '' }, /--mend는 --from square와 함께/], [{ cover: '4' }, /--cover는 --from square와 함께/], [{ from: 'square', cover: '0' }, /1부터 64까지/], [{ from: 'square', cover: '3x4' }, /가로와 세로가 같아야/], [{ from: 'square', cover: '넷' }, /1부터 64까지/], [{ from: 'square', cover: '64', tile: '256x128' }, /너무 커요/]] as const) assert.throws(() => floorCommand(file, join(dir, 'out'), { ...o }), (e: any) => e instanceof InputError && said.test(e.message), JSON.stringify(o));
});

test('P38 --cover 4: 무늬 한 장이 4×4칸을 덮는 큰 타일이 되고, floorSpots의 자리에 깔면 빈틈도 겹침도 없어요', () => {
  // 4×4로 나눈 무늬. 칸마다 색이 달라요
  const S = 256, src = { width: S, height: S, data: new Uint8Array(S * S * 4) }, colorOf = (i: number, j: number) => [40 + i * 50, 40 + j * 50, 120]; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) src.data.set([...colorOf(Math.floor(x / 64), Math.floor(y / 64)), 255], (y * S + x) * 4);
  const dir = mkdtempSync(join(tmpdir(), 'cover-')), file = join(dir, '판.png'); writePng(file, src);
  const r = floorCommand(file, join(dir, 'out'), { from: 'square', tile: '64x32', cover: '4' }); assert.notEqual(r.verdict, '불합격', r.text.join('\n')); assert.equal((r.json as any).gap.pixels, 0); assert.equal((r.json as any).overlap.pixels, 0); assert.equal((r.json as any).cover, 4); assert.deepEqual((r.json as any).made_size, [256, 128]); assert.match(r.text.join('\n'), /한 장이 4×4칸/);
  const tile = readPng(join(dir, 'out', '판.tile.png')), G = { view: 'diamond' as const, W: 64, H: 32, zPx: 1 }; assert.deepEqual([tile.width, tile.height], [256, 128]);
  // 큰 타일 안에서 칸 (i, j)의 가운데는 무늬의 (i, j) 조각의 색이에요. --cover 없이 만들면 한 칸에 16색이 다 들어가요
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const [sx, sy] = toScreen(G, i + 0.5, j + 0.5), o = (Math.floor(sy) * 256 + Math.floor(sx + 128)) * 4; assert.deepEqual([...tile.data.subarray(o, o + 3)], colorOf(i, j), `${i},${j}`); }
  const one = floorCommand(file, join(dir, 'one'), { from: 'square', tile: '64x32' }), small = readPng(join(dir, 'one', '판.tile.png')); assert.deepEqual([small.width, small.height], [64, 32]); const seen = new Set<string>(); for (let i = 0; i < small.data.length; i += 4) if (small.data[i + 3] === 255) seen.add(`${small.data[i]},${small.data[i + 1]}`); assert.ok(seen.size >= 16, `${seen.size}`); assert.notEqual(one.verdict, '불합격');
  // 8×8칸 지도에 깔기: 지도 안의 모든 점이 꼭 한 번 칠해져요
  const count = (cover: number, spots = floorSpots(G, [8, 8], cover)) => { const w = 8 * 64, h = 8 * 32, n = new Uint8Array(w * h); for (const s of spots) for (let y = 0; y < tile.height; y++) for (let x = 0; x < tile.width; x++) if (tile.data[(y * tile.width + x) * 4 + 3] === 255) { const X = s.x + x + w / 2, Y = s.y + y; if (X >= 0 && Y >= 0 && X < w && Y < h) n[Y * w + X]++; } let holes = 0, twice = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = (x + 0.5 - w / 2) / 32, v = (y + 0.5) / 16, tx = (u + v) / 2, ty = (v - u) / 2; if (tx <= 0.02 || ty <= 0.02 || tx >= 7.98 || ty >= 7.98) continue; if (!n[y * w + x]) holes++; if (n[y * w + x] > 1) twice++; } return { holes, twice, spots: spots.length }; };
  assert.deepEqual(count(4), { holes: 0, twice: 0, spots: 4 });
  // 틀린 예: 4칸짜리 타일을 3칸마다 깔면 겹치고, 5칸마다 깔면 틈이 나요. 같은 검사가 잡아요
  assert.ok(count(3).twice > 1000); assert.ok(count(5).holes > 1000);
  assert.throws(() => floorSpots(G, [8, 8], 0)); assert.throws(() => floorSpots(G, [8, 8], 1.5)); assert.throws(() => floorSpots(G, [8, NaN] as any, 4));
});
test('P38 무늬가 바닥 한 칸보다 훨씬 크면 --cover를 알려 줘요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'big-')), file = join(dir, '풀.png'); writePng(file, grass(3, true, 512));
  assert.match(floorCommand(file, join(dir, 'a'), { from: 'square', tile: '64x32' }).text.join('\n'), /--cover 4처럼/); assert.doesNotMatch(floorCommand(file, join(dir, 'b'), { from: 'square', tile: '64x32', cover: '4' }).text.join('\n'), /--cover 4처럼/);
});

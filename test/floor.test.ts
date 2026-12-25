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

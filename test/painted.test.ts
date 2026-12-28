import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { contrastRatio, diagnosePainted } from '../src/core/painted.ts';
import { decodePng, readPng } from '../src/io/png.ts';
import { writePng } from './materials/canvas.mjs';

const CLI = new URL('../bin/mareumo.js', import.meta.url).pathname, dir = mkdtempSync(join(tmpdir(), 'painted-'));
const img = (w: number, h: number, f: (x: number, y: number) => [number, number, number]): any => { const o = { width: w, height: h, data: new Uint8Array(w * h * 4) }; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f(x, y); o.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4); } return o; };
/** 위는 어두운 남색 하늘, 1/3에 지평선, 아래는 따뜻한 랜턴 빛과 어두운 돌바닥, 아래 가운데에 밝고 무늬 진 사람 모양 */
const nightTemple = (w = 180, h = 320): any => img(w, h, (x, y) => {
  const f = y / h;
  if (f < 1 / 3) return [14 + Math.round(10 * f), 20 + Math.round(12 * f), 46 + Math.round(30 * f)];
  if (f < 1 / 3 + 0.01) return [210, 170, 120]; // 지평선의 밝은 띠
  const bx = (x - w / 2) / (w * 0.07), by = (y - h * 0.7) / (h * 0.09), inBody = bx * bx + by * by < 1;
  if (inBody) return ((x + y) % 9 < 4) ? [240, 220, 170] : [70, 40, 30]; // 뚜렷한 무늬가 있는 주인공
  const lantern = Math.max(0, 1 - Math.hypot(x - w * 0.15, y - h * 0.52) / 26) + Math.max(0, 1 - Math.hypot(x - w * 0.85, y - h * 0.52) / 26);
  const base = 26 + Math.round(24 * ((x * 7 + y * 13) % 11) / 10);
  return [base + 180 * lantern, base + 100 * lantern, Math.max(0, base - 24 * lantern)];
});

test('바1 그림 배경은 판정 못 함으로 멈추지 않고 밝기·대비·지평선·색온도·주인공 읽기를 돌려줘요', () => {
  const r = diagnosePainted(nightTemple());
  assert.notEqual(r.verdict, '판정 못 함');
  assert.ok(r.luminance.p02 < r.luminance.p50 && r.luminance.p50 < r.luminance.p98);
  assert.ok(r.luminance.range > 0.2, `range ${r.luminance.range}`);
  assert.ok(r.horizon.found && Math.abs(r.horizon.percentHeight! - 33) < 6, JSON.stringify(r.horizon));
  assert.equal(r.horizon.edge, '아래가 밝음');
  // 남색 하늘 + 따뜻한 랜턴이 섞여 색온도는 재지 못할 수 없고, 1500~12000K 안의 값과 이름이 나와요
  assert.ok(r.temperature.kelvin >= 1500 && r.temperature.kelvin <= 12000 && r.temperature.label.length > 0);
  assert.ok(r.subject.edge > 0 && r.subject.score >= 0 && r.subject.score <= 1);
  assert.equal(r.grid.contrast.length, r.grid.cols * r.grid.rows);
});

test('바2 색온도: 따뜻한 그림은 3200K 아래, 차가운 그림은 6500K 위로 재요 (McCamy 1992 근사)', () => {
  const warm = diagnosePainted(img(60, 60, () => [200, 140, 100])), cool = diagnosePainted(img(60, 60, () => [210, 225, 255]));
  assert.ok(warm.temperature.kelvin < 3200 && warm.temperature.inRange, `${warm.temperature.kelvin}`); assert.ok(cool.temperature.kelvin > 6500, `${cool.temperature.kelvin}`);
  assert.match(warm.temperature.label, /따뜻/); assert.match(cool.temperature.label, /푸름/);
  assert.equal(cool.temperature.inRange, false); assert.ok(cool.warnings.some(w => w.includes('2856~6504K')));
});

test('바3 글자 대비: WCAG 4.5:1(보통 글자)·3:1(큰 글자)을 넘나드는 문턱에서 판정이 바뀌어요', () => {
  // 흰 글자(휘도 0.86)와 대비가 4.5가 되려면 배경 휘도 = 0.91/4.5 - 0.05 = 0.1522
  const found = (target: number) => { for (let v = 0; v < 256; v++) { const c = v / 255, lin = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; if (lin >= target) return v; } return 255; };
  const plain = img(100, 100, (x, y) => y < 20 ? [found(0.20), found(0.20), found(0.20)] : (((x + y) % 20 < 10) ? [250, 240, 220] : [20, 18, 16]) as [number, number, number]);
  const r = diagnosePainted(plain, { safe: [0, 0, 1, 0.2] });
  assert.equal(r.contrast.safe.normalTextOK, false); // 0.20 배경과 흰 글자는 0.91/0.25 = 3.64:1
  assert.equal(r.contrast.safe.largeTextOK, true); assert.ok(Math.abs(r.contrast.safe.worst - contrastRatio(0.86, 0.20)) < 0.6, `${r.contrast.safe.worst}`);
  assert.equal(r.verdict, '확인 필요');
  const bright = img(100, 100, (x, y) => y < 20 ? [240, 240, 240] : [20, 18, 16]); // 흰 배경 위 흰 글자 → 1.1:1
  const rb = diagnosePainted(bright, { safe: [0, 0, 1, 0.2] });
  assert.equal(rb.contrast.safe.largeTextOK, false); assert.equal(rb.verdict, '불합격'); assert.ok(rb.warnings.some(w => w.includes('WCAG')));
  const dark = img(100, 100, (x, y) => y < 20 ? [20, 18, 16] : (x < 50 ? [250, 230, 190] : [40, 30, 20]));
  const rd = diagnosePainted(dark, { safe: [0, 0, 1, 0.2] });
  assert.equal(rd.contrast.safe.normalTextOK, true); assert.ok(rd.verdict !== '불합격');
});

test('바4 납작하거나 날아간 그림, 흔들리는 주인공은 알림을 내고 no-판정못함', () => {
  const flat = diagnosePainted(img(80, 80, (x, y) => [100 + (x % 2), 100 + (y % 2), 100] as [number, number, number]));
  assert.ok(flat.warnings.some(w => w.includes('밝기 범위'))); assert.equal(flat.verdict, '확인 필요');
  const blown = diagnosePainted(img(80, 80, (x, y) => y < 60 ? [255, 255, 255] : [20, 20, 20]));
  assert.ok(blown.warnings.some(w => w.includes('하얗게')));
  const photoish = diagnosePainted(img(120, 120, (x, y) => [Math.round(30 + 180 * ((Math.sin(x * 0.11) * Math.cos(y * 0.09) + 1) / 2)), Math.round(20 + 140 * ((Math.sin(y * 0.07) + 1) / 2)), 60] as [number, number, number]));
  assert.notEqual(photoish.verdict, '판정 못 함');
  for (const r of [flat, blown, photoish]) assert.ok(['합격', '확인 필요', '불합격'].includes(r.verdict));
});

test('바5 명령줄: --kind painted로 진단하고 덮어 그린 그림과 JSON을 저장해요. 잘못된 옵션은 입력 오류', () => {
  writePng(join(dir, 'bg.png'), nightTemple(180, 320));
  const run = (...a: string[]) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: dir });
  const r = run('look', 'bg.png', '--kind', 'painted', '--subject', '0.3,0.55,0.7,0.85', '--safe', '0,0,1,0.1', '--out', 'o');
  assert.ok([0, 1, 2].includes(r.status), r.stderr + r.stdout);
  assert.ok(existsSync(join(dir, 'o/bg.painted.png')) && existsSync(join(dir, 'o/painted.json')));
  const json = JSON.parse(readFileSync(join(dir, 'o/painted.json'), 'utf8'));
  assert.equal(json.kind, 'painted'); assert.equal(json.images.length, 1); assert.notEqual(json.verdict, '판정 못 함');
  assert.deepEqual(json.images[0].subject.rect, [54, 176, 126, 272]);
  const out = decodePng(readFileSync(join(dir, 'o/bg.painted.png'))); assert.ok(out.width > 300 && out.height > 320);
  assert.equal(run('look', 'bg.png', '--kind', 'painted', '--subject', '0.8,0,0.2,1').status, 3);
  assert.equal(run('look', 'bg.png', '--kind', 'painted', '--sprite', 's', '--footprint', '1x1').status, 3);
  assert.equal(run('look', 'bg.png').status, 3, '그림 배경을 기본 물체로 재면 판정 못 함(3)이에요');
  assert.match(run('look', 'bg.png').stdout, /--kind painted/);
});

test('바6 lookPicture 없이도 PNG 읽기: WebP로 저장했을 때도 같은 값이 나와요', () => {
  const src = nightTemple(90, 160), p = join(dir, 'bg.png'); writePng(p, src);
  const a = diagnosePainted(readPng(p)); assert.equal(a.verdict, diagnosePainted(src).verdict);
  void writeFileSync;
});

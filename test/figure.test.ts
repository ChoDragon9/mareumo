// 세워 두는 그림(사람, 통)을 게임용 그림으로 만들기 (검수 P34)
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookCommand } from '../src/commands/look.ts';
import { naturalZPx } from '../src/core/coords.ts';
import { feetOf, lookFigure, makeFigure, type FigureLook } from '../src/core/figure.ts';
import { InputError } from '../src/io/scene.ts';
import { blank, blit, writePng } from './materials/canvas.mjs';
import { drawMan, makeCam, scene } from './materials/figure.mjs';
import { barrelFaces, over, shot } from './materials/shapes.mjs';

const GREEN = [0, 250, 10], BIG = 400, Z = (W: number) => naturalZPx('diamond', W, W / 2);
/** 초록 배경에 선 사람. 참값: 두 발의 가운데가 (ox, oy), 키가 height칸 */
function man(o: { height?: number; star?: boolean; oy?: number; h?: number; bg?: (x: number, y: number) => number[] } = {}) {
  const w = 620, h = o.h ?? 720, ox = 300, oy = o.oy ?? 560, sc = scene(w, h, ox, oy, makeCam(BIG)); drawMan(sc, 0, 0, 0, 0, { still: true, height: o.height ?? 1.25 });
  const img = over(sc.img, o.bg ?? GREEN); if (o.star !== false) for (let y = -14; y <= 14; y++) for (let x = -14; x <= 14; x++) if (Math.sqrt(Math.abs(x)) + Math.sqrt(Math.abs(y)) <= 3.8) img.data.set([225, 235, 225, 255], ((h - 40 + y) * w + w - 40 + x) * 4);
  // 발목이 선 자리의 가운데가 (ox, oy)이고, 신발은 거기서 앞으로(화면 오른쪽 아래) 키의 0.08배만큼 뻗어 있어요. 신발 바닥의 가운데는 그 절반이에요
  const toe = (o.height ?? 1.25) * 0.08 / 2;
  return { img, feet: [ox, oy] as [number, number], sole: [ox + toe * BIG / 2, oy + toe * BIG / 4] as [number, number], tall: (o.height ?? 1.25) * Z(BIG) };
}
const look = (img: any, o?: object) => { const f = lookFigure(img, o); assert.equal(typeof f, 'object', String(f)); return f as FigureLook; };
const greenLeft = (im: any) => { let n = 0; for (let i = 0; i < im.data.length; i += 4) if (im.data[i + 3] > 40 && im.data[i + 1] > Math.max(im.data[i], im.data[i + 2]) + 40) n++; return n; };

test('P34 사람 그림: 발 자리를 두 발의 가운데로 잡고, 구석의 표시는 빼요', () => {
  const m = man(), f = look(m.img), at = feetOf(f, 64, 32); assert.equal(f.feetFrom, 'two'); assert.equal(f.background, 'removed'); assert.deepEqual(f.touches, []);
  // 어림한 발 자리는 두 신발 바닥의 가운데(참값)에서 그림 키의 5% 안이에요. 가장 아래 줄로 재서 신발 앞코 쪽으로 조금 쏠려요.
  // 5%는 이 시험 그림에서 본 값(3.9%)에 여유를 둔 것이고 합격선이 아니에요. 어림이 크게 빗나가지 않는지만 봐요
  assert.ok(Math.hypot(at[0] - m.sole[0], at[1] - m.sole[1]) <= m.tall * 0.05, `${at} / ${m.sole}`);
  // 틀린 예: 그림 네모의 아래 가운데를 발 자리로 쓰면 같은 검사에 걸려요 (팔이 한쪽으로 나와 있지 않아도 앞발 쪽으로 쏠려요)
  assert.ok(Math.hypot((f.box[0] + f.box[2]) / 2 - m.sole[0], f.box[3] - m.sole[1]) > Math.hypot(at[0] - m.sole[0], at[1] - m.sole[1]));
  assert.equal(f.dropped.length, 1); assert.ok(f.dropped[0].at[0] > 540 && f.dropped[0].at[1] > 640, `${f.dropped[0].at}`);
});

test('P34 키와 기준점: 적어 준 발 자리에서 가장 높은 점까지가 준 키가 되고, 기준점은 몸 상자의 앞 꼭짓점이에요', () => {
  const m = man(), f = look(m.img, { feet: m.feet });
  for (const [W, body] of [[64, [0.5, 0.5, 1.25]], [256, [0.5, 0.5, 1.25]], [64, [0.6, 0.4, 2]]] as const) {
    const s = makeFigure(m.img, f, [...body], W, W / 2, Z(W)); assert.equal(typeof s, 'object', String(s)); if (typeof s === 'string') return;
    assert.ok(Number.isInteger(s.anchor[0]) && Number.isInteger(s.anchor[1]));
    // 발 자리는 기준점에서 ((가로 − 세로) × W ÷ 4, (가로 + 세로) × H ÷ 4)만큼 위예요. 거기서 그림의 맨 위까지가 키예요
    const feetY = s.anchor[1] - (body[0] + body[1]) * W / 2 / 4, feetX = s.anchor[0] - (body[0] - body[1]) * W / 4; assert.ok(Math.abs(feetY - body[2] * Z(W)) <= 1.5, `${W} ${feetY} ${body[2] * Z(W)}`);
    assert.ok(Math.abs(s.scale - body[2] * Z(W) / m.tall) < 0.02 * s.scale, `${s.scale}`);
    // 발 자리의 가로는 그림에서 두 발 사이예요: 그 열의 위쪽은 몸이라 불투명해요
    const mid = Math.round(feetX), body0 = Math.round(feetY - body[2] * Z(W) * 0.6); assert.ok(s.image.data[(body0 * s.image.width + mid) * 4 + 3] > 200, '발 자리 위가 몸이 아니에요');
    assert.equal(greenLeft(s.image), 0); assert.equal(s.dropped.length, 1);
  }
});

test('P34 통처럼 밑동이 하나면 둥근 밑면의 가운데를 발 자리로 잡아요', () => {
  const s = shot(barrelFaces(0.4, 1), { size: 260 }, { pad: 60 }), img = over(s.img, GREEN), f = look(img), at = feetOf(f, 64, 32), truth = s.at([0.4, 0.4, 0]); assert.equal(f.feetFrom, 'one');
  assert.ok(Math.hypot(at[0] - truth[0], at[1] - truth[1]) <= 3, `${at} / ${truth}`);
  // 틀린 예: 가장 아래 점을 그대로 쓰면 밑면의 앞 끝이라 반지름만큼 어긋나요. 같은 검사가 잡아요
  assert.ok(Math.hypot(f.feet[0] - truth[0], f.feet[1] - truth[1]) > 20, `${f.feet}`);
  // 바닥 한 칸의 비율이 다르면 밑면도 그만큼 납작해요
  const flat = shot(barrelFaces(0.4, 1), { size: 260, pitch: Math.asin(0.4) * 180 / Math.PI }, { pad: 60 }), g = look(over(flat.img, GREEN)), t2 = flat.at([0.4, 0.4, 0]), a2 = feetOf(g, 100, 40); assert.ok(Math.hypot(a2[0] - t2[0], a2[1] - t2[1]) <= 3, `${a2} / ${t2}`);
});

test('P34 명령: 어림한 발 자리는 확인 필요, --feet로 적으면 합격이고 props에 몸 상자가 저장돼요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'figure-')), m = man(), file = join(dir, 'hero.png'); writePng(file, m.img);
  const a = lookCommand([file], join(dir, 'look'), { kind: 'figure', tile: '64x32', sprite: join(dir, 'a'), footprint: '0.5x0.5x1.25' }); assert.equal(a.verdict, '확인 필요'); assert.match(a.text[0], /어림/); assert.match(a.text[0], /--feet \d+,\d+/); assert.ok(a.files.includes(join(dir, 'a', 'hero.png')) && a.files.includes(join(dir, 'look', 'hero.look.png')));
  const b = lookCommand([file], null, { kind: 'figure', tile: '64x32', sprite: join(dir, 'b'), footprint: '0.5x0.5x1.25', feet: m.feet.join(','), save: join(dir, 'props.json') }); assert.equal(b.verdict, '합격', b.text.join('\n'));
  const p = JSON.parse(readFileSync(join(dir, 'props.json'), 'utf8')).props.hero; assert.deepEqual(p.boxes, [{ from: [0, 0, 0], size: [0.5, 0.5, 1.25] }]); assert.equal(p.file, join('b', 'hero.png')); assert.deepEqual(p.anchor, (b.json as any).images[0].sprite.anchor);
  // 물체로 재면 판정 못 함이고, 세워 두는 그림으로 돌리라고 알려 줘요
  const c = lookCommand([file], null, { tile: '64x32', sprite: join(dir, 'c'), footprint: '0.5x0.5x1.25' }); assert.notEqual(c.verdict, '합격'); assert.ok(c.text.some(l => l.includes('--kind figure')), c.text.join('\n')); assert.ok(!c.files.some(f => f.endsWith('hero.png')));
});

test('P34 틀린 예: 잘린 그림, 못 가르는 배경, 엉뚱한 발 자리, 빠진 키는 합격이 아니에요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'figure-bad-')), save = (name: string, img: any) => { const f = join(dir, name); writePng(f, img); return f; }, m = man();
  // 발이 그림의 아래 끝에서 잘렸어요
  const cut = man({ star: false, oy: 560, h: 540 }), r1 = lookCommand([save('cut.png', cut.img)], null, { kind: 'figure', tile: '64x32', feet: '300,539' }); assert.equal(r1.verdict, '확인 필요'); assert.match(r1.text[0], /아래 끝에 닿아/);
  // 배경이 한 가지 색이 아니에요
  const noisy = man({ star: false, bg: (x, y) => [(x * 37 + y * 91) % 256, (x * 53 + y * 17) % 256, (x * 11 + y * 29) % 256] }), r2 = lookCommand([save('noisy.png', noisy.img)], null, { kind: 'figure', tile: '64x32' }); assert.equal(r2.verdict, '판정 못 함'); assert.match(r2.text[0], /배경을 가를 수 없어요/);
  // 발 자리를 머리 위로 적었어요: 그림을 만들지 않고 합격도 아니에요
  const file = save('hero.png', m.img), r3 = lookCommand([file], null, { kind: 'figure', tile: '64x32', sprite: join(dir, 's'), footprint: '0.5x0.5x1.25', feet: '300,10' }); assert.notEqual(r3.verdict, '합격'); assert.ok(r3.text.some(l => l.includes('게임용 그림을 만들지 않았어요')));
  assert.throws(() => lookCommand([file], null, { kind: 'figure', tile: '64x32', feet: '9000,10' }), (e: any) => e instanceof InputError && /그림.*밖/.test(e.message));
  assert.throws(() => lookCommand([file], null, { kind: 'figure', tile: '64x32', sprite: join(dir, 's'), footprint: '0.5x0.5' }), (e: any) => e instanceof InputError && /키를 모두/.test(e.message));
  assert.throws(() => lookCommand([file], null, { tile: '64x32', feet: '10,10' }), (e: any) => e instanceof InputError && /--kind figure와 함께/.test(e.message));
  assert.throws(() => lookCommand([file], null, { kind: 'figure', tile: '64x32', fix: join(dir, 'f') }), InputError);
  // 빈 그림
  assert.equal(typeof lookFigure(blank(80, 80)), 'string');
});

// ---- 네모 타일 시점 (2026-12-27 2라운드): 세워 두는 그림은 각도를 재지 않으니 네모 타일 시점에서도 재요 ----
const SW = 192, SH = 144, SZ = naturalZPx('square', SW, SH);
/** 네모 타일 시점(가로 SW, 세로 SH) 카메라. 화면 y = y × SH − z × SZ */
const SQ = { s: SW, W: SW, H: SH, Z: SZ, pitch: Math.asin(SH / SW), p: (x: number, y: number, z: number): [number, number] => [x * SW, y * SH - z * SZ], d: (x: number, y: number, z: number): number => y * SH + z * SZ };
/** 초록 배경에 선 사람을 네모 타일 시점으로 그려요. 참값: 발 자리 가운데 (ox, oy), 키 1.25칸 */
function manSquare() { const w = 420, h = 380, ox = 210, oy = 320, sc = scene(w, h, ox, oy, SQ); drawMan(sc, 0, 0, 0, 0, { still: true, height: 1.25 }); return { img: over(sc.img, GREEN), feet: [ox, oy] as [number, number], tall: 1.25 * SZ }; }

test('네모 타일 시점 P44: --view square --kind figure는 발 자리와 키를 맞추고, 기준점은 몸 상자 바닥의 앞 꼭짓점이에요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sq-figure-')), m = manSquare(), file = join(dir, 'hero.png'); writePng(file, m.img);
  const r = lookCommand([file], join(dir, 'look'), { kind: 'figure', view: 'square', tile: `${SW}x${SH}`, sprite: join(dir, 's'), footprint: '0.5x0.5x1.25', feet: m.feet.join(',') });
  assert.equal(r.verdict, '합격', r.text.join('\n')); assert.equal((r.json as any).view, 'square'); assert.ok(r.files.includes(join(dir, 's', 'hero.png')) && r.files.includes(join(dir, 'look', 'hero.look.png')));
  const sp = (r.json as any).images[0].sprite, f = lookFigure(m.img, { feet: m.feet });
  assert.ok(Math.abs(sp.scale - 1.25 * SZ / (m.feet[1] - f.box[1])) < 0.02 * sp.scale, `${sp.scale}`);
  // 기준점 = (발 자리 − 그림 상자 왼쪽 위) × 배율 + (가로 × W ÷ 2, 세로 × H ÷ 2). 화면 y가 바로 아래라 앞 꼭짓점은 +x, +y 쪽 모서리예요
  assert.ok(Math.abs(sp.anchor[0] - ((m.feet[0] - f.box[0]) * sp.scale + 0.5 * SW / 2)) <= 1.2, `${sp.anchor}`);
  assert.ok(Math.abs(sp.anchor[1] - ((m.feet[1] - f.box[1]) * sp.scale + 0.5 * SH / 2)) <= 1.2, `${sp.anchor}`);
  // 마름모 시점 식으로 재면 가로가 달라요 (가로와 세로가 같은 상자면 마름모는 0, 네모는 가로 × W ÷ 2)
  const d = makeFigure(m.img, f, [0.5, 0.5, 1.25], SW, SH, SZ); assert.equal(typeof d, 'object'); if (typeof d === 'object') assert.ok(Math.abs(d.anchor[0] - sp.anchor[0]) >= 2, `${d.anchor} ${sp.anchor}`);
});

test('네모 타일 시점 P44: 어림이면 확인 필요, 바닥이 정사각형(H=W)이면 높이 한 칸을 Hpx로 보고, 장면의 zPx도 써요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sq-figure2-')), m = manSquare(), file = join(dir, 'hero.png'); writePng(file, m.img); const f = lookFigure(m.img, { feet: m.feet });
  const a = lookCommand([file], join(dir, 'a'), { kind: 'figure', view: 'square', tile: `${SW}x${SH}`, sprite: join(dir, 'as'), footprint: '0.5x0.5x1.25' });
  assert.equal(a.verdict, '확인 필요'); assert.match(a.text[0], /--feet \d+,\d+/); const at = (a.json as any).images[0].feet;
  assert.ok(Math.hypot(at[0] - m.feet[0], at[1] - m.feet[1]) <= m.tall * 0.08, `${at} / ${m.feet}`);
  // 바로 위에서 내려다보는 각도(H=W)라 투영으로 높이를 구할 수 없어요: Hpx로 보고 그렇게 알려요
  const b = lookCommand([file], null, { kind: 'figure', view: 'square', tile: `${SW}x${SW}`, feet: m.feet.join(','), sprite: join(dir, 'b'), footprint: '0.5x0.5x1.25' });
  assert.equal(b.verdict, '합격', b.text.join('\n')); assert.match(b.text.join('\n'), new RegExp(`높이 한 칸은 ${SW}px로 봤어요`));
  const sb = (b.json as any).images[0].sprite; assert.ok(Math.abs(sb.scale - 1.25 * SW / (m.feet[1] - f.box[1])) < 0.02 * sb.scale, `${sb.scale}`);
  // 장면 파일에 적은 zPx를 그대로 써요
  writeFileSync(join(dir, 'sq.json'), JSON.stringify({ view: 'square', tile: [SW, SH], zPx: 100, objects: [{ id: 'a', at: [0, 0, 0], boxes: [{ from: [0, 0, 0], size: [1, 1, 1] }] }] }));
  const c = lookCommand([file], null, { kind: 'figure', scene: join(dir, 'sq.json'), feet: m.feet.join(','), sprite: join(dir, 'c'), footprint: '0.5x0.5x1.25' });
  assert.equal(c.verdict, '합격', c.text.join('\n')); const sc = (c.json as any).images[0].sprite; assert.ok(Math.abs(sc.scale - 1.25 * 100 / (m.feet[1] - f.box[1])) < 0.02 * sc.scale, `${sc.scale}`);
  assert.doesNotMatch(c.text.join('\n'), /높이 한 칸은/);
});

test('네모 타일 시점 P44 틀린 예: --kind 없이 네모 타일 시점 그림은 판정 못 함이고 --kind figure를 알려 줘요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sq-figure3-')), m = manSquare(), file = join(dir, 'hero.png'); writePng(file, m.img);
  const r = lookCommand([file], null, { view: 'square', tile: `${SW}x${SH}` }); assert.equal(r.verdict, '판정 못 함'); assert.match(r.text[0], /--kind figure/);
  assert.throws(() => lookCommand([file], null, { kind: 'figure', view: 'square', tile: `${SW}x${SH}`, feet: '9999,10' }), (e: any) => e instanceof InputError && /그림.*밖/.test(e.message));
});

// ---- 한 장에 조각이 여럿인 아틀라스(스프라이트 시트) (2026-12-27 3라운드) ----
test('P45 아틀라스: 크기가 비슷한 조각이 여럿이면 한 물체로 재지 않고 판정 못 함이며 조각을 잘라 넣으라고 해요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-')), m = man();
  // 2×2로 늘어놓은 네 조각 (게임 아틀라스처럼)
  const sheet = blank(m.img.width * 2, m.img.height * 2); for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) blit(sheet, m.img, i * m.img.width, j * m.img.height);
  const file = join(dir, 'sheet.png'); writePng(file, sheet);
  const r = lookCommand([file], null, { kind: 'figure', tile: '64x32' }); assert.equal(r.verdict, '판정 못 함', r.text.join('\n')); assert.match(r.text[0], /조각이 4개/); assert.match(r.text[0], /아틀라스.*잘라/);
  assert.match(r.text[0], /100% 크기/);
  // 틀린 예: 떨어진 조각이 하나뿐이면(조각 둘) 아틀라스로 보지 않아요
  const two = blank(m.img.width * 2, m.img.height); blit(two, m.img, 0, 0); blit(two, m.img, m.img.width, 0); const tf = join(dir, 'two.png'); writePng(tf, two);
  assert.doesNotMatch(lookCommand([tf], null, { kind: 'figure', tile: '64x32' }).text.join('\n'), /아틀라스/);
});

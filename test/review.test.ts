// 12-25 검수에서 찾은 것 (검수 2, 3, 5, 7, 9, 10, 11). 다시 일으키는 예를 먼저 넣고 고쳤어요
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { floorCommand } from '../src/commands/floor.ts';
import { guideCommand } from '../src/commands/guide.ts';
import { lookCommand } from '../src/commands/look.ts';
import { World } from '../src/core/world.ts';
import { readPng, writePng } from '../src/io/png.ts';
import { InputError } from '../src/io/scene.ts';
import { drawMan, makeCam, scene } from './materials/figure.mjs';
import { boxFaces, houseFaces, over, shot } from './materials/shapes.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'review-'));
const readProps = (file: string) => JSON.parse(readFileSync(file, 'utf8')).props;
/** 초록 배경에 선 사람. 참값: 두 발의 가운데가 (300, 560), 키가 1.25칸 */
function man(dir: string, name = 'hero', also?: (img: any) => void): string {
  const sc = scene(620, 720, 300, 560, makeCam(400)); drawMan(sc, 0, 0, 0, 0, { still: true, height: 1.25 });
  const img = over(sc.img, [0, 250, 10]); also?.(img); const file = join(dir, `${name}.png`); writePng(file, img); return file;
}
const FIGURE = { kind: 'figure', tile: '64x32', footprint: '0.5x0.5x1.25' };

test('검수2 --feet를 붙여 다시 돌리면 props.json의 기준점도 새 그림의 값이 돼요', () => {
  const dir = tmp(), file = man(dir), save = join(dir, 'props.json'), sprite = join(dir, 'img');
  const first = lookCommand([file], null, { ...FIGURE, sprite, save }); assert.equal(first.verdict, '확인 필요'); const before = readProps(save).hero.anchor;
  const second = lookCommand([file], null, { ...FIGURE, sprite, save, feet: '290,540' }); assert.equal(second.verdict, '합격', second.text.join('\n'));
  const now = (second.json as any).images[0].sprite.anchor; assert.notDeepEqual(now, before); assert.deepEqual(readProps(save).hero.anchor, now, 'PNG와 props.json이 달라요');
  assert.match(second.text.join('\n'), /기준점을 .*고쳤어요/); assert.ok(second.files.includes(save));
});
test('검수2 물체도 같아요. 손으로 채운 높이와 solid는 그대로 두고 기준점만 고쳐요', () => {
  const dir = tmp(), file = man(dir), save = join(dir, 'props.json'), sprite = join(dir, 'img');
  lookCommand([file], null, { ...FIGURE, sprite, save }); const p = JSON.parse(readFileSync(save, 'utf8')); p.props.hero.solid = false; writeFileSync(save, JSON.stringify(p));
  lookCommand([file], null, { ...FIGURE, sprite, save, feet: '290,540' }); assert.equal(readProps(save).hero.solid, false);
});
test('검수2 틀린 예: 상자가 달라지면 상자는 손대지 않고 확인 필요, 다른 파일을 가리키는 같은 이름은 그대로예요', () => {
  const dir = tmp(), file = man(dir), save = join(dir, 'props.json'), sprite = join(dir, 'img');
  lookCommand([file], null, { ...FIGURE, sprite, save, feet: '300,560' });
  const bigger = lookCommand([file], null, { ...FIGURE, footprint: '0.5x0.5x2', sprite, save, feet: '300,560' }); assert.equal(bigger.verdict, '확인 필요', bigger.text.join('\n')); assert.match(bigger.text[0], /props\.json.*상자/);
  assert.deepEqual(readProps(save).hero.boxes[0].size, [0.5, 0.5, 1.25]); assert.deepEqual(readProps(save).hero.anchor, (bigger.json as any).images[0].sprite.anchor);
  // 다른 폴더에 만든 그림: 저장된 항목은 옛 파일을 가리키고 그 파일은 안 바뀌었으니 그대로 둬요
  const other = lookCommand([file], null, { ...FIGURE, sprite: join(dir, 'else'), save, feet: '290,540' }); assert.match(other.text.join('\n'), /이미 있는 이름/); assert.equal(readProps(save).hero.file, join('img', 'hero.png'));
});

test('검수2 이름을 손으로 바꾼 항목도 같은 파일이면 기준점을 고치고, 같은 이름을 새로 더하지 않아요', () => {
  const dir = tmp(), file = man(dir), save = join(dir, 'props.json'), sprite = join(dir, 'img');
  lookCommand([file], null, { ...FIGURE, sprite, save }); const p = JSON.parse(readFileSync(save, 'utf8')); p.props.player = p.props.hero; delete p.props.hero; writeFileSync(save, JSON.stringify(p));
  const r = lookCommand([file], null, { ...FIGURE, sprite, save, feet: '290,540' }); assert.equal(r.verdict, '합격', r.text.join('\n')); assert.deepEqual(Object.keys(readProps(save)), ['player']); assert.deepEqual(readProps(save).player.anchor, (r.json as any).images[0].sprite.anchor);
});
test('검수2 물체(--kind object): 기준점을 고치고, 가로세로가 다르면 확인 필요, 손으로 나눈 상자와 고친 높이는 합격이에요', () => {
  const dir = tmp(), file = join(dir, 'box.png'), save = join(dir, 'props.json'), sprite = join(dir, 'img'); writePng(file, over(shot(boxFaces(0, 0, 0, 1, 2, 1), { size: 200 }, { pad: 40 }).img, [0, 250, 10]));
  const run = (footprint: string) => lookCommand([file], null, { tile: '64x32', sprite, save, footprint }), edit = (f: (e: any) => void) => { const p = JSON.parse(readFileSync(save, 'utf8')); f(p.props.box); writeFileSync(save, JSON.stringify(p)); };
  assert.equal(run('1x2x1').verdict, '합격'); const anchor = readProps(save).box.anchor;
  edit(e => { e.anchor = [0, 0]; e.boxes = [{ from: [0, 0, 0], size: [1, 1, 1.2] }, { from: [0, 1, 0], size: [1, 1, 0.5] }]; });
  const split = run('1x2x1'); assert.equal(split.verdict, '합격', split.text.join('\n')); assert.deepEqual(readProps(save).box.anchor, anchor); assert.equal(readProps(save).box.boxes.length, 2);
  edit(e => { e.boxes = [{ from: [0, 0, 0], size: [1, 2, 1.4] }]; }); const taller = run('1x2x1'); assert.equal(taller.verdict, '합격'); assert.match(taller.text.join('\n'), /알림: .*상자/);
  edit(e => { e.boxes = [{ from: [0, 0, 0], size: [1, 3, 1] }]; }); const wider = run('1x2x1'); assert.equal(wider.verdict, '확인 필요', wider.text.join('\n')); assert.match(wider.text[0], /상자/);
});
test('검수2 높이를 빼고 적은 뒤 손으로 채운 높이는 다시 돌려도 그대로고 알림도 없어요. --fix로 다시 쓴 그림도 기준점을 고쳐요', () => {
  const dir = tmp(), file = join(dir, 'house.png'), save = join(dir, 'props.json'); writePng(file, over(shot(houseFaces(2, 3, 1.3), { size: 200 }, { pad: 40 }).img, [0, 250, 10]));
  const run = () => lookCommand([file], null, { tile: '64x32', sprite: join(dir, 'img'), save, footprint: '2x3' }); run(); const p = JSON.parse(readFileSync(save, 'utf8')); assert.equal(p.props.house.boxes[0].size[2], null, '이 시험 그림은 높이를 비워 두어야 해요'); p.props.house.boxes[0].size[2] = 2.3; writeFileSync(save, JSON.stringify(p));
  const again = run(); assert.doesNotMatch(again.text.join('\n'), /이번 그림의 상자/); assert.equal(readProps(save).house.boxes[0].size[2], 2.3);
  const squashed = join(dir, 'low.png'), fixed = join(dir, 'fix.json'); writePng(squashed, over(shot(boxFaces(0, 0, 0, 1, 1, 1), { size: 200, pitch: 35 }, { pad: 40 }).img, [0, 250, 10]));
  const fix = () => lookCommand([squashed], null, { tile: '64x32', fix: join(dir, 'f'), save: fixed }); const first = fix(); assert.ok(first.files.some(f => f.endsWith(join('f', 'low.png'))), first.text.join('\n')); const anchor = readProps(fixed).low.anchor; const q = JSON.parse(readFileSync(fixed, 'utf8')); q.props.low.anchor = [0, 0]; writeFileSync(fixed, JSON.stringify(q)); fix(); assert.deepEqual(readProps(fixed).low.anchor, anchor);
});

test('검수2 틀린 예: 대소문자만 다른 다른 파일의 항목은 안 건드리고, 같은 그림을 다른 상자로 쓰는 항목은 기준점을 둬요', () => {
  const dir = tmp(), file = join(dir, 'box.png'), save = join(dir, 'props.json'), sprite = join(dir, 'img'); writePng(file, over(shot(boxFaces(0, 0, 0, 1, 2, 1), { size: 200 }, { pad: 40 }).img, [0, 250, 10]));
  const run = () => lookCommand([file], null, { tile: '64x32', sprite, save, footprint: '1x2x1' }); run(); const made = readProps(save).box, edit = (f: (p: any) => void) => { const p = JSON.parse(readFileSync(save, 'utf8')); f(p.props); writeFileSync(save, JSON.stringify(p)); };
  edit(p => { p.small = { file: made.file, anchor: [10, 20], boxes: [{ from: [0, 0, 0], size: [0.5, 0.5, 1] }] }; p.wide = { file: made.file, anchor: [11, 21], boxes: [{ from: [0, 0, 0], size: [3, 3, 1] }] }; });
  const r = run(); assert.equal(r.verdict, '확인 필요'); assert.deepEqual(readProps(save).small.anchor, [10, 20]); assert.deepEqual(readProps(save).wide.anchor, [11, 21]); assert.match(r.text[0], /"small".*"wide"/);
  // 리눅스처럼 대소문자를 가리는 곳: BOX.png는 box.png와 다른 파일이에요. 가리지 않는 곳에서는 같은 파일이라 이 검사를 건너뛰어요
  const upper = join(sprite, 'BOX.png'); if (!existsSync(upper)) { writeFileSync(upper, readFileSync(join(sprite, 'box.png'))); edit(p => { for (const k of Object.keys(p)) delete p[k]; p.Big = { file: join('img', 'BOX.png'), anchor: [7, 7], boxes: made.boxes }; }); run(); assert.deepEqual(readProps(save).Big.anchor, [7, 7]); assert.deepEqual(readProps(save).box.anchor, made.anchor); }
});

test('검수3 --feet의 네 쪽 경계를 하나씩', () => {
  const dir = tmp(), file = man(dir), look = (feet: string) => lookCommand([file], null, { kind: 'figure', tile: '64x32', feet }), [x0, y0, x1, y1] = (look('300,560').json as any).images[0].box;
  for (const [name, feet] of [['왼쪽', `${x0 - 1},560`], ['오른쪽', `${x1 + 1},560`], ['아래', `300,${y1 + 1}`], ['위', `300,${y0}`]]) assert.equal(look(feet).verdict, '확인 필요', `${name} ${feet}`);
  for (const feet of [`${x0},560`, `${x1},560`, `300,${y1}`]) assert.equal(look(feet).verdict, '합격', feet);
});

test('검수3 엉뚱한 --feet는 --sprite가 없어도 합격이 아니에요', () => {
  const dir = tmp(), file = man(dir);
  for (const feet of ['3,3', '5,700', '620,720']) for (const extra of [{}, { sprite: join(dir, 's'), footprint: '0.5x0.5x1.25' }]) { const r = lookCommand([file], null, { kind: 'figure', tile: '64x32', feet, ...extra }); assert.equal(r.verdict, '확인 필요', `${feet} ${JSON.stringify(extra)}: ${r.text.join('\n')}`); assert.match(r.text[0], /발 자리/); }
  assert.equal(lookCommand([file], null, { kind: 'figure', tile: '64x32', feet: '300,560' }).verdict, '합격');
});

test('검수7 안내하는 파일 이름은 실제로 만드는 파일이에요', () => {
  const dir = tmp(), r = lookCommand([man(dir)], join(dir, 'look'), { kind: 'figure', tile: '64x32' });
  assert.match(r.text[0], /hero\.look\.png/); assert.ok(existsSync(join(dir, 'look', 'hero.look.png')));
});

test('검수9 발 자리가 머리 바로 아래면 키가 아니라 발 자리를 짚어요. 1px도 안 되는 키는 합격이 아니에요', () => {
  const dir = tmp(), file = man(dir), top = (lookCommand([file], null, { kind: 'figure', tile: '64x32' }).json as any).images[0].box[1];
  const near = lookCommand([file], null, { ...FIGURE, tile: '256x128', sprite: join(dir, 'a'), feet: `300,${top + 1}` }); assert.equal(near.verdict, '확인 필요'); assert.match(near.text.join('\n'), /만들지 않았어요: 발 자리에서 가장 높은 점까지가/);
  const flat = lookCommand([file], null, { ...FIGURE, footprint: '0.5x0.5x0.001', sprite: join(dir, 'b'), feet: '300,560' }); assert.equal(flat.verdict, '확인 필요', flat.text.join('\n')); assert.match(flat.text.join('\n'), /1px도 안/); assert.ok(!existsSync(join(dir, 'b', 'hero.png')));
});
test('검수9 한 그림에 둘이 있으면 뺀 조각의 크기를 알려요 (--sprite가 없어도)', () => {
  const dir = tmp(), file = man(dir, 'two', img => { for (let y = 300; y < 560; y++) for (let x = 40; x < 100; x++) img.data.set([120, 60, 30, 255], (y * img.width + x) * 4); });
  const r = lookCommand([file], null, { kind: 'figure', tile: '64x32', feet: '300,560' }); assert.match(r.text.join('\n'), /조각 1개를 뺐어요.*남긴 그림의 \d+%/);
  assert.doesNotMatch(lookCommand([man(dir)], null, { kind: 'figure', tile: '64x32', feet: '300,560' }).text.join('\n'), /조각/);
});

test('검수10 World.from과 put은 틀린 투명도를 조용히 받지 않아요', () => {
  const box = { from: [0, 0, 0] as [number, number, number], size: [1, 1, 1] as [number, number, number] };
  const sc = { objects: [{ id: '집', at: [0, 0, 0] as [number, number, number], boxes: [box], sprite: { file: 'img/집.png', anchor: [2, 4] as [number, number] } }] };
  const ok = { width: 4, height: 4, alpha: new Uint8Array(16).fill(255) };
  assert.doesNotThrow(() => World.from(sc, null, { images: { 'img/집.png': ok } }));
  // 안 쓰는 그림이 더 있어도, 물체의 그림이 다 있으면 괜찮아요
  assert.doesNotThrow(() => World.from(sc, null, { images: { 'img/집.png': ok, 'img/hero.png': ok } }));
  assert.doesNotThrow(() => World.from(sc, null, null as any)); assert.doesNotThrow(() => World.from(sc, null, { images: { 'img/집.png': { width: 4, height: 4, alpha: new Array(16).fill(128) } } }));
  assert.throws(() => World.from(sc, null, { images: { '집.png': ok } }), /집\.png.*img\/집\.png/s);
  assert.throws(() => World.from(sc, null, { images: { 'img/집.png': null as any } }), /투명도/);
  assert.throws(() => World.from(sc, null, { images: { 'img/집.png': { width: 2.5, height: 4, alpha: new Uint8Array(10) } } }), /정수/);
  assert.throws(() => World.from(sc, null, { images: { 'img/집.png': { width: 4, height: 4, alpha: new Float32Array(16).fill(0.5) } } }), /0부터 255/);
  assert.throws(() => new World().put({ id: 'a', at: [0, 0, 0], boxes: [box], image: { width: 4, height: 4, alpha: new Array(16).fill(300), anchor: [2, 4] } }), /0부터 255/);
  assert.throws(() => new World().put({ id: 'a', at: [0, 0, 0], boxes: [box], image: { width: 4, height: 4, alpha: new Uint8Array(9), anchor: [2, 4] } }), /가로 × 세로/);
  assert.throws(() => new World().put({ id: 'a', at: [0, 0, 0], boxes: [box], image: { width: 4, height: 4, alpha: new Uint8Array(16), anchor: [NaN, 4] } }), /image\.anchor/);
  // 안 쓰겠다는 뜻의 null과 undefined, 폴더 이름이 아예 다른 같은 파일 이름은 그대로 받아요
  assert.doesNotThrow(() => new World().put({ id: 'a', at: [0, 0, 0], boxes: [box], image: null as any }));
  assert.doesNotThrow(() => World.from(sc, null, { images: { 'img/집.png': undefined as any } })); assert.doesNotThrow(() => World.from(sc, null, { images: { '겨울/집.png': ok } }));
  assert.throws(() => World.from(sc, null, { images: { './집.png': ok } }), /img\/집\.png/); assert.throws(() => World.from(sc, null, { images: { 'assets/img/집.png': ok } }), /img\/집\.png/);
  assert.doesNotThrow(() => World.from({ objects: [{ ...sc.objects[0], sprite: { file: '집.png', anchor: [2, 4] as [number, number] } }] }, null, { images: { '겨울/집.png': ok } }));
});

test('검수11 --walker의 키 막대까지 넣어 밑그림의 크기를 정하고, 터무니없으면 만들지 않아요', () => {
  const dir = tmp(), tall = guideCommand(join(dir, 'a'), { footprint: '0.3x0.3x0.3', walker: '3x3x3' }), im = readPng(join(dir, 'a', 'guide.png'));
  assert.ok(Math.max(im.width, im.height) <= 1024 * 1.25 + 2, `${im.width}×${im.height}`); assert.ok((tall.json as any).image.scale >= 1);
  assert.throws(() => guideCommand(join(dir, 'b'), { footprint: '1x1x1', walker: '0.5x0.5x500' }), (e: any) => e instanceof InputError && /너무 커요/.test(e.message)); assert.ok(!existsSync(join(dir, 'b', 'guide.png')));
  assert.throws(() => guideCommand(join(dir, 'c'), { footprint: '400x400x1' }), (e: any) => e instanceof InputError && /너무 커요/.test(e.message));
  // 한도는 여백까지 넣은 크기예요. 큰 칸의 큰 건물은 만들고, 여백 때문에 한도를 넘는 것은 만들지 않아요
  assert.equal(guideCommand(join(dir, 'd'), { footprint: '17x17x1', tile: '256x128' }).verdict, '합격'); const big = readPng(join(dir, 'd', 'guide.png')); assert.ok(Math.max(big.width, big.height) <= 8192, `${big.width}×${big.height}`);
  assert.throws(() => guideCommand(join(dir, 'e'), { footprint: '26x26x1', tile: '256x128' }), (e: any) => e instanceof InputError && /너무 커요/.test(e.message));
});

// ---- 얼룩 기준(임시)은 알림에만 써요 (검수 4, 5) ----
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** 양 끝이 이어지는 잔무늬. ramp는 왼쪽에서 오른쪽으로 밝아지는 정도 */
function noise(seed: number, ramp = 0, S = 512) { const r = random(seed), img = { width: S, height: S, data: new Uint8Array(S * S * 4) }; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const v = (r() - 0.5) * 24 + (x / S - 0.5) * ramp; img.data.set([96 + v, 140 + v, 80 + v, 255], (y * S + x) * 4); } return img; }
/** 노란 꽃 두 송이. 반만큼 떨어진 곳에는 꽃이 없게 놓았어요 */
function flowers(img: any) { for (const [cx, cy] of [[100, 120], [200, 420]]) { for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) if (x * x + y * y <= 49) img.data.set([240, 220, 70, 255], ((cy + y) * img.width + cx + x) * 4); } return img; }
const yellow = (img: any) => { let n = 0; for (let i = 0; i < img.data.length; i += 4) if (img.data[i] > 200 && img.data[i + 2] < 120) n++; return n; };

test('검수5 이어지는 꽃밭은 합격이고 알림만 해요. --mend는 꽃을 지우지 않고, --patch를 적어야 덮어요', () => {
  const dir = tmp(), file = join(dir, '꽃.png'), src = flowers(noise(3)); writePng(file, src);
  const a = floorCommand(file, join(dir, 'a'), { from: 'square', tile: '64x32' }); assert.equal(a.verdict, '합격', a.text.join('\n')); assert.match(a.text.join('\n'), /얼룩이 \d+곳 있어요/); assert.match(a.text.join('\n'), /--patch/); assert.match(a.text.join('\n'), /판정에는 쓰지 않/);
  const b = floorCommand(file, join(dir, 'b'), { from: 'square', tile: '64x32', mend: '' }); assert.equal(b.verdict, '합격'); assert.ok(!b.files.some(f => f.endsWith('.mended.png')));
  const c = floorCommand(file, join(dir, 'c'), { from: 'square', tile: '64x32', patch: '' }); assert.equal(yellow(readPng(join(dir, 'c', '꽃.mended.png'))), 0, '--patch는 덮어요'); assert.match(c.text.join('\n'), /덮었어요/);
});
test('검수4 밝기가 고르지 않은 무늬는 --mend --patch로도 덮지 않고 이음새만 섞어요', () => {
  for (const ramp of [20, 30]) {
    const dir = tmp(), file = join(dir, '풀.png'), src = noise(5, ramp); writePng(file, src);
    const r = floorCommand(file, join(dir, 'a'), { from: 'square', tile: '64x32', mend: '', patch: '' }); assert.doesNotMatch(r.text.join('\n'), /덮었어요/, `${ramp}`); assert.match(r.text.join('\n'), /양 끝을 섞어 이었어요/, `${ramp}: ${r.text.join('\n')}`);
    // 띠 밖의 점은 그대로예요
    const out = readPng(join(dir, 'a', '풀.mended.png')); for (let y = 100; y < 400; y += 11) for (let x = 100; x < 400; x += 13) assert.equal(out.data[(y * 512 + x) * 4], src.data[(y * 512 + x) * 4], `${ramp} ${x},${y}`);
  }
});
test('검수4 틀린 예: --patch는 --from square와 함께만 써요', () => {
  const dir = tmp(), file = join(dir, '풀.png'); writePng(file, noise(1, 0, 64));
  assert.throws(() => floorCommand(file, join(dir, 'o'), { patch: '' }), (e: any) => e instanceof InputError && /--patch는 --from square와 함께/.test(e.message));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spriteOne } from '../src/commands/look.ts';
import { naturalZPx } from '../src/core/coords.ts';
import { lookAt } from '../src/core/look.ts';
import { boxFaces, houseFaces, over, shot } from './materials/shapes.mjs';

const ISO = 35.2643896828, Z = naturalZPx('diamond', 64, 32), GREEN = [0, 250, 10];
/** AI가 준 그림 흉내: 초록 배경, 오른쪽 아래 별 표시, 가장자리 번짐, 약한 잡음 */
function fake(faces: any, cam: object, o: { star?: boolean; dust?: [number, number][]; blur?: boolean } = {}) {
  const s = shot(faces, { size: 150, ...cam }, { ss: 1, pad: 70 }), { width: w, height: h } = s.img, img = over(s.img, GREEN), put = (x: number, y: number, c: number[]) => img.data.set([...c, 255], (Math.round(y) * w + Math.round(x)) * 4);
  if (o.star !== false) for (let y = -14; y <= 14; y++) for (let x = -14; x <= 14; x++) if (Math.sqrt(Math.abs(x)) + Math.sqrt(Math.abs(y)) <= 3.8) put(w - 25 + x, h - 25 + y, [225, 235, 225]);
  for (const [x, y] of o.dust ?? []) for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) put(x + i, y + j, [250, 200, 60]);
  if (o.blur !== false) for (let n = 0; n < 2; n++) { const src = new Uint8Array(img.data); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (let k = 0; k < 3; k++) { let v = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) v += src[((y + j) * w + x + i) * 4 + k]; img.data[(y * w + x) * 4 + k] = v / 9; } }
  return { img, at: s.at };
}
const make = (f: { img: any }, foot: number[]) => { const r = lookAt(f.img, 64, 32); return { r, m: spriteOne(f.img, r, foot, 64, 32, Z) }; };

test('다10 초록 배경과 별 표시: 배경과 별이 빠지고, 칸 수와 각도가 맞고, 초록 테두리가 남지 않아요', () => {
  for (const [faces, foot] of [[houseFaces(2, 3, 1.3), [2, 3, 2.3]], [boxFaces(0, 0, 0, 1, 1, 1), [1, 1, 1]], [boxFaces(0, 0, 0, 4, 1, 1.5, [235, 235, 230]), [4, 1, 1.5]]] as const) {
    const f = fake(faces, {}), { r, m } = make(f, [...foot]); assert.equal(r.verdict, '합격', r.reason); const s = m.sprite!; assert.equal(m.check, undefined); assert.equal(s.dropped.length, 1, '별 하나만 빠져야 해요'); assert.ok(s.dropped[0].at[0] > f.img.width - 60 && s.dropped[0].at[1] > f.img.height - 60);
    const again = lookAt(s.image, 64, 32, 'floor'); again.cells!.forEach((c, k) => assert.ok(Math.abs(c - foot[k]) * 32 <= 1.25, `${again.cells}`)); assert.ok(Math.hypot(again.anchor![0] - s.anchor[0], again.anchor![1] - s.anchor[1]) < 1.2, `${again.anchor} ${s.anchor}`); assert.ok(Number.isInteger(s.anchor[0]) && Number.isInteger(s.anchor[1]));
    assert.ok(s.image.width <= (foot[0] + foot[1]) * 32 + 14, '여백을 잘라요'); assert.deepEqual(s.leftover, []); assert.ok(s.backgroundError! < 3, `${s.backgroundError}`);
    let green = 0, seen = 0; const d = s.image.data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40) { seen++; if (d[i + 1] > Math.max(d[i], d[i + 2]) + 25) green++; } assert.ok(green < seen * 0.004, `초록이 남은 점 ${green}/${seen}`);
  }
});
test('다10 상자 윤곽 안의 떨어진 조각은 남기고 밖의 것은 빼요', () => {
  const f = fake(boxFaces(0, 0, 0, 1, 1, 0.5), {}, { star: false }), top = f.at([0.5, 0.5, 0.95]), far = [20, 20] as [number, number], g = fake(boxFaces(0, 0, 0, 1, 1, 0.5), {}, { star: false, dust: [[top[0], top[1]], far] }), { m } = make(g, [1, 1, 1.2]);
  assert.equal(m.sprite!.dropped.length, 1); assert.ok(Math.abs(m.sprite!.dropped[0].at[0] - far[0]) < 10);
});
test('다10 틀린 예: 준 칸 수와 비율이 다르면 알림, 각도가 틀린 그림은 만들지 않아요', () => {
  const { m } = make(fake(boxFaces(0, 0, 0, 1, 1, 1), {}), [2, 3]); assert.equal(m.check, undefined, '5%는 임시 값이라 판정을 바꾸지 않아요'); assert.ok(m.notes.some(n => /^알림: .*2×3칸이라고.*임시 값/.test(n)), m.notes.join('\n')); assert.equal(m.notices!.length, 1); assert.ok(m.sprite!.uneven > 0.4);
  const right = make(fake(boxFaces(0, 0, 0, 1, 1, 1), {}), [1, 1]).m; assert.deepEqual(right.notices, []); assert.ok(!right.notes.some(n => /칸이라고/.test(n)));
  const bad = make(fake(boxFaces(0, 0, 0, 1, 1, 1), { pitch: ISO }), [1, 1]); assert.equal(bad.m.sprite, null); assert.match(bad.m.why!, /--fix/);
});
test('다10 투명 배경: 반투명한 가장자리는 그대로, 작은 그림을 키우면 알려요', () => {
  const s = shot(boxFaces(0, 0, 0, 1, 1, 1), { size: 30 }, { ss: 4 }), { m } = make({ img: s.img }, [1, 1, 1]); assert.equal(m.sprite!.backgroundError, null); assert.ok(m.sprite!.scale > 1); assert.ok(m.notes.some(n => n.includes('키웠어요')));
});
test('다10 물체 속의 구멍: 진한 배경색이면 비우고 흰색이면 두고, 어느 쪽이든 알려요. --holes로 뒤집어요', () => {
  const s = shot(boxFaces(0, 0, 0, 2, 1, 2), { size: 150 }, { pad: 20 }), p = s.at([1, 1, 1.4]), hole = (bg: number[]) => { const img = over(s.img, bg); for (let y = -30; y < 30; y++) for (let x = -20; x < 20; x++) img.data.set([...bg, 255], ((Math.round(p[1]) + y) * img.width + Math.round(p[0]) + x) * 4); return img; };
  const clearAt = (m: any) => { const im = m.sprite.image, x = Math.round(m.sprite.anchor[0] + (p[0] - s.at([2, 1, 0])[0]) * m.sprite.scale), y = Math.round(m.sprite.anchor[1] + (p[1] - s.at([2, 1, 0])[1]) * m.sprite.scale); return im.data[(y * im.width + x) * 4 + 3] === 0; };
  for (const [bg, holes, empty] of [[GREEN, undefined, true], [[255, 255, 255], undefined, false], [GREEN, 'keep', false], [[255, 255, 255], 'empty', true]] as const) { const img = hole([...bg]), r = lookAt(img, 64, 32), m = spriteOne(img, r, [2, 1, 2], 64, 32, Z, holes); assert.equal(m.sprite!.holes.spots.length, 1); assert.equal(m.sprite!.holes.emptied, empty); assert.equal(clearAt(m), empty, `${bg} ${holes}`); assert.ok(m.notes.some(n => n.includes('--holes'))); }
});
test('다10 배경과 거의 같은 색인 위쪽이 지워지면 알림이 나와요. 10%는 임시 값이라 판정은 안 바꿔요 (검수 P31)', () => {
  const near = GREEN.map((v, k) => Math.max(0, v - [0, 6, 0][k])), faces = [...boxFaces(0, 0, 0, 3, 3, 1.2, [200, 150, 90]), ...boxFaces(0, 0, 1.2, 3, 3, 2.1, near).slice(0, 1), ...boxFaces(0, 0, 1.2, 3, 3, 2.1, [200, 150, 90]).slice(1, 3)], gone = shot(faces, { size: 100 }, { pad: 30 }), r = lookAt(over(gone.img, GREEN), 64, 32), m = spriteOne(over(gone.img, GREEN), r, [3, 3, 2.1], 64, 32, Z); assert.equal(m.check, undefined); assert.ok(m.notes.some(n => /^알림: .*지워졌을 수.*임시 값/.test(n)), m.notes.join('\n'));
  const whole = shot(boxFaces(0, 0, 0, 3, 3, 2.1, [200, 150, 90]), { size: 100 }, { pad: 30 }), img = over(whole.img, GREEN); assert.ok(!spriteOne(img, lookAt(img, 64, 32), [3, 3, 2.1], 64, 32, Z).notes.some(n => /지워졌을 수/.test(n)));
});

// ---- 실제 AI 그림에서 찾은 문제 (검수 P35, P36, P41) ----
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lookCommand } from '../src/commands/look.ts';
import { trim, type Sprite } from '../src/core/sprite.ts';
import { writePng } from './materials/canvas.mjs';

/** 실제 AI 그림 흉내: 크고(1000px쯤), 가장자리가 여러 픽셀에 걸쳐 번진 그림 */
function soft(faces: any, size: number, passes: number) {
  const s = shot(faces, { size }, { ss: 1, pad: 70 }), { width: w, height: h } = s.img, img = over(s.img, GREEN);
  for (let n = 0; n < passes; n++) { const src = new Uint8Array(img.data); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (let k = 0; k < 3; k++) { let v = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) v += src[((y + j) * w + x + i) * 4 + k]; img.data[(y * w + x) * 4 + k] = v / 9; } }
  return img;
}
const SIZES = [64, 128, 256, 320], zOf = (W: number) => naturalZPx('diamond', W, W / 2);

test('P35 같은 그림은 바닥 한 칸의 크기가 달라도 판정이 같아요 (고치기 전에는 128, 256, 320에서 확인 필요가 나왔어요)', () => {
  for (const [faces, foot, passes] of [[houseFaces(2, 3, 1.3), [2, 3, 2.3], 6], [boxFaces(0, 0, 0, 1, 3, 1.5), [1, 3, 1.5], 8]] as const) {
    const img = soft(faces, 220, passes), seen = SIZES.map(W => { const r = lookAt(img, W, W / 2), m = spriteOne(img, r, [...foot], W, W / 2, zOf(W)); return { W, verdict: r.verdict, check: m.check, cells: m.sprite!.cells, uneven: m.sprite!.uneven, height: m.height! }; });
    for (const s of seen) { assert.equal(s.verdict, '합격'); assert.equal(s.check, undefined, `${s.W}: ${s.check}`); }
    // 판정에 쓰는 값은 크기와 상관없이 같아요
    for (const s of seen) { assert.ok(Math.abs(s.uneven - seen[0].uneven) < 1e-9); s.cells.forEach((c, k) => assert.ok(Math.abs(c - seen[0].cells[k]) < 1e-9)); assert.ok(Math.abs(s.height.top! - seen[0].height.top!) < 1e-9); }
  }
});
test('P35 틀린 예: 잰 값과 그림이 다르면(줄이면서 모양이 달라진 것과 같아요) 어느 크기에서든 잡아요', () => {
  const img = soft(boxFaces(0, 0, 0, 1, 1, 1), 380, 2);
  for (const W of [64, 256]) {
    const r = lookAt(img, W, W / 2), turned = { ...r, left: { ...r.left!, angle: r.left!.angle + 3 } }, m = spriteOne(img, turned, [1, 1, 1], W, W / 2, zOf(W)); assert.match(m.check ?? '', /바닥선이 원본과 달라졌어요/, `${W}`);
    const off = spriteOne(img, r, [1, 2, 1], W, W / 2, zOf(W)); assert.equal(off.check, undefined); assert.ok(off.notes.some(n => /1×2칸이라고/.test(n)));
    // 칸 수 알림이 있어도 바닥선이 달라진 것은 그대로 잡아요 (전에는 칸 수에서 먼저 걸리면 각도를 안 봤어요)
    assert.match(spriteOne(img, turned, [1, 2, 1], W, W / 2, zOf(W)).check ?? '', /바닥선이 원본과 달라졌어요/, `${W}`);
    assert.equal(spriteOne(img, r, [1, 1, 1], W, W / 2, zOf(W)).check, undefined);
  }
});
test('P35 만든 그림의 부드러운 가장자리를 그림자로 읽지 않아요: 다시 잰 기준점이 만든 기준점과 같아요', () => {
  const img = soft(houseFaces(2, 3, 1.3), 220, 6), W = 256, r = lookAt(img, W, W / 2), m = spriteOne(img, r, [2, 3, 2.3], W, W / 2, zOf(W)), s = m.sprite!, again = m.again!;
  assert.ok(again.left && again.right && again.cells, '다시 재지 못했어요'); let softEdge = 0; for (let i = 3; i < s.image.data.length; i += 4) if (s.image.data[i] > 0 && s.image.data[i] < 250) softEdge++; assert.ok(softEdge > 500, `부드러운 가장자리가 있는 그림이어야 시험이 돼요 (${softEdge})`);
  again.cells!.forEach((c, k) => assert.ok(Math.abs(c - s.cells[k]) / s.cells[k] <= 0.05, `${again.cells} ${s.cells}`));
});

test('P36 높이: 준 값이 있으면 그 값을, 없으면 두 방법이 같을 때만 잰 값을 저장하고, 글과 파일이 같은 말을 해요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'height-')), house = join(dir, 'house.png'), box = join(dir, 'box.png'); writePng(house, fake(houseFaces(2, 3, 1.3), {}).img); writePng(box, fake(boxFaces(0, 0, 0, 1, 1, 1), {}).img);
  const run = (file: string, footprint: string, to: string) => { const out = lookCommand([file], null, { tile: '64x32', sprite: join(dir, to), footprint, save: join(dir, to, 'props.json') }), p = Object.values(JSON.parse(readFileSync(join(dir, to, 'props.json'), 'utf8')).props)[0] as any; return { text: out.text.join('\n'), saved: p.boxes[0].size[2], json: (out.json as any).images[0].sprite.boxHeight }; };
  // 준 높이: 저장한 값이 준 값이고, 글이 그렇게 말해요. 지붕이 있어 잰 값은 달라도 "비워 뒀어요"라고 하지 않아요
  const a = run(house, '2x3x2.3', 'a'); assert.equal(a.saved, 2.3); assert.match(a.text, /높이는 주신 2\.3칸을 저장해요/); assert.doesNotMatch(a.text, /비워 뒀어요/); assert.equal(a.json.saved, 2.3); assert.ok(a.json.top > 1.9 && a.json.side < 1.6, JSON.stringify(a.json));
  // 높이를 안 준 지붕 있는 집: 두 방법이 달라서 비워 두고, 파일도 null이에요
  const b = run(house, '2x3', 'b'); assert.equal(b.saved, null); assert.match(b.text, /비워 뒀어요\(null\)/); assert.match(b.text, /높이가 null인 것은/);
  // 높이를 안 준 상자: 두 방법이 같아서 잰 값을 저장해요
  const c = run(box, '1x1', 'c'); assert.ok(Math.abs(c.saved - 1) <= 0.05, `${c.saved}`); assert.match(c.text, /높이는 1\.0\d칸으로 쟀어요|높이는 0\.9\d칸으로 쟀어요/); assert.doesNotMatch(c.text, /null/);
  // 틀린 예: 1칸짜리 상자에 높이 3칸을 주면 알림이 나와요. 10%는 임시 값이라 판정은 안 바꿔요
  const d = lookCommand([box], null, { tile: '64x32', sprite: join(dir, 'd'), footprint: '1x1x3' }); assert.equal(d.verdict, '합격', d.text.join('\n')); assert.match(d.text.join('\n'), /알림: .*보다 낮아요/); assert.ok((d.json as any).images[0].sprite.notices.some((n: string) => /낮아요/.test(n)), '--json으로 읽는 쪽도 알림을 봐야 해요');
});

/** 갈색 네모에 점 몇 개를 찍은 만든 그림 */
function patch(dots: [number, number][], size = 40): Sprite { const data = new Uint8Array(size * size * 4); for (let i = 0; i < size * size; i++) data.set([150, 100, 60, 255], i * 4); for (const [x, y] of dots) data.set([...GREEN, 255], (y * size + x) * 4); return { image: { width: size, height: size, data }, anchor: [20, 39], scale: 1, uneven: 0, dropped: [], holes: { spots: [], emptied: false }, backgroundError: 0, leftover: [], cleared: 0, cells: [1, 1] }; }
const greens = (s: Sprite) => { let n = 0; const d = s.image.data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] && d[i + 1] > 200 && d[i] < 60) n++; return n; };
test('P41 배경색이 남은 점 몇 개는 둘레의 색으로 고쳐요', () => {
  const s = trim(patch([[0, 12], [1, 12], [20, 20]]), GREEN); assert.equal(s.cleared, 3); assert.deepEqual(s.leftover, []); assert.equal(greens(s), 0);
  assert.deepEqual([...s.image.data.subarray((12 * 40 + 0) * 4, (12 * 40 + 0) * 4 + 4)], [150, 100, 60, 255], '둘레의 갈색이 돼야 해요');
  // 둘레에 물체가 없는 외딴 점은 지워요
  const lone = patch([]); lone.image.data.fill(0); lone.image.data.set([150, 100, 60, 255], 0); lone.image.data.set([...GREEN, 255], (30 * 40 + 30) * 4); const t = trim(lone, GREEN); assert.equal(t.cleared, 1); assert.equal(greens(t), 0); assert.deepEqual([t.image.width, t.image.height], [1, 1]);
});
test('P41 틀린 예: 배경색인 점이 많으면 물체가 그 색일 수 있어서 손대지 않고 알려요. 흰 배경에서는 찾지 않아요', () => {
  const many: [number, number][] = []; for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) many.push([x, y]); const s = trim(patch(many), GREEN); assert.equal(s.cleared, 0); assert.equal(s.leftover.length, 100); assert.equal(greens(s), 100);
  const white = trim(patch([[3, 3]]), [255, 255, 255]); assert.equal(white.cleared, 0); assert.equal(greens(white), 1);
});

test('P35 검수6 줄일 배율은 반투명한 가장자리를 뺀 그림에서 재요: 번진 그림에서도 칸 수가 참값이에요', () => {
  // 참값과의 차이 0.005칸은 이 시험 그림에서 본 값(0.002칸, 반투명을 안 빼면 0.01칸)을 가르는 값이고 툴의 합격선이 아니에요
  for (const [faces, foot] of [[houseFaces(2, 3, 1.3), [2, 3, 2.3]], [boxFaces(0, 0, 0, 1, 3, 1.5), [1, 3, 1.5]]] as const) {
    const img = soft(faces, 220, 8), W = 64, r = lookAt(img, W, W / 2), m = spriteOne(img, r, [...foot], W, W / 2, zOf(W));
    m.sprite!.cells.forEach((c, k) => assert.ok(Math.abs(c - foot[k]) < 0.005, `${foot}: ${m.sprite!.cells}`));
  }
});

test('P41 검수8 배경색 그대로인 옅은 점은 지우고, 물체색인 옅은 점은 둬요', () => {
  const w = 20, data = new Uint8Array(w * w * 4), put = (x: number, y: number, c: number[]) => data.set(c, (y * w + x) * 4);
  for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) put(x, y, [180, 90, 60, 255]);
  put(1, 10, [0, 250, 10, 40]); put(18, 10, [180, 90, 60, 40]);
  const made: Sprite = { image: { width: w, height: w, data }, anchor: [10, 14], scale: 1, uneven: 0, dropped: [], holes: { spots: [], emptied: false }, backgroundError: 0, leftover: [], cleared: 0, cells: [1, 1] };
  const out = trim(made, [0, 250, 10]); assert.equal(out.cleared, 1); assert.equal(out.image.width, 14, '왼쪽의 배경색 점이 빠지면 폭이 5부터 18까지예요'); assert.deepEqual(out.anchor, [5, 9]);
});

test('P35, 다10 명령 전체: 칸 수가 틀려도 합격이고 알림이 나와요. 줄인 그림의 바닥선이 달라졌다는 검사는 판정을 바꿔요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'notice-')), box = join(dir, 'box.png'); writePng(box, fake(boxFaces(0, 0, 0, 1, 1, 1), {}).img);
  const wrong = lookCommand([box], null, { tile: '64x32', sprite: join(dir, 'a'), footprint: '2x3x1', save: join(dir, 'a', 'props.json') }); assert.equal(wrong.verdict, '합격', wrong.text.join('\n')); assert.match(wrong.text.join('\n'), /알림: .*2×3칸이라고/); assert.ok((wrong.json as any).images[0].sprite.notices.some((n: string) => /2×3칸이라고/.test(n))); assert.equal((wrong.json as any).verdict, '합격');
  // 줄이기가 바닥선을 망가뜨리는 그림은 일부러 만들지 못해서, 검사 결과를 바꿔 넣어 명령이 판정에 쓰는지 봐요
  const bent = lookCommand([box], null, { tile: '64x32', sprite: join(dir, 'b'), footprint: '1x1x1' }, (...a) => ({ ...spriteOne(...a), check: '줄인 그림의 바닥선이 원본과 달라졌어요 (시험)' })); assert.equal(bent.verdict, '확인 필요'); assert.match(bent.text[0], /바닥선이 원본과 달라졌어요/);
});

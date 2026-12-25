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
test('다10 틀린 예: 준 칸 수와 비율이 다르면 확인 필요, 각도가 틀린 그림은 만들지 않아요', () => {
  const { m } = make(fake(boxFaces(0, 0, 0, 1, 1, 1), {}), [2, 3]); assert.match(m.check!, /2×3칸이라고/); assert.ok(m.sprite!.uneven > 0.4);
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
test('다10 배경과 거의 같은 색인 위쪽이 지워지면 합격이라고 하지 않아요 (검수 P31)', () => {
  const near = GREEN.map((v, k) => Math.max(0, v - [0, 6, 0][k])), faces = [...boxFaces(0, 0, 0, 3, 3, 1.2, [200, 150, 90]), ...boxFaces(0, 0, 1.2, 3, 3, 2.1, near).slice(0, 1), ...boxFaces(0, 0, 1.2, 3, 3, 2.1, [200, 150, 90]).slice(1, 3)], gone = shot(faces, { size: 100 }, { pad: 30 }), r = lookAt(over(gone.img, GREEN), 64, 32), m = spriteOne(over(gone.img, GREEN), r, [3, 3, 2.1], 64, 32, Z); assert.match(m.check ?? '', /지워졌을 수/);
  const whole = shot(boxFaces(0, 0, 0, 3, 3, 2.1, [200, 150, 90]), { size: 100 }, { pad: 30 }), img = over(whole.img, GREEN); assert.equal(spriteOne(img, lookAt(img, 64, 32), [3, 3, 2.1], 64, 32, Z).check, undefined);
});

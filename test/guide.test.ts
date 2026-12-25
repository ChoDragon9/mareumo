// 밑그림에 사람의 키 넣기 (검수 P43)
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DOOR_PER_PERSON, guideCommand } from '../src/commands/guide.ts';
import { lookCommand } from '../src/commands/look.ts';
import { readPng } from '../src/io/png.ts';
import { InputError } from '../src/io/scene.ts';

const blue = (file: string) => { const im = readPng(file); let n = 0, top = im.height, bottom = 0; for (let i = 0; i < im.width * im.height; i++) if (im.data[i * 4 + 2] > 150 && im.data[i * 4 + 2] > im.data[i * 4] + 60 && im.data[i * 4 + 2] > im.data[i * 4 + 1] + 40) { n++; const y = (i / im.width) | 0; top = Math.min(top, y); bottom = Math.max(bottom, y); } return { n, tall: n ? bottom - top + 1 : 0 }; };

test('P43 --walker를 적으면 밑그림에 사람 키 막대가 생기고, 요청 글에 키와 문 높이가 들어가요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guide-')), r = guideCommand(join(dir, 'a'), { footprint: '2x3x1.5', tile: '64x32', walker: '0.5x0.5x1.25' }), j = r.json as any; assert.equal(r.verdict, '합격', r.text.join('\n'));
  assert.deepEqual(j.walker, [0.5, 0.5, 1.25]); assert.equal(j.door.cells, +(1.25 * 78 / 68.9).toFixed(2)); assert.ok(Math.abs(DOOR_PER_PERSON - 1.132) < 0.001);
  assert.match(j.request, /파란 막대는 이 게임에 나오는 사람의 키/); assert.match(j.request, /상자 높이의 83%/); assert.match(j.request, /1\.13배/);
  // 막대의 키는 화면에서 1.25칸(+ 막대 바닥의 마름모)이에요
  const b = blue(join(dir, 'a', 'guide.png')), zPx = 64 / Math.SQRT2 * Math.sqrt(0.75) * j.image.scale; assert.ok(b.n > 100); assert.ok(Math.abs(b.tall - 1.25 * zPx) <= 0.16 * 32 * j.image.scale + 2, `${b.tall} ${1.25 * zPx}`);
  // 받은 그림에 막대가 남아 있어도 떨어진 조각이라 빠지고, 상자는 그대로 2×3칸으로 재져요
  const look = lookCommand([join(dir, 'a', 'guide.png')], null, { tile: '64x32', sprite: join(dir, 's'), footprint: '2x3x1.5' }); assert.equal(look.verdict, '합격', look.text.join('\n')); assert.equal((look.json as any).images[0].sprite.dropped.length, 1); assert.equal(blue(join(dir, 's', 'guide.png')).n, 0);
});
test('P43 --walker가 없으면 막대가 없고, 적으라고 알려 줘요. 막대가 있어도 잰 값은 같아요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guide0-')), a = guideCommand(join(dir, 'a'), { footprint: '2x3x1.5', tile: '64x32' }), b = guideCommand(join(dir, 'b'), { footprint: '2x3x1.5', tile: '64x32', walker: '0.5x0.5x1.25' });
  assert.equal(blue(join(dir, 'a', 'guide.png')).n, 0); assert.doesNotMatch((a.json as any).request, /막대/); assert.ok(a.text.some(l => l.includes('--walker'))); assert.equal((a.json as any).walker, undefined);
  // 막대는 재고 난 뒤에 그려서, 잰 각도와 칸 수가 막대 없는 밑그림과 같아요
  const ma = (a.json as any).measured, mb = (b.json as any).measured; for (const k of ['angles', 'cells']) ma[k].forEach((v: number, i: number) => assert.ok(Math.abs(v - mb[k][i]) < 1e-9, k)); assert.equal((a.json as any).afterShrink.by, (b.json as any).afterShrink.by);
});
test('P43 틀린 예: 잘못 적은 --walker는 입력 오류, 사람이 못 들어갈 만큼 낮은 상자는 알려 줘요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guide-bad-'));
  for (const walker of ['큰 사람', '0.5x0.5', '0.5x0.5x0', '0.5x0.5x-1']) assert.throws(() => guideCommand(join(dir, 'x'), { footprint: '2x3x1.5', walker }), (e: any) => e instanceof InputError && /--walker는/.test(e.message), walker);
  const low = guideCommand(join(dir, 'low'), { footprint: '2x3x1.2', walker: '0.5x0.5x1.25' }); assert.ok(low.text.some(l => l.includes('낮아서')), low.text.join('\n'));
  assert.ok(!guideCommand(join(dir, 'ok'), { footprint: '2x3x1.5', walker: '0.5x0.5x1.25' }).text.some(l => l.includes('낮아서')));
});

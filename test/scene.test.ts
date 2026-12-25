import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { checkOrder } from '../src/core/order-check.ts';
import { InputError, parseScene } from '../src/io/scene.ts';
import { newImage, readPng, writePng, type Image } from '../src/io/png.ts';

const dir = mkdtempSync(join(tmpdir(), 'mareumo-')), CLI = new URL('../bin/mareumo.js', import.meta.url).pathname;
const one = (o: object = {}) => ({ id: 'a', at: [0, 0, 0], boxes: [{ from: [0, 0, 0], size: [1, 1, 1] }], ...o });
const problems = (raw: unknown): string[] => { try { parseScene(raw, join(dir, 's.json')); return []; } catch (e) { if (e instanceof InputError) return e.problems; throw e; } };
const fill = (w: number, h: number, on: (x: number, y: number) => boolean): Image => { const m = newImage(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) m.data.set([200, 120, 80, 255], (y * w + x) * 4); return m; };
const cli = (scene: unknown, ...args: string[]) => { const f = join(dir, `c${Math.random()}.json`); writeFileSync(f, typeof scene === 'string' ? scene : JSON.stringify(scene)); return spawnSync(process.execPath, [CLI, 'order', f, ...args], { encoding: 'utf8' }); };

test('나7 빠지거나 틀린 정보는 어느 물체의 무엇인지 적어요', () => {
  const cases: [string, unknown, RegExp][] = [
    ['boxes 없음', { objects: [{ id: 'tree', at: [0, 0, 0] }] }, /"tree".*boxes가 없어요/], ['boxes 빈 목록', { objects: [one({ boxes: [] })] }, /"a"의 boxes가 비어/],
    ['크기 0', { objects: [one({ boxes: [{ from: [0, 0, 0], size: [1, 0, 1] }] })] }, /"a"의 1번째 상자의 size/], ['크기 음수', { objects: [one({ boxes: [{ from: [0, 0, 0], size: [1, 1, -2] }] })] }, /높이는 0 이상/],
    ['walker 크기 0', { walker: { size: [0.5, 0, 1] }, objects: [one()] }, /walker의 size/], ['solid가 글자', { objects: [one({ solid: 'no' })] }, /solid/], ['숫자 아님', { objects: [one({ at: [0, '1', 0] })] }, /"a"의 at/], ['null', { objects: [one({ at: [0, null, 0] })] }, /"a"의 at/], ['from 없음', { objects: [one({ boxes: [{ size: [1, 1, 1] }] })] }, /from/],
    ['id 겹침', { objects: [one(), one()] }, /id "a".*1번째와 2번째/], ['id 없음', { objects: [one({ id: undefined })] }, /1번째 물체에 id가 없어요/], ['anchor 없음', { objects: [one({ sprite: { file: 'x.png' } })] }, /"a"의 그림에 anchor가 없어요/],
    ['그림 파일 없음', { objects: [one({ sprite: { file: 'none.png', anchor: [0, 0] } })] }, /none\.png.*파일이 없어요/], ['물체 없음', { objects: [] }, /비어/], ['목록 없음', {}, /objects 목록이 없어요/], ['모르는 시점', { view: 'iso', objects: [one()] }, /view/], ['타일 크기 0', { tile: [64, 0], objects: [one()] }, /tile/],
  ];
  for (const [name, raw, want] of cases) assert.ok(problems(raw).some(p => want.test(p)), `${name}: ${problems(raw)}`);
  assert.deepEqual(problems({ objects: [one()] }), []); assert.deepEqual(problems({ objects: [one({ boxes: [{ from: [0, 0, 0], size: [2, 2, 0] }] })] }), [], '높이 0은 받아요');
});
test('나7 틀린 곳이 여럿이면 한 번에 모두 알려요', () => assert.equal(problems({ objects: [one({ at: null }), { id: 'b', at: [0, 0, 0] }, one({ id: '' })] }).length, 3));
test('가3 zPx가 투영과 다르면 알림 한 줄. 반올림해서 적은 값에는 말하지 않아요', () => {
  const notes = (zPx?: number) => parseScene({ zPx, objects: [one()] }).notes.length; assert.equal(notes(), 0); assert.equal(notes(39.19), 0); assert.equal(notes(39.2), 0); assert.equal(notes(39), 0); assert.equal(notes(32), 1); assert.equal(notes(39.3), 1);
  assert.ok(problems({ view: 'square', tile: [32, 32], objects: [one()] }).some(p => /zPx를 적어.*32/.test(p))); assert.deepEqual(problems({ view: 'square', tile: [32, 32], zPx: 32, objects: [one()] }), []);
});
test('나8 상자 밖으로 나온 그림이 상관없는 물체와 겹치면 확인 필요, 상자 안이면 합격', () => {
  // 한 칸 상자(64×71.2px)인데 그림은 오른쪽으로 60px 더 넓어요
  writePng(join(dir, 'wide.png'), fill(130, 72, () => true)); writePng(join(dir, 'fit.png'), fill(64, 72, (_, y) => y > 20 && y < 50));
  const scene = (file: string, w: number) => parseScene({ objects: [one({ id: 'awning', sprite: { file, anchor: [32, 72] } }), { id: 'post', at: [1.2, -1.2, 0], boxes: [{ from: [0, 0, 0], size: [w, w, 1] }] }] }, join(dir, 's.json'));
  const bad = scene('wide.png', 0.3), r = checkOrder(bad.grid, bad.objects); assert.equal(r.pairs.length, 0); assert.equal(r.verdict, '확인 필요'); assert.deepEqual([r.unsure[0].a, r.unsure[0].b, r.unsure[0].from], ['awning', 'post', ['awning']]); assert.ok(r.unsure[0].pixels > 0);
  const ok = scene('fit.png', 0.3); assert.equal(checkOrder(ok.grid, ok.objects).verdict, '합격');
});
test('나8 물체마다 상자 윤곽 밖의 픽셀 수와 비율을 늘 적어요. anchor를 반 칸 밀려 적으면 커져요', () => {
  const s = (ax: number) => { const v = parseScene({ objects: [one({ sprite: { file: 'fit.png', anchor: [ax, 72] } })] }, join(dir, 's.json')); return checkOrder(v.grid, v.objects).outside[0]; };
  assert.equal(s(32).id, 'a'); assert.ok(s(32).percent < 5, `${s(32).percent}`); assert.ok(s(48).percent > 20, `${s(48).percent}`);
});
test('나10 walker가 없으면 검사하지 않았다고 적어요', () => { const r = cli({ objects: [one()] }); assert.equal(r.status, 0); assert.match(r.stdout, /걸어 들어가는 검사는 하지 않았어요/); assert.match(cli({ walker: { size: [0.5, 0.5, 1.5] }, objects: [one()] }).stdout, /조각을 모두 봤어요/); });
test('그림에 번호만 적힌 물체는 글과 JSON에서 무엇인지 알려 줘요', () => { const r = cli({ objects: [one({ id: '樹' }), one({ id: 'b', at: [3, 0, 0] })] }, '--out', join(dir, 'ko')); assert.match(r.stdout, /그림의 번호: 1 = 樹/); assert.equal(JSON.parse(readFileSync(join(dir, 'ko/order.json'), 'utf8')).labels['樹'], '1'); assert.doesNotMatch(cli({ objects: [one({ id: '나무' })] }, '--out', join(dir, 'ko2')).stdout, /그림의 번호/); });
test('명령줄: 종료 코드와 저장한 파일', () => {
  const good = cli({ objects: [one(), one({ id: 'b', at: [2, 0, 0] })] }, '--out', join(dir, 'out')); assert.equal(good.status, 0, good.stderr); assert.match(good.stdout, /^합격/);
  const data = JSON.parse(readFileSync(join(dir, 'out/order.json'), 'utf8')); assert.equal(data.verdict, '합격'); assert.equal(data.diffPixels, 0); assert.equal(data.order.length, 2); assert.ok(readPng(join(dir, 'out/order.png')).width > 100);
  const knot = cli({ objects: [one({ id: 'wall', boxes: [{ from: [0, 0, 0], size: [1, 3, 2] }, { from: [1, 2, 0], size: [2, 1, 2] }] }), one({ id: 'crate', at: [1, 1, 0] })] }, '--out', join(dir, 'knot')); assert.equal(knot.status, 1); assert.match(knot.stdout, /^불합격/); assert.match(knot.stdout, /crate, wall/); assert.ok(existsSync(join(dir, 'knot/order.png')));
  const bad = cli({ objects: [{ id: 'x' }] }, '--json'); assert.equal(bad.status, 3); assert.equal(JSON.parse(bad.stdout).verdict, '입력 오류'); assert.equal(cli('{ "objects": [').status, 3);
  assert.equal(spawnSync(process.execPath, [CLI, 'nope']).status, 3); assert.equal(spawnSync(process.execPath, [CLI, 'order']).status, 3); assert.equal(spawnSync(process.execPath, [CLI, '--help']).status, 0);
});
test('검수 P15: 칸 대신 픽셀을 적어도 순서와 JSON은 나오고, 툴이 멈춰도 종료 코드는 1이 아니라 3이에요', () => {
  const r = cli({ walker: { size: [0.5, 0.5, 1.5] }, objects: [one(), one({ id: 'b', at: [3200, 1600, 0] })] }, '--out', join(dir, 'px')); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /단위는 칸이에요/); assert.ok(existsSync(join(dir, 'px/order.json')) && !existsSync(join(dir, 'px/order.png')));
  const big = cli({ objects: [one({ boxes: [{ from: [0, 0, 0], size: [3200, 1600, 5] }] })] }); assert.equal(big.status, 3); assert.match(big.stdout, /단위는 칸이에요/);
  writeFileSync(join(dir, 'file'), ''); const busy = cli({ objects: [one()] }, '--out', join(dir, 'file')); assert.equal(busy.status, 3); assert.match(busy.stdout, /저장하지 못했어요/); assert.equal(busy.stderr, '');
});

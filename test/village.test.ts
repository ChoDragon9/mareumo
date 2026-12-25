// 예제/마을: 실제 AI 그림 다섯 장으로 만든 장면. 12-25에 사용자가 넣으라고 하신 그림이에요 (CLAUDE.md의 "테스트" 절).
// 실제 그림에서만 나오던 문제(P34~P41)가 다시 생기지 않는지, 저장소의 예제가 지금의 툴이 만드는 것과 같은지 봐요.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { floorSpots, World } from '../src/core/world.ts';
import { buildGameFile } from '../src/game-file.ts';
import { readPng } from '../src/io/png.ts';

const HERE = decodeURIComponent(new URL('../예제/마을/', import.meta.url).pathname), CLI = decodeURIComponent(new URL('../bin/mareumo.js', import.meta.url).pathname), pic = (name: string) => join(HERE, '받은-그림', `${name}.png`);
const run = (...a: string[]) => { const r = spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8' }); return { status: r.status, out: r.stdout + r.stderr, json: () => JSON.parse(spawnSync(process.execPath, [CLI, ...a, '--json'], { encoding: 'utf8' }).stdout) }; };
const scene = JSON.parse(readFileSync(join(HERE, 'page/scene.json'), 'utf8')), props = JSON.parse(readFileSync(join(HERE, 'page/props.json'), 'utf8'));

test('예제 마을: 받은 그림 다섯 장이 손일 없이 모두 합격이고, 저장소의 물체 정보와 같은 값이 나와요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'village-')), save = join(dir, 'props.json'), T = '256x128';
  for (const [name, foot] of [['house', '2x3x1.5'], ['wall', '1x3x1.5'], ['crate', '1x1x1']]) { const r = run('look', pic(name), '--tile', T, '--sprite', join(dir, 'img'), '--footprint', foot, '--save', save); assert.equal(r.status, 0, `${name}: ${r.out}`); assert.doesNotMatch(r.out, /비워 뒀어요/, name); }
  // 캐릭터: 발 자리를 안 적으면 확인 필요(2)이고 그림은 나와요. 적으면 합격이에요 (P34)
  const guess = run('look', pic('hero'), '--kind', 'figure', '--tile', T, '--sprite', join(dir, 'guess'), '--footprint', '0.5x0.5x1.25'); assert.equal(guess.status, 2, guess.out); assert.match(guess.out, /--feet 518,911/);
  const hero = run('look', pic('hero'), '--kind', 'figure', '--tile', T, '--sprite', join(dir, 'img'), '--footprint', '0.5x0.5x1.25', '--feet', '518,911', '--save', save); assert.equal(hero.status, 0, hero.out);
  const made = JSON.parse(readFileSync(save, 'utf8')).props;
  for (const name of ['house', 'wall', 'crate', 'hero']) { assert.deepEqual(made[name].anchor, props.props[name].anchor, name); assert.deepEqual(made[name].boxes, props.props[name].boxes, name); const a = readPng(join(dir, 'img', `${name}.png`)), b = readPng(join(HERE, 'page/img', `${name}.png`)); assert.deepEqual([a.width, a.height], [b.width, b.height], name); assert.deepEqual(a.data, b.data, `${name}: bash 예제/마을/만들기.sh로 다시 만들어 주세요`); }
  // 물체로 재면 캐릭터는 그림이 안 나와요 (고치기 전의 모습). 틀린 쓰임을 알려 줘요
  const asObject = run('look', pic('hero'), '--tile', T, '--sprite', join(dir, 'no'), '--footprint', '0.5x0.5x1.25'); assert.equal(asObject.status, 3); assert.match(asObject.out, /--kind figure/);
});

test('예제 마을: 같은 그림의 판정이 바닥 한 칸의 크기에 따라 바뀌지 않아요 (P35. 고치기 전에는 192와 256에서 확인 필요였어요)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'village-size-'));
  for (const [name, foot, T] of [['house', '2x3x1.5', '64x32'], ['wall', '1x3x1.5', '192x96'], ['crate', '1x1x1', '160x80']]) { const r = run('look', pic(name), '--tile', T, '--sprite', join(dir, T), '--footprint', foot); assert.equal(r.status, 0, `${name} ${T}: ${r.out}`); }
});

test('예제 마을: 검수에서 판정이 바뀌던 크기에서도 합격이에요 (P35 검수 1. 줄인 그림을 못 재는 것은 그림이 틀렸다는 증거가 아니에요)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'village-size2-'));
  for (const [name, foot, T] of [['crate', '1x1x1', '288x144'], ['crate', '1x1x1', '300x150'], ['crate', '1x1x1', '16x8'], ['wall', '1x3x1.5', '416x208'], ['wall', '1x3x1.5', '500x250']]) { const r = run('look', pic(name), '--tile', T, '--sprite', join(dir, T), '--footprint', foot); assert.equal(r.status, 0, `${name} ${T}: ${r.out}`); if (['288x144', '416x208'].includes(T)) assert.match(r.out, /다시 재니/, `${name} ${T}: 반 넘게 찬 점만으로 못 재면 다른 두 가지로 재요`); }
});

test('예제 마을: 받은 바닥 무늬는 그대로 쓰면 확인 필요, --mend로 이으면 합격이고 --patch로 표시를 덮어요 (P37, P38)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'village-floor-')), raw = run('floor', pic('floor'), '--from', 'square', '--tile', '256x128', '--cover', '5', '--out', join(dir, 'raw')); assert.equal(raw.status, 2, raw.out); assert.match(raw.out, /이음새가 눈에 띄어요/); assert.match(raw.out, /둘레와 다른 얼룩이 1곳/);
  const ok = run('floor', pic('floor'), '--from', 'square', '--tile', '256x128', '--cover', '5', '--mend', '--patch', '--out', join(dir, 'ok')); assert.equal(ok.status, 0, ok.out); assert.match(ok.out, /얼룩 1곳을 무늬의 다른 곳으로 덮었어요/); assert.doesNotMatch(ok.out, /얼룩이 \d+곳 (남았|있)어요/);
  const a = readPng(join(dir, 'ok', 'floor.tile.png')), b = readPng(join(HERE, 'page/img/floor.png')); assert.deepEqual([a.width, a.height], [1280, 640]); assert.deepEqual(a.data, b.data, 'bash 예제/마을/만들기.sh로 다시 만들어 주세요');
  assert.equal(a.width, scene.floor.cover * scene.tile[0]); assert.equal(floorSpots(World.from(scene, props).grid, scene.map.size, scene.floor.cover).length, 9);
});

test('예제 마을: 순서와 지도가 합격이고, 흐리게 그린다는 말을 빼면 지도는 확인 필요예요 (P39)', () => {
  const file = join(HERE, 'page/scene.json'); assert.equal(run('order', file).status, 0); const map = run('map', file); assert.equal(map.status, 0, map.out); assert.match(map.out, /흐리게 그린다고 하셔서/);
  const solid = run('map', file, '--hiders', 'solid'); assert.equal(solid.status, 2, solid.out); assert.match(solid.out, /서면 완전히 가려지는 자리/);
  // 쌓은 상자에서 화면 Y 정렬은 틀리고 order는 맞아요 (장면을 만들며 본 것)
  assert.equal(run('order', file).json().ySortFlips.length, 2);
});

test('예제 마을: 페이지의 게임 모듈이 지금 툴의 것과 같고, 그림의 투명도를 넘기면 집 뒤에서 거의 다 가려져요 (P40)', () => {
  assert.equal(readFileSync(join(HERE, 'page/mareumo-game.js'), 'utf8'), buildGameFile(), 'bash 예제/마을/만들기.sh로 다시 만들어 주세요');
  const images: Record<string, { width: number; height: number; alpha: Uint8Array }> = {}; for (const p of Object.values(props.props) as any[]) { const im = readPng(join(HERE, 'page', p.file)); images[p.file] = { width: im.width, height: im.height, alpha: Uint8Array.from({ length: im.width * im.height }, (_, i) => im.data[i * 4 + 3]) }; }
  const hero = (w: World, pixels: boolean) => { const p = props.props.hero, im = images[p.file]; return w.put({ id: 'hero', at: [3 - 0.25, 2 - 0.25, 0], boxes: p.boxes, solid: false, anchor: p.anchor, ...(pixels ? { image: { ...im, anchor: p.anchor } } : {}) }); };
  const byPixels = hero(World.from(scene, props, { images }), true).hiders('hero'), byBoxes = hero(World.from(scene, props), false).hiders('hero');
  assert.ok(byPixels.visible < 0.15, `${byPixels.visible}`); assert.ok(byBoxes.visible > 0.4, `${byBoxes.visible}`); assert.deepEqual(byPixels.by.map(v => v.id), ['집']);
});

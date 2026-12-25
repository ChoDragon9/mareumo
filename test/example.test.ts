import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { World } from '../src/core/world.ts';

const CLI = new URL('../bin/mareumo.js', import.meta.url).pathname, ROOM = new URL('../예제/방.json', import.meta.url), run = (...a: string[]) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8' });
test('예제: 방은 아치문 때문에 불합격이고, 알려 준 대로 자른 장면은 합격이에요. 게임도 같은 파일을 읽어요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'room-')), file = decodeURIComponent(ROOM.pathname), r = run('order', file, '--out', dir); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /아치문/); assert.equal(run('order', join(dir, 'cut/cut.json')).status, 0); const m = run('map', join(dir, 'cut/cut.json')); assert.equal(m.status, 2, m.stdout);
  assert.deepEqual(World.from(JSON.parse(readFileSync(ROOM, 'utf8'))).order().order, JSON.parse(readFileSync(join(dir, 'order.json'), 'utf8')).order);
});
test('명령마다 --help가 있고, 전체 도움말에 모든 명령이 있어요', () => { const all = run('--help'); assert.equal(all.status, 0); for (const c of ['order', 'map', 'look', 'floor', 'guide', 'game']) { assert.ok(all.stdout.includes(`mareumo ${c}`)); const h = run(c, '--help'); assert.equal(h.status, 0); assert.ok(h.stdout.trimStart().startsWith(`mareumo ${c}`), h.stdout.slice(0, 80)); assert.match(h.stdout, /종료 코드/); assert.equal(h.stdout.match(/^  mareumo /gm)!.length, 1); } });
test('받은 파일이 결과 파일과 같은 이름이면 덮어쓰지 않고 멈춰요', () => { const dir = mkdtempSync(join(tmpdir(), 'same-')); for (const c of ['order', 'map']) { const f = join(dir, `${c}.json`); copyFileSync(ROOM, f); const before = readFileSync(f), r = run(c, f, '--out', dir); assert.equal(r.status, 3, r.stdout); assert.match(r.stdout, /덮어써요/); assert.deepEqual(readFileSync(f), before); } });
test('비서_안내.md에 적은 명령과 옵션이 모두 실제로 있고, 순서대로 이어서 돌아가요', () => {
  const guide = readFileSync(new URL('../비서_안내.md', import.meta.url), 'utf8'), lines = [...guide.matchAll(/^\s*mareumo (\w+)(.*)$/gm)], help = run('--help').stdout; assert.ok(lines.length >= 7); for (const [, cmd, rest] of lines) { assert.ok(help.includes(`mareumo ${cmd}`), cmd); for (const [o] of rest.matchAll(/--[\w-]+/g)) assert.ok(help.includes(o), `${cmd} ${o}`); }
  const dir = mkdtempSync(join(tmpdir(), 'guide-')), at = (f: string) => join(dir, f); assert.equal(run('guide', '--footprint', '2x3x1.5', '--tile', '64x32', '--out', at('밑그림')).status, 0); const s = run('look', at('밑그림/guide.png'), '--tile', '64x32', '--sprite', at('그림'), '--footprint', '2x3x1.5', '--save', at('props.json')); assert.equal(s.status, 0, s.stdout);
  // 안내가 큰따옴표로 가리키는 말이 실제 결과에 나와요 (P33)
  assert.equal(run('guide', '--footprint', '2x3x1.5', '--tile', '128x74', '--out', at('가파름')).status, 0); const f = run('look', at('가파름/guide.png'), '--tile', '64x32', '--fix', at('고침')); assert.equal(f.status, 1, f.stdout);
  assert.match(f.stdout, /고친 그림/); assert.match(f.stdout, /다시 그려 달라고 할 때 붙일 글/); assert.equal(run('look', at('고침/guide.png'), '--tile', '64x32').status, 0); assert.match(readFileSync(new URL('../src/commands/look.ts', import.meta.url), 'utf8'), /고치지 않았어요/);
  for (const said of ['고친 그림', '고치지 않았어요', '다시 그려 달라고 할 때 붙일 글']) assert.ok(guide.includes(`"${said}"`), said);
  const props = JSON.parse(readFileSync(at('props.json'), 'utf8')), scene = { map: { size: [10, 10] }, walker: { size: [0.5, 0.5, 1.5] }, start: [8, 8], targets: [{ id: '보물', at: [8, 1] }], props: 'props.json', objects: [{ id: '집', prop: 'guide', at: [3, 3, 0] }] } as any; writeFileSync(at('장면.json'), JSON.stringify(scene)); assert.equal(run('order', at('장면.json')).status, 0); assert.notEqual(run('map', at('장면.json')).status, 1);
  const w = World.from(scene, props), d = w.drawAt('집'); assert.ok(Number.isInteger(d.x) && Number.isInteger(d.y) && /guide\.png$/.test(d.file!));
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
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

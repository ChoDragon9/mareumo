import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const CLI = new URL('../bin/mareumo.js', import.meta.url).pathname;

/** 다른 버전의 Node인 척하고 명령을 돌려요. 몇 번 떴는지 세고, 다섯 번을 넘으면 스스로 멈춰서 시험이 컴퓨터를 붙잡지 않아요 */
function pretend(version: string, typescript: string, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'bin-')), log = join(dir, 'log'), fake = join(dir, 'fake.cjs');
  writeFileSync(fake, `const real = process, fs = require('fs'), log = ${JSON.stringify(log)}; fs.appendFileSync(log, 'x');
if (fs.readFileSync(log, 'utf8').length > 5) process.exit(99);
globalThis.process = Object.create(process, {
  versions: { value: { ...process.versions, node: ${JSON.stringify(version)} } }, features: { value: { ...process.features, typescript: ${typescript} } },
  exitCode: { get: () => real.exitCode, set: (v) => { real.exitCode = v; } } });`);
  const run = spawnSync(process.execPath, [CLI, '--help'], { encoding: 'utf8', timeout: 20000, env: { ...process.env, MAREUMO_RESTARTED: '', NODE_OPTIONS: `--require ${fake}`, ...env } });
  return { status: run.status, out: run.stdout, err: run.stderr, started: existsSync(log) ? readFileSync(log, 'utf8').length : 0 };
}
const FLAG = `process.execArgv.includes('--experimental-strip-types') ? 'strip' : false`;

test('낮은 Node에서는 다시 시작하지 않고 한국어 한 줄과 종료 코드 3이에요 (P32)', () => {
  for (const version of ['18.20.0', '20.11.0', '22.6.0', '22.9.0', '22.12.0', '23.0.0', '23.1.0']) {
    const r = pretend(version, 'undefined');
    assert.deepEqual([r.status, r.started, r.out], [3, 1, ''], version); assert.equal(r.err.trim().split('\n').length, 1, r.err); assert.match(r.err, new RegExp(`입력 오류: Node ${version}.*22\\.13 이상`));
  }
});

test('다시 시작해도 타입스크립트가 안 켜지면 두 번에서 멈춰요. 표시가 이미 있으면 한 번도 다시 시작하지 않아요 (P32)', () => {
  const twice = pretend('22.13.0', 'undefined'); assert.deepEqual([twice.status, twice.started], [3, 2], twice.err); assert.match(twice.err, /켤 수 없어요/);
  const marked = pretend('22.13.0', 'undefined', { MAREUMO_RESTARTED: '1' }); assert.deepEqual([marked.status, marked.started], [3, 1], marked.err);
});

test('되는 버전에서는 옵션이 필요하면 한 번만 다시 시작하고, 필요 없으면 바로 돌아요', () => {
  for (const [version, features, started] of [['22.13.0', FLAG, 2], ['23.2.0', FLAG, 2], ['22.18.0', `'strip'`, 1], ['24.0.0', `'strip'`, 1]] as const) {
    const r = pretend(version, features); assert.deepEqual([r.status, r.started], [0, started], version + r.err); assert.match(r.out, /mareumo order/);
  }
});

test('README와 package.json에 적은 가장 낮은 버전이 bin과 같아요', () => {
  const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.equal(JSON.parse(read('package.json')).engines.node, '^22.13.0 || >=23.2.0'); assert.match(read('README.md'), /Node 22\.13 이상/); assert.doesNotMatch(read('README.md') + read('비서_안내.md'), /22\.6/);
});

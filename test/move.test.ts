import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkMove, DIRS, DIR_VECTOR, type Dir, type MoveInput } from '../src/core/move-check.ts';

const CLI = new URL('../bin/mareumo.js', import.meta.url).pathname, dir = mkdtempSync(join(tmpdir(), 'move-'));
const frames = (n = 12, f: Partial<{ w: number; h: number; ow: number; oh: number; ax: number; by: number }> = {}) => Array.from({ length: n }, () => ({ w: 30, h: 100, ow: 64, oh: 128, ax: 32, by: 100, ...f }));
/** 달빛사식 여덟 방향: side(E)·ne(NE)·se(SE) 시트를 좌우로 뒤집어 W·NW·SW에 쓰고, up은 N, down은 S */
const good = (): MoveInput => ({
  speed: 110, fps: 11, stride: 10, faces: 'right',
  directions: {
    N: { sprite: 'walk_up.webp', vector: [0, -1], flip: false, frames: frames() },
    NE: { sprite: 'walk_ne.webp', vector: [Math.SQRT1_2, -Math.SQRT1_2], flip: false, frames: frames() },
    E: { sprite: 'walk_side.webp', vector: [1, 0], flip: false, frames: frames() },
    SE: { sprite: 'walk_se.webp', vector: [Math.SQRT1_2, Math.SQRT1_2], flip: false, frames: frames() },
    S: { sprite: 'walk_down.webp', vector: [0, 1], flip: false, frames: frames() },
    SW: { sprite: 'walk_se.webp', vector: [-Math.SQRT1_2, Math.SQRT1_2], flip: true, frames: frames() },
    W: { sprite: 'walk_side.webp', vector: [-1, 0], flip: true, frames: frames() },
    NW: { sprite: 'walk_ne.webp', vector: [-Math.SQRT1_2, -Math.SQRT1_2], flip: true, frames: frames() },
  },
});

test('아1 여덟 방향이 벡터·뒤집기·크기·발 기준선·속도까지 맞으면 합격', () => {
  const r = checkMove(good());
  assert.equal(r.verdict, '합격', JSON.stringify(r.warnings.concat(r.problems))); assert.deepEqual(r.missing, []); assert.equal(r.problems.length, 0); assert.equal(r.warnings.length, 0);
  assert.equal(r.vectors.length, 8); assert.equal(r.speed.animSpeed, 110); assert.equal(r.speed.ratio, 1); assert.equal(r.cadence.cyclesPerSec, 0.92);
  for (const d of DIRS) assert.equal(r.vectors.find(v => v.dir === d)!.angleOff, 0);
});

test('아2 틀린 예: 방향 이름과 벡터가 다르거나, 같은 시트를 같은 쪽으로 두 번 쓰면 불합격', () => {
  const swapped = good(); swapped.directions.N = { ...swapped.directions.N!, vector: [0, 1] }; // N인데 아래로 움직임
  const a = checkMove(swapped); assert.equal(a.verdict, '불합격'); assert.ok(a.problems.some(p => p.startsWith('N 방향 그림에 벡터')), a.problems.join('\n')); assert.equal(a.vectors.find(v => v.dir === 'N')!.angleOff, 180);
  const dup = good(); dup.directions.W = { ...dup.directions.W!, flip: false }; // E와 W가 같은 시트 같은 쪽
  const b = checkMove(dup); assert.equal(b.verdict, '불합격'); assert.ok(b.problems.some(p => p.includes('같은 쪽')), b.problems.join('\n'));
  const wrongFlip = good(); wrongFlip.directions.W = { ...wrongFlip.directions.W!, vector: [1, 0] }; // W인데 동쪽 + 뒤집음
  const c = checkMove(wrongFlip); assert.equal(c.verdict, '불합격');
  const zero = good(); zero.directions.S = { ...zero.directions.S!, vector: [0, 0] };
  assert.equal(checkMove(zero).verdict, '불합격');
  // 22.5도 안이면 다른 방향이어도 같은 칸(부채꼴)이라 합격이에요
  const near = good(); near.directions.N = { ...near.directions.N!, vector: [0.2, -1] }; assert.notEqual(checkMove(near).verdict, '불합격');
});

test('아3 빠진 방향은 확인 필요로 알려요. 대각선 길이가 1이 아니면 대각선만 빨라져요', () => {
  const miss = good(); delete miss.directions.NW; const a = checkMove(miss);
  assert.equal(a.verdict, '확인 필요'); assert.deepEqual(a.missing, ['NW']); assert.ok(a.warnings.some(w => w.includes('빠진 방향') && w.includes('NW')));
  const long = good(); long.directions.NE = { ...long.directions.NE!, vector: [1, -1] }; const b = checkMove(long);
  assert.equal(b.verdict, '확인 필요'); assert.ok(b.warnings.some(w => w.includes('벡터 길이')), b.warnings.join('\n')); assert.equal(b.vectors.find(v => v.dir === 'NE')!.angleOff, 0);
});

test('아4 크기·발 기준선: 방향마다 10% 넘게 크기가 다르거나 발 기준선이 어긋나면 확인 필요', () => {
  const big = good(); big.directions.E = { ...big.directions.E!, frames: frames(12, { h: 120 }) }; const a = checkMove(big);
  assert.equal(a.verdict, '확인 필요'); assert.ok(a.warnings.some(w => w.includes('크기')), a.warnings.join('\n')); assert.ok(a.scaleSpread! > 0.1);
  const float = good(); float.directions.S = { ...float.directions.S!, frames: frames(12, { by: 112 }) }; const b = checkMove(float);
  assert.equal(b.verdict, '확인 필요'); assert.ok(b.warnings.some(w => w.includes('발 기준선이 캔버스의')), b.warnings.join('\n')); assert.ok(b.feetSpreadPct! > 0.03);
  const jitter = good(); jitter.directions.N = { ...jitter.directions.N!, frames: frames(12).map((f, i) => ({ ...f, by: 100 + (i % 2) * 4 })) }; const c = checkMove(jitter);
  assert.equal(c.verdict, '확인 필요'); assert.ok(c.warnings.some(w => w.includes('프레임마다 발 기준선')), c.warnings.join('\n'));
  const axJit = good(); axJit.directions.S = { ...axJit.directions.S!, frames: frames(12).map((f, i) => ({ ...f, ax: 28 + i * 0.8 })) }; const d = checkMove(axJit);
  assert.equal(d.verdict, '확인 필요'); assert.ok(d.warnings.some(w => w.includes('기준점 x')), d.warnings.join('\n'));
});

test('아5 걷는 속도 ↔ 그림: fps×보폭이 실제 속도와 15% 넘게 다르면 미끄러짐을 알려요', () => {
  const slip = good(); slip.speed = 175; const a = checkMove(slip);
  assert.equal(a.verdict, '확인 필요'); assert.equal(a.speed.animSpeed, 110); assert.equal(a.speed.ratio, 1.591); assert.equal(a.speed.ok, false);
  assert.ok(a.warnings.some(w => w.includes('발이 미끄러지거나')),
    a.warnings.join('\n')); assert.equal(a.speed.fixFps, 17.5); assert.equal(a.speed.fixStride, 15.91);
  const ok = good(); ok.speed = 118; assert.equal(checkMove(ok).verdict, '합격'); // 7% 차이라 괜찮아요
  const noStride = good(); delete noStride.stride; const b = checkMove(noStride); assert.equal(b.verdict, '확인 필요'); assert.ok(b.warnings.some(w => w.includes('보폭')));
  const slow = good(); slow.fps = 4; slow.speed = 40; slow.stride = 10; const c = checkMove(slow); // 10프레임/초? 4프레임/초×12장 → 초당 0.33바퀴
  assert.ok(c.warnings.some(w => w.includes('한 바퀴')), c.warnings.join('\n')); assert.equal(c.cadence.ok, false);
});

test('아6 명령줄: 배열 모양 directions도 읽고 move.json을 저장해요. 틀린 입력은 모두 알려요', () => {
  const g = good();
  const arr = { ...g, directions: Object.entries(g.directions).map(([name, d]) => ({ name, ...d })) };
  writeFileSync(join(dir, 'move.json'), JSON.stringify(arr));
  const run = (...a: string[]) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: dir });
  const r = run('move', 'move.json', '--out', 'o'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /^합격/); assert.ok(existsSync(join(dir, 'o/move.json')));
  assert.equal(JSON.parse(readFileSync(join(dir, 'o/move.json'), 'utf8')).verdict, '합격');
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ speed: -1, directions: { N: { vector: 'up' }, XX: {} } }));
  const b = run('move', 'bad.json'); assert.equal(b.status, 3); assert.match(b.stdout, /speed는 0보다 큰/); assert.match(b.stdout, /XX의 방향 이름/); assert.match(b.stdout, /vector는 숫자 두 개/);
  assert.equal(run('move').status, 3);
  void DIR_VECTOR;
});

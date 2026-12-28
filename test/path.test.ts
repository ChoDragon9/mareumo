import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkPath, insideShape, type PathInput } from '../src/core/path-check.ts';
import { decodePng } from '../src/io/png.ts';
import { writePng } from './materials/canvas.mjs';

const CLI = new URL('../bin/mareumo.js', import.meta.url).pathname, dir = mkdtempSync(join(tmpdir(), 'path-'));
const base = (o: Partial<PathInput>): PathInput => ({ size: [200, 100], shapes: [{ kind: 'rect', x0: 10, y0: 30, x1: 190, y1: 70 }], blockers: [], radius: 5, start: [20, 50], targets: [{ id: '끝', at: [180, 50] }], ...o });

test('사1 도형 안팎: rect·polygon·circle·capsule·stair', () => {
  assert.ok(insideShape({ kind: 'rect', x0: 10, y0: 20, x1: 30, y1: 40 }, 20, 30));
  assert.ok(!insideShape({ kind: 'rect', x0: 10, y0: 20, x1: 30, y1: 40 }, 20, 41));
  assert.ok(insideShape({ kind: 'polygon', points: [[0, 0], [10, 0], [0, 10]] }, 2, 2));
  assert.ok(!insideShape({ kind: 'polygon', points: [[0, 0], [10, 0], [0, 10]] }, 8, 8));
  assert.ok(insideShape({ kind: 'circle', x: 5, y: 5, r: 4 }, 8, 5));
  assert.ok(insideShape({ kind: 'capsule', ax: 0, ay: 0, bx: 20, by: 0, r: 3 }, 10, 2.9));
  assert.ok(!insideShape({ kind: 'capsule', ax: 0, ay: 0, bx: 20, by: 0, r: 3 }, 10, 3.1));
});

test('사2 곧은 길: 갇힌 섬·좁은 길목·걸리는 모서리 없이 합격. 몸이 길 밖으로 나가면 몸 반지름만큼 안쪽만 걸어요', () => {
  const { report } = checkPath(base({}));
  assert.equal(report.verdict, '합격', JSON.stringify(report)); assert.equal(report.unreachable.length, 0); assert.equal(report.islands.length, 0); assert.equal(report.snags.length, 0);
  // 길 폭 40px, 몸 반지름 15px이면 가운데 쓸 수 있는 폭이 10px이라 좁은 길목(기준 45px)으로 잡혀요
  const thick = checkPath(base({ radius: 15, narrow: 45 })).report;
  assert.equal(thick.verdict, '확인 필요'); assert.ok(thick.bottlenecks.length >= 1); assert.ok(thick.bottlenecks[0].width <= 40.5, JSON.stringify(thick.bottlenecks[0]));
  // 몸 반지름이 길 반폭(20)보다 크면 걸을 자리가 없어요
  const none = checkPath(base({ radius: 21 })).report;
  assert.equal(none.verdict, '불합격'); assert.equal(none.misplaced[0].id, '시작');
});

test('사3 좁은 목: 방 두 개를 폭 20px 목으로 이으면 좁은 길목으로 그 자리를 잡고, 목보다 몸이 크면 갈 수 없어요', () => {
  const shapes = [{ kind: 'rect' as const, x0: 10, y0: 10, x1: 80, y1: 90 }, { kind: 'rect' as const, x0: 120, y0: 10, x1: 190, y1: 90 }, { kind: 'rect' as const, x0: 80, y0: 40, x1: 120, y1: 60 }];
  const r = checkPath(base({ shapes, radius: 5, narrow: 25, targets: [{ id: '오른방', at: [160, 50] }] })).report;
  assert.equal(r.verdict, '확인 필요'); assert.equal(r.unreachable.length, 0);
  assert.ok(r.bottlenecks.length === 1, JSON.stringify(r.bottlenecks));
  assert.ok(r.bottlenecks[0].at[0] > 70 && r.bottlenecks[0].at[0] < 130 && Math.abs(r.bottlenecks[0].at[1] - 50) < 6, JSON.stringify(r.bottlenecks[0]));
  assert.ok(r.bottlenecks[0].width <= 20.5 && r.bottlenecks[0].width > 12, `${r.bottlenecks[0].width}`);
  assert.deepEqual(r.bottlenecks[0].targets, ['오른방']);
  const blocked = checkPath(base({ shapes, radius: 12, targets: [{ id: '오른방', at: [160, 50] }] })).report; // 목 반폭 10 < 반지름 12 → 막힘
  assert.equal(blocked.verdict, '불합격'); assert.deepEqual(blocked.unreachable, ['오른방']);
});

test('사4 갇힌 섬: 시작에서 못 가는 곳을 넓이와 자리로 알려요. 거기에 목표가 있으면 불합격', () => {
  const shapes = [{ kind: 'rect' as const, x0: 10, y0: 30, x1: 100, y1: 70 }, { kind: 'rect' as const, x0: 130, y0: 20, x1: 190, y1: 80 }];
  const r = checkPath(base({ shapes, targets: [{ id: '끝', at: [80, 50] }] })).report;
  assert.equal(r.verdict, '확인 필요'); assert.equal(r.islands.length, 1); assert.ok(r.islands[0].area > 2000 && r.islands[0].at[0] > 130, JSON.stringify(r.islands));
  const hit = checkPath(base({ shapes, targets: [{ id: '섬', at: [160, 50] }] })).report;
  assert.equal(hit.verdict, '불합격'); assert.deepEqual(hit.unreachable, ['섬']);
});

test('사5 막는 원(기둥): 길을 막으면 목표에 못 가고, 옆에 있으면 지나가요', () => {
  const pass = checkPath(base({ blockers: [{ id: '기둥', x: 100, y: 32, r: 4 }], radius: 5 })).report;
  assert.equal(pass.verdict, '합격'); // 반지름 5+4=9, 기둥이 32라 50 줄까지는 18px 여유
  const block = checkPath(base({ blockers: [{ id: '기둥', x: 100, y: 50, r: 20 }] })).report;
  assert.equal(block.verdict, '불합격'); assert.deepEqual(block.unreachable, ['끝']);
});

test('사6 걸리는 모서리: 안쪽으로 꺾인 모서리가 몸 반지름 안에 있으면 잡고, 곧은 길에서는 안 잡아요', () => {
  // ㄱ자 길: 큰 네모(0~100, 0~100)와 윗쪽 띠(100~200, 0~30). (100,30)이 안쪽으로 꺾인 모서리예요
  const shapes = [{ kind: 'rect' as const, x0: 0, y0: 0, x1: 100, y1: 100 }, { kind: 'rect' as const, x0: 100, y0: 0, x1: 200, y1: 30 }];
  const inp = { ...base({}), size: [200, 100] as [number, number], shapes, radius: 8, start: [20, 50], targets: [{ id: '오른쪽', at: [170, 15] }] } as PathInput;
  const r = checkPath(inp).report;
  assert.equal(r.unreachable.length, 0, JSON.stringify(r.unreachable));
  assert.ok(r.snags.length >= 1, JSON.stringify(r));
  assert.ok(r.snags.some(s => Math.hypot(s.at[0] - 100, s.at[1] - 30) <= 16), JSON.stringify(r.snags));
  assert.ok(r.snags[0].angle >= 60 && r.snags[0].angle <= 160);
  assert.equal(checkPath(base({})).report.snags.length, 0);
});

test('사7 명령줄: 길 파일을 읽어 길 검사와 덮개 그림을 저장해요. 틀린 입력은 한 번에 모두 알려요', () => {
  const bg = { width: 200, height: 100, data: new Uint8Array(200 * 100 * 4) }; for (let i = 0; i < 200 * 100; i++) bg.data.set([60, 70, 80, 255], i * 4); writePng(join(dir, 'bg.png'), bg);
  const walk = { image: 'bg.png', walker: { radius: 5 }, start: [20, 50], targets: [{ id: '끝', at: [180, 50] }], shapes: [{ kind: 'stair', from: [10, 50], to: [190, 50], width: 40 }], blockers: [{ id: '돌', at: [100, 34], r: 4 }] };
  writeFileSync(join(dir, 'walk.json'), JSON.stringify(walk));
  const run = (...a: string[]) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: dir });
  const r = run('path', 'walk.json', '--out', 'o'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /^합격/);
  assert.ok(existsSync(join(dir, 'o/path.png')) && existsSync(join(dir, 'o/path.json')));
  const p = decodePng(readFileSync(join(dir, 'o/path.png'))); assert.ok(p.width >= 228 && p.height > 100);
  const j = JSON.parse(readFileSync(join(dir, 'o/path.json'), 'utf8')); assert.equal(j.tool, 'mareumo path'); assert.equal(j.verdict, '합격');
  // 일부러 틀린 길 파일들
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...walk, shapes: [{ kind: 'rect', rect: [1, 2, 3] }, { kind: 'star' }], blocker: [], walker: { radius: -1 }, start: [1, 2, 3] }));
  const b = run('path', 'bad.json'); assert.equal(b.status, 3); assert.match(b.stdout, /shapes 2번째의 kind/); assert.match(b.stdout, /모르는 항목/); assert.match(b.stdout, /blockers/);
  assert.equal(run('path', 'walk.json', '--hider', 'x').status, 3);
  assert.equal(run('path').status, 3);
});

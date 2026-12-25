import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eyeDir, naturalZPx, pitchOf, slopeOf, toScreen, toTile, type Grid } from '../src/core/coords.ts';

const D: Grid = { view: 'diamond', W: 64, H: 32, zPx: naturalZPx('diamond', 64, 32) }, S: Grid = { view: 'square', W: 32, H: 24, zPx: 20 };
const deg = (r: number) => r * 180 / Math.PI;
type Fn = typeof toScreen;
/** 기준표 가1과 맞는 예를 한꺼번에 보는 검사. 틀린 식을 넣으면 떨어져야 해요. */
function checkCoords(g: Grid, to: Fn, back: typeof toTile): string | null {
  if (g.view === 'diamond') { const [x, y] = to(g, 3, 2, 0); if (Math.abs(x - 32) > 1e-9 || Math.abs(y - 80) > 1e-9) return `칸 (3,2) → (${x}, ${y})`; }
  const up = to(g, 0, 0, 1)[1]; if (Math.abs(up + g.zPx) > 1e-9) return `높이 1의 화면 Y가 ${up}`;
  for (const x of [-7, -0.3, 0, 0.5, 3, 11.125]) for (const y of [-4, -1.7, 0, 2, 9.99]) for (const z of [0, 1, 2.5]) {
    const [sx, sy] = to(g, x, y, z), [a, b] = back(g, sx, sy, z); if (Math.abs(a - x) > 1e-9 || Math.abs(b - y) > 1e-9) return `칸 (${x},${y},${z})가 (${a},${b})로 돌아왔어요`;
  }
  return null;
}
test('가1 칸 → 화면 → 칸: 마름모와 네모, 정수·소수·음수·높이', () => { assert.equal(checkCoords(D, toScreen, toTile), null); assert.equal(checkCoords(S, toScreen, toTile), null); });
test('가1 틀린 식 셋을 모두 잡아요: x와 y 바꿈, 반 칸 밀림, 높이를 더함', () => {
  assert.match(checkCoords(D, (g, x, y, z) => toScreen(g, y, x, z), toTile)!, /-32/);
  assert.ok(checkCoords(D, (g, x, y, z) => toScreen(g, x + 0.5, y + 0.5, z), toTile));
  assert.match(checkCoords(D, (g, x, y, z = 0) => toScreen(g, x, y, -z), toTile)!, /높이/);
});
test('가2 64×32는 내려다보는 각도 30도, 바닥선 26.565도. 진짜 아이소메트릭은 35.264도와 30도', () => {
  assert.ok(Math.abs(deg(pitchOf(64, 32)) - 30) < 1e-9); assert.ok(Math.abs(deg(slopeOf(64, 32)) - 26.5650511771) < 1e-9);
  const H = 64 / Math.sqrt(3); assert.ok(Math.abs(deg(pitchOf(64, H)) - 35.2643896828) < 1e-9); assert.ok(Math.abs(deg(slopeOf(64, H)) - 30) < 1e-9);
});
test('가3 높이 한 칸은 64×32에서 39.19px, 128×64에서 78.38px', () => { assert.equal(naturalZPx('diamond', 64, 32).toFixed(2), '39.19'); assert.equal(naturalZPx('diamond', 128, 64).toFixed(2), '78.38'); });
test('눈 쪽으로 움직인 점은 화면에서 제자리예요', () => { for (const g of [D, S]) { const d = eyeDir(g), a = toScreen(g, 1, 2, 0.5), b = toScreen(g, 1 + d[0] * 3, 2 + d[1] * 3, 0.5 + d[2] * 3); assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9); } });

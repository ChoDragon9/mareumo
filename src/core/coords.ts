// 좌표 약속 (기준표 3절, 가1~가3). 게임에서도 쓸 수 있게 Node 기능을 쓰지 않아요.
export type Vec3 = [number, number, number];
export type View = 'diamond' | 'square';
export interface Grid { view: View; W: number; H: number; zPx: number }

/** 소수 계산 오차를 거르는 값이에요. 이보다 얕은 겹침은 닿은 것으로 봐요 (0.1 + 0.2가 0.3보다 큰 것 같은 일). 합격선이 아니에요. 단위는 칸. */
export const EPS = 1e-6;

/** 내려다보는 각도(라디안) = asin(H ÷ W) */
export const pitchOf = (W: number, H: number): number => Math.asin(H / W);
/** 마름모 바닥선의 화면 기울기(라디안) = atan(H ÷ W) */
export const slopeOf = (W: number, H: number): number => Math.atan(H / W);

/** 높이 한 칸이 화면에서 몇 픽셀인지 투영에서 구해요. 바닥 한 칸의 실제 길이가 마름모는 W ÷ √2, 네모는 W예요. */
export function naturalZPx(view: View, W: number, H: number): number {
  const edge = view === 'diamond' ? W / Math.SQRT2 : W;
  return edge * Math.sqrt(Math.max(0, 1 - (H / W) ** 2));
}

/** 칸 → 화면 */
export function toScreen(g: Grid, x: number, y: number, z = 0): [number, number] {
  return g.view === 'diamond'
    ? [(x - y) * g.W / 2, (x + y) * g.H / 2 - z * g.zPx]
    : [x * g.W, y * g.H - z * g.zPx];
}

/** 화면 → 칸. 화면의 한 점은 높이를 알아야 칸이 정해져요. */
export function toTile(g: Grid, sx: number, sy: number, z = 0): Vec3 {
  const gy = sy + z * g.zPx;
  if (g.view === 'square') return [sx / g.W, gy / g.H, z];
  const a = sx / (g.W / 2), b = gy / (g.H / 2);
  return [(a + b) / 2, (b - a) / 2, z];
}

/** 눈 쪽을 보는 방향. 이 방향으로 움직인 점은 화면에서 제자리예요. */
export const eyeDir = (g: Grid): Vec3 =>
  g.view === 'diamond' ? [1, 1, g.H / g.zPx] : [0, 1, g.H / g.zPx];

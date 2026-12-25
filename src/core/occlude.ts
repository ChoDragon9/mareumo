// 가림 계산 (기준표 5절 "가림을 재는 법")
import { EPS, type Vec3 } from './coords.ts';

/** 칸 단위의 상자. lo와 hi는 각각 가장 작은, 가장 큰 꼭짓점 */
export interface Box { lo: Vec3; hi: Vec3 }

/** 상자 A가 상자 B를 가리는가: B를 눈 쪽으로 t(> 0)만큼 밀었을 때 A와 속이 겹치는 t가 있는가 */
export function boxHides(a: Box, b: Box, d: Vec3): boolean {
  let lo = 0, hi = Infinity;
  for (let i = 0; i < 3; i++) {
    if (d[i] === 0) {
      if (Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]) <= EPS) return false;
    } else {
      lo = Math.max(lo, (a.lo[i] - b.hi[i]) / d[i]);
      hi = Math.min(hi, (a.hi[i] - b.lo[i]) / d[i]);
    }
  }
  return hi - lo > EPS;
}

/** 두 상자의 속이 겹치는가. 면이나 모서리만 닿으면 아니에요. */
export function boxesOverlap(a: Box, b: Box): boolean {
  for (let i = 0; i < 3; i++) if (Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]) <= EPS) return false;
  return true;
}

export function bounds(boxes: Box[]): Box {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b.lo[i]); hi[i] = Math.max(hi[i], b.hi[i]); }
  return { lo, hi };
}

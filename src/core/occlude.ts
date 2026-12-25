// 가림 계산 (기준표 5절 "가림을 재는 법")
import { EPS, type Vec3 } from './coords.ts';

/** 칸 단위의 상자. lo와 hi는 각각 가장 작은, 가장 큰 꼭짓점 */
export interface Box { lo: Vec3; hi: Vec3 }

/** 높이 0인 납작한 그림(러그, 핏자국, 탁자 위의 천)인가 */
export const isFlat = (b: Box): boolean => b.hi[2] - b.lo[2] <= EPS;

/** 상자 A가 상자 B를 가리는가: B를 눈 쪽으로 t(> 0)만큼 밀었을 때 A와 속이 겹치는 t가 있는가 */
export function boxHides(a: Box, b: Box, d: Vec3): boolean {
  // 납작한 것 둘은 겹치는 t가 한 점뿐이라, 그 한 점에서 바닥 자리가 겹치는지 봐요 (나11)
  if (isFlat(a) && isFlat(b)) {
    const up = a.lo[2] - b.lo[2], t = up / d[2]; if (up <= EPS) return false;
    return [0, 1].every(i => Math.min(a.hi[i], b.hi[i] + d[i] * t) - Math.max(a.lo[i], b.lo[i] + d[i] * t) > EPS);
  }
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

/** 두 상자의 속이 겹치는가. 면이나 모서리만 닿으면 아니에요. 납작한 그림은 다른 상자의 속을 가로지르면 파고든 거예요. */
export function boxesOverlap(a: Box, b: Box): boolean {
  if (isFlat(a) !== isFlat(b)) {
    const [f, s] = isFlat(a) ? [a, b] : [b, a];
    return f.lo[2] - s.lo[2] > EPS && s.hi[2] - f.lo[2] > EPS && [0, 1].every(i => Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]) > EPS);
  }
  for (let i = 0; i < 3; i++) if (Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]) <= EPS) return false;
  return true;
}

/** 같은 높이의 납작한 그림 둘이 겹치는가. 정의상 앞뒤가 없어요 (나11) */
export function flatsClash(a: Box, b: Box): boolean {
  if (!isFlat(a) || !isFlat(b) || Math.abs(a.lo[2] - b.lo[2]) > EPS) return false;
  return [0, 1].every(i => Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]) > EPS);
}

export function bounds(boxes: Box[]): Box {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b.lo[i]); hi[i] = Math.max(hi[i], b.hi[i]); }
  return { lo, hi };
}

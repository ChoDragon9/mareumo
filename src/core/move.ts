// 충돌 (기준표 라4, 라5). 움직이는 길 전체를 보고 처음 닿는 곳에서 멈춘 뒤, 벽과 나란한 만큼만 이어서 움직여요.
import { EPS, type Vec3 } from './coords.ts';
import { isFlat, type Box } from './occlude.ts';

export interface Blocker { id: string; box: Box }
export interface Move { x: number; y: number; /** 부딪힌 것과 밀려난 방향 */ hits: { id: string; normal: [number, number] }[]; /** 처음부터 겹쳐 있던 것. 걸어 나올 수 있게 막지 않아요 */ inside: string[] }

/** 이 높이의 몸을 막는 상자인가. 납작한 그림과 머리 위의 것은 안 막아요 */
export const blocks = (b: Box, z: number, height: number): boolean => !isFlat(b) && b.lo[2] < z + height - EPS && b.hi[2] > z + EPS;

/** 가운데가 (x, y)이고 크기가 size인 몸을 (dx, dy)만큼 움직여요. limit은 몸이 나갈 수 없는 바닥 범위 [x0, y0, x1, y1] */
export function moveBody(x: number, y: number, z: number, size: Vec3, dx: number, dy: number, blockers: Blocker[], limit?: [number, number, number, number]): Move {
  const [a, b] = [size[0] / 2, size[1] / 2], hits: Move['hits'] = [], inside: string[] = [];
  // 몸을 점으로 줄이고 막는 상자를 그만큼 부풀려요
  const x0 = Math.min(x, x + dx), x1 = Math.max(x, x + dx), y0 = Math.min(y, y + dy), y1 = Math.max(y, y + dy), rects: { id: string; r: [number, number, number, number] }[] = [];
  for (const { id, box } of blockers) {
    if (!blocks(box, z, size[2])) continue; const r: [number, number, number, number] = [box.lo[0] - a, box.lo[1] - b, box.hi[0] + a, box.hi[1] + b];
    if (r[0] > x1 || r[2] < x0 || r[1] > y1 || r[3] < y0) continue;
    if (x > r[0] + EPS && x < r[2] - EPS && y > r[1] + EPS && y < r[3] - EPS) { inside.push(id); continue; }
    rects.push({ id, r });
  }
  const wall = (p: number, d: number, lo: number, hi: number): [number, number] | null => {
    // 이 축에서 [들어가는 때, 나가는 때]. 닿아 있는 것은 밖이에요
    if (p <= lo + EPS) return d > 0 ? [Math.max(0, lo - p) / d, (hi - p) / d] : null;
    if (p >= hi - EPS) return d < 0 ? [Math.max(0, p - hi) / -d, (p - lo) / -d] : null;
    return [-Infinity, d > 0 ? (hi - p) / d : d < 0 ? (p - lo) / -d : Infinity];
  };
  for (let turn = 0; turn < 4 && (dx || dy); turn++) {
    let first: { t: number; axis: 0 | 1; stop: number; id: string; normal: [number, number] } | null = null;
    const meet = (t: number, axis: 0 | 1, stop: number, id: string, normal: [number, number]) => { if (t <= 1 && (!first || t < first.t || (t === first.t && id < first.id))) first = { t, axis, stop, id, normal }; };
    for (const { id, r } of rects) {
      const u = wall(x, dx, r[0], r[2]), v = wall(y, dy, r[1], r[3]); if (!u || !v) continue; const into = Math.max(u[0], v[0]), out = Math.min(u[1], v[1]); if (into < 0 || out - into <= 1e-12) continue;
      if (u[0] >= v[0]) meet(into, 0, dx > 0 ? r[0] : r[2], id, [dx > 0 ? -1 : 1, 0]); else meet(into, 1, dy > 0 ? r[1] : r[3], id, [0, dy > 0 ? -1 : 1]);
    }
    if (limit) {
      if (dx > 0 && x + dx > limit[2] - a) meet(Math.max(0, limit[2] - a - x) / dx, 0, Math.max(x, limit[2] - a), '', [-1, 0]); if (dx < 0 && x + dx < limit[0] + a) meet(Math.max(0, x - limit[0] - a) / -dx, 0, Math.min(x, limit[0] + a), '', [1, 0]);
      if (dy > 0 && y + dy > limit[3] - b) meet(Math.max(0, limit[3] - b - y) / dy, 1, Math.max(y, limit[3] - b), '', [0, -1]); if (dy < 0 && y + dy < limit[1] + b) meet(Math.max(0, y - limit[1] - b) / -dy, 1, Math.min(y, limit[1] + b), '', [0, 1]);
    }
    if (!first) { x += dx; y += dy; break; }
    const { t, axis, stop, id, normal } = first as { t: number; axis: 0 | 1; stop: number; id: string; normal: [number, number] }; hits.push({ id, normal });
    // 닿은 축은 벽의 자리로 딱 맞추고, 남은 움직임에서 벽 쪽 성분을 빼요
    if (axis === 0) { y += dy * t; x = stop; dy *= 1 - t; dx = 0; } else { x += dx * t; y = stop; dx *= 1 - t; dy = 0; }
  }
  return { x, y, hits, inside };
}

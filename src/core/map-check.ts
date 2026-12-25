// 지도 검사 (기준표 마). 갈 수 있는 곳은 훑지 않고 정확히 풀어요.
// 막는 상자를 사람 크기만큼 부풀리고, 상자들의 변이 지나가는 x와 y로만 바닥을 나눠요. 나눈 칸 하나는 통째로 갈 수 있거나 통째로 못 가요.
import { EPS, type Grid, type Vec3 } from './coords.ts';
import { blocks } from './move.ts';
import { bounds, type Box } from './occlude.ts';
import { anchorPoint, screenBox } from './order.ts';
import { standAt, walkIn, type BadSpot } from './walk-in.ts';
import { World } from './world.ts';

export interface MapObject { id: string; boxes: Box[]; solid?: boolean; sprite?: { anchor: [number, number]; image: { width: number; height: number; data: Uint8Array } } }
export interface MapInput { grid: Grid; objects: MapObject[]; size: [number, number]; walker: Vec3; start: [number, number]; targets: { id: string; at: [number, number] }[]; /** 그림 없이 막기만 하는 자리 */ walls?: { id: string; boxes: Box[] }[]; /** 게임이 주인공을 가리는 물체를 흐리게 그리면 true. 가려지는 자리를 확인 필요로 세지 않아요 (검수 P39) */ fade?: boolean }
export interface Gap { between: [string, string]; width: number; /** 틈의 네모 [x0, y0, x1, y1] */ rect: [number, number, number, number] }
export interface Pocket { area: number; at: [number, number] }
export interface HiddenArea { at: [number, number]; spots: number; by: string[] }
export interface MapReport {
  verdict: '합격' | '불합격' | '확인 필요';
  /** 시작과 목표 가운데 막혔거나 지도 밖인 것 */
  misplaced: { id: string; why: '막힌 자리' | '지도 밖'; by: string[]; /** 지도 끝을 넘은 칸 수 */ over?: number }[];
  unreachable: string[]; gaps: Gap[]; pockets: Pocket[];
  hidden: { step: number; checked: number; full: HiddenArea[]; mostly: number; spots: { at: [number, number]; visible: number }[] };
  hiddenTargets: { id: string; by: string[] }[]; broken: BadSpot[]; reachableArea: number; floor: Floor;
}

/** 사람의 가운데가 갈 수 있는 곳. where(x, y): 0 막힘, 1 시작에서 갈 수 있음, 2 이상은 갇힌 구역의 번호 */
export interface Floor { where(x: number, y: number): number; areas: number[]; samples: [number, number][] }

export function buildFloor(size: [number, number], walker: Vec3, walls: Box[], start: [number, number]): Floor {
  const a = walker[0] / 2, b = walker[1] / 2, limit = [a, b, size[0] - a, size[1] - b], rects = walls.map(w => [w.lo[0] - a, w.lo[1] - b, w.hi[0] + a, w.hi[1] + b]);
  const lines = (lo: number, hi: number, k: 0 | 1) => { const v = [lo, hi]; for (const r of rects) for (const q of [r[k], r[k + 2]]) if (q > lo && q < hi) v.push(q); v.sort((p, q) => p - q); return v.filter((q, i) => !i || q - v[i - 1] > EPS); };
  if (limit[2] < limit[0] - EPS || limit[3] < limit[1] - EPS) return { where: () => 0, areas: [0, 0], samples: [[0, 0], [0, 0]] };
  const xs = lines(limit[0], Math.max(limit[0], limit[2]), 0), ys = lines(limit[1], Math.max(limit[1], limit[3]), 1);
  // 짝수 번호는 선 위(폭 0), 홀수 번호는 선과 선 사이예요. 사람 폭에 딱 맞는 길은 선 위로만 지나가요
  const nx = xs.length * 2 - 1, ny = ys.length * 2 - 1, cell = new Int32Array(nx * ny).fill(-1);
  const find = (v: number[], q: number): number => { let lo = 0, hi = v.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < q - EPS) lo = m + 1; else hi = m; } return Math.abs(v[lo] - q) <= EPS ? lo * 2 : v[lo] > q ? lo * 2 - 1 : lo * 2 + 1; };
  for (const r of rects) { const x0 = Math.max(0, find(xs, r[0]) + 1), x1 = Math.min(nx - 1, find(xs, r[2]) - 1), y0 = Math.max(0, find(ys, r[1]) + 1), y1 = Math.min(ny - 1, find(ys, r[3]) - 1); for (let y = y0; y <= y1; y++) cell.fill(0, y * nx + x0, y * nx + Math.max(x0, x1 + 1)); }
  const areas = [0, 0], samples: [number, number][] = [[0, 0], [0, 0]], width = (v: number[], i: number) => (i & 1 ? v[(i + 1) / 2] - v[(i - 1) / 2] : 0), mid = (v: number[], i: number) => (i & 1 ? (v[(i + 1) / 2] + v[(i - 1) / 2]) / 2 : v[i / 2]);
  const flood = (seed: number, id: number) => { let area = 0, best = -1; const stack = [seed]; cell[seed] = id; while (stack.length) { const i = stack.pop()!, x = i % nx, y = (i / nx) | 0, s = width(xs, x) * width(ys, y); area += s; if (s > best) { best = s; samples[id] = [mid(xs, x), mid(ys, y)]; } for (const j of [x ? i - 1 : -1, x < nx - 1 ? i + 1 : -1, i - nx, i + nx]) if (j >= 0 && j < cell.length && cell[j] < 0) { cell[j] = id; stack.push(j); } } areas[id] = area; };
  const index = (x: number, y: number): number => { if (x < limit[0] - EPS || y < limit[1] - EPS || x > limit[2] + EPS || y > limit[3] + EPS) return -1; const i = Math.min(nx - 1, Math.max(0, find(xs, x))), j = Math.min(ny - 1, Math.max(0, find(ys, y))); return j * nx + i; };
  const s = index(...start); if (s >= 0 && cell[s] < 0) flood(s, 1);
  for (let i = 0; i < cell.length; i++) if (cell[i] < 0) { samples.push([0, 0]); areas.push(0); flood(i, areas.length - 1); }
  return { where: (x, y) => { const i = index(x, y); return i < 0 ? 0 : cell[i]; }, areas, samples };
}

/** 마주 보는 두 막힌 자리 사이가 사람보다 좁은 틈 (마3). 사이가 다른 물체로 다 막힌 곳은 빼요 */
export function findGaps(size: [number, number], walker: Vec3, walls: { id: string; box: Box }[]): Gap[] {
  const EDGE = '지도 끝', out: Gap[] = [], big = 1e6;
  for (const k of [0, 1] as const) {
    const o = k ? 0 : 1, all = [...walls.map(w => ({ id: w.id, lo: w.box.lo, hi: w.box.hi })), { id: EDGE, lo: [k ? -big : -big, k ? -big : -big], hi: k ? [big, 0] : [0, big] }, { id: EDGE, lo: k ? [-big, size[1]] : [size[0], -big], hi: [big, big] }].sort((p, q) => p.lo[k] - q.lo[k]);
    for (const A of all) for (const B of all) {
      const w = B.lo[k] - A.hi[k]; if (w <= EPS || w >= walker[k] - EPS) continue; const s = Math.max(A.lo[o], B.lo[o], 0), e = Math.min(A.hi[o], B.hi[o], size[o]); if (e - s <= EPS) continue;
      // 틈 안을 다른 물체가 채우고 있으면 남은 구간만 봐요
      let open: [number, number][] = [[s, e]]; for (const C of walls) { if (C.box.lo[k] >= B.lo[k] - EPS || C.box.hi[k] <= A.hi[k] + EPS) continue; open = open.flatMap(([p, q]): [number, number][] => { const c0 = C.box.lo[o], c1 = C.box.hi[o]; if (c1 <= p + EPS || c0 >= q - EPS) return [[p, q]]; const parts: [number, number][] = []; if (c0 > p + EPS) parts.push([p, c0]); if (c1 < q - EPS) parts.push([c1, q]); return parts; }); }
      for (const [p, q] of open) out.push({ between: [A.id, B.id], width: w, rect: k ? [p, A.hi[1], q, B.lo[1]] : [A.hi[0], p, B.lo[0], q] });
    }
  }
  // 칸마다 나뉜 벽이 만드는 같은 틈을 하나로 이어요
  const merged: Gap[] = [];
  for (const g of out) { const m = merged.find(v => v.between[0] === g.between[0] && v.between[1] === g.between[1] && (([0, 1] as const).some(k => { const o = 1 - k; return Math.abs(v.rect[k] - g.rect[k]) <= EPS && Math.abs(v.rect[k + 2] - g.rect[k + 2]) <= EPS && g.rect[o] <= v.rect[o + 2] + EPS && v.rect[o] <= g.rect[o + 2] + EPS; }))); if (m) m.rect = [Math.min(m.rect[0], g.rect[0]), Math.min(m.rect[1], g.rect[1]), Math.max(m.rect[2], g.rect[2]), Math.max(m.rect[3], g.rect[3])]; else merged.push({ ...g }); }
  return merged;
}

export function checkMap(m: MapInput, step = 0.25): MapReport {
  // 아주 큰 지도는 2만 자리쯤만 보게 간격을 넓혀요. 넓힌 간격은 결과에 적어요
  while ((m.size[0] / step) * (m.size[1] / step) > 40000) step *= 2;
  const { grid: g, walker, size } = m, walls = [...m.objects.filter(o => o.solid !== false), ...(m.walls ?? [])].flatMap(o => o.boxes.filter(b => blocks(b, 0, walker[2])).map(box => ({ id: o.id, box })));
  const floor = buildFloor(size, walker, walls.map(w => w.box), m.start), stand = (x: number, y: number) => standAt(x, y, walker);
  const misplaced: MapReport['misplaced'] = [];
  for (const p of [{ id: '시작', at: m.start }, ...m.targets]) {
    const me = stand(...p.at), out = me.lo[0] < -EPS || me.lo[1] < -EPS || me.hi[0] > size[0] + EPS || me.hi[1] > size[1] + EPS, by = [...new Set(walls.filter(w => [0, 1].every(k => Math.min(me.hi[k], w.box.hi[k]) - Math.max(me.lo[k], w.box.lo[k]) > EPS)).map(w => w.id))];
    if (out || by.length) misplaced.push({ id: p.id, why: by.length ? '막힌 자리' : '지도 밖', by, ...(out ? { over: Math.max(-me.lo[0], -me.lo[1], me.hi[0] - size[0], me.hi[1] - size[1]) } : {}) });
  }
  const lost = new Set(misplaced.map(p => p.id)), started = !lost.has('시작'), unreachable = started ? m.targets.filter(t => lost.has(t.id) || floor.where(...t.at) !== 1).map(t => t.id) : [];
  const pockets: Pocket[] = []; for (let i = 2; i < floor.areas.length; i++) if (floor.areas[i] > EPS) pockets.push({ area: floor.areas[i], at: floor.samples[i] }); pockets.sort((p, q) => q.area - p.area);

  // 가려짐: 게임 모듈에 사람을 세워 보고, 사람 그림에서 보이는 점의 비율을 재요 (마5, 마6)
  const world = new World({ view: g.view, tile: [g.W, g.H], zPx: g.zPx }), arts = m.objects.map((o): number[] => { const p = o.sprite, b = bounds(o.boxes), s = screenBox(g, b); if (!p) return s; const [ax, ay] = anchorPoint(g, o.boxes), x = ax - p.anchor[0] - 1, y = ay - p.anchor[1] - 1; return [Math.min(s[0], x), Math.max(s[1], x + p.image.width + 2), Math.min(s[2], y), Math.max(s[3], y + p.image.height + 2)]; });
  m.objects.forEach((o, i) => world.put({ id: `o${i}`, at: [0, 0, 0], boxes: o.boxes.map(q => ({ from: q.lo, size: [0, 1, 2].map(k => q.hi[k] - q.lo[k]) as Vec3 })), ...(o.sprite ? { image: { width: o.sprite.image.width, height: o.sprite.image.height, anchor: o.sprite.anchor, alpha: Uint8Array.from({ length: o.sprite.image.width * o.sprite.image.height }, (_, n) => (o.sprite!.image.data[n * 4 + 3] >= 128 ? 255 : 0)) } } : {}) }));
  world.put({ id: 'me', at: [0, 0, 0], boxes: [{ from: [0, 0, 0], size: walker }] });
  const look = (x: number, y: number): { visible: number; by: string[] } => {
    const s = screenBox(g, stand(x, y)); if (!arts.some(q => q[0] < s[1] && q[1] > s[0] && q[2] < s[3] && q[3] > s[2])) return { visible: 1, by: [] };
    world.moveTo('me', x - walker[0] / 2, y - walker[1] / 2); const h = world.hiders('me'); return { visible: h.visible, by: h.by.map(v => m.objects[+v.id.slice(1)].id) };
  };
  const spots: { at: [number, number]; visible: number; by: string[] }[] = []; let checked = 0; const nx = Math.floor(size[0] / step + EPS), ny = Math.floor(size[1] / step + EPS), full = new Map<number, number>();
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const x = i * step, y = j * step; if (floor.where(x, y) !== 1) continue; checked++; const r = look(x, y); if (r.visible < 1) { if (r.visible === 0) full.set(j * (nx + 1) + i, spots.length); spots.push({ at: [x, y], ...r }); } }
  const groups: HiddenArea[] = [], done = new Set<number>();
  for (const seed of full.keys()) { if (done.has(seed)) continue; const stack = [seed], mine: number[] = [], by = new Set<string>(); done.add(seed); while (stack.length) { const c = stack.pop()!; mine.push(c); for (const v of spots[full.get(c)!].by) by.add(v); const i = c % (nx + 1); for (const q of [i ? c - 1 : -1, i < nx ? c + 1 : -1, c - nx - 1, c + nx + 1]) if (full.has(q) && !done.has(q)) { done.add(q); stack.push(q); } } groups.push({ at: spots[full.get(mine[mine.length >> 1])!].at, spots: mine.length, by: [...by].sort() }); }
  groups.sort((p, q) => q.spots - p.spots);
  const hiddenTargets = m.targets.filter(t => !lost.has(t.id)).map(t => ({ id: t.id, ...look(...t.at) })).filter(t => t.visible === 0).map(({ id, by }) => ({ id, by }));
  const things = m.objects.map(o => ({ id: o.id, boxes: o.boxes })), a = walker[0] / 2, b = walker[1] / 2;
  const broken = started && size[0] >= walker[0] && size[1] >= walker[1] ? walkIn(g, things, walker, { area: { x: [a, size[0] - a], y: [b, size[1] - b] }, only: (x, y) => floor.where(x, y) === 1 }).bad : [];
  const gaps = findGaps(size, walker, walls), fail = misplaced.length || unreachable.length || broken.length, check = gaps.length || (!m.fade && (groups.length || hiddenTargets.length));
  return { verdict: fail ? '불합격' : check ? '확인 필요' : '합격', misplaced, unreachable, gaps, pockets, hidden: { step, checked, full: groups, mostly: spots.filter(s => s.visible > 0 && s.visible < 0.5).length, spots: spots.map(({ at, visible }) => ({ at, visible })) }, hiddenTargets, broken, reachableArea: floor.areas[1], floor };
}


// 걸을 수 있는 길 검사 (기준표 사). 타일 격자 없이 그림(px) 위에서 도형 합집합과 막는 원을 받아요.
// 사람 몸의 반지름만큼 안쪽을 걸을 수 있는 자리로 보고, 갇힌 섬·좁은 길목·걸리는 모서리를 찾아요.
export interface ShapeRect { kind: 'rect'; x0: number; y0: number; x1: number; y1: number }
export interface ShapePolygon { kind: 'polygon'; points: [number, number][] }
export interface ShapeCircle { kind: 'circle'; x: number; y: number; r: number }
export interface ShapeCapsule { kind: 'capsule'; ax: number; ay: number; bx: number; by: number; r: number }
export type Shape = ShapeRect | ShapePolygon | ShapeCircle | ShapeCapsule;
export interface Obstacle { id: string; x: number; y: number; r: number }

export interface PathInput {
  size: [number, number];
  shapes: Shape[];
  blockers: Obstacle[];
  /** 사람 몸의 반지름(px). 0이면 도형 합집합을 그대로 걸을 자리로 봐요 */
  radius: number;
  /** 이보다 좁은 길목(px)을 알려요. radius>0이면 기본 3×radius(몸 너비의 1.5배), 0이면 보지 않아요 */
  narrow?: number;
  start: [number, number];
  targets: { id: string; at: [number, number] }[];
  /** 갇힌 섬으로 셀 가장 작은 넓이(px²). 기본 300 */
  minIsland?: number;
  step?: number;
}

export interface Island { area: number; at: [number, number]; cells: number }
export interface Bottleneck { at: [number, number]; width: number; /** 이 길목을 지나는 목표들 */ targets: string[] }
export interface Snag { at: [number, number]; /** 둘레 24방향 가운데 막힌 비율 */ blocked: number; /** 막힌 각도 (도) */ angle: number; /** 합친 점 수 */ count: number }
export interface PathReport {
  verdict: '합격' | '불합격' | '확인 필요';
  step: number;
  cols: number; rows: number;
  area: number; reachableArea: number;
  startMoved: number | null;
  misplaced: { id: string; why: string }[];
  unreachable: string[];
  islands: Island[];
  bottlenecks: Bottleneck[];
  snags: Snag[];
  narrowWidth: number;
  radius: number;
  notes: string[];
}

const insidePoly = (pts: [number, number][], x: number, y: number): boolean => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const distSeg = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy; let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
};
export const shapeBox = (s: Shape): [number, number, number, number] => {
  if (s.kind === 'rect') return [Math.min(s.x0, s.x1), Math.min(s.y0, s.y1), Math.max(s.x0, s.x1), Math.max(s.y0, s.y1)];
  if (s.kind === 'circle') return [s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r];
  if (s.kind === 'capsule') return [Math.min(s.ax, s.bx) - s.r, Math.min(s.ay, s.by) - s.r, Math.max(s.ax, s.bx) + s.r, Math.max(s.ay, s.by) + s.r];
  const xs = s.points.map(p => p[0]), ys = s.points.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
export const insideShape = (s: Shape, x: number, y: number): boolean => {
  if (s.kind === 'rect') return x >= Math.min(s.x0, s.x1) && x <= Math.max(s.x0, s.x1) && y >= Math.min(s.y0, s.y1) && y <= Math.max(s.y0, s.y1);
  if (s.kind === 'circle') return Math.hypot(x - s.x, y - s.y) <= s.r;
  if (s.kind === 'capsule') return distSeg(x, y, s.ax, s.ay, s.bx, s.by) <= s.r;
  return insidePoly(s.points, x, y);
};

/** 8이웃 거리 변환: 0인 칸에서 가장 가까운 0 칸까지의 거리(칸). 1과 √2를 써요 (임시 근사) */
function distanceTransform(mask: Uint8Array, cols: number, rows: number): Float32Array {
  const INF = 1e9, dt = new Float32Array(cols * rows);
  for (let i = 0; i < dt.length; i++) dt[i] = mask[i] ? INF : 0;
  const S2 = Math.SQRT2;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x; let v = dt[i]; if (!v) continue;
    if (x > 0) v = Math.min(v, dt[i - 1] + 1); if (y > 0) { v = Math.min(v, dt[i - cols] + 1); if (x > 0) v = Math.min(v, dt[i - cols - 1] + S2); if (x < cols - 1) v = Math.min(v, dt[i - cols + 1] + S2); }
    dt[i] = v;
  }
  for (let y = rows - 1; y >= 0; y--) for (let x = cols - 1; x >= 0; x--) {
    const i = y * cols + x; let v = dt[i]; if (!v) continue;
    if (x < cols - 1) v = Math.min(v, dt[i + 1] + 1); if (y < rows - 1) { v = Math.min(v, dt[i + cols] + 1); if (x < cols - 1) v = Math.min(v, dt[i + cols + 1] + S2); if (x > 0) v = Math.min(v, dt[i + cols - 1] + S2); }
    dt[i] = v;
  }
  return dt;
}

export function checkPath(inp: PathInput): { report: PathReport; grid: { cols: number; rows: number; step: number; walk: Uint8Array; comp: Int32Array; clear: Float32Array; startComp: number } } {
  const [W, H] = inp.size, radius = inp.radius;
  const notes: string[] = [];
  let step = inp.step && inp.step > 0 ? inp.step : Math.max(2, Math.ceil(Math.sqrt(W * H / 120000)));
  const cols = Math.ceil(W / step), rows = Math.ceil(H / step), N = cols * rows;
  // ---- 도형 합집합을 칸 가운데에서 훑어요 ----
  const ground = new Uint8Array(N);
  for (const s of inp.shapes) {
    const [x0, y0, x1, y1] = shapeBox(s), gx0 = Math.max(0, Math.floor(x0 / step)), gx1 = Math.min(cols - 1, Math.floor(x1 / step)), gy0 = Math.max(0, Math.floor(y0 / step)), gy1 = Math.min(rows - 1, Math.floor(y1 / step));
    if (s.kind === 'rect') { const a = Math.max(0, Math.ceil(Math.min(s.x0, s.x1) / step - 0.5)), b = Math.min(cols - 1, Math.floor(Math.max(s.x0, s.x1) / step - 0.5)), c = Math.max(0, Math.ceil(Math.min(s.y0, s.y1) / step - 0.5)), d = Math.min(rows - 1, Math.floor(Math.max(s.y0, s.y1) / step - 0.5)); for (let gy = c; gy <= d; gy++) ground.fill(1, gy * cols + a, gy * cols + Math.max(a, b + 1)); continue; }
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) { if (ground[gy * cols + gx]) continue; if (insideShape(s, (gx + 0.5) * step, (gy + 0.5) * step)) ground[gy * cols + gx] = 1; }
  }
  // ---- 몸 반지름만큼 도형 가장자리에서 안쪽만 걸을 수 있어요 ----
  const dtGround = radius > 0 ? distanceTransform(ground, cols, rows) : null;
  const walk = new Uint8Array(N), walkGround = new Uint8Array(N); // walkGround: 막는 원을 빼고 도형만 볼 때 걸을 자리 (모서리 판정용)
  for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
    const i = gy * cols + gx; if (!ground[i]) continue;
    if (dtGround && (dtGround[i] - 0.5) * step < radius - 1e-6) continue;
    walkGround[i] = 1;
    let ok = true; const x = (gx + 0.5) * step, y = (gy + 0.5) * step;
    for (const b of inp.blockers) if (Math.hypot(x - b.x, y - b.y) < b.r + radius - 1e-6) { ok = false; break; }
    if (ok) walk[i] = 1;
  }
  // ---- 시작·목표를 가장 가까운 걸을 자리로 ----
  const nearestWalk = (x: number, y: number, maxCells: number): { gx: number; gy: number; dist: number } | null => {
    const cx = Math.min(cols - 1, Math.max(0, Math.floor(x / step))), cy = Math.min(rows - 1, Math.max(0, Math.floor(y / step)));
    if (walk[cy * cols + cx]) return { gx: cx, gy: cy, dist: 0 };
    let best: { gx: number; gy: number; dist: number } | null = null;
    for (let r = 1; r <= maxCells && !best; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || !walk[ny * cols + nx]) continue;
      const d = Math.hypot((nx + 0.5) * step - x, (ny + 0.5) * step - y); if (!best || d < best.dist) best = { gx: nx, gy: ny, dist: d };
    }
    return best;
  };
  const snapMax = Math.max(4, Math.ceil((radius + 24) / step));
  const s0 = nearestWalk(inp.start[0], inp.start[1], snapMax), misplaced: { id: string; why: string }[] = [];
  let startMoved: number | null = null;
  if (!s0) misplaced.push({ id: '시작', why: '걸을 수 있는 곳 밖에 있어요' });
  else if (s0.dist > 1e-6) startMoved = +s0.dist.toFixed(1);
  // ---- 이어진 덩어리 ----
  const comp = new Int32Array(N); let nComp = 0; const compArea: number[] = [0, 0], compAt: [number, number][] = [[0, 0], [0, 0]];
  const startIdx = s0 ? s0.gy * cols + s0.gx : -1, startComp = startIdx >= 0 ? 1 : 0;
  const flood = (seed: number, id: number) => {
    const stack = [seed]; comp[seed] = id; let n = 0, sx = 0, sy = 0;
    while (stack.length) {
      const i = stack.pop()!, x = i % cols, y = (i / cols) | 0; n++; sx += x; sy += y;
      for (const j of [x ? i - 1 : -1, x < cols - 1 ? i + 1 : -1, y ? i - cols : -1, y < rows - 1 ? i + cols : -1]) if (j >= 0 && walk[j] && !comp[j]) { comp[j] = id; stack.push(j); }
    }
    compArea[id] = n * step * step; compAt[id] = [((sx / n) + 0.5) * step, ((sy / n) + 0.5) * step];
  };
  if (startIdx >= 0) flood(startIdx, 1);
  for (let i = 0; i < N; i++) if (walk[i] && !comp[i]) { nComp = compArea.length; compArea.push(0); compAt.push([0, 0]); flood(i, nComp); }
  // ---- 목표 ----
  const tg: { id: string; gx: number; gy: number; ok: boolean }[] = [];
  for (const t of inp.targets) {
    const s = nearestWalk(t.at[0], t.at[1], snapMax);
    if (!s) { misplaced.push({ id: t.id, why: '걸을 수 있는 곳 밖에 있어요' }); continue; }
    tg.push({ id: t.id, ...s, ok: comp[s.gy * cols + s.gx] === 1 });
  }
  const unreachable = tg.filter(t => !t.ok).map(t => t.id);
  // ---- 갇힌 섬 ----
  const minIsland = inp.minIsland ?? 300, islands: Island[] = [];
  for (let id = 2; id < compArea.length; id++) if (compArea[id] >= minIsland) islands.push({ area: compArea[id], at: compAt[id].map(v => +v.toFixed(1)) as [number, number], cells: Math.round(compArea[id] / (step * step)) });
  islands.sort((a, b) => b.area - a.area);
  // ---- 걸을 자리 가장자리까지의 거리(칸) ----
  const clearCells = distanceTransform(walk, cols, rows); // 칸 단위 (걸을 자리 밖은 0)
  const clear = new Float32Array(N); for (let i = 0; i < N; i++) clear[i] = walk[i] ? (clearCells[i] - 0.5) * step : 0;
  // ---- 좁은 길목: 시작에서 목표까지 BFS 최단길을 따라가며 몸 너비의 1.5배보다 좁은 곳 ----
  const narrowWidth = inp.narrow ?? (radius > 0 ? radius * 3 : 0);
  const bottlenecks: Bottleneck[] = [];
  if (narrowWidth > 0 && startIdx >= 0) {
    // 목표마다의 최단길에서 좁은 구간을 모아 가까운 것을 하나로 합쳐요
    const found: { at: [number, number]; width: number; targets: Set<string> }[] = [];
    for (const t of tg) {
      if (!t.ok) continue; const goal = t.gy * cols + t.gx, prev = new Int32Array(N).fill(-1), dist = new Float64Array(N).fill(Infinity), done = new Uint8Array(N), heap = new MinHeap(); dist[startIdx] = 0; heap.push(startIdx, 0);
      // 길찾기는 가장자리에서 멀어질수록 싸게 쳐요. 그냥 최단길은 모서리를 바짝 붙어 지나가서, 굽은 곳마다 좁은 길목으로 잘못 잡혀요
      const ref = Math.max(1, (narrowWidth / 2) - radius);
      while (heap.size) {
        const [cur, d] = heap.pop()!; if (done[cur]) continue; done[cur] = 1; if (cur === goal) break;
        const x = cur % cols, y = (cur / cols) | 0;
        for (const j of [x ? cur - 1 : -1, x < cols - 1 ? cur + 1 : -1, y ? cur - cols : -1, y < rows - 1 ? cur + cols : -1]) if (j >= 0 && walk[j] && !done[j]) { const pen = 1 + 6 * (1 - Math.min(1, Math.max(0, clear[j] / ref))) ** 2, nd = d + pen; if (nd < dist[j]) { dist[j] = nd; prev[j] = cur; heap.push(j, nd); } }
      }
      if (prev[goal] === -1) continue;
      const path: number[] = []; for (let c = goal; c !== startIdx; c = prev[c]) path.push(c); path.push(startIdx); path.reverse();
      // 길을 따라 좁은 곳(폭 = 2×(가장자리까지 거리 + 몸 반지름))을 묶어요
      let run: { minW: number; at: [number, number]; startedAt: number } | null = null; const flush = () => { if (!run) return; const hit = found.find(f => Math.hypot(f.at[0] - run!.at[0], f.at[1] - run!.at[1]) <= step * 3 + narrowWidth); if (hit) { hit.targets.add(t.id); if (run.minW < hit.width) { hit.width = run.minW; hit.at = run.at; } } else found.push({ at: run.at, width: run.minW, targets: new Set([t.id]) }); run = null; };
      // 길 양 끝에서만 좁았다가 안쪽에서 넓어지는 것은 출발·도착 자리가 벽에 가까운 것이라 빼요. 길 전체가 계속 좁으면 좁은 통로라 알려요
      let idx = 0, reachedEnd = false;
      for (const c of path) { const w = 2 * (clear[c] + radius), p: [number, number] = [(c % cols + 0.5) * step, (((c / cols) | 0) + 0.5) * step]; if (w < narrowWidth) { if (!run) run = { minW: Math.round(w * 10) / 10, at: p, startedAt: idx }; else if (w < run.minW) { run.minW = Math.round(w * 10) / 10; run.at = p; } } else { if (run && run.startedAt > 0) flush(); else run = null; } idx++; }
      reachedEnd = !!run; // 마지막까지 좁으면 startedAt===0이면 통째로 좁은 길, 아니면 끝 자리 문제
      if (reachedEnd && run && run.startedAt > 0) run = null; flush();
    }
    for (const f of found) bottlenecks.push({ at: f.at.map(v => +v.toFixed(1)) as [number, number], width: f.width, targets: [...f.targets] });
    bottlenecks.sort((a, b) => a.width - b.width);
  }
  // ---- 걸리는 모서리: 가장자리 가까이에서 막힌 각도가 60~150도로 좁게 트인 자리 (곧은 벽 180도, 막힌 막다른 곳 270도, 길목 180도와 갈라요) ----
  const snags: Snag[] = [], snagR = radius > 0 ? radius : step * 2, rayLen = Math.max(radius * 6 + step * 4, step * 16), rays = 24, rayStep = Math.max(step / 2, 1), rayHit = Math.ceil(rayLen / rayStep);
  // 수 길이를 가장자리까지 거리의 10배로 잡아요. 곧은 벽은 168도 넘게, 튀어나온 모서리는 90도 안팎으로 보여서 둘을 갈라요
  const sectorAt = (gx: number, gy: number, cl: number): number => {
    const cx = (gx + 0.5) * step, cy = (gy + 0.5) * step, hit = new Uint8Array(rays), L = Math.min(260, Math.max(step * 4, cl * 10 + step)), n = Math.ceil(L / rayStep);
    for (let k = 0; k < rays; k++) { const a = k / rays * Math.PI * 2; for (let m = 1; m <= n; m++) { const x = cx + Math.cos(a) * m * rayStep, y = cy + Math.sin(a) * m * rayStep, ix = Math.floor(x / step), iy = Math.floor(y / step); if (ix < 0 || iy < 0 || ix >= cols || iy >= rows || !walkGround[iy * cols + ix]) { hit[k] = 1; break; } } }
    let best = 0;
    for (let k = 0; k < rays; k++) { if (hit[k] && !hit[(k + rays - 1) % rays]) { let len = 0; while (len < rays && hit[(k + len) % rays]) len++; best = Math.max(best, len); } }
    return best / rays * 360;
  };
  const snagRaw: { at: [number, number]; blocked: number; gx: number; gy: number; clear: number }[] = [];
  // 모서리는 도형만 본 걸을 자리(막는 원 빼고)의 가장자리에서 찾아요. 원기둥 하나는 굴러서 지날 수 있으니까요
  const dtWG = distanceTransform(walkGround, cols, rows), clearWG = new Float32Array(N);
  for (let i = 0; i < N; i++) clearWG[i] = walkGround[i] ? (dtWG[i] - 0.5) * step : 0;
  if (radius > 0 || step > 0) for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
    const i = gy * cols + gx; if (comp[i] !== 1 || clearWG[i] > radius * 0.75 + step) continue;
    const sec = sectorAt(gx, gy, clearWG[i]); if (sec < 55 || sec > 138) continue;
    snagRaw.push({ at: [(gx + 0.5) * step, (gy + 0.5) * step], blocked: +(sec / 360).toFixed(2), gx, gy, clear: clearWG[i] });
  }
  // 가까운 모서리(3칸 안)는 가장 막힌 곳 하나로 합쳐요
  snagRaw.sort((a, b) => a.clear - b.clear);
  for (const q of snagRaw) { const hit = snags.find(v => Math.hypot(v.at[0] - q.at[0], v.at[1] - q.at[1]) <= step * 3 + 1); if (hit) { hit.angle = Math.max(hit.angle, Math.round(q.blocked * 360)); hit.count++; } else snags.push({ at: q.at.map(v => +v.toFixed(1)) as [number, number], blocked: +q.blocked.toFixed(2), angle: Math.round(q.blocked * 360), count: 1 }); }
  snags.sort((a, b) => b.angle - a.angle);
  const reachableArea = startIdx >= 0 ? compArea[1] : 0;
  const area = walk.reduce((a, v) => a + (v ? step * step : 0), 0);
  const fail = misplaced.length > 0 || unreachable.length > 0, confirm = islands.length > 0 || bottlenecks.length > 0 || snags.length > 0;
  if (!narrowWidth) notes.push('사람 몸의 반지름(radius)을 0으로 적으셔서 좁은 길목과 걸리는 모서리는 몸 크기로 보지 않았어요. "walker": { "radius": 9 }처럼 적어 주세요');
  if (step > 4) notes.push(`칸 간격을 ${step}px로 넓혀서 쟀어요. 이 간격보다 좁은 틈은 놓칠 수 있어요`);
  notes.push(`몸 반지름 ${radius}px, 좁은 길목 기준 폭 ${narrowWidth ? narrowWidth + 'px' : '없음'}, 칸 간격 ${step}px (${cols}×${rows}칸)`);
  const report: PathReport = { verdict: fail ? '불합격' : confirm ? '확인 필요' : '합격', step, cols, rows, area, reachableArea, startMoved, misplaced, unreachable, islands, bottlenecks, snags, narrowWidth, radius, notes };
  return { report, grid: { cols, rows, step, walk, comp, clear: clearCells, startComp } };
}


/** 가장 작은 값부터 꺼내는 이진 힙. 길찾기에서 가장자리에 덜 붙는 길을 고를 때 써요 */
class MinHeap {
  private v: number[] = []; private k: number[] = [];
  get size(): number { return this.v.length; }
  push(v: number, k: number): void {
    this.v.push(v); this.k.push(k); let i = this.v.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (this.k[p] <= this.k[i]) break; [this.v[p], this.v[i]] = [this.v[i], this.v[p]]; [this.k[p], this.k[i]] = [this.k[i], this.k[p]]; i = p; }
  }
  pop(): [number, number] | null {
    if (!this.v.length) return null; const out: [number, number] = [this.v[0], this.k[0]]; const lv = this.v.pop()!, lk = this.k.pop()!;
    if (this.v.length) { this.v[0] = lv; this.k[0] = lk; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < this.v.length && this.k[l] < this.k[m]) m = l; if (r < this.v.length && this.k[r] < this.k[m]) m = r; if (m === i) break; [this.v[m], this.v[i]] = [this.v[i], this.v[m]]; [this.k[m], this.k[i]] = [this.k[i], this.k[m]]; i = m; } }
    return out;
  }
}

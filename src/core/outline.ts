// 그림의 윤곽에서 곧은 변을 찾아요 (기준표 다. "그림 아래쪽 윤곽에서 재요")
export interface Pixels { width: number; height: number; data: Uint8Array }

/** x가 1씩 늘어나는 점들에 맞춘 직선 y = k·x + c. from부터 to까지(점의 번호, 둘 다 포함) */
export interface Line { from: number; to: number; k: number; c: number }

/** 점들을 세로로 가장 좁은 띠로 감쌀 때 그 띠의 절반 폭 */
function halfWidth(y: Float64Array, i: number, j: number): number {
  const up: number[] = [], lo: number[] = [], cross = (a: number, b: number, c: number) => (b - a) * (y[c] - y[a]) - (y[b] - y[a]) * (c - a);
  for (let p = i; p <= j; p++) {
    while (up.length > 1 && cross(up[up.length - 2], up[up.length - 1], p) >= 0) up.pop(); up.push(p);
    while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p);
  }
  // 가장 좁은 띠는 볼록 껍질의 변 하나와 나란해요
  let best = Infinity;
  const spread = (k: number) => { let hi = -Infinity, low = Infinity; for (const p of up) hi = Math.max(hi, y[p] - k * p); for (const p of lo) low = Math.min(low, y[p] - k * p); return hi - low; };
  for (const h of [up, lo]) for (let n = 1; n < h.length; n++) best = Math.min(best, spread((y[h[n]] - y[h[n - 1]]) / (h[n] - h[n - 1])));
  return best / 2;
}

/** 구간을 [from, to] 안으로 줄여 직선을 다시 맞춰요 */
export function refit(y: Float64Array, l: Line, from: number, to: number): Line {
  const a = Math.max(l.from, Math.ceil(from)), b = Math.min(l.to, Math.floor(to)); return b - a < 7 ? l : { from: a, to: b, ...leastSquares(y, a, b) };
}

function leastSquares(y: Float64Array, i: number, j: number): { k: number; c: number } {
  const n = j - i + 1, mx = (i + j) / 2; let my = 0, sxy = 0, sxx = 0; for (let p = i; p <= j; p++) my += y[p]; my /= n;
  for (let p = i; p <= j; p++) { sxy += (p - mx) * (y[p] - my); sxx += (p - mx) ** 2; } const k = sxx ? sxy / sxx : 0; return { k, c: my - k * mx };
}

/** 직선에서 tol 넘게 벗어나지 않는, 더 늘릴 수 없는 구간을 모두 찾아요. NaN은 빈 자리예요. 짧은 것은 버려요. */
export function straightRuns(y: Float64Array, tol: number, minLength: number): Line[] {
  const out: Line[] = [], n = y.length; let j = -1, last = -1;
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(y[i])) continue; if (j < i) j = i;
    while (j + 1 < n && !Number.isNaN(y[j + 1]) && halfWidth(y, i, j + 1) <= tol + 1e-9) j++;
    if (j > last && j - i + 1 >= minLength) out.push({ from: i, to: j, ...leastSquares(y, i, j) });
    last = Math.max(last, j);
  }
  return out;
}

export const lengthOf = (l: Line): number => l.to - l.from + 1;

export interface Mask { width: number; height: number; on: Uint8Array }
/** 열마다 가장 아래(또는 위) 테두리의 y. 없는 열은 NaN */
export function columnEdge(m: Mask, side: 'bottom' | 'top'): Float64Array {
  const out = new Float64Array(m.width).fill(NaN);
  for (let x = 0; x < m.width; x++) { if (side === 'bottom') { for (let y = m.height - 1; y >= 0; y--) if (m.on[y * m.width + x]) { out[x] = y + 1; break; } } else for (let y = 0; y < m.height; y++) if (m.on[y * m.width + x]) { out[x] = y; break; } }
  return out;
}
/** 줄마다 가장 왼쪽(또는 오른쪽) 테두리의 x */
export function rowEdge(m: Mask, side: 'left' | 'right'): Float64Array {
  const out = new Float64Array(m.height).fill(NaN);
  for (let y = 0; y < m.height; y++) { if (side === 'right') { for (let x = m.width - 1; x >= 0; x--) if (m.on[y * m.width + x]) { out[y] = x + 1; break; } } else for (let x = 0; x < m.width; x++) if (m.on[y * m.width + x]) { out[y] = x; break; } }
  return out;
}

/** 이어진 덩어리 가운데 가장 큰 것의 share보다 작은 부스러기를 지워요. 지운 점의 수를 돌려줘요. */
export function dropSpecks(m: Mask, share: number): number {
  const { width: w, height: h, on } = m, label = new Int32Array(w * h), sizes = [0], stack: number[] = [];
  for (let s = 0; s < w * h; s++) { if (!on[s] || label[s]) continue; const id = sizes.length; let n = 0; stack.push(s); label[s] = id;
    while (stack.length) { const i = stack.pop()!; n++; const x = i % w, y = (i / w) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, j = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && on[j] && !label[j]) { label[j] = id; stack.push(j); } } } sizes.push(n); }
  const limit = Math.max(...sizes) * share; let gone = 0; for (let i = 0; i < w * h; i++) if (label[i] && sizes[label[i]] < limit) { on[i] = 0; gone++; } return gone;
}

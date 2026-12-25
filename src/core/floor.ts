// 바닥 타일을 깔아 보고 틈, 겹침, 이음새를 재요 (기준표 바)
import { toTile, type Grid, type View } from './coords.ts';
import type { Pixels } from './outline.ts';

export interface Seam { side: string; /** 이음새를 건너는 이웃 픽셀의 차이 평균 (0~255) */ seam: number; /** 안쪽에서 가장 큰 줄의 같은 값 */ worstInside: number; insideMean: number; stands: boolean }
export interface FloorReport {
  verdict: '합격' | '불합격' | '확인 필요';
  /** 옆면이 있어서 그림이 바닥 한 칸보다 높은 타일인가 */
  thick: boolean;
  gap: { pixels: number; percent: number; /** 가장 옅은 점의 투명도 */ thinnest: number };
  overlap: { pixels: number; percent: number } | null;
  seams: Seam[];
}

/** 타일의 한 칸이 화면에서 놓이는 간격 */
const steps = (view: View, W: number, H: number): [[number, number], [number, number]] => (view === 'diamond' ? [[W / 2, H / 2], [-W / 2, H / 2]] : [[W, 0], [0, H]]);

/** 타일을 격자대로 깐 장면에서 되풀이되는 네모 한 조각을 만들어요. 뒤에서 앞으로 덮어 그려요. count는 점마다 칠해진 횟수 */
export function lay(img: Pixels, view: View, W: number, H: number, cells = 1): { w: number; h: number; rgba: Float64Array; count: Uint16Array; ox: number; oy: number } {
  const w = W * cells, h = H * cells, rgba = new Float64Array(w * h * 4), count = new Uint16Array(w * h), [a, b] = steps(view, W, H), ox = view === 'diamond' ? Math.floor((W - img.width) / 2) - W / 2 : 0, oy = H - img.height, n = Math.ceil(Math.max(img.width / W, img.height / H, 1)) + cells + 1, spots: [number, number][] = [];
  for (let i = -n * 2; i <= n * 3; i++) for (let j = -n * 2; j <= n * 3; j++) { const x = i * a[0] + j * b[0] + ox, y = i * a[1] + j * b[1] + oy; if (x + img.width > 0 && y + img.height > 0 && x < w && y < h) spots.push([x, y]); }
  spots.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  for (const [x0, y0] of spots) for (let y = Math.max(0, -y0); y < img.height && y + y0 < h; y++) for (let x = Math.max(0, -x0); x < img.width && x + x0 < w; x++) {
    const s = (y * img.width + x) * 4, k = img.data[s + 3] / 255; if (!k) continue; const i = (y + y0) * w + x + x0, o = i * 4; count[i]++;
    for (let c = 0; c < 3; c++) rgba[o + c] = img.data[s + c] * k + rgba[o + c] * (1 - k); rgba[o + 3] = k + rgba[o + 3] * (1 - k);
  }
  return { w, h, rgba, count, ox, oy };
}

/** flat: 각도 검사에서 다른 격자의 납작한 타일로 나온 그림이면 true. 이때는 키가 커도 두꺼운 타일로 보지 않아요 */
export function checkFloor(img: Pixels, view: View, W: number, H: number, flat = false, source?: Pixels): FloorReport {
  if (view === 'diamond' && (W % 2 || H % 2)) throw new RangeError('마름모 타일의 가로와 세로는 짝수여야 격자에 픽셀 단위로 놓여요');
  const one = lay(img, view, W, H), all = one.w * one.h; let holes = 0, thinnest = 255, twice = 0; for (let i = 0; i < all; i++) { const a = one.rgba[i * 4 + 3] * 255; if (a < 254.5) holes++; thinnest = Math.min(thinnest, Math.round(a)); if (one.count[i] > 1) twice += one.count[i] - 1; }
  const thick = !flat && tallerThan(img, H + (view === 'diamond' ? 1 : 0)), seams = holes || view === 'diamond' && (W < 16 || H < 8) ? [] : source ? squareSeams(source) : seamsOf(img, view, W, H);
  return { verdict: holes ? '불합격' : seams.some(s => s.stands) ? '확인 필요' : '합격', thick, gap: { pixels: holes, percent: holes / all * 100, thinnest }, overlap: thick ? null : { pixels: twice, percent: twice / all * 100 }, seams };
}

/** 불투명한 부분의 높이가 limit보다 큰지. 그림이 큰데 여백만 있는 것은 두꺼운 타일이 아니에요 */
function tallerThan(img: Pixels, limit: number): boolean { let top = img.height, bottom = -1; for (let i = 0; i < img.width * img.height; i++) if (img.data[i * 4 + 3] >= 128) { const y = (i / img.width) | 0; top = Math.min(top, y); bottom = Math.max(bottom, y); } return bottom - top + 1 > limit; }

/** 이음새와 나란한 줄마다, 그 줄을 건너는 이웃 픽셀의 차이를 평균 내요. 이음새도 안쪽 줄도 똑같은 방법으로 재야 견줄 수 있어요 (바3) */
function seamsOf(img: Pixels, view: View, W: number, H: number): Seam[] {
  const cells = 2, L = lay(img, view, W, H, cells), g: Grid = { view, W, H, zPx: 1 }, lines = view === 'diamond' ? [W / 2, W / 2] : [W, H], out: Seam[] = [];
  for (const k of [0, 1] as const) {
    const n = lines[k], sum = new Float64Array(n), many = new Uint32Array(n), across = view === 'diamond' || k === 0 ? [1, 0] : [0, 1];
    const lineOf = (x: number, y: number) => Math.floor(toTile(g, x + 0.5, y + 0.5)[k] * n + 1e-6);
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const X = x + across[0], Y = y + across[1], p = lineOf(x, y), q = lineOf(X, Y); if (p === q) continue; const i = (y * L.w + x) * 4, j = ((Y % L.h) * L.w + (X % L.w)) * 4, line = ((Math.max(p, q) % n) + n) % n;
      sum[line] += (Math.abs(L.rgba[i] - L.rgba[j]) + Math.abs(L.rgba[i + 1] - L.rgba[j + 1]) + Math.abs(L.rgba[i + 2] - L.rgba[j + 2])) / 3; many[line]++;
    }
    const mean = [...sum].map((v, i) => (many[i] ? v / many[i] : 0)), inside = mean.slice(1), worst = Math.max(...inside);
    out.push({ side: view === 'diamond' ? (k ? '왼쪽 위와 오른쪽 아래를 잇는 이음새' : '왼쪽 아래와 오른쪽 위를 잇는 이음새') : k ? '위아래 이음새' : '좌우 이음새', seam: mean[0], worstInside: worst, insideMean: inside.reduce((a, b) => a + b, 0) / inside.length, stands: mean[0] > worst + 1e-9 });
  }
  return out;
}

/** 네모 무늬의 이음새. 마름모로 줄이면 고운 무늬의 이음새가 뭉개져서, 만들기 전의 원본에서 재요. 양 끝 줄의 차이를 안쪽의 이웃한 줄마다의 차이와 견줘요 */
export function squareSeams(src: Pixels): Seam[] {
  const { width: w, height: h, data } = src;
  return ([0, 1] as const).map(k => {
    const n = k ? h : w, m = k ? w : h, mean = new Float64Array(n); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const p = (k ? i * w + j : j * w + i) * 4, q = (k ? ((i + 1) % n) * w + j : j * w + (i + 1) % n) * 4; mean[i] += (Math.abs(data[p] - data[q]) + Math.abs(data[p + 1] - data[q + 1]) + Math.abs(data[p + 2] - data[q + 2])) / 3 / m; }
    const inside = [...mean.slice(0, n - 1)], worst = Math.max(0, ...inside); return { side: k ? '무늬의 위 끝과 아래 끝' : '무늬의 왼쪽 끝과 오른쪽 끝', seam: mean[n - 1], worstInside: worst, insideMean: inside.reduce((a, b) => a + b, 0) / Math.max(1, inside.length), stands: mean[n - 1] > worst + 1e-9 };
  });
}

/** 픽셀의 가운데를 바닥으로 되돌렸을 때 한 칸 안에 드는지 (바4의 마름모 마스크) */
export function insideTile(W: number, H: number, x: number, y: number): boolean { const u = (x + 0.5) / W + (y + 0.5) / H, v = (y + 0.5) / H - (x + 0.5) / W; return u >= 0.5 && u < 1.5 && v >= -0.5 && v < 0.5; }

/** 네모 무늬로 마름모 타일을 만들어요 (바4). 바닥 좌표로 되돌려 읽고, 한 점을 넓이만큼 평균 내요. 무늬의 끝은 반대쪽 끝과 이어서 읽어요 */
export function fromSquare(src: Pixels, W: number, H: number): Pixels {
  const out = { width: W, height: H, data: new Uint8Array(W * H * 4) }, N = Math.min(16, Math.max(4, Math.ceil(src.width / W * 2)));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!insideTile(W, H, x, y)) continue; let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const px = x + (i + 0.5) / N, py = y + (j + 0.5) / N, u = px / W + py / H - 0.5, v = py / H - px / W + 0.5, X = Math.min(src.width - 1, Math.floor((u - Math.floor(u)) * src.width)), Y = Math.min(src.height - 1, Math.floor((v - Math.floor(v)) * src.height)), s = (Y * src.width + X) * 4, q = src.data[s + 3]; r += src.data[s] * q; g += src.data[s + 1] * q; b += src.data[s + 2] * q; a += q; }
    if (a) out.data.set([Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a / N / N)], (y * W + x) * 4);
  }
  return out;
}

// ---- 네모 무늬 손보기 (검수 P37) ----
// 이론: 끝을 반대쪽과 이어 읽는 무늬에서, 무늬를 반만큼 민 것과 가장자리에서 섞으면 양 끝이 이어져요 (Paul Bourke, Tiling Textures on the Plane).
// 가로로 먼저 섞고 그 결과를 세로로 섞으면 네 끝이 모두 정확히 이어져요. 그냥 섞으면 섞인 띠의 무늬가 흐려져서, 둘레 평균에서 벗어난 잔무늬를 줄어든 만큼 키워요 (Heitz, Neyret 2018의 생각을 단순하게 쓴 것).

/** 섞는 띠의 폭: 무늬 한 변의 8분의 1 (임시. 판정에 쓰지 않아요) */
const MEND_BAND = 1 / 8;
/** 둘레와 다른 얼룩으로 볼 값: 둘레 평균과의 차이가 흩어진 정도(MAD)의 5배 (임시. 알림과 메우기에만 써요) */
const SPOT_Z = 5;

export interface Spot { /** [왼쪽, 위, 폭, 높이] 무늬의 픽셀 */ at: [number, number, number, number]; pixels: number; /** 둘레보다 밝으면 +, 어두우면 − */ z: number }

/** 감아 도는 네모 평균 (반지름 r) */
function boxMean(v: Float64Array, w: number, h: number, r: number): Float64Array {
  const n = 2 * r + 1, row = new Float64Array(w * h), out = new Float64Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0; for (let k = -r; k <= r; k++) s += v[y * w + ((k % w) + w) % w]; for (let x = 0; x < w; x++) { row[y * w + x] = s; s += v[y * w + (x + r + 1) % w] - v[y * w + ((x - r) % w + w) % w]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k++) s += row[(((k % h) + h) % h) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / (n * n); s += row[((y + r + 1) % h) * w + x] - row[(((y - r) % h + h) % h) * w + x]; } }
  return out;
}

/** 무늬에서 둘레와 눈에 띄게 다른 얼룩을 찾아요. 그림 구석의 표시(워터마크)나 얼룩이 걸려요. 고른 무늬(풀, 흙, 돌)를 생각하고 만든 것이라, 큰 그림이 있는 무늬에서는 그림이 걸릴 수 있어요 */
export function findSpots(src: Pixels): Spot[] {
  const { width: w, height: h, data } = src, r = Math.max(2, Math.floor(Math.min(w, h) / 64)); if (w < 64 || h < 64) return [];
  const L = new Float64Array(w * h); for (let i = 0; i < w * h; i++) L[i] = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
  const near = boxMean(L, w, h, r), wide = boxMean(L, w, h, 4 * r), d = near.map((v, i) => v - wide[i]);
  const step = Math.max(1, Math.floor(Math.sqrt(w * h / 250000))), some: number[] = []; for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) some.push(d[y * w + x]);
  const mid = (a: number[]) => { a.sort((p, q) => p - q); return a[a.length >> 1]; }, med = mid(some), mad = mid(some.map(v => Math.abs(v - med))) * 1.4826; if (!(mad > 1e-9)) return [];
  const hit = new Int8Array(w * h); for (let i = 0; i < w * h; i++) { const z = (d[i] - med) / mad; hit[i] = z > SPOT_Z ? 1 : z < -SPOT_Z ? -1 : 0; }
  const seen = new Uint8Array(w * h), out: Spot[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!hit[s] || seen[s]) continue; const all = [s]; seen[s] = 1; let x0 = w, y0 = h, x1 = 0, y1 = 0, peak = 0;
    for (let n = 0; n < all.length; n++) { const i = all[n], x = i % w, y = (i / w) | 0, z = (d[i] - med) / mad; if (Math.abs(z) > Math.abs(peak)) peak = z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && hit[j] === hit[s] && !seen[j]) { seen[j] = 1; all.push(j); } }
    // 평균을 낸 네모보다 훨씬 작은 것은 잡음이에요
    if (all.length >= r * r / 4) out.push({ at: [x0, y0, x1 - x0 + 1, y1 - y0 + 1], pixels: all.length, z: +peak.toFixed(1) });
  }
  return out.sort((a, b) => b.pixels - a.pixels);
}

/** 섞는 법: 넓게 본 색(둘레 평균)은 그대로 섞고, 거기서 벗어난 잔무늬만 줄어든 만큼 키워요. 잔무늬까지 그대로 섞으면 섞인 띠가 흐려지고, 넓게 본 색까지 키우면 띠가 얼룩져요 */
function mixer(src: Pixels): (i: number, j: number, k: number, c: number) => number {
  const { width: w, height: h, data } = src, r = Math.max(2, Math.floor(Math.min(w, h) / 64)), low = [0, 1, 2].map(c => { const v = new Float64Array(w * h); for (let i = 0; i < w * h; i++) v[i] = data[i * 4 + c]; return boxMean(v, w, h, r); });
  return (i, j, k, c) => { const a = low[c][i], b = low[c][j], v = k * a + (1 - k) * b + (k * (data[i * 4 + c] - a) + (1 - k) * (data[j * 4 + c] - b)) / Math.sqrt(k * k + (1 - k) * (1 - k)); return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); };
}

/** 얼룩을 무늬의 다른 곳(반만큼 떨어진 곳)으로 덮어요. 가장자리는 부드럽게 섞어요 */
export function patchSpots(src: Pixels, spots: Spot[]): Pixels {
  const { width: w, height: h } = src, out = { width: w, height: h, data: new Uint8Array(src.data) }, pad = Math.max(4, Math.floor(Math.min(w, h) / 64)); if (!spots.length) return out; const mix = mixer(src);
  for (const { at: [sx, sy, sw, sh] } of spots) {
    const x0 = sx - 2 * pad, y0 = sy - 2 * pad, x1 = sx + sw + 2 * pad, y1 = sy + sh + 2 * pad;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const X = ((x % w) + w) % w, Y = ((y % h) + h) % h, edge = Math.min(x - x0 + 0.5, x1 - x - 0.5, y - y0 + 0.5, y1 - y - 0.5), k = Math.min(1, edge / pad), i = Y * w + X, j = ((Y + (h >> 1)) % h) * w + (X + (w >> 1)) % w;
      for (let c = 0; c < 3; c++) out.data[i * 4 + c] = mix(j, i, k, c);
    }
  }
  return out;
}

/** 무늬의 양 끝이 이어지게 만들어요. 가로로 먼저, 그 결과를 세로로 섞어요 */
export function mendSeams(src: Pixels): Pixels {
  let cur = src;
  for (const axis of [0, 1] as const) {
    const { width: w, height: h, data } = cur, n = axis ? h : w, band = Math.max(2, Math.floor(n * MEND_BAND)), mix = mixer(cur), out = { width: w, height: h, data: new Uint8Array(data) };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = axis ? y : x, k = Math.min(1, (t + 0.5) / band, (n - t - 0.5) / band); if (k >= 1) continue;
      const i = y * w + x, j = axis ? ((y + (h >> 1)) % h) * w + x : y * w + (x + (w >> 1)) % w;
      for (let c = 0; c < 3; c++) out.data[i * 4 + c] = mix(i, j, k, c);
    }
    cur = out;
  }
  return cur;
}

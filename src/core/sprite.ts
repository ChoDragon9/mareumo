// 받은 그림을 게임에 넣을 그림으로 만들어요 (기준표 다10): 배경 빼기, 떨어진 조각 빼기, 칸에 맞게 줄이기, 여백 자르기
import { cleanMask, lookAt, type LookResult } from './look.ts';
import type { Pixels } from './outline.ts';

export interface Dropped { /** [왼쪽, 위, 폭, 높이] 원본 그림의 픽셀 */ at: [number, number, number, number]; pixels: number }
export interface Sprite {
  image: Pixels; anchor: [number, number];
  /** 원본에서 몇 배가 됐는지. 1보다 크면 키운 거예요 */
  scale: number;
  /** 가로 칸과 세로 칸으로 따로 잰 배율의 차이 (0.05면 5%) */
  uneven: number;
  dropped: Dropped[];
  /** 물체 속에 갇힌 배경색 자리와, 비웠는지 (다10의 5) */
  holes: { spots: Dropped[]; emptied: boolean };
  /** 배경을 뺀 그림을 같은 배경색 위에 다시 얹었을 때 가장자리가 원본과 다른 정도 (0~255, 채널 평균) */
  backgroundError: number | null;
  /** 만든 그림에서 진한 배경색에 가까운 점의 자리. 수가 많아서 손대지 않았을 때만 적어요 */
  leftover: [number, number][];
  /** 둘레의 색으로 바꾸거나 지운 배경색 점의 수 (검수 P41) */
  cleared: number;
  /** 줄인 뒤의 바닥 칸 수 [x, y]. 원본에서 잰 두 변을 배율만큼 줄인 값이라 바닥 한 칸의 크기와 상관없어요 (검수 P35) */
  cells: [number, number];
}

/** 진한 배경색으로 볼 색값의 차이와, 물체 속 배경색으로 볼 차이 (둘 다 임시) */
const VIVID = 100, HOLE_TOLERANCE = 16;

/** 바닥 크기 footprint(칸)에 맞춘 그림을 만들어요. r은 이 그림을 잰 결과(기준점과 칸 수가 있어야 해요) */
export function makeSprite(img: Pixels, r: LookResult, footprint: number[], W: number, H: number, holes?: 'empty' | 'keep'): Sprite {
  const { width: w, height: h, data } = img; let [ax, ay] = r.anchor!, armL = r.cells![0] * W / 2, armR = r.cells![1] * W / 2; const fit = () => (footprint[0] + footprint[1]) * W / 2 / (armL + armR); let scale = fit();
  const { mask, color } = cleanMask(img), on = mask.on;

  const found = emptyHoles(img, on, color, holes, armL + armR);

  // 이어진 덩어리로 나눠서, 가장 큰 것이 아니면서 상자의 화면 윤곽 밖에 있는 것을 빼요
  const label = new Int32Array(w * h), parts: { n: number; x0: number; y0: number; x1: number; y1: number; inside: boolean }[] = [{ n: 0, x0: 0, y0: 0, x1: 0, y1: 0, inside: false }], roof = topOf(on, w);
  const reach = footprint[2] ? ay - (footprint[0] + footprint[1]) * H / 2 / scale - footprint[2] * (W / Math.SQRT2 * Math.sqrt(1 - (H / W) ** 2)) / scale : roof, slack = 2 / scale;
  const inBox = (x: number, y: number): boolean => { const dx = x - ax; if (dx < -armL - slack || dx > armR + slack) return false; const low = ay - Math.abs(dx) * H / W; return y <= low + slack && y >= Math.min(reach, roof) - slack; };
  for (let s = 0; s < w * h; s++) {
    if (!on[s] || label[s]) continue; const id = parts.length, p = { n: 0, x0: w, y0: h, x1: 0, y1: 0, inside: false }, stack = [s]; label[s] = id;
    while (stack.length) { const i = stack.pop()!, x = i % w, y = (i / w) | 0; p.n++; p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y); if (!p.inside && inBox(x, y)) p.inside = true; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, j = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && on[j] && !label[j]) { label[j] = id; stack.push(j); } } }
    parts.push(p);
  }
  let main = 1; for (let i = 2; i < parts.length; i++) if (parts[i].n > parts[main].n) main = i;
  const keep = parts.map((p, i) => i === main || (i > 0 && p.inside)), dropped = parts.flatMap((p, i): Dropped[] => (i && !keep[i] ? [{ at: [p.x0, p.y0, p.x1 - p.x0 + 1, p.y1 - p.y0 + 1], pixels: p.n }] : [])).sort((a, b) => b.pixels - a.pixels);
  for (let i = 0; i < w * h; i++) if (on[i] && !keep[label[i]]) on[i] = 0;

  const { cut, backgroundError } = cutOut(img, on, color, armL + armR);

  // 번진 가장자리를 덜어 낸 그림으로 바닥 변을 다시 재서 배율을 정해요. 반투명한 가장자리가 그림자로 읽히지 않게 반을 넘는 점만 봐요 (검수 P35)
  const again = lookAt(hard(cut), W, H, 'floor'); if (again.anchor && again.cells) { [ax, ay] = again.anchor; armL = again.cells[0] * W / 2; armR = again.cells[1] * W / 2; scale = fit(); }
  const kl = footprint[0] * W / 2 / armL, kr = footprint[1] * W / 2 / armR;

  // 기준점이 정수 픽셀에 오도록 옮겨서 줄여요. 그래야 게임에서 반 픽셀씩 흐려지지 않아요
  let x0 = w, y0 = h, x1 = 0, y1 = 0; for (let i = 0; i < w * h; i++) if (cut.data[i * 4 + 3]) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  const ox = Math.max(0, Math.ceil((ax - x0) * scale - 1e-6)), oy = Math.max(0, Math.ceil((ay - y0) * scale - 1e-6)), W2 = Math.max(1, ox + Math.ceil((x1 - ax) * scale - 1e-6)), H2 = Math.max(1, oy + Math.max(0, Math.ceil((y1 - ay) * scale - 1e-6)));
  return trim({ image: areaScale(cut, W2, H2, scale, ax - ox / scale, ay - oy / scale), anchor: [ox, oy], scale, uneven: Math.max(kl, kr) / Math.min(kl, kr) - 1, dropped, holes: found, backgroundError, leftover: [], cleared: 0, cells: [armL * scale / (W / 2), armR * scale / (W / 2)] }, color);
}

/** 물체 속에 갇힌 배경색: 뚫린 곳인지 칠한 곳인지 계산으로는 몰라요. 물체에 잘 안 쓰는 진한 색이면 비우고, 아니면 둬요. wide는 물체의 폭(px) */
export function emptyHoles(img: Pixels, on: Uint8Array, color: number[] | null, holes: 'empty' | 'keep' | undefined, wide: number): Sprite['holes'] {
  const { width: w, height: h, data } = img, found: Sprite['holes'] = { spots: [], emptied: false }; if (!color) return found;
  found.emptied = holes ? holes === 'empty' : Math.max(...color) - Math.min(...color) >= VIVID; const like = (i: number) => on[i] === 1 && [0, 1, 2].every(k => Math.abs(data[i * 4 + k] - color[k]) <= HOLE_TOLERANCE), seen = new Uint8Array(w * h), least = Math.max(16, (wide / 128) ** 2);
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !like(s)) continue; const all = [s]; seen[s] = 1; let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let n = 0; n < all.length; n++) { const i = all[n], x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j] && like(j)) { seen[j] = 1; all.push(j); } }
    if (all.length < least) continue; found.spots.push({ at: [x0, y0, x1 - x0 + 1, y1 - y0 + 1], pixels: all.length }); if (found.emptied) for (const i of all) on[i] = 0;
  }
  found.spots.sort((a, b) => b.pixels - a.pixels); return found;
}

/** 남길 점(on)만 오려 내요. 배경색이 있으면 가장자리에 섞인 배경색을 덜어 내고, 같은 배경 위에 다시 얹었을 때 원본과 얼마나 다른지도 재요 */
export function cutOut(img: Pixels, on: Uint8Array, color: number[] | null, wide: number): { cut: Pixels; backgroundError: number | null } {
  const { width: w, height: h, data } = img, cut = color ? unmix(img, on, color, Math.max(2, Math.ceil(3 * wide / 256))) : { width: w, height: h, data: new Uint8Array(data) };
  if (!color) { const near = grow(on, w, h, 2); for (let i = 0; i < w * h; i++) if (!near[i]) cut.data.fill(0, i * 4, i * 4 + 4); return { cut, backgroundError: null }; }
  let sum = 0, n = 0; const near = grow(on, w, h, 3); for (let i = 0; i < w * h; i++) if (near[i] && cut.data[i * 4 + 3] < 255) { const a = cut.data[i * 4 + 3] / 255; for (let k = 0; k < 3; k++) { sum += Math.abs(cut.data[i * 4 + k] * a + color[k] * (1 - a) - data[i * 4 + k]); n++; } }
  return { cut, backgroundError: n ? sum / n : 0 };
}

function topOf(on: Uint8Array, w: number): number { const i = on.indexOf(1); return i < 0 ? 0 : (i / w) | 0; }
function grow(on: Uint8Array, w: number, h: number, r: number): Uint8Array { let a = on; for (let n = 0; n < r; n++) { const b = new Uint8Array(a); for (let i = 0; i < w * h; i++) if (a[i]) { const x = i % w; if (x) b[i - 1] = 1; if (x < w - 1) b[i + 1] = 1; if (i >= w) b[i - w] = 1; if (i + w < w * h) b[i + w] = 1; } a = b; } return a; }

/** 가장자리의 점은 물체 색과 배경색이 섞여 있어요. 배경색에서 같은 쪽으로 가장 멀리 있는 둘레의 점을 물체 색으로 보고, 얼마나 섞였는지 구해서 배경색을 덜어 내요. */
function unmix(img: Pixels, on: Uint8Array, B: number[], band: number): Pixels {
  const { width: w, height: h, data } = img, out = { width: w, height: h, data: new Uint8Array(w * h * 4) }, off = on.map(v => 1 - v) as Uint8Array, rim = grow(off, w, h, band), near = grow(on, w, h, 1), R = band + 1, mean = (B[0] + B[1] + B[2]) / 3, hue = B.map(v => v - mean), strong = Math.hypot(...hue), vivid = Math.max(...B) - Math.min(...B) >= VIVID, tint = (r: number, g: number, b: number) => (r * hue[0] + g * hue[1] + b * hue[2]) / strong;
  for (let i = 0; i < w * h; i++) {
    if (!near[i]) continue; const o = i * 4; if (on[i] && !rim[i]) { out.data.set([data[o], data[o + 1], data[o + 2], 255], o); continue; }
    const d0 = data[o] - B[0], d1 = data[o + 1] - B[1], d2 = data[o + 2] - B[2], len = Math.hypot(d0, d1, d2); if (len < 3) continue;
    const x = i % w, y = (i / w) | 0, like = len < 40 ? 0.9 : 0.97; let far = len, inner = 0, count = 0;
    for (let Y = Math.max(0, y - R); Y <= Math.min(h - 1, y + R); Y++) for (let X = Math.max(0, x - R); X <= Math.min(w - 1, x + R); X++) { const j = Y * w + X; if (!on[j]) continue; const q = j * 4, e0 = data[q] - B[0], e1 = data[q + 1] - B[1], e2 = data[q + 2] - B[2]; if (vivid && !rim[j]) { inner += tint(data[q], data[q + 1], data[q + 2]); count++; } const dot = (e0 * d0 + e1 * d1 + e2 * d2) / len; if (dot > far && dot >= like * Math.hypot(e0, e1, e2)) far = dot; }
    let a = len / far; if (a > 0.93) a = 1; if (a < 0.02) continue;
    // 배경 위에 다시 얹으면 원본과 같아지도록 색을 되돌려요
    const c = [0, 1, 2].map(k => (data[o + k] - (1 - a) * B[k]) / a);
    // JPEG는 색을 뭉개서 배경색이 물체 안쪽까지 배어들어요. 안쪽보다 배경색 쪽으로 치우친 만큼 덜어 내요
    if (count) { const over = tint(c[0], c[1], c[2]) - inner / count; if (over > 0) for (let k = 0; k < 3; k++) c[k] -= over * hue[k] / strong; }
    for (let k = 0; k < 3; k++) out.data[o + k] = Math.round(Math.min(255, Math.max(0, c[k]))); out.data[o + 3] = Math.round(a * 255);
  }
  return out;
}

/** 넓이로 평균 내며 줄여요. 새 그림의 (0, 0)이 원본의 (x0, y0)이에요. 투명한 점의 색은 섞지 않아요. */
export function areaScale(src: Pixels, width: number, height: number, k: number, x0: number, y0: number): Pixels {
  const out = { width, height, data: new Uint8Array(width * height * 4) }, s = 1 / k, wide = Math.max(1, s), all = wide * wide;
  // 키울 때는 가장 가까운 점을 중심으로 한 픽셀 넓이를 평균 내요 (부드럽게 이어짐)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const cx = x0 + (x + 0.5) * s, cy = y0 + (y + 0.5) * s, a0 = cx - wide / 2, b0 = cy - wide / 2, a1 = a0 + wide, b1 = b0 + wide; let r = 0, g = 0, b = 0, a = 0;
    for (let Y = Math.max(0, Math.floor(b0)); Y < Math.min(src.height, Math.ceil(b1)); Y++) { const wy = Math.min(b1, Y + 1) - Math.max(b0, Y); if (wy <= 0) continue; for (let X = Math.max(0, Math.floor(a0)); X < Math.min(src.width, Math.ceil(a1)); X++) { const wx = Math.min(a1, X + 1) - Math.max(a0, X); if (wx <= 0) continue; const i = (Y * src.width + X) * 4, q = wx * wy * src.data[i + 3]; if (!q) continue; r += src.data[i] * q; g += src.data[i + 1] * q; b += src.data[i + 2] * q; a += q; } }
    if (a > 0) { const o = (y * width + x) * 4; out.data[o] = Math.round(r / a); out.data[o + 1] = Math.round(g / a); out.data[o + 2] = Math.round(b / a); out.data[o + 3] = Math.round(a / all); }
  }
  return out;
}

/** 남은 배경색 점을 고쳐도 되는 한도: 불투명한 점의 0.2%와 8개 가운데 큰 쪽 (임시). 이보다 많으면 물체가 배경과 비슷한 색일 수 있어서 손대지 않아요 */
const CLEAR_SHARE = 0.002, CLEAR_LEAST = 8;

/** 줄이고 나서 완전히 투명해진 가장자리 줄을 자르고, 배경색이 남은 점을 찾아요. 몇 개뿐이면 둘레의 물체 색으로 바꾸고, 둘레에 물체가 없으면 지워요 (검수 P41) */
export function trim(s: Sprite, color: number[] | null): Sprite {
  let done = cropEmpty(s); if (!color || Math.max(...color) - Math.min(...color) < VIVID) return done;
  // 거의 투명한 점(64 아래)이 배경색 그대로면 지워요. 둘레의 색을 가져올 것 없이 안 보이게 하면 돼요 (검수 8)
  let faint = 0; { const d = done.image.data; for (let o = 0; o < d.length; o += 4) if (d[o + 3] > 0 && d[o + 3] < 64 && [0, 1, 2].every(k => Math.abs(d[o + k] - color[k]) <= HOLE_TOLERANCE)) { d.fill(0, o, o + 4); faint++; } }
  if (faint) { done = cropEmpty(done); done.cleared = faint; }
  const { width: w, height: h, data } = done.image;
  // 배경색 쪽으로 치우친 정도가 배경색의 절반을 넘는 점
  const mean = (color[0] + color[1] + color[2]) / 3, hue = color.map(v => v - mean), full = hue.reduce((a, v) => a + v * v, 0), like = new Uint8Array(w * h), found: number[] = []; let opaque = 0;
  for (let i = 0; i < w * h; i++) { const o = i * 4; if (data[o + 3] >= 64) { opaque++; if (data[o] * hue[0] + data[o + 1] * hue[1] + data[o + 2] * hue[2] > full * 0.4) { like[i] = 1; found.push(i); } } }
  if (!found.length || found.length > Math.max(CLEAR_LEAST, opaque * CLEAR_SHARE)) { for (const i of found) done.leftover.push([i % w, Math.floor(i / w)]); return done; }
  const fixed = new Uint8Array(data);
  for (const i of found) {
    const x = i % w, y = (i / w) | 0, c = [0, 0, 0]; let all = 0;
    for (let Y = Math.max(0, y - 2); Y <= Math.min(h - 1, y + 2); Y++) for (let X = Math.max(0, x - 2); X <= Math.min(w - 1, x + 2); X++) { const j = Y * w + X, a = data[j * 4 + 3]; if (like[j] || a < 64) continue; all += a; for (let k = 0; k < 3; k++) c[k] += data[j * 4 + k] * a; }
    if (all) for (let k = 0; k < 3; k++) fixed[i * 4 + k] = Math.round(c[k] / all); else fixed.fill(0, i * 4, i * 4 + 4);
  }
  data.set(fixed); done.cleared = faint + found.length; return cropEmpty(done);
}
function cropEmpty(s: Sprite): Sprite {
  const { width: w, height: h, data } = s.image; let x0 = w, y0 = h, x1 = 0, y1 = 0; for (let i = 0; i < w * h; i++) if (data[i * 4 + 3]) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  if (x1 <= x0) return s; const image = { width: x1 - x0, height: y1 - y0, data: new Uint8Array((x1 - x0) * (y1 - y0) * 4) }; for (let y = y0; y < y1; y++) image.data.set(data.subarray((y * w + x0) * 4, (y * w + x1) * 4), (y - y0) * image.width * 4); return { ...s, image, anchor: [s.anchor[0] - x0, s.anchor[1] - y0] };
}

/** 반투명한 점을 없앤 그림. 만든 그림을 다시 잴 때 써요. 줄이면서 생긴 부드러운 가장자리를 그림자로 잘못 읽지 않게요 (검수 P35) */
export function hard(img: Pixels, opaque = 128): Pixels { const data = new Uint8Array(img.data); for (let i = 3; i < data.length; i += 4) data[i] = data[i] >= opaque ? 255 : 0; return { width: img.width, height: img.height, data }; }

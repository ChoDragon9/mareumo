// 그림 배경 진단 (기준표 바). 타일 격자가 없는 일러스트 배경도 "판정 못 함"으로 멈추지 않고
// 밝기 범위, 글자 대비(WCAG 2.x), 지평선, 색온도(McCamy 1992), 주인공 읽기를 재요.
// 출처가 있는 수치(WCAG 4.5:1·3:1, Rec.709, McCamy)와 임시 값(나머지)을 나눠요.
import type { Pixels } from './outline.ts';

export interface PaintedOptions {
  /** 주인공이 서는 자리, 그림 비율 [x0, y0, x1, y1]. 없으면 아래 가운데 0.2~0.8 × 0.52~0.92 */
  subject?: [number, number, number, number];
  /** 글자·버튼이 올라가는 띠, 그림 비율. 없으면 위 12% */
  safe?: [number, number, number, number];
  /** 그 띠에 올라가는 글자의 상대 휘도(L). 없으면 0.86 (#F5EFE2 밝은 글자) */
  textLuminance?: number;
}

export interface PaintedReport {
  verdict: '합격' | '불합격' | '확인 필요';
  width: number; height: number;
  luminance: { p02: number; p50: number; p98: number; mean: number; range: number; clippedDark: number; clippedBright: number };
  contrast: { rms: number; safe: { rect: [number, number, number, number]; textLuminance: number; median: number; worst: number; worstAt: [number, number]; largeTextOK: boolean; normalTextOK: boolean } };
  horizon: { found: boolean; y: number | null; percentHeight: number | null; straightness: number | null; edge: '위가 밝음' | '아래가 밝음' | '없음'; thirds: boolean; center: boolean };
  temperature: { kelvin: number; label: string; inRange: boolean; rgb: [number, number, number]; x: number; y: number };
  subject: { rect: [number, number, number, number]; edge: number; localContrast: number; michelson: number; figureGround: number; score: number; level: '약함' | '보통' | '뚜렷함' };
  grid: { cols: number; rows: number; cell: number; /** 칸마다 p90/p10 밝기 대비 */ contrast: number[] };
  thresholds: { normalText: number; largeText: number; clipped: number; flatRange: number; edge: number; local: number; fg: number };
  warnings: string[];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** sRGB 8비트 → 선형 0~1 (WCAG 2.x 정의) */
const lin = (c: number): number => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
/** sRGB 8비트 → sRGB 휘도 0~255 (Rec.709 계수) */
const luma8 = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export const contrastRatio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** 그림 비율 [x0,y0,x1,y1]을 픽셀 네모로 바꿔요 */
const rectPx = (r: [number, number, number, number], w: number, h: number): [number, number, number, number] => {
  const a = Math.max(0, Math.min(w, Math.round(r[0] * w))), b = Math.max(0, Math.min(h, Math.round(r[1] * h)));
  return [a, b, Math.max(a + 1, Math.min(w, Math.round(r[2] * w))), Math.max(b + 1, Math.min(h, Math.round(r[3] * h)))];
};
const percentile = (sorted: number[], p: number): number => { if (!sorted.length) return 0; const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };

/** 출처가 있는 문턱값 */
export const WCAG_NORMAL = 4.5;   // WCAG 2.2 SC 1.4.3 AA 보통 글자
export const WCAG_LARGE = 3.0;    // WCAG 2.2 SC 1.4.3 AA 큰 글자, SC 1.4.11 비문자
/** 출처가 없는 임시 문턱값. 판정의 '불합격'에는 쓰지 않아요 */
const CLIPPED = 0.15, FLAT_RANGE = 0.22, EDGE_WEAK = 0.035, LOCAL_WEAK = 0.02, FG_WEAK = 1.25;

export function diagnosePainted(img: Pixels, o: PaintedOptions = {}): PaintedReport {
  const { width: w, height: h, data } = img, n = w * h;
  const L = new Float32Array(n), Y8 = new Float32Array(n); // L: 상대 휘도(WCAG), Y8: sRGB 휘도 0~255
  let sumR = 0, sumG = 0, sumB = 0, ySum = 0, dark = 0, bright = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3] / 255;
    // 투명한 점은 검정으로 세지 않고 비율에서 빼요
    if (a < 0.5) { L[i] = NaN; Y8[i] = NaN; continue; }
    const lr = lin(r), lg = lin(g), lb = lin(b);
    L[i] = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    Y8[i] = luma8(r, g, b); ySum += Y8[i]; sumR += r; sumG += g; sumB += b;
    if (Y8[i] < 6) dark++; if (Y8[i] > 250) bright++;
  }
  const solid = Array.from(L).filter(v => !Number.isNaN(v)).sort((a, b) => a - b), m = solid.length || 1;
  const p02 = percentile(solid, 0.02), p50 = percentile(solid, 0.5), p98 = percentile(solid, 0.98);
  const meanL = solid.reduce((a, v) => a + v, 0) / m, sd = Math.sqrt(solid.reduce((a, v) => a + (v - meanL) ** 2, 0) / m);
  const luminance = { p02: +p02.toFixed(3), p50: +p50.toFixed(3), p98: +p98.toFixed(3), mean: +meanL.toFixed(3), range: +(p98 - p02).toFixed(3), clippedDark: +(dark / m).toFixed(4), clippedBright: +(bright / m).toFixed(4) };

  // ---- 글자 대비: 안전 띠(safe) 안에서 밝은 배경(상위 10%)이 가장 나쁜 자리 ----
  const safeR = rectPx(o.safe ?? [0, 0, 1, 0.12], w, h), textL = o.textLuminance ?? 0.86, sL: number[] = [];
  for (let y = safeR[1]; y < safeR[3]; y++) for (let x = safeR[0]; x < safeR[2]; x++) { const v = L[y * w + x]; if (!Number.isNaN(v)) sL.push(v); }
  sL.sort((a, b) => a - b);
  const med = percentile(sL, 0.5), worstL = percentile(sL, 0.9);
  // 가장 나쁜(대비가 낮은) 자리 찾기: 8×8 칸으로 나눠 p90 휘도가 가장 높은 칸
  let worstAt: [number, number] = [safeR[0], safeR[1]], worst = contrastRatio(textL, worstL);
  { const cw = Math.max(1, Math.ceil((safeR[2] - safeR[0]) / 8)), ch = Math.max(1, Math.ceil((safeR[3] - safeR[1]) / 8));
    for (let cy = safeR[1]; cy < safeR[3]; cy += ch) for (let cx = safeR[0]; cx < safeR[2]; cx += cw) {
      const cellL: number[] = []; for (let y = cy; y < Math.min(safeR[3], cy + ch); y++) for (let x = cx; x < Math.min(safeR[2], cx + cw); x++) { const v = L[y * w + x]; if (!Number.isNaN(v)) cellL.push(v); }
      if (!cellL.length) continue; cellL.sort((a, b) => a - b); const cr = contrastRatio(textL, percentile(cellL, 0.9));
      if (cr < worst - 1e-9) { worst = cr; worstAt = [Math.round((cx + Math.min(safeR[2], cx + cw)) / 2), Math.round((cy + Math.min(safeR[3], cy + ch)) / 2)]; }
    } }
  const safeCr = { rect: safeR, textLuminance: textL, median: +contrastRatio(textL, med).toFixed(2), worst: +worst.toFixed(2), worstAt, largeTextOK: worst >= WCAG_LARGE, normalTextOK: worst >= WCAG_NORMAL };

  // ---- 지평선: 열마다 세로 밝기 변화가 가장 큰 줄 ----
  const sw = Math.min(w, 160), sh = Math.max(8, Math.round(h * sw / w)), small = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { let s = 0, k = 0; const X0 = Math.floor(x * w / sw), X1 = Math.max(X0 + 1, Math.floor((x + 1) * w / sw)), Y0 = Math.floor(y * h / sh), Y1 = Math.max(Y0 + 1, Math.floor((y + 1) * h / sh)); for (let Y = Y0; Y < Y1; Y++) for (let X = X0; X < X1; X++) { const v = Y8[Y * w + X]; if (!Number.isNaN(v)) { s += v; k++; } } small[y * sw + x] = k ? s / k : 0; }
  const vert = new Float32Array(sw * sh), ys: { x: number; y: number; g: number }[] = [];
  for (let x = 0; x < sw; x++) for (let y = 1; y < sh - 1; y++) vert[y * sw + x] = (small[(y + 1) * sw + x] - small[(y - 1) * sw + x]) / 2;
  const yLo = Math.floor(sh * 0.08), yHi = Math.max(yLo + 2, Math.floor(sh * 0.78));
  for (let x = 2; x < sw - 2; x++) {
    let best = 0, by = -1, bg = 0, s = 0, k = 0; // 5칸 가로 평균으로 잡음을 줄여요
    for (let y = yLo; y <= Math.min(sh - 2, yHi); y++) { const g = (vert[y * sw + x - 2] + vert[y * sw + x - 1] + vert[y * sw + x] + vert[y * sw + x + 1] + vert[y * sw + x + 2]) / 5; if (Math.abs(g) > best) { best = Math.abs(g); by = y; bg = g; } s += Math.abs(g); k++; }
    if (by >= 0 && best > Math.max(2.5, (s / Math.max(1, k)) * 2.2)) ys.push({ x, y: by / sh, g: bg });
  }
  let horizon: PaintedReport['horizon'] = { found: false, y: null, percentHeight: null, straightness: null, edge: '없음', thirds: false, center: false };
  if (ys.length >= sw * 0.35) {
    const yy = ys.map(v => v.y).sort((a, b) => a - b), medY = percentile(yy, 0.5), keep = ys.filter(v => Math.abs(v.y - medY) <= 0.1), kyy = keep.map(v => v.y).sort((a, b) => a - b);
    if (keep.length >= sw * 0.25) {
      const hy = percentile(kyy, 0.5), mad = percentile(kyy.map(v => Math.abs(v - hy)).sort((a, b) => a - b), 0.5), gSign = keep.reduce((a, v) => a + Math.sign(v.g), 0) / keep.length;
      horizon = { found: true, y: +hy.toFixed(4), percentHeight: +(hy * 100).toFixed(1), straightness: +mad.toFixed(4), edge: gSign > 0 ? '아래가 밝음' : '위가 밝음', thirds: Math.abs(hy - 1 / 3) <= 0.06 || Math.abs(hy - 2 / 3) <= 0.06, center: hy > 0.42 && hy < 0.58 };
    }
  }

  // ---- 색온도: 평균 선형 RGB → XYZ(D65) → xy → McCamy(1992) ----
  const mr = sumR / m, mg = sumG / m, mb = sumB / m, lr = lin(mr), lg = lin(mg), lb = lin(mb);
  const X = 0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb, Yc = 0.2126729 * lr + 0.7151522 * lg + 0.0721750 * lb, Z = 0.0193339 * lr + 0.1191920 * lg + 0.9503041 * lb;
  const cx = X / (X + Yc + Z || 1), cy = Yc / (X + Yc + Z || 1), nn = (cx - 0.3320) / (0.1858 - cy || 1e-9), cctRaw = 449 * nn ** 3 + 3525 * nn ** 2 + 6823.3 * nn + 5520.33;
  const inRange = Number.isFinite(cctRaw) && cctRaw >= 2856 && cctRaw <= 6504, kelvin = Math.round(Math.min(12000, Math.max(1500, Number.isFinite(cctRaw) ? cctRaw : 6504)));
  const temperature = { kelvin, label: kelvin < 3200 ? '촛불처럼 따뜻함' : kelvin < 4500 ? '따뜻함' : kelvin < 5800 ? '중간' : kelvin < 7000 ? '서늘함' : '푸름', inRange, rgb: [Math.round(mr), Math.round(mg), Math.round(mb)] as [number, number, number], x: +cx.toFixed(4), y: +cy.toFixed(4) };

  // ---- 주인공 읽기 ----
  const subR = rectPx(o.subject ?? [0.2, 0.52, 0.8, 0.92], w, h), sub = { x0: subR[0], y0: subR[1], x1: subR[2], y1: subR[3] };
  const inSub = (x: number, y: number) => x >= sub.x0 && x < sub.x1 && y >= sub.y0 && y < sub.y1;
  const subL: number[] = [], ringL: number[] = []; let edgeSum = 0, edgeN = 0, lcSum = 0, lcN = 0;
  const padX = Math.max(4, Math.round((sub.x1 - sub.x0) * 0.22)), padY = Math.max(4, Math.round((sub.y1 - sub.y0) * 0.22));
  const scr = (x: number, y: number): number => { const X = Math.min(w - 1, Math.max(0, x)), Y = Math.min(h - 1, Math.max(0, y)); const v = Y8[Y * w + X]; return Number.isNaN(v) ? 0 : v; };
  for (let y = Math.max(1, sub.y0 - padY); y < Math.min(h - 1, sub.y1 + padY); y++) for (let x = Math.max(1, sub.x0 - padX); x < Math.min(w - 1, sub.x1 + padX); x++) {
    const v = Y8[y * w + x]; if (Number.isNaN(v)) continue;
    if (!inSub(x, y)) { if (x < sub.x0 || x >= sub.x1 || y < sub.y0 || y >= sub.y1) ringL.push(L[y * w + x]); continue; }
    subL.push(L[y * w + x]);
    const gx = -scr(x - 1, y - 1) - 2 * scr(x - 1, y) - scr(x - 1, y + 1) + scr(x + 1, y - 1) + 2 * scr(x + 1, y) + scr(x + 1, y + 1), gy = -scr(x - 1, y - 1) - 2 * scr(x, y - 1) - scr(x + 1, y - 1) + scr(x - 1, y + 1) + 2 * scr(x, y + 1) + scr(x + 1, y + 1);
    edgeSum += Math.hypot(gx, gy) / 1020; edgeN++; // Sobel 최대값(4×255≈1020)으로 나눔
    let mean = 0, k = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { mean += scr(x + dx, y + dy); k++; } mean /= k; lcSum += Math.abs(v - mean) / 255; lcN++;
  }
  subL.sort((a, b) => a - b); ringL.sort((a, b) => a - b);
  const edge = edgeN ? edgeSum / edgeN : 0, localContrast = lcN ? lcSum / lcN : 0;
  const s05 = percentile(subL, 0.05), s95 = percentile(subL, 0.95), michelson = (s95 - s05) / (s95 + s05 + 1e-6);
  const fg = ringL.length ? contrastRatio(percentile(subL, 0.5), percentile(ringL, 0.5)) : 1;
  const score = +(0.4 * clamp01(edge / (EDGE_WEAK * 2)) + 0.3 * clamp01(localContrast / (LOCAL_WEAK * 2)) + 0.3 * clamp01((fg - 1) / 2)).toFixed(3);
  const level: PaintedReport['subject']['level'] = score < 0.45 ? '약함' : score < 0.7 ? '보통' : '뚜렷함';
  const subject = { rect: subR, edge: +edge.toFixed(4), localContrast: +localContrast.toFixed(4), michelson: +michelson.toFixed(3), figureGround: +fg.toFixed(2), score, level };

  // ---- 칸마다 밝기 대비 (덮어 그리는 그림과 JSON) ----
  const cols = 12, rows = Math.max(4, Math.round(12 * h / w)), cell = Math.min(w, h) / 12 | 0 || 1, gridCr: number[] = [];
  for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
    const x0 = Math.floor(gx * w / cols), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * w / cols)), y0 = Math.floor(gy * h / rows), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * h / rows)), q: number[] = [];
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const v = L[y * w + x]; if (!Number.isNaN(v)) q.push(v); }
    q.sort((a, b) => a - b); gridCr.push(q.length ? +contrastRatio(percentile(q, 0.9), percentile(q, 0.1)).toFixed(2) : 0);
  }

  const warnings: string[] = [];
  if (!safeCr.largeTextOK) warnings.push(`안전 띠(${Math.round((safeR[2] - safeR[0]) / w * 100)}%×${Math.round((safeR[3] - safeR[1]) / h * 100)}%)에 밝은 글자(휘도 ${textL})를 올리면 가장 밝은 자리와의 대비가 ${safeCr.worst}:1밖에 안 돼요. WCAG는 큰 글자·비문자에 ${WCAG_LARGE}:1, 보통 글자에 ${WCAG_NORMAL}:1을 요구해요. 어두운 스크림이나 글자 테두리를 깔아 주세요`);
  else if (!safeCr.normalTextOK) warnings.push(`안전 띠의 가장 밝은 자리와 글자 대비가 ${safeCr.worst}:1이에요. 큰 글자(${WCAG_LARGE}:1)는 되지만 보통 글자(${WCAG_NORMAL}:1)에는 모자라요 (WCAG 2.2 1.4.3)`);
  if (luminance.range < FLAT_RANGE) warnings.push(`밝기 범위(p02~p98)가 ${luminance.range}로 좁아요. 그림이 납작해 보일 수 있어요 (${FLAT_RANGE} 미만은 임시 기준)`);
  if (luminance.clippedDark > CLIPPED) warnings.push(`아주 어두워 아무것도 안 보이는 점이 ${(luminance.clippedDark * 100).toFixed(1)}%예요 (${CLIPPED * 100}% 초과는 임시 기준)`);
  if (luminance.clippedBright > CLIPPED) warnings.push(`하얗게 날아간 점이 ${(luminance.clippedBright * 100).toFixed(1)}%예요 (${CLIPPED * 100}% 초과는 임시 기준)`);
  if (edge < EDGE_WEAK && localContrast < LOCAL_WEAK) warnings.push(`주인공 자리(${subR.join(', ')})의 윤곽(가장자리 ${edge.toFixed(3)})과 부분 대비(${localContrast.toFixed(3)})가 약해요. 캐릭터가 배경에 묻혀 보일 수 있어요 (임시 기준)`);
  if (fg < FG_WEAK) warnings.push(`주인공 자리와 둘레의 밝기 대비가 ${fg.toFixed(2)}:1로 낮아요. 캐릭터와 바닥이 붙어 보일 수 있어요 (임시 기준)`);
  if (horizon.found && horizon.center) warnings.push(`지평선이 세로 ${horizon.percentHeight}%로 한가운데 가까워요. 위아래를 1/3이나 2/3로 나누는 구성이 보통 더 자연스러워요 (구도 지침이라 판정에는 쓰지 않아요)`);
  if (!horizon.found) warnings.push('가로로 뻗은 지평선을 찾지 못했어요. 벽이나 건물이 화면을 다 채우는 그림이면 괜찮아요');
  if (!inRange) warnings.push(`색온도 ${kelvin}K는 McCamy(1992) 근사가 잘 맞는 2856~6504K 밖이에요. 참고값으로만 봐 주세요`);

  const fail = !safeCr.largeTextOK, confirm = !safeCr.normalTextOK || warnings.length > 0;
  return { verdict: fail ? '불합격' : confirm ? '확인 필요' : '합격', width: w, height: h, luminance, contrast: { rms: +sd.toFixed(4), safe: safeCr }, horizon, temperature, subject, grid: { cols, rows, cell, contrast: gridCr }, thresholds: { normalText: WCAG_NORMAL, largeText: WCAG_LARGE, clipped: CLIPPED, flatRange: FLAT_RANGE, edge: EDGE_WEAK, local: LOCAL_WEAK, fg: FG_WEAK }, warnings };
}

/** 덮어 그리는 그림(painted.png)에 쓰는 값: 히스토그램 64칸 */
export function lumaHistogram(img: Pixels): number[] {
  const h = new Array<number>(64).fill(0); for (let i = 0; i < img.width * img.height; i++) { const a = img.data[i * 4 + 3]; if (a < 128) continue; const y = luma8(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]); h[Math.min(63, Math.floor(y / 4))]++; } return h;
}

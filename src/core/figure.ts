// 세워 두는 그림(사람, 나무, 통)을 게임에 넣을 그림으로 만들어요 (검수 P34). 마름모 시점과 네모 타일 시점 모두에 써요.
// 이런 그림은 바닥에 닿은 곧은 변이 없어서 각도를 잴 수 없어요. 그래서 배경을 빼고, 발이 닿은 자리와 키만 맞춰요.
import type { View } from './coords.ts';
import { cleanMask, type LookResult } from './look.ts';
import type { Pixels } from './outline.ts';
import { areaScale, cutOut, emptyHoles, trim, type Dropped, type Sprite } from './sprite.ts';

// 아래 둘은 출처가 없는 임시 값이에요. 어림한 발 자리는 합격을 내는 데 쓰지 않아요 (늘 확인 필요)
/** 두 발을 찾아볼 높이: 그림 키의 아래 15% */
const FEET_BAND = 0.15;
/** 밑동이 하나일 때 폭을 잴 높이: 그림 키의 아래 4% */
const BASE_BAND = 0.04;
/** 남긴 물체와 견줘 이 비율 이상인 떨어진 조각이 둘 이상이면 아틀라스(스프라이트 시트)로 봐요. 출처가 없는 임시 값이에요 */
const SHEET_SHARE = 0.25;

export interface FigureLook {
  background: LookResult['background'];
  /** 그림의 끝에 닿은 변. 잘린 그림일 수 있어요 */
  touches: ('왼쪽' | '오른쪽' | '위' | '아래')[];
  /** 남긴 점들의 네모 [왼쪽, 위, 오른쪽 끝 다음, 아래 끝 다음] (원본 픽셀) */
  box: [number, number, number, number];
  /** 발이 바닥에 닿은 자리의 가운데 (원본 픽셀). 몸 상자의 바닥 가운데가 여기에 와요 */
  feet: [number, number];
  /** given: 직접 적은 값, two: 두 발의 가운데, one: 밑동 하나의 가장 아래 점 */
  feetFrom: 'given' | 'two' | 'one';
  /** 그림의 가로 픽셀 수 (on을 읽을 때 써요) */
  width: number;
  dropped: Dropped[];
  holes: Sprite['holes'];
  /** 남길 점 */
  on: Uint8Array;
  color: number[] | null;
}

/** 줄마다 이어진 구간 [처음, 끝]. least보다 짧은 것은 빼요 */
function runsOf(on: Uint8Array, w: number, y: number, x0: number, x1: number, least: number): [number, number][] {
  const out: [number, number][] = []; let from = -1;
  for (let x = x0; x <= x1; x++) { const v = x < x1 && on[y * w + x]; if (v && from < 0) from = x; if (!v && from >= 0) { if (x - from >= least) out.push([from, x - 1]); from = -1; } }
  return out;
}

/** 배경을 가르고 발 자리를 찾아요. 배경을 가를 수 없거나 그림이 비어 있으면 까닭(글)을 돌려줘요 */
export function lookFigure(img: Pixels, o: { feet?: [number, number]; holes?: 'empty' | 'keep' } = {}): FigureLook | string {
  const { width: w, height: h } = img, { mask, color, background } = cleanMask(img), on = mask.on;
  if (background === 'unknown') return '배경을 가를 수 없어요. 투명하거나 한 가지 색인 배경이 필요해요';

  // 이어진 덩어리로 나눠서, 가장 큰 것과 그 네모에 걸친 것만 남겨요. 멀리 떨어진 표시나 글자는 빠져요
  const label = new Int32Array(w * h), parts: { n: number; x0: number; y0: number; x1: number; y1: number }[] = [{ n: 0, x0: 0, y0: 0, x1: 0, y1: 0 }];
  for (let s = 0; s < w * h; s++) {
    if (!on[s] || label[s]) continue; const id = parts.length, p = { n: 0, x0: w, y0: h, x1: 0, y1: 0 }, stack = [s]; label[s] = id;
    while (stack.length) { const i = stack.pop()!, x = i % w, y = (i / w) | 0; p.n++; p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, j = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && on[j] && !label[j]) { label[j] = id; stack.push(j); } } }
    parts.push(p);
  }
  if (parts.length < 2) return '그림이 비어 있어요';
  let main = 1; for (let i = 2; i < parts.length; i++) if (parts[i].n > parts[main].n) main = i;
  const m = parts[main], slack = 2, keep = parts.map((p, i) => i === main || (i > 0 && p.x0 <= m.x1 + slack && p.x1 >= m.x0 - slack && p.y0 <= m.y1 + slack && p.y1 >= m.y0 - slack));
  const dropped = parts.flatMap((p, i): Dropped[] => (i && !keep[i] ? [{ at: [p.x0, p.y0, p.x1 - p.x0 + 1, p.y1 - p.y0 + 1], pixels: p.n }] : [])).sort((a, b) => b.pixels - a.pixels);
  // 한 장에 크기가 비슷한 덩어리가 여럿이면 아틀라스(스프라이트 시트)라 한 물체로 잴 수 없어요. 작은 표시(워터마크)는 25%(임시)보다 훨씬 작아서 걸리지 않아요
  const kept = parts.reduce((a, p, i) => a + (keep[i] ? p.n : 0), 0), big = dropped.filter(d => d.pixels >= kept * SHEET_SHARE);
  if (big.length >= 2) return `한 장에 크기가 비슷한 조각이 ${big.length + 1}개 있어요 (가장 큰 조각이 남긴 것의 ${Math.round(big[0].pixels / Math.max(1, kept) * 100)}% 크기예요). 아틀라스(스프라이트 시트)면 조각을 하나씩 잘라 넣어 주세요. 한 물체인데 멀리 떨어진 부분이 있으면 그 조각을 지우거나 이어 그려 주세요`;
  for (let i = 0; i < w * h; i++) if (on[i] && !keep[label[i]]) on[i] = 0;
  const holes = emptyHoles(img, on, color, o.holes, m.x1 - m.x0 + 1);

  let x0 = w, y0 = h, x1 = 0, y1 = 0; for (let i = 0; i < w * h; i++) if (on[i]) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  const touches: FigureLook['touches'] = []; if (x0 === 0) touches.push('왼쪽'); if (x1 === w) touches.push('오른쪽'); if (y0 === 0) touches.push('위'); if (y1 === h) touches.push('아래');
  const base = { background, touches, box: [x0, y0, x1, y1] as [number, number, number, number], dropped, holes, on, color, width: w };
  if (o.feet) return { ...base, feet: o.feet, feetFrom: 'given' };

  // 가장 아래 줄에서 위로 올라가며, 떨어진 구간이 둘이 되는 첫 줄을 찾아요. 거기가 높은 쪽 발의 바닥이에요
  const tall = y1 - y0, low = y1 - 1, least = Math.max(2, Math.round((x1 - x0) * 0.02)), first = runsOf(on, w, low, x0, x1, 1), mid = (r: [number, number]) => (r[0] + r[1] + 1) / 2, lowX = mid(first[0]);
  for (let y = low; y >= Math.max(y0, low - Math.round(tall * FEET_BAND)); y--) {
    const runs = runsOf(on, w, y, x0, x1, least); if (runs.length < 2) continue;
    const other = runs.reduce((a, b) => (Math.abs(mid(b) - lowX) > Math.abs(mid(a) - lowX) ? b : a));
    return { ...base, feet: [(lowX + mid(other)) / 2, (low + 1 + y + 1) / 2], feetFrom: 'two' };
  }
  // 밑동이 하나면 가장 아래 줄의 가운데를 적어 두고, 둥근 밑면의 가운데로 올리는 것은 feetOf가 해요 (바닥선의 기울기는 타일마다 달라요)
  return { ...base, feet: [lowX, low + 1], feetFrom: 'one' };
}

export interface FigureSprite extends Sprite {
  /** 발 자리 (원본 픽셀). 밑동이 하나면 둥근 밑면의 가운데로 올린 값이에요 */
  feet: [number, number];
}

/** 발 자리. 밑동이 하나면 바닥에 닿은 자리는 둥근 밑면이고, 가장 아래 점은 그 앞 끝이에요. 바닥의 원은 마름모 시점이든 네모 타일 시점이든 화면에서 가로 W, 세로 H 비율의 타원이라(기준표 라9),
 * 가운데는 밑면 폭의 절반 × H ÷ W만큼 위예요. 폭은 그 높이까지의 띠에서 재야 해서, 띠와 폭이 맞을 때까지 되풀이해요 */
export function feetOf(f: FigureLook, W: number, H: number): [number, number] {
  if (f.feetFrom !== 'one') return f.feet;
  const [x0, y0, x1, y1] = f.box, w = f.width, low = y1 - 1, most = Math.floor((y1 - y0) * 0.25); let band = Math.max(1, Math.round((y1 - y0) * BASE_BAND)), a = x1, b = x0;
  for (let n = 0; n < 12; n++) {
    a = x1; b = x0; for (let y = low; y >= Math.max(y0, low - band); y--) for (let x = x0; x < x1; x++) if (f.on[y * w + x]) { a = Math.min(a, x); b = Math.max(b, x); }
    const next = Math.min(most, Math.round((b - a + 1) / 2 * H / W)); if (next <= band) break; band = next;
  }
  return [(a + b + 1) / 2, low + 1 - (b - a + 1) / 2 * H / W];
}

/** 몸 상자 body [가로, 세로, 키](칸)에 맞춘 그림을 만들어요. 키는 발 자리에서 가장 높은 점까지예요. 못 만들면 까닭을 돌려줘요 */
export function makeFigure(img: Pixels, f: FigureLook, body: number[], W: number, H: number, zPx: number, view: View = 'diamond'): FigureSprite | string {
  const feet = feetOf(f, W, H), tallPx = feet[1] - f.box[1]; if (!(tallPx >= 1)) return '발 자리가 그림의 가장 높은 점보다 위(또는 같은 높이)에 있어서 키를 맞출 수 없어요';
  // 1px도 안 되는 그림은 그릴 수 없어요 (검수 9)
  if (!(body[2] * zPx >= 1)) return `키 ${body[2]}칸은 바닥 한 칸 ${W}×${H}px에서 1px도 안 돼요. --footprint의 키를 봐 주세요`;
  const scale = body[2] * zPx / tallPx, { cut, backgroundError } = cutOut(img, f.on, f.color, f.box[2] - f.box[0]), { width: w, height: h } = cut;
  // 기준점은 몸 상자의 앞 꼭짓점이에요. 상자의 바닥 가운데(발 자리)에서 화면으로 마름모 시점은 ((가로 − 세로) × W ÷ 4, (가로 + 세로) × H ÷ 4),
  // 네모 타일 시점은 (가로 × W ÷ 2, 세로 × H ÷ 2)만큼 떨어져 있어요 (앞 꼭짓점은 +x, +y 쪽 모서리라 화면에서 가장 아래예요)
  const offX = view === 'diamond' ? (body[0] - body[1]) * W / 4 : body[0] * W / 2, offY = view === 'diamond' ? (body[0] + body[1]) * H / 4 : body[1] * H / 2;
  const ax = feet[0] + offX / scale, ay = feet[1] + offY / scale;
  let x0 = w, y0 = h, x1 = 0, y1 = 0; for (let i = 0; i < w * h; i++) if (cut.data[i * 4 + 3]) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  if (x1 <= x0) return '배경을 빼니 남은 점이 없어요';
  // 기준점이 정수 픽셀에 오도록 옮겨서 줄여요
  const ox = Math.max(0, Math.ceil((ax - x0) * scale - 1e-6)), oy = Math.max(0, Math.ceil((ay - y0) * scale - 1e-6)), W2 = Math.max(1, ox + Math.max(0, Math.ceil((x1 - ax) * scale - 1e-6))), H2 = Math.max(1, oy + Math.max(0, Math.ceil((y1 - ay) * scale - 1e-6)));
  if (W2 * H2 > 64_000_000) return `발 자리에서 가장 높은 점까지가 ${Math.round(tallPx)}px뿐이거나 몸 상자가 커서, ${scale.toFixed(1)}배로 키운 ${W2}×${H2}px 그림은 만들 수 없어요. ${f.feetFrom === 'given' ? '--feet, ' : ''}키, 바닥 한 칸의 크기를 봐 주세요`;
  const s = trim({ image: areaScale(cut, W2, H2, scale, ax - ox / scale, ay - oy / scale), anchor: [ox, oy], scale, uneven: 0, dropped: f.dropped, holes: f.holes, backgroundError, leftover: [], cleared: 0, cells: [body[0], body[1]] }, f.color);
  return { ...s, feet };
}

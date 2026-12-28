// painted.png: 그림 배경 위에 부분 대비(초록 좋음→빨강 약함), 지평선(하늘색), 주인공 자리(흰 테두리),
// 글자 안전 띠(금색)를 반투명으로 겹치고, 아래에 밝기 분포와 잰 값을 적어요.
import type { PaintedReport } from '../core/painted.ts';
import { lumaHistogram } from '../core/painted.ts';
import type { Pixels } from '../core/outline.ts';
import { textWidth, writeText } from './font.ts';
import { newImage, type Image } from './png.ts';

type C = [number, number, number];
const BG: C = [30, 33, 40], WHITE: C = [255, 255, 255], GOLD: C = [255, 200, 90], SKY: C = [110, 220, 255], RED: C = [255, 80, 80], AMBER: C = [255, 190, 60], GREEN: C = [90, 210, 130];
const TONE: Record<PaintedReport['verdict'], C> = { 합격: GREEN, 불합격: RED, '확인 필요': AMBER };
const lerp = (a: C, b: C, t: number): C => [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * t)) as C;

export function paintedPicture(src: Pixels, r: PaintedReport, longest = 760): Image {
  const k = Math.min(1, longest / Math.max(src.width, src.height)), w = Math.round(src.width * k), h = Math.round(src.height * k), pad = 16, head = 28, panel = 190;
  const width = Math.max(w, 620) + pad * 2, img = newImage(width, h + head + panel + pad), ox = pad + (width - pad * 2 - w >> 1), oy = head;
  const dot = (x: number, y: number, c: C, a = 1) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= width || y >= img.height) return; const i = (y * width + x) * 4; for (let n = 0; n < 3; n++) img.data[i + n] = c[n] * a + img.data[i + n] * (1 - a); img.data[i + 3] = 255; };
  for (let y = 0; y < img.height; y++) for (let x = 0; x < width; x++) dot(x, y, BG);
  // 그림
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = Math.min(src.width - 1, Math.floor((x + 0.5) / k)), Y = Math.min(src.height - 1, Math.floor((y + 0.5) / k)), i = (Y * src.width + X) * 4; dot(x + ox, y + oy, [src.data[i], src.data[i + 1], src.data[i + 2]]); }
  // 부분 대비 칸 (반투명): 1~5 대비를 빨강→노랑→초록으로
  const { cols, rows, contrast } = r.grid;
  for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
    const cr = contrast[gy * cols + gx] ?? 0, t = Math.max(0, Math.min(1, (cr - 1) / 4)), c = t < 0.5 ? lerp(RED, AMBER, t * 2) : lerp(AMBER, GREEN, (t - 0.5) * 2);
    const x0 = ox + Math.floor(gx * w / cols), x1 = ox + Math.floor((gx + 1) * w / cols), y0 = oy + Math.floor(gy * h / rows), y1 = oy + Math.floor((gy + 1) * h / rows);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { if (x === x0 || y === y0) dot(x, y, [15, 17, 22], 0.35); else dot(x, y, c, 0.26); }
  }
  const so = k * src.width / w, sh = k * src.height / h; // 그림 좌표 → 덮인 그림 좌표
  const fr = (rect: [number, number, number, number]): [number, number, number, number] => [ox + rect[0] * so, oy + rect[1] * sh, ox + rect[2] * so, oy + rect[3] * sh];
  const label = (s: string, x: number, y: number, c: C) => { const tw = textWidth(s, 2); x = Math.max(2, Math.min(width - tw - 4, Math.round(x))); y = Math.max(2, Math.min(img.height - 18, Math.round(y))); for (let b = -2; b < 16; b++) for (let a = -2; a < tw + 2; a++) dot(x + a, y + b, [15, 17, 22]); writeText(s, x, y, 2, (a, b) => dot(a, b, c)); };
  const box = (q: [number, number, number, number], c: C) => { for (let t = 0; t < 2; t++) { for (let x = q[0]; x <= q[2]; x++) { dot(x, q[1] + t, c); dot(x, q[3] - t, c); } for (let y = q[1]; y <= q[3]; y++) { dot(q[0] + t, y, c); dot(q[2] - t, y, c); } } };
  // 안전 띠(금색) + 대비
  const sr = fr(r.contrast.safe.rect); box(sr, GOLD); label(`대비 ${r.contrast.safe.worst}:1`, sr[0] + 4, Math.max(oy + 2, sr[1] + 3), r.contrast.safe.worst >= 4.5 ? GREEN : r.contrast.safe.worst >= 3 ? AMBER : RED);
  // 지평선
  if (r.horizon.found && r.horizon.y !== null) { const hy = oy + r.horizon.y * h; for (let x = 0; x < w; x++) for (let t = -1; t <= 1; t++) dot(x + ox, hy + t, SKY, 0.9); label(`지평선 ${r.horizon.percentHeight}%`, ox + 6, Math.min(oy + h - 18, hy + 4), SKY); }
  // 주인공 자리
  const br = fr(r.subject.rect); box(br, WHITE); label('주인공', br[0] + 4, br[1] - 18 < oy ? br[1] + 4 : br[1] - 18, WHITE);
  // 제목
  writeText(r.verdict, pad, 8, 2, (x, y) => dot(x, y, TONE[r.verdict])); const cap = '그림 배경 진단'; if (width > pad * 2 + textWidth(cap, 2) + 80) writeText(cap, width - pad - textWidth(cap, 2), 8, 2, (x, y) => dot(x, y, WHITE));

  // 아래 패널: 밝기 히스토그램, 값들, 색온도 띠
  const py = oy + h + 12, hist = lumaHistogram(src), hmax = Math.max(1, ...hist), hw = Math.min(240, width - pad * 2 - 16), hx = pad;
  for (let i = 0; i < 64; i++) { const bh = Math.round(hist[i] / hmax * 52), x0 = hx + Math.floor(i * hw / 64), x1 = hx + Math.floor((i + 1) * hw / 64) - 1; for (let y = 0; y < bh; y++) for (let x = x0; x <= x1; x++) dot(x, py + 56 - y, [150, 170, 205]); }
  for (let x = 0; x <= hw; x++) dot(hx + x, py + 57, [90, 96, 110]);
  label('어두움-밝음', hx, py + 60, [180, 188, 200]);
  // 색온도 띠 (따뜻함: 주황, 서늘함: 파랑)
  const tw: C = r.temperature.kelvin < 4500 ? [255, 160, 80] : r.temperature.kelvin < 6000 ? [220, 200, 170] : [120, 170, 255], tx = hx + hw + 24;
  if (tx + 40 < width) { for (let y = 0; y < 30; y++) for (let x = 0; x < 46; x++) dot(tx + x, py + 18 + y, tw); label(`${r.temperature.kelvin}K`, tx + 52, py + 16, tw); label(r.temperature.label, tx + 52, py + 36, WHITE); }
  const L = r.luminance, lines: [string, C][] = [
    [`밝기 ${L.p02} / ${L.p50} / ${L.p98} 범위 ${L.range}`, L.range < r.thresholds.flatRange ? AMBER : WHITE],
    [`대비 ${r.contrast.safe.worst}:1 글자 ${r.contrast.safe.textLuminance} (보통 ${r.thresholds.normalText} 필요)`, r.contrast.safe.normalTextOK ? GREEN : r.contrast.safe.largeTextOK ? AMBER : RED],
    [`주인공 읽기 ${r.subject.score} ${r.subject.level} 가장자리 ${r.subject.edge} 부분 ${r.subject.localContrast}`, r.subject.level === '약함' ? AMBER : GREEN],
    [`지평선 ${r.horizon.found ? r.horizon.percentHeight + '% ' + r.horizon.edge : '없음'} 색온도 ${r.temperature.kelvin}K`, WHITE],
  ];
  const ly0 = Math.max(py + 84, py + 62), step = 20;
  lines.forEach(([s, c], i) => writeText(s, pad, ly0 + i * step, 2, (x, y) => dot(x, y, c)));
  return img;
}

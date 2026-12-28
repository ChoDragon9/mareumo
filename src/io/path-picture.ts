// path.png: 장면 그림 위에 걸을 수 있는 자리(반투명 초록), 갇힌 섬(보라), 좁은 길목(호박색 원),
// 걸리는 모서리(빨간 점), 시작·목표를 겹쳐 그려요. 그림이 없으면 어두운 바탕에 도형만 그려요.
import type { Shape } from '../core/path-check.ts';
import { checkPath, shapeBox, type PathInput, type PathReport } from '../core/path-check.ts';
import type { Pixels } from '../core/outline.ts';
import { textWidth, writeText } from './font.ts';
import { newImage, type Image } from './png.ts';

type C = [number, number, number];
const BG: C = [30, 33, 40], WHITE: C = [255, 255, 255], RED: C = [255, 70, 70], AMBER: C = [255, 190, 60], VIOLET = [190, 110, 230] as C, GREEN: C = [90, 210, 130], ROAD: C = [64, 150, 104], WALL: C = [64, 70, 80], LINE: C = [120, 130, 145];
const TONE: Record<PathReport['verdict'], C> = { 합격: GREEN, 불합격: RED, '확인 필요': AMBER };

export function pathPicture(inp: PathInput, r: PathReport, grid: ReturnType<typeof checkPath>['grid'], src: Pixels | null): Image {
  const [W, H] = inp.size, { cols, rows, step, walk, comp, startComp } = grid;
  // 큰 그림은 줄여 그려요. 좌표는 그림 px 그대로 계산해 scale을 곱해요
  const maxSide = 1100, sc = Math.min(1, maxSide / Math.max(W, H)), k = Math.min(sc, 1), w = Math.round(W * k), h = Math.round(H * k), pad = 14, head = 30, legendRows = 5, foot = 16 + legendRows * 20 + 12;
  const img = newImage(w + pad * 2, h + head + foot), ox = pad, oy = head;
  const dot = (x: number, y: number, c: C, a = 1) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= img.width || y >= img.height) return; const i = (y * img.width + x) * 4; for (let n = 0; n < 3; n++) img.data[i + n] = c[n] * a + img.data[i + n] * (1 - a); img.data[i + 3] = 255; };
  for (let i = 0; i < img.data.length; i += 4) { img.data[i] = BG[0]; img.data[i + 1] = BG[1]; img.data[i + 2] = BG[2]; img.data[i + 3] = 255; }
  // 바탕 그림 (있으면)
  if (src) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = Math.min(src.width - 1, Math.floor((x + 0.5) / k)), Y = Math.min(src.height - 1, Math.floor((y + 0.5) / k)), i = (Y * src.width + X) * 4; dot(ox + x, oy + y, [src.data[i], src.data[i + 1], src.data[i + 2]], (src.data[i + 3] / 255) * 1); }
  // 걸을 자리 칸 (반투명)
  for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
    const i = gy * cols + gx; if (!walk[i]) continue;
    const x0 = ox + Math.floor(gx * step * k), x1 = ox + Math.floor(Math.min(W, (gx + 1) * step) * k), y0 = oy + Math.floor(gy * step * k), y1 = oy + Math.floor(Math.min(H, (gy + 1) * step) * k);
    if (x1 <= x0 || y1 <= y0) continue;
    const c = comp[i] === startComp && startComp ? ROAD : VIOLET, a = !src ? 0.8 : comp[i] === startComp && startComp ? 0.34 : 0.55;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const edge = x === x0 || y === y0; dot(x, y, edge ? LINE : c, edge ? 0.55 : a); }
  }
  // 막는 원 테두리
  for (const b of inp.blockers) { for (let t = 0; t < 360; t += 2) { const a = t * Math.PI / 180; dot(ox + (b.x + Math.cos(a) * b.r) * k, oy + (b.y + Math.sin(a) * b.r) * k, RED, 0.95); dot(ox + (b.x + Math.cos(a) * (b.r + inp.radius)) * k, oy + (b.y + Math.sin(a) * (b.r + inp.radius)) * k, [255, 120, 120], 0.5); } }
  const label = (s: string, x: number, y: number, c: C) => { const tw = textWidth(s, 2); x = Math.max(2, Math.min(img.width - tw - 4, Math.round(x))); y = Math.max(2, Math.min(img.height - 18, Math.round(y))); for (let b = -2; b < 16; b++) for (let a = -2; a < tw + 2; a++) dot(x + a, y + b, [15, 17, 22]); writeText(s, x, y, 2, (a, b) => dot(a, b, c)); };
  const ring = (cx: number, cy: number, rad: number, c: C, thick = 2) => { for (let t = 0; t < 360; t += 1.5) { const a = t * Math.PI / 180; for (let d = 0; d < thick; d++) dot(ox + (cx + Math.cos(a) * rad) * k + d, oy + (cy + Math.sin(a) * rad) * k, c, 0.95); } };
  // 좁은 길목
  for (const b of r.bottlenecks) { ring(b.at[0], b.at[1], b.width / 2, AMBER, 3); label(`${b.width}px`, ox + b.at[0] * k + b.width / 2 * k + 4, oy + b.at[1] * k - 8, AMBER); }
  // 걸리는 모서리
  for (const s of r.snags) { const x = ox + s.at[0] * k, y = oy + s.at[1] * k; for (let d = -5; d <= 5; d++) { dot(x + d, y, RED); dot(x, y + d, RED); dot(x + d, y + d, RED, 0.6); dot(x + d, y - d, RED, 0.6); } }
  // 시작·목표
  const mark = (p: [number, number], c: C, text: string) => { const x = ox + p[0] * k, y = oy + p[1] * k; for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) { const d = Math.hypot(i, j); if (d <= 5) dot(x + i, y + j, d > 3.5 ? WHITE : c); } label(text, x + 8, y + 6, c); };
  mark(inp.start, r.misplaced.some(m => m.id === '시작') ? RED : WHITE, '시작');
  for (const t of inp.targets) mark(t.at, r.unreachable.includes(t.id) ? RED : GREEN, t.id);
  // 머리글
  writeText(r.verdict, pad, 8, 2, (x, y) => dot(x, y, TONE[r.verdict])); const cap = `걸을 수 있는 넓이 ${Math.round(r.reachableArea)}px2 - 몸 반지름 ${r.radius}px`; if (img.width > pad * 2 + textWidth(cap, 2) + 60) writeText(cap, img.width - pad - textWidth(cap, 2), 8, 2, (x, y) => dot(x, y, WHITE));
  // 범례
  const ly = oy + h + 10, items: [C, string][] = [[ROAD, '걸을 수 있는 자리'], [VIOLET, '시작에서 못 가는 갇힌 섬'], [AMBER, '좁은 길목 (몸 너비 1.5배 미만)'], [RED, '걸리는 모서리 / 막는 원']];
  items.forEach(([c, s], i) => { const y = ly + i * 20; for (let b = 0; b < 14; b++) for (let a = 0; a < 22; a++) dot(pad + a, y + b, c, 0.85); writeText(s, pad + 30, y, 2, (a, b) => dot(a, b, WHITE)); });
  return img;
}
export const shapeSummary = (shapes: Shape[]): string => shapes.map(s => `${s.kind}(${shapeBox(s).map(v => Math.round(v)).join(',')})`).join(' ');

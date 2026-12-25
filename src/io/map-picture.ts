// map.png: 장면 위에 못 가는 곳, 좁은 틈, 가려지는 곳, 순서가 깨지는 곳을 색과 무늬로 덮은 그림
import { toScreen, toTile } from '../core/coords.ts';
import type { MapInput, MapReport } from '../core/map-check.ts';
import { drawAll } from '../core/order-check.ts';
import { solveOrder, drawOrder } from '../core/order.ts';
import { paint, unionRect } from '../core/raster.ts';
import { textWidth, writeText } from './font.ts';
import { newImage, type Image } from './png.ts';

type C = [number, number, number];
const BG: C = [30, 33, 40], WHITE: C = [255, 255, 255], RED: C = [255, 70, 70], AMBER: C = [255, 190, 60], BLUE: C = [80, 150, 255], VIOLET: C = [190, 110, 230], GREEN: C = [90, 210, 130], LINE: C = [58, 66, 76], ROAD: C = [54, 84, 70], WALL: C = [62, 58, 66];
/** 색을 못 가르는 사람도 알아보게 무늬를 함께 달리해요. on(x, y)는 칠할 점인지 */
const KINDS = {
  blocked: { color: [112, 100, 108] as C, on: (x: number, y: number) => (x + y) % 8 < 2, text: '사람의 가운데가 못 가는 자리' },
  pocket: { color: VIOLET, on: (x: number, y: number) => (x - y + 80000) % 8 < 4, text: '시작에서 못 가는 갇힌 자리' },
  gap: { color: AMBER, on: () => true, text: '사람보다 좁은 틈' },
  hidden: { color: BLUE, on: (x: number, y: number) => x % 4 < 2 && y % 4 < 2, text: '서면 완전히 가려지는 자리' },
  broken: { color: RED, on: (x: number, y: number) => (x + y) % 6 < 3, text: '서면 앞뒤가 깨지는 자리' },
};
type Kind = keyof typeof KINDS;

export function mapPicture(m: MapInput, r: MapReport): Image {
  const g = m.grid, [mw, mh] = m.size, solved = solveOrder(g, m.objects), at = new Map(m.objects.map((o, i) => [o.id, i])), after: number[][] = m.objects.map(() => []); for (const p of solved.pairs) after[at.get(p.back)!].push(at.get(p.front)!);
  const order = solved.order ?? drawOrder(after, (a, b) => a - b).map(i => m.objects[i].id), corners = [[0, 0], [mw, 0], [0, mh], [mw, mh]].map(([x, y]) => toScreen(g, x, y)), x0 = Math.min(...corners.map(c => c[0])), y0 = Math.min(...corners.map(c => c[1]));
  const ground = { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(Math.max(...corners.map(c => c[0])) - x0) + 1, h: Math.ceil(Math.max(...corners.map(c => c[1])) - y0) + 1 }, drawn = m.objects.length ? drawAll(g, m.objects) : null, v = drawn ? unionRect([ground, drawn.view]) : ground;
  const used: Kind[] = ['blocked']; if (r.pockets.length) used.push('pocket'); if (r.gaps.length) used.push('gap'); if (r.hidden.full.length) used.push('hidden'); if (r.broken.length) used.push('broken');
  const k = Math.max(1, Math.min(8, Math.floor(900 / Math.max(v.w, v.h)))), small = Math.max(1, Math.ceil(Math.max(v.w, v.h) / 1600)), sx = Math.ceil(v.w / small), sy = Math.ceil(v.h / small), pad = 14, head = 34, row = 24, width = Math.max(sx * k, 420) + pad * 2, height = sy * k + pad * 2 + head + row * used.length + 10, img = newImage(width, height), ox = pad + (width - pad * 2 - sx * k >> 1), oy = pad + head, z = k / small;
  const dot = (x: number, y: number, c: C, a = 1) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= width || y >= height) return; const i = (y * width + x) * 4; for (let n = 0; n < 3; n++) img.data[i + n] = c[n] * a + img.data[i + n] * (1 - a); img.data[i + 3] = 255; };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) dot(x, y, BG);
  const px = (x: number, y: number, h = 0): [number, number] => { const s = toScreen(g, x, y, h); return [(s[0] - v.x) * z + ox, (s[1] - v.y) * z + oy]; };
  const pixels = drawn ? paint(v, order.map(id => drawn.layers.get(id)!)) : null, step = r.hidden.step, hidden = new Set(r.hidden.spots.filter(s => s.visible === 0).map(s => `${Math.round(s.at[0] / step)},${Math.round(s.at[1] / step)}`));
  const inPatch = (x: number, y: number) => r.broken.some(({ patch: q }) => x >= q.x[0] && x <= q.x[1] && y >= q.y[0] && y <= q.y[1] && x - y >= q.diag[0] && x - y <= q.diag[1]);
  for (let Y = 0; Y < sy * k; Y++) for (let X = 0; X < sx * k; X++) {
    const [x, y] = toTile(g, (X + 0.5) / z + v.x, (Y + 0.5) / z + v.y); let zone: Kind | null = null; const inside = x >= 0 && y >= 0 && x <= mw && y <= mh;
    if (inside) {
      const w = r.floor.where(x, y); if (!w) zone = 'blocked'; else if (w > 1) zone = 'pocket';
      dot(X + ox, Y + oy, w === 1 ? ROAD : WALL); const fx = Math.abs(x - Math.round(x)), fy = Math.abs(y - Math.round(y)); if (Math.min(fx, fy) * g.W / 2 * z < 0.7) dot(X + ox, Y + oy, LINE);
    }
    const s = (Math.floor(Y / z) * v.w + Math.floor(X / z)) * 4, a = pixels ? (pixels[s + 3] ?? 0) / 255 : 0; if (a) dot(X + ox, Y + oy, [pixels![s], pixels![s + 1], pixels![s + 2]], a * 0.72);
    if (!inside) continue;
    if (r.gaps.some(q => x >= q.rect[0] && x <= q.rect[2] && y >= q.rect[1] && y <= q.rect[3])) zone = 'gap'; else if (inPatch(x, y)) zone = 'broken'; else if (hidden.has(`${Math.round(x / step)},${Math.round(y / step)}`)) zone = 'hidden';
    if (zone && KINDS[zone].on(X, Y)) dot(X + ox, Y + oy, KINDS[zone].color, zone === 'blocked' ? 0.5 : 0.9);
  }
  const mark = (p: [number, number], c: C, text: string) => { const [x, y] = px(...p); for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) { const d = Math.hypot(i, j); if (d <= 6) dot(x + i, y + j, d > 4 ? WHITE : c); } const tw = textWidth(text, 2), lx = Math.max(2, Math.min(width - tw - 6, x - tw / 2)), ly = y + 10 > oy + sy * k - 16 ? y - 30 : y + 10; for (let j = -2; j < 17; j++) for (let i = -3; i < tw + 3; i++) dot(lx + i, ly + j, [15, 17, 22]); writeText(text, Math.round(lx), Math.round(ly), 2, (a, b) => dot(a, b, c)); };
  const lost = new Set([...r.unreachable, ...r.misplaced.map(p => p.id)]), unseen = new Set(r.hiddenTargets.map(t => t.id)); mark(m.start, lost.has('시작') ? RED : WHITE, '시작'); for (const t of m.targets) mark(t.at, lost.has(t.id) ? RED : unseen.has(t.id) ? BLUE : GREEN, t.id);
  writeText(`${r.verdict}`, pad, 14, 3, (x, y) => dot(x, y, r.verdict === '합격' ? GREEN : r.verdict === '불합격' ? RED : AMBER));
  used.forEach((n, i) => { const y = oy + sy * k + 14 + i * row; for (let b = 0; b < 16; b++) for (let a = 0; a < 26; a++) { dot(pad + a, y + b, WALL); if (KINDS[n].on(pad + a, y + b)) dot(pad + a, y + b, KINDS[n].color); } writeText(KINDS[n].text, pad + 36, y + 1, 2, (a, b) => dot(a, b, WHITE)); });
  return img;
}

// order.png: 순서대로 그린 장면. 흔한 정렬이 틀리면 오른쪽에 나란히 놓고 틀린 점을 빨갛게 칠해요.
import { toScreen, toTile, type Grid } from '../core/coords.ts';
import type { Drawn, OrderReport } from '../core/order-check.ts';
import { anchorPoint } from '../core/order.ts';
import type { Patch } from '../core/walk-in.ts';
import type { Box } from '../core/occlude.ts';
import { paint, type Layer, type Rect } from '../core/raster.ts';
import { canWrite, textWidth, writeText } from './font.ts';
import { newImage, type Image } from './png.ts';

const BG = [30, 33, 40], LINE = [62, 68, 80], RED = [255, 70, 70], GREEN = [90, 210, 130], AMBER = [255, 190, 60], WHITE = [255, 255, 255];
const PAD = 12, HEAD = 22;

/** 그림에 적은 이름표. 번호만 적힌 물체는 글과 JSON에서 무엇인지 알려 줘야 해요. */
export interface Mark { id: string; label: string; tone: 'plain' | 'bad' | 'warn' }
interface Panel { title: string; tone: number[]; pixels: Uint8Array; marks: Mark[]; wrong?: Uint8Array; spots?: Patch[] }

/** 앞 꼭짓점의 화면 Y로만 줄을 세운 순서 (엔진 기본 방식) */
export function yOrder(g: Grid, objects: { id: string; boxes: Box[] }[]): string[] {
  return objects.map(o => ({ id: o.id, y: anchorPoint(g, o.boxes)[1] })).sort((a, b) => a.y - b.y || (a.id < b.id ? -1 : 1)).map(o => o.id);
}

export function orderPicture(g: Grid, objects: { id: string; boxes: Box[] }[], r: OrderReport, after?: { order: string[]; drawn: Drawn }): { image: Image; labels: Record<string, string> } {
  const d = r.drawn, panels: Panel[] = [], bad = new Set([...r.knots.flat(), ...r.overlaps.flat()]), warn = new Set(r.unsure.flatMap(u => [u.a, u.b]));
  const stack = (dr: Drawn, order: string[]) => paint(dr.view, order.map(id => dr.layers.get(id)!));
  const plain = (order: string[]): Mark[] => order.map((id, i) => ({ id, label: canWrite(id) && order.length <= 40 ? `${i + 1} ${id}` : `${i + 1}`, tone: warn.has(id) ? 'warn' : 'plain' }));
  if (r.order && !bad.size) {
    const good = stack(d, r.order); panels.push({ title: '올바른 순서', tone: GREEN, pixels: good, marks: plain(r.order), spots: r.walk?.bad.map(b => b.patch) });
    if (r.yFlips.length) {
      const y = yOrder(g, objects), px = stack(d, y), wrong = new Uint8Array(d.view.w * d.view.h);
      for (let i = 0; i < wrong.length; i++) if ([0, 1, 2, 3].some(k => good[i * 4 + k] !== px[i * 4 + k])) wrong[i] = 1;
      panels.push({ title: '엔진 기본 정렬 (빨강이 틀린 곳)', tone: RED, pixels: px, marks: y.map((id, i) => ({ id, label: `${i + 1}`, tone: 'plain' })), wrong });
    }
    if (after) panels.push({ title: '자른 뒤', tone: GREEN, pixels: stack(after.drawn, after.order), marks: after.order.map((id, i) => ({ id, label: canWrite(id) ? `${i + 1} ${id}` : `${i + 1}`, tone: 'plain' })) });
  } else {
    const ids = [...d.layers.keys()];
    panels.push({ title: r.knots.length ? '순서 없음' : '파고듦', tone: RED, pixels: d.truth, marks: ids.map((id, i) => ({ id, label: canWrite(id) ? id : `${i + 1}`, tone: bad.has(id) ? 'bad' : 'plain' })) });
    if (after) panels.push({ title: '자른 뒤', tone: GREEN, pixels: stack(after.drawn, after.order), marks: after.order.map((id, i) => ({ id, label: canWrite(id) ? `${i + 1} ${id}` : `${i + 1}`, tone: 'plain' })) });
  }
  const views = panels.map(p => (p.title === '자른 뒤' ? after!.drawn : d));
  const k = Math.max(1, Math.min(8, Math.floor(760 / Math.max(...views.map(v => Math.max(v.view.w, v.view.h))))));
  const width = views.reduce((s, v) => s + v.view.w * k + PAD * 2, 0), height = Math.max(...views.map(v => v.view.h)) * k + PAD * 2 + HEAD * 2, img = newImage(width, height);
  const dot = (x: number, y: number, c: number[]) => { if (x < 0 || y < 0 || x >= width || y >= height) return; const i = (y * width + x) * 4; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255; };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) dot(x, y, BG);
  let left = 0;
  panels.forEach((p, n) => {
    const dr = views[n], v = dr.view, ox = left + PAD, oy = PAD + HEAD * 2;
    floor(g, objects, v, (x, y) => dot(Math.round((x - v.x) * k) + ox, Math.round((y - v.y) * k) + oy, LINE), k);
    for (let y = 0; y < v.h * k; y++) for (let x = 0; x < v.w * k; x++) {
      const s = Math.floor(y / k) * v.w + Math.floor(x / k), a = p.pixels[s * 4 + 3] / 255; if (!a) continue;
      const o = ((y + oy) * width + x + ox) * 4, wrong = p.wrong?.[s];
      for (let c = 0; c < 3; c++) { let q = p.pixels[s * 4 + c] * a + img.data[o + c] * (1 - a); if (wrong) q = q * 0.35 + RED[c] * 0.65; else if (p.wrong) q = q * 0.6 + BG[c] * 0.4; img.data[o + c] = q; }
    }
    writeText(p.title, left + PAD, PAD, 2, (x, y) => dot(x, y, p.tone));
    // 테두리 먼저, 이름표는 맨 위에
    for (const m of p.marks) if (m.tone !== 'plain') outline(dr.layers.get(m.id)!, (x, y) => { for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) dot((x - v.x) * k + a + ox, (y - v.y) * k + b + oy, m.tone === 'bad' ? RED : AMBER); });
    // 사람이 서면 안 되는 자리는 빨간 빗금으로
    for (const q of p.spots ?? []) {
      const c = [[q.x[0], q.y[0]], [q.x[1], q.y[0]], [q.x[0], q.y[1]], [q.x[1], q.y[1]]].map(([x, y]) => toScreen(g, x, y)), xs = c.map(v => (v[0] - v0(dr)[0]) * k + ox), ys = c.map(v => (v[1] - v0(dr)[1]) * k + oy);
      for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) { if ((x + y) % 5 > 1) continue; const [tx, ty] = toTile(g, (x + 0.5 - ox) / k + v.x, (y + 0.5 - oy) / k + v.y); if (tx >= q.x[0] && tx <= q.x[1] && ty >= q.y[0] && ty <= q.y[1] && tx - ty >= q.diag[0] && tx - ty <= q.diag[1]) dot(x, y, RED); }
    }
    const taken: Rect[] = [];
    for (const m of [...p.marks].reverse()) {
      const L = dr.layers.get(m.id)!, top = topPoint(L), size = 2, w = textWidth(m.label, size) + 6, h = 8 * size + 5;
      const x = Math.max(left + 1, Math.min(left + v.w * k + PAD * 2 - w - 1, Math.round((top[0] - v.x) * k + ox - w / 2))); let y = Math.max(HEAD + 4, Math.round((top[1] - v.y) * k + oy - h - 1));
      // 이름표가 서로 덮지 않게 빈자리까지 아래로 내려요
      for (let guard = 0; guard < 60; guard++) { const hit = taken.find(t => x < t.x + t.w && t.x < x + w && y < t.y + t.h && t.y < y + h); if (!hit) break; y = hit.y + hit.h + 1; }
      taken.push({ x, y, w, h });
      const back = m.tone === 'bad' ? [170, 30, 30] : m.tone === 'warn' ? [130, 90, 10] : [15, 17, 22];
      for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) dot(x + a, y + b, back);
      writeText(m.label, x + 3, y + 4, size, (a, b) => dot(a, b, WHITE));
    }
    left += v.w * k + PAD * 2;
  });
  return { image: img, labels: Object.fromEntries([...panels[0].marks, ...(panels.find(p => p.title === '자른 뒤')?.marks.filter(m => !panels[0].marks.some(q => q.id === m.id)) ?? [])].map(m => [m.id, m.label])) };
}

const v0 = (d: Drawn): [number, number] => [d.view.x, d.view.y];

function topPoint(L: Layer): [number, number] {
  for (let y = 0; y < L.h; y++) { let a = -1, b = -1; for (let x = 0; x < L.w; x++) if (L.rgba[(y * L.w + x) * 4 + 3]) { if (a < 0) a = x; b = x; } if (a >= 0) return [L.x + (a + b + 1) / 2, L.y + y]; }
  return [L.x + L.w / 2, L.y];
}

function outline(L: Layer, put: (x: number, y: number) => void): void {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < L.w && y < L.h && L.rgba[(y * L.w + x) * 4 + 3] > 0;
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (on(x, y) && !(on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1))) put(L.x + x, L.y + y);
}

function floor(g: Grid, objects: { boxes: Box[] }[], v: Rect, put: (x: number, y: number) => void, k: number): void {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const o of objects) for (const b of o.boxes) { x0 = Math.min(x0, b.lo[0]); x1 = Math.max(x1, b.hi[0]); y0 = Math.min(y0, b.lo[1]); y1 = Math.max(y1, b.hi[1]); }
  x0 = Math.floor(x0); y0 = Math.floor(y0); x1 = Math.ceil(x1); y1 = Math.ceil(y1);
  const line = (a: [number, number], b: [number, number]) => { const n = Math.ceil(Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) * k); for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n; if (x >= v.x && y >= v.y && x <= v.x + v.w && y <= v.y + v.h) put(x, y); } };
  if ((x1 - x0) * (y1 - y0) > 40000) return;
  for (let x = x0; x <= x1; x++) line(toScreen(g, x, y0), toScreen(g, x, y1));
  for (let y = y0; y <= y1; y++) line(toScreen(g, x0, y), toScreen(g, x1, y));
}

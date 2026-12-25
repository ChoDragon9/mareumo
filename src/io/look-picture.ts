// look.png: 원본 위에 잰 바닥선(빨강)과 맞는 바닥선(초록), 기준점을 겹쳐 그려요.
import type { LookResult } from '../core/look.ts';
import type { Pixels } from '../core/outline.ts';
import { textWidth, writeText } from './font.ts';
import { newImage, type Image } from './png.ts';

const RED = [255, 60, 60], GREEN = [60, 230, 120], WHITE = [255, 255, 255], AMBER = [255, 190, 60], TONE: Record<LookResult['verdict'], number[]> = { 합격: [90, 210, 130], 불합격: [255, 70, 70], '확인 필요': [255, 190, 60], '판정 못 함': [150, 160, 180] };

export function lookPicture(src: Pixels, r: LookResult, longest = 720, dropped: { at: [number, number, number, number] }[] = [], marks?: { cross?: [number, number]; lines?: [[number, number], [number, number]][] }): Image {
  const k = src.width >= longest || src.height >= longest ? longest / Math.max(src.width, src.height) : Math.max(1, Math.floor(longest / 2 / Math.max(src.width, src.height))), pad = 16, head = 26;
  const w = Math.round(src.width * k), h = Math.round(src.height * k), img = newImage(Math.max(w, 250) + pad * 2, h + pad * 2 + head), ox = pad + (img.width - pad * 2 - w >> 1), oy = pad + head;
  const dot = (x: number, y: number, c: number[]) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= img.width || y >= img.height) return; const i = (y * img.width + x) * 4; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255; };
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) { const on = x >= ox && y >= oy && x < ox + w && y < oy + h; dot(x, y, on ? (((x - ox) >> 3) + ((y - oy) >> 3)) & 1 ? [52, 56, 66] : [44, 48, 57] : [30, 33, 40]); }
  const n = k < 1 ? 2 : 1; // 줄여 그릴 때만 여러 점을 평균 내요
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0, c = [0, 0, 0]; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const X = Math.min(src.width - 1, Math.floor((x + (i + 0.5) / n) / k)), Y = Math.min(src.height - 1, Math.floor((y + (j + 0.5) / n) / k)), s = (Y * src.width + X) * 4, q = src.data[s + 3]; a += q; for (let m = 0; m < 3; m++) c[m] += src.data[s + m] * q; }
    if (!a) continue; const o = ((y + oy) * img.width + x + ox) * 4, al = a / (n * n) / 255; c = c.map(v => v / a); for (let m = 0; m < 3; m++) img.data[o + m] = c[m] * al + img.data[o + m] * (1 - al);
  }
  const line = (a: [number, number], b: [number, number], c: number[], thick: number) => { const d = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])), m = Math.ceil(d * k * 1.5) + 1; for (let i = 0; i <= m; i++) { const x = (a[0] + (b[0] - a[0]) * i / m) * k + ox, y = (a[1] + (b[1] - a[1]) * i / m) * k + oy; for (let t = 0; t < thick; t++) dot(x, y + t, c); } };
  const label = (s: string, x: number, y: number, c: number[]) => { const tw = textWidth(s, 2); x = Math.max(2, Math.min(img.width - tw - 4, Math.round(x))); y = Math.max(2, Math.min(img.height - 18, Math.round(y))); for (let b = -2; b < 16; b++) for (let a = -2; a < tw + 2; a++) dot(x + a, y + b, [15, 17, 22]); writeText(s, x, y, 2, (a, b) => dot(a, b, c)); };
  for (const { at: [x, y, dw, dh] } of dropped) { const p: [number, number][] = [[x - 3, y - 3], [x + dw + 3, y - 3], [x + dw + 3, y + dh + 3], [x - 3, y + dh + 3]]; p.forEach((q, i) => line(q, p[(i + 1) % 4], AMBER, 2)); if (dropped.length <= 6) label('뺀 조각', x * k + ox - 20, y * k + oy - 24, AMBER); }
  if (r.anchor && r.left && r.right && r.cells) {
    const [ax, ay] = r.anchor, span = (e: { from: [number, number]; to: [number, number] }, dir: number) => Math.max(...[e.from, e.to].map(p => (p[0] - ax) * dir)), L = span(r.left, -1), R = span(r.right, 1), tan = (d: number) => Math.tan(d * Math.PI / 180);
    line([ax, ay], [ax - L, ay - L * tan(r.theta)], GREEN, 2); line([ax, ay], [ax + R, ay - R * tan(r.theta)], GREEN, 2);
    line([ax, ay], [ax - L, ay - L * tan(r.left.angle)], RED, 2); line([ax, ay], [ax + R, ay - R * tan(r.right.angle)], RED, 2);
    for (let i = -6; i <= 6; i++) { dot(ax * k + ox + i, ay * k + oy, WHITE); dot(ax * k + ox, ay * k + oy + i, WHITE); }
    label(r.left.angle.toFixed(1), (ax - L / 2) * k + ox - 50, (ay - L / 2 * tan(r.left.angle)) * k + oy + 10, RED); label(r.right.angle.toFixed(1), (ax + R / 2) * k + ox + 6, (ay - R / 2 * tan(r.right.angle)) * k + oy + 10, RED);
  }
  // 세워 두는 그림: 발 자리(흰 십자)와 몸 상자의 바닥(초록)
  for (const [a, b] of marks?.lines ?? []) line(a, b, GREEN, 2);
  if (marks?.cross) for (let i = -9; i <= 9; i++) for (let t = -1; t <= 1; t++) { dot(marks.cross[0] * k + ox + i, marks.cross[1] * k + oy + t, WHITE); dot(marks.cross[0] * k + ox + t, marks.cross[1] * k + oy + i, WHITE); }
  const only = r.oneSided ? r.left ?? r.right : undefined;
  if (only) { const [a, b] = [only.from, only.to], low = a[1] > b[1] ? a : b, far = low === a ? b : a, dir = Math.sign(far[0] - low[0]), n = Math.abs(far[0] - low[0]); line(low, [far[0], low[1] - n * Math.tan(r.theta * Math.PI / 180)], GREEN, 2); line(a, b, RED, 2); label(only.angle.toFixed(1), (low[0] + dir * n / 2) * k + ox, (low[1] + far[1]) / 2 * k + oy + 12, RED); }
  writeText(r.verdict, pad, 12, 2, (x, y) => dot(x, y, TONE[r.verdict])); if (!marks) { const ok = `맞는 값 ${r.theta.toFixed(1)}`; writeText(ok, img.width - pad - textWidth(ok, 2), 12, 2, (x, y) => dot(x, y, GREEN)); }
  return img;
}

/** 여러 장을 한 장에 모아요. 번호는 화면 글과 JSON의 번호와 같아요. */
export function sheet(images: { image: Image; label: string }[], columns = Math.ceil(Math.sqrt(images.length))): Image {
  const cw = Math.max(...images.map(i => i.image.width)), ch = Math.max(...images.map(i => i.image.height)) + 20, rows = Math.ceil(images.length / columns), out = newImage(cw * columns, ch * rows); for (let i = 0; i < out.data.length; i += 4) out.data.set([30, 33, 40, 255], i);
  images.forEach(({ image, label }, n) => { const x0 = (n % columns) * cw, y0 = Math.floor(n / columns) * ch; for (let y = 0; y < image.height; y++) out.data.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), ((y + y0 + 20) * out.width + x0) * 4); writeText(label, x0 + 16, y0 + 6, 2, (x, y) => out.data.set([255, 255, 255, 255], (y * out.width + x) * 4)); });
  return out;
}

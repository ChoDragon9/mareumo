// 카메라를 마음대로 돌려 상자와 집을 그리는 시험 재료. 제품 코드와 따로 짰어요.
import { blank } from './canvas.mjs';
const rad = d => d * Math.PI / 180;
/** cam: { size: 바닥 한 칸 변의 픽셀, pitch: 내려다보는 각도, yaw: 45가 기본, roll: 그림을 시계 방향으로 돌린 각도, near: 원근 카메라까지의 거리(칸, 없으면 원근 없음) } */
export function shot(faces, cam, o = {}) {
  const { size = 60, pitch = 30, yaw = 45, roll = 0, near = 0 } = cam, ss = o.ss ?? 1, pad = o.pad ?? 12, cy = Math.cos(rad(yaw)), sy = Math.sin(rad(yaw)), cp = Math.cos(rad(pitch)), sp = Math.sin(rad(pitch)), cr = Math.cos(rad(roll)), sr = Math.sin(rad(roll));
  const all = faces.flatMap(f => f.p), mid = [0, 1, 2].map(k => (Math.min(...all.map(p => p[k])) + Math.max(...all.map(p => p[k]))) / 2);
  const proj = ([x, y, z]) => { x -= mid[0]; y -= mid[1]; z -= mid[2]; const r = x * cy - y * sy, f = x * sy + y * cy, u = -z * cp + f * sp, d = f * cp + z * sp, k = near ? near / (near - d) : 1, X = r * size * k, Y = u * size * k; return [X * cr - Y * sr, X * sr + Y * cr, d]; };
  const P = faces.map(f => ({ q: f.p.map(proj), c: f.c })), xs = P.flatMap(f => f.q.map(v => v[0])), ys = P.flatMap(f => f.q.map(v => v[1])), x0 = Math.floor(Math.min(...xs)) - pad, y0 = Math.floor(Math.min(...ys)) - pad, w = Math.ceil(Math.max(...xs)) + pad - x0, h = Math.ceil(Math.max(...ys)) + pad - y0;
  const W = w * ss, H = h * ss, col = new Float32Array(W * H * 4), zb = new Float32Array(W * H).fill(-1e9);
  for (const f of P) { const q = f.q.map(([x, y, d]) => [(x - x0) * ss, (y - y0) * ss, d]); for (let i = 1; i + 1 < q.length; i++) tri(q[0], q[i], q[i + 1], f.c); }
  function tri(a, b, c, color) { const det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(det) < 1e-9) return;
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y < Math.min(H, Math.ceil(Math.max(a[1], b[1], c[1]))); y++) for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x < Math.min(W, Math.ceil(Math.max(a[0], b[0], c[0]))); x++) {
      const px = x + .5 - a[0], py = y + .5 - a[1], u = (px * (c[1] - a[1]) - py * (c[0] - a[0])) / det, v = ((b[0] - a[0]) * py - (b[1] - a[1]) * px) / det; if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
      const d = a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * v, i = y * W + x; if (d <= zb[i]) continue; zb[i] = d; col.set([...color, 255], i * 4); } }
  const img = blank(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let r = [0, 0, 0], a = 0; for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const s = ((y * ss + j) * W + x * ss + i) * 4; if (col[s + 3]) { a++; r[0] += col[s]; r[1] += col[s + 1]; r[2] += col[s + 2]; } } if (a) img.data.set([r[0] / a, r[1] / a, r[2] / a, 255 * a / ss / ss], (y * w + x) * 4); }
  return { img, at: p => { const v = proj(p); return [v[0] - x0, v[1] - y0]; } };
}
export function boxFaces(x0, y0, z0, x1, y1, z1, c = [200, 150, 90]) { const s = k => c.map(v => v * k); return [{ p: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c }, { p: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], c: s(.8) }, { p: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], c: s(.6) }, { p: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], c: s(.5) }, { p: [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], c: s(.5) }]; }
/** 박공지붕 집: 용마루가 y 방향, 지붕 기울기 slope도 */
export function houseFaces(w, d, h, slope = 45, over = 0.08) { const t = h + Math.tan(rad(slope)) * (w / 2), e = h - Math.tan(rad(slope)) * over, r = [190, 80, 60]; return [...boxFaces(0, 0, 0, w, d, h, [220, 205, 175]), { p: [[0, d, h], [w, d, h], [w / 2, d, t]], c: [176, 164, 140] }, { p: [[-over, -over, e], [w / 2, -over, t], [w / 2, d + over, t], [-over, d + over, e]], c: r }, { p: [[w + over, -over, e], [w / 2, -over, t], [w / 2, d + over, t], [w + over, d + over, e]], c: r.map(v => v * .7) }]; }
/** 원통 */
export function barrelFaces(r, h, n = 40) { const c = i => [r * Math.cos(i / n * 2 * Math.PI) + r, r * Math.sin(i / n * 2 * Math.PI) + r], out = [{ p: Array.from({ length: n }, (_, i) => [...c(i), h]), c: [170, 110, 60] }]; for (let i = 0; i < n; i++) { const a = c(i), b = c(i + 1); out.push({ p: [[...a, 0], [...b, 0], [...b, h], [...a, h]], c: [120 + (i % 4) * 8, 78, 44] }); } return out; }
export const over = (img, bg) => { const o = blank(img.width, img.height); for (let i = 0; i < o.width * o.height; i++) { const b = typeof bg === 'function' ? bg(i % o.width, i / o.width | 0) : bg, a = img.data[i * 4 + 3] / 255; for (let k = 0; k < 3; k++) o.data[i * 4 + k] = img.data[i * 4 + k] * a + b[k] * (1 - a); o.data[i * 4 + 3] = 255; } return o; };
/** 바닥 둘레에 풀과 돌을 그려 넣어요. edge: 바닥선 위의 점들 [x, y] */
export function mess(img, edges, r, kind = 'grass') {
  const o = { width: img.width, height: img.height, data: new Uint8Array(img.data) }, put = (x, y, c) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < o.width && y < o.height) o.data.set([...c, 255], (y * o.width + x) * 4); };
  for (const [a, b] of edges) { const len = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s < len; s += 3 + r() * 14) { const x = a[0] + (b[0] - a[0]) * s / len, y = a[1] + (b[1] - a[1]) * s / len; if (kind === 'grass') { for (let i = 0; i < 3; i++) { const dx = (r() - .5) * 4, h = 3 + r() * 6, dn = r() * 3; for (let t = -dn; t < h; t++) put(x + dx * t / h, y - t, [60, 130 + r() * 40, 50]); } } else { const q = 2 + r() * 4; for (let j = -q; j <= q; j++) for (let i = -q * 1.3; i <= q * 1.3; i++) if ((i / 1.3) ** 2 + j * j <= q * q) put(x + i, y + j, [130, 130, 135]); } } }
  return o;
}
/** 바닥에 드리운 부드러운 타원 그림자 */
export function shadow(img, cx, cy, rx, ry, strength = 110) { const o = { width: img.width, height: img.height, data: new Uint8Array(img.data) }; for (let y = 0; y < o.height; y++) for (let x = 0; x < o.width; x++) { const d = Math.hypot((x - cx) / rx, (y - cy) / ry), i = (y * o.width + x) * 4, a = o.data[i + 3]; if (d < 1 && a < 255) { const s = Math.min(255, strength * (1 - d) * 2); if (s > a) o.data.set([20, 20, 30, s], i); } } return o; }

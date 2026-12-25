// 공과 상자로 된 간단한 사람을 2:1 쿼터뷰로 그리는 시험 재료. 참값(발 위치, 방향, 걷는 빠르기)을 함께 알 수 있어요.
import { blank } from './canvas.mjs';
// 세계: x=오른쪽 아래, y=왼쪽 아래, z=위. 타일 한 변 = 1.
export const makeCam = (W, pitch = Math.PI / 6) => { const s = W / Math.SQRT2; return { s, W, H: W * Math.sin(pitch), Z: s * Math.cos(pitch), pitch,
  p: (x, y, z) => [(x - y) * W / 2, (x + y) * W * Math.sin(pitch) / 2 - z * s * Math.cos(pitch)],
  d: (x, y, z) => (x + y) / Math.SQRT2 * Math.cos(pitch) + z * Math.sin(pitch) }; };
export function scene(w, h, ox, oy, cam) {
  const img = blank(w, h), zb = new Float32Array(w * h).fill(-1e9);
  const L = [-0.35, 0.2, 0.9]; // 화면 왼쪽 위에서 오는 빛 (화면x, 카메라쪽, 위)
  const n = Math.hypot(...L); L.forEach((v, i) => L[i] = v / n);
  return { img,
    ball(x, y, z, r, c) { const [px, py] = cam.p(x, y, z), D = cam.d(x, y, z), R = r * cam.s, cx = px + ox, cy = py + oy;
      for (let Y = Math.floor(cy - R); Y <= cy + R; Y++) for (let X = Math.floor(cx - R); X <= cx + R; X++) { if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const dx = (X + .5 - cx) / R, dy = (Y + .5 - cy) / R, q = dx * dx + dy * dy; if (q > 1) continue; const dz = Math.sqrt(1 - q), dep = D + dz * r, i = Y * w + X; if (dep <= zb[i]) continue; zb[i] = dep;
        const l = 0.45 + 0.55 * Math.max(0, dx * L[0] + dz * L[1] - dy * L[2]); for (let k = 0; k < 3; k++) img.data[i * 4 + k] = Math.min(255, c[k] * l); img.data[i * 4 + 3] = 255; } },
    // 상자: 보이는 세 면을 점마다 깊이와 함께 그려요. c = [윗면, 왼쪽 면(y쪽), 오른쪽 면(x쪽)]
    box(x0, y0, z0, x1, y1, z1, c, tex) { const face = (o0, u, v, col) => { const c4 = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => o0.map((q, i) => q + u[i] * a + v[i] * b)), q = c4.map(k => { const [a, b] = cam.p(...k); return [a + ox, b + oy]; });
        const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1]], e2 = [q[3][0] - q[0][0], q[3][1] - q[0][1]], det = e1[0] * e2[1] - e1[1] * e2[0]; if (Math.abs(det) < 1e-9) return;
        const xs = q.map(k => k[0]), ys = q.map(k => k[1]);
        for (let Y = Math.max(0, Math.floor(Math.min(...ys))); Y < Math.min(h, Math.max(...ys)); Y++) for (let X = Math.max(0, Math.floor(Math.min(...xs))); X < Math.min(w, Math.max(...xs)); X++) { const px = X + .5 - q[0][0], py = Y + .5 - q[0][1], a = (px * e2[1] - py * e2[0]) / det, b = (e1[0] * py - e1[1] * px) / det; if (a < 0 || b < 0 || a >= 1 || b >= 1) continue;
          const W3 = o0.map((k, i) => k + u[i] * a + v[i] * b), dep = cam.d(...W3), i = Y * w + X; if (dep <= zb[i] + 1e-6) continue; zb[i] = dep; const k = tex ? tex(W3, col) : col; for (let n = 0; n < 3; n++) img.data[i * 4 + n] = Math.max(0, Math.min(255, k[n])); img.data[i * 4 + 3] = 255; } };
      face([x0, y0, z1], [x1 - x0, 0, 0], [0, y1 - y0, 0], c[0]); face([x0, y1, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], c[1]); face([x1, y0, z0], [0, y1 - y0, 0], [0, 0, z1 - z0], c[2]); },
    limb(a, b, ra, rb, c, steps = 14) { for (let i = 0; i <= steps; i++) { const t = i / steps; this.ball(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, ra + (rb - ra) * t, c); } } };
}
// dir: 바라보는 각도 (세계 각도, 라디안). phase 0..1 걷기. stride: 한 바퀴에 나아가는 거리(타일)
export function drawMan(sc, X, Y, dir, phase, o = {}) {
  const H = o.height ?? 1.25, stride = o.stride ?? 0.9, f = [Math.cos(dir), Math.sin(dir)], r = [f[1], -f[0]]; // r = 왼쪽. x가 오른쪽 아래, y가 왼쪽 아래라 화면에서 각도가 시계 방향으로 커져요
  const P = (fw, side, z) => [X + f[0] * fw + r[0] * side, Y + f[1] * fw + r[1] * side, z];
  const hipZ = H * .5, sh = H * .78, feet = [];
  for (const [s, off] of [[1, 0], [-1, .5]]) {
    let q = (phase + off) % 1, fw, z = 0; const half = stride / 4;
    if (q < .5) fw = half - q * 2 * (2 * half); else { const t = (q - .5) * 2; fw = -half + t * 2 * half; z = Math.sin(t * Math.PI) * H * .09; }
    if (o.still) { fw = 0; z = 0; }
    const foot = P(fw, s * H * .07, z + .045 * H), hip = P(0, s * H * .06, hipZ), knee = P(fw * .5 + H * .05, s * H * .065, hipZ * .52 + z * .6);
    sc.limb(hip, knee, .06 * H, .05 * H, o.pants ?? [70, 80, 140]); sc.limb(knee, foot, .05 * H, .04 * H, o.pants ?? [70, 80, 140]); sc.limb(foot, P(fw + H * .08, s * H * .07, z + .035 * H), .045 * H, .035 * H, [90, 60, 40]);
    const aw = -fw * .9, hand = P(aw, s * H * .17, H * .45), el = P(aw * .3, s * H * .17, H * .62), so = P(0, s * H * .13, sh);
    const col = s > 0 ? (o.armL ?? [210, 70, 60]) : (o.armR ?? [235, 180, 60]); // 왼팔 빨강, 오른팔 노랑: 좌우 반전을 눈으로 알 수 있게
    sc.limb(so, el, .05 * H, .042 * H, col); sc.limb(el, hand, .042 * H, .038 * H, col);
    feet.push({ side: s > 0 ? 'L' : 'R', ground: q < .5 || !!o.still, at: P(fw, s * H * .07, 0) });
  }
  sc.limb(P(0, 0, hipZ), P(0, 0, sh), .1 * H, .12 * H, o.shirt ?? [80, 150, 110]);
  sc.ball(...P(0, 0, H * .9), H * .1, o.hair ?? [60, 40, 30]); sc.ball(...P(H * .035, 0, H * .89), H * .085, [240, 200, 170]);
  return feet;
}

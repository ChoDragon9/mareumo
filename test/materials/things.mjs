import { blank, set } from './canvas.mjs'; import { makeCam, scene } from './figure.mjs';
export const noise = (x, y, s = 0) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 982451653)) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
// 정확히 맞물리는 2:1 마름모. 점 가운데로 판정하면 W가 4의 배수일 때 겹침도 빈틈도 없어요.
export function diamond(W, H, base, o = {}) { const im = blank(W, H + (o.extra ?? 0)), dx = o.dx ?? 0, dy = o.dy ?? 0, g = o.grow ?? 1; for (let y = 0; y < im.height; y++) for (let x = 0; x < W; x++) if (Math.abs(x + .5 - W / 2 - dx) / (W / 2) + Math.abs(y + .5 - H / 2 - dy) / (H / 2) < g) { const n = (noise(x >> 1, y, o.seed ?? 1) - .5) * (o.rough ?? 16); set(im, x, y, base.map(c => Math.max(0, Math.min(255, c + n)))); } return im; }
const plank = (a = 14) => ([x, y, z], c) => { const k = (Math.floor((x + y) * 12) & 1) ? -a : 0; return c.map(v => v + k); };
const brick = ([x, y, z], c) => { const r = Math.floor(z * 6), u = (x + y) * 4 + (r & 1) * .5; return (z * 6 - r < .14 || u - Math.floor(u) < .08) ? c.map(v => v - 35) : c; };
// 물체: { img, anchor:[x,y] 발자국의 뒤쪽 꼭짓점(0,0,0)이 놓이는 점, size:[w,d], tall }
export function prop(kind, W = 128) { const cam = makeCam(W), spec = {
  crate: [1, 1, .8, s => s.box(.12, .12, 0, .88, .88, .7, [[205, 160, 100], [165, 120, 70], [135, 95, 55]], plank())],
  barrel: [1, 1, 1, s => { for (let i = 0; i <= 24; i++) s.ball(.5, .5, .08 + i * .028, .24 + .05 * Math.sin(i / 24 * Math.PI), i % 8 < 2 ? [90, 90, 100] : [150, 95, 55]); }],
  wallX: [1, 1, 1.2, s => s.box(0, .38, 0, 1, .62, 1.1, [[190, 185, 175], [150, 145, 140], [115, 112, 110]], brick)],
  wallY: [1, 1, 1.2, s => s.box(.38, 0, 0, .62, 1, 1.1, [[190, 185, 175], [150, 145, 140], [115, 112, 110]], brick)],
  fence3: [3, 1, .8, s => { for (let i = 0; i < 7; i++) s.box(i * .49, .45, 0, i * .49 + .06, .55, .6, [[200, 160, 110], [160, 120, 80], [130, 95, 60]]); s.box(0, .48, .38, 3, .52, .48, [[200, 160, 110], [170, 128, 85], [130, 95, 60]]); }],
  tree: [1, 1, 2.6, s => { s.limb([.5, .5, 0], [.5, .5, 1], .1, .08, [110, 75, 45]); for (const [x, y, z, r] of [[.5, .5, 1.5, .5], [.75, .5, 1.3, .38], [.4, .8, 1.3, .38], [.5, .5, 1.95, .34], [.25, .4, 1.4, .36]]) s.ball(x, y, z, r, [70, 140, 65]); }],
  house: [2, 2, 2.4, s => { s.box(.08, .08, 0, 1.92, 1.92, 1.2, [[220, 200, 170], [215, 195, 165], [175, 155, 130]], brick); s.box(.7, 1.9, 0, 1.15, 1.96, .8, [[100, 65, 40], [110, 70, 45], [80, 50, 30]]); for (let i = 0; i < 10; i++) s.box(i * .1, 0, 1.2 + i * .1, 2 - i * .1, 2, 1.3 + i * .1, [[190, 80, 60], [160, 62, 48], [130, 48, 38]]); }],
}[kind]; const [w, d, t, draw] = spec, iw = Math.ceil((w + d) * W / 2), top = Math.ceil(t * cam.Z), ih = Math.ceil((w + d) * W / 4) + top, ox = d * W / 2; const sc = scene(iw, ih, ox, top, cam); draw(sc); return { kind, img: sc.img, anchor: [ox, top], size: [w, d], tall: t }; }

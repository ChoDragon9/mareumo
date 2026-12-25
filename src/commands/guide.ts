// mareumo guide --footprint 2x3x1.5 --tile 64x32 --out 폴더 (다9)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { naturalZPx, pitchOf, slopeOf, type Grid } from '../core/coords.ts';
import { lookAt } from '../core/look.ts';
import { anchorPoint } from '../core/order.ts';
import { drawBoxes } from '../core/raster.ts';
import { newImage, writePng } from '../io/png.ts';
import { InputError } from '../io/scene.ts';
import type { Outcome } from '../report.ts';

const BACK = [0, 200, 80], LONG_SIDE = 1024;

export function guideCommand(out: string | null, o: { footprint?: string; tile?: string }): Outcome {
  const bad: string[] = [], nums = (s: string | undefined, n: number) => { const v = (s ?? '').split(/[x×,]/i).map(Number); return v.length === n && v.every(q => Number.isFinite(q) && q > 0) ? v : null; };
  const size = nums(o.footprint, 3), tile = o.tile === undefined ? [64, 32] : nums(o.tile, 2);
  if (!size) bad.push(`--footprint에 "가로x세로x높이"를 칸 수로 적어 주세요. 예: 2x3x1.5${o.footprint ? ` (지금 "${o.footprint}")` : ''}`);
  if (!tile) bad.push(`--tile은 64x32처럼 적어 주세요 (지금 "${o.tile}")`); else if (tile[1] >= tile[0]) bad.push('마름모 시점의 바닥 한 칸은 세로가 가로보다 작아야 해요');
  if (!out) bad.push('밑그림을 저장할 --out 폴더를 적어 주세요');
  if (bad.length || !size || !tile || !out) throw new InputError(bad);

  const [w, d, h] = size, [W, H] = tile, zPx = naturalZPx('diamond', W, H), box = [{ lo: [0, 0, 0] as [number, number, number], hi: [w, d, h] as [number, number, number] }];
  const wide = (w + d) * W / 2, tall = (w + d) * H / 2 + h * zPx, scale = Math.max(1, Math.floor(LONG_SIDE * 0.8 / Math.max(wide, tall))), g: Grid = { view: 'diamond', W: W * scale, H: H * scale, zPx: zPx * scale };
  const L = drawBoxes(g, box, [255, 255, 255]), pad = Math.round(Math.max(L.w, L.h) * 0.12), img = newImage(L.w + pad * 2, L.h + pad * 2), [ax, ay] = anchorPoint(g, box);
  for (let i = 0; i < img.data.length; i += 4) img.data.set([...BACK, 255], i);
  // 세 면을 다른 밝기로 칠하고(빛은 왼쪽 위), 면이 바뀌는 자리에 선을 그어요
  const line = Math.max(2, Math.round(scale * W / 160)), tone = [[0, 0, 0], [150, 148, 144], [200, 197, 190], [240, 237, 230]], map = new Uint8Array(L.w * L.h);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.rgba[(y * L.w + x) * 4 + 3]) map[y * L.w + x] = faceAt(g, w, d, h, x + L.x + 0.5, y + L.y + 0.5);
  const k = (x: number, y: number) => (x < 0 || y < 0 || x >= L.w || y >= L.h ? 0 : map[y * L.w + x]);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) { const f = k(x, y); if (!f) continue; let edge = false; for (const [i, j] of [[line, 0], [-line, 0], [0, line], [0, -line]]) if (k(x + i, y + j) !== f) edge = true; img.data.set(edge ? [40, 40, 46, 255] : [...tone[f], 255], ((y + pad) * img.width + x + pad) * 4); }
  const big: [number, number] = [ax - L.x + pad, ay - L.y + pad], small: [number, number] = big.map(v => +(v / scale).toFixed(2)) as [number, number];
  const theta = slopeOf(W, H) * 180 / Math.PI, pitch = pitchOf(W, H) * 180 / Math.PI, r = lookAt(img, g.W, g.H);
  const ok = r.verdict === '합격' && !!r.cells && Math.abs(r.cells[0] - w) < 0.05 && Math.abs(r.cells[1] - d) < 0.05 && Math.hypot(r.anchor![0] - big[0], r.anchor![1] - big[1]) < 2 * scale;
  const ask = `붙인 밑그림의 상자 안에 [그릴 물체]를 그려 주세요. 물체의 바닥은 상자의 바닥선에 정확히 맞추고, 상자 밖으로 나가지 않게 해 주세요. 원근 없이 평행하게 그리고(카메라 ${pitch.toFixed(0)}도 위, 바닥선 ${theta.toFixed(1)}도), 세로 모서리는 똑바로 세워 주세요. 빛은 왼쪽 위에서 와요. 상자의 선은 지우고, 배경은 밑그림의 초록색 한 가지로 그대로 두고(그릴 물체가 초록색이면 배경 전체를 자홍색 한 가지로 바꾸고), 바닥 그림자는 그리지 말아 주세요.`;
  mkdirSync(out, { recursive: true }); const png = join(out, 'guide.png'), jsonFile = join(out, 'guide.json');
  writePng(png, img); const json = { tool: 'mareumo guide', verdict: ok ? '합격' : '판정 못 함', tile: [W, H], footprint: size, image: { file: 'guide.png', scale, anchor: big }, afterShrink: { by: 1 / scale, anchor: small }, measured: { angles: r.left && r.right ? [r.left.angle, r.right.angle] : null, cells: r.cells ?? null, height: r.height ? r.height / g.zPx : null, anchor: r.anchor ?? null }, request: ask };
  writeFileSync(jsonFile, JSON.stringify(json, null, 2));
  return { verdict: ok ? '합격' : '판정 못 함', files: [png, jsonFile], json, text: [
    ok ? `합격: 바닥 ${w}×${d}칸, 높이 ${h}칸인 밑그림을 만들고, 다시 재서 각도와 크기가 맞는 것을 확인했어요.` : '판정 못 함: 밑그림은 만들었지만 다시 재서 확인하지 못했어요. 크기가 너무 작거나 얇은 상자일 수 있어요.', '',
    'AI에게 밑그림과 함께 줄 글', `"${ask}"`, '',
    `- 받은 그림은 1/${scale}로 줄이면 게임 크기(바닥 한 칸 ${W}×${H}px)가 돼요. 그때 anchor는 [${small.join(', ')}]예요.`, '- 받은 그림은 mareumo look으로 다시 재 주세요. AI가 밑그림을 얼마나 잘 따르는지는 아직 확인하지 못했어요.',
  ] };
}

/** 화면의 점이 상자의 어느 면인지. 3 윗면, 2 왼쪽 면, 1 오른쪽 면 */
function faceAt(g: Grid, w: number, d: number, h: number, sx: number, sy: number): number {
  const a = sx / (g.W / 2), b = sy / (g.H / 2), x = (a + b) / 2, y = (b - a) / 2, up = g.H / g.zPx; const t = [w - x, d - y, h / up]; const m = Math.min(...t); return m === t[2] ? 3 : m === t[1] ? 2 : 1;
}

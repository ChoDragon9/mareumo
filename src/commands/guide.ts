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
/** 둘레 여백까지 넣은 밑그림 한 변의 한도(px). 메모리를 다 쓰지 않으려는 것이지 판정 기준이 아니에요 (임시) */
const MOST_SIDE = 8192, PAD = 0.12;
/** 문 높이 ÷ 사람 키. 집의 나가는 문은 열린 높이가 78인치 이상이어야 하고(미국 주택 건축 기준 IRC R311.2), 어른 남자의 평균 키는 68.9인치예요(미국 질병통제예방센터 CDC, 2021~2023년 조사). 78 ÷ 68.9 = 1.13. 요청 글에만 쓰고 판정에는 쓰지 않아요 */
export const DOOR_PER_PERSON = 78 / 68.9;
const PERSON = [70, 110, 235];

export function guideCommand(out: string | null, o: { footprint?: string; tile?: string; walker?: string }): Outcome {
  const bad: string[] = [], nums = (s: string | undefined, n: number) => { const v = (s ?? '').split(/[x×,]/i).map(Number); return v.length === n && v.every(q => Number.isFinite(q) && q > 0) ? v : null; };
  const size = nums(o.footprint, 3), tile = o.tile === undefined ? [64, 32] : nums(o.tile, 2);
  if (!size) bad.push(`--footprint에 "가로x세로x높이"를 칸 수로 적어 주세요. 예: 2x3x1.5${o.footprint ? ` (지금 "${o.footprint}")` : ''}`);
  if (!tile) bad.push(`--tile은 64x32처럼 적어 주세요 (지금 "${o.tile}")`); else if (tile[1] >= tile[0]) bad.push('마름모 시점의 바닥 한 칸은 세로가 가로보다 작아야 해요');
  const walker = o.walker === undefined ? undefined : nums(o.walker, 3); if (walker === null) bad.push(`--walker는 장면 파일의 walker처럼 사람의 가로x세로x키를 칸 수로 적어 주세요. 예: 0.5x0.5x1.5 (지금 "${o.walker}")`);
  if (!out) bad.push('밑그림을 저장할 --out 폴더를 적어 주세요');
  if (bad.length || !size || !tile || !out) throw new InputError(bad);

  const [w, d, h] = size, [W, H] = tile, zPx = naturalZPx('diamond', W, H), box = [{ lo: [0, 0, 0] as [number, number, number], hi: [w, d, h] as [number, number, number] }];
  const wide = (w + d) * W / 2, tall = (w + d) * H / 2 + h * zPx;
  // 키 막대까지 넣은 크기도 봐요. 상자에 맞춘 배율로는 막대가 긴 변(1024px)을 넘을 때만 배율을 낮춰요 (검수 11)
  const wideAll = walker ? Math.max(w * W / 2, (w + 0.76) * W / 2) + d * W / 2 : wide, tallAll = walker ? Math.max((w + d) * H / 2, (w + 0.92) * H / 2) + Math.max(h * zPx, walker[2] * zPx - (w + 0.6) * H / 2) : tall;
  const boxScale = Math.max(1, Math.floor(LONG_SIDE * 0.8 / Math.max(wide, tall))), scale = Math.max(1, Math.min(boxScale, Math.floor(LONG_SIDE / Math.max(wideAll, tallAll))));
  const side = Math.max(wideAll, tallAll) * scale, margin = 2 * Math.round(side * PAD);
  if (side + margin > MOST_SIDE) throw new InputError([`밑그림이 여백까지 ${Math.round(wideAll * scale + margin)}×${Math.round(tallAll * scale + margin)}px이라 너무 커요 (한 변 ${MOST_SIDE}px까지). --footprint, --walker의 키, --tile을 봐 주세요`]);
  const g: Grid = { view: 'diamond', W: W * scale, H: H * scale, zPx: zPx * scale };
  // 사람의 키를 알려 주는 막대: 상자의 오른쪽에, 화면에서 상자와 떨어지게 세워요. 문과 창의 크기를 맞추는 데 쓰라고 그려요 (검수 P43)
  const post = walker ? [{ lo: [w + 0.6, 0, 0] as [number, number, number], hi: [w + 0.76, 0.16, walker[2]] as [number, number, number] }] : null, P = post ? drawBoxes(g, post, PERSON as [number, number, number]) : null;
  const B = drawBoxes(g, box, [255, 255, 255]), x0 = Math.min(B.x, P?.x ?? B.x), y0 = Math.min(B.y, P?.y ?? B.y), L = { ...B, x: x0, y: y0, w: Math.max(B.x + B.w, P ? P.x + P.w : 0) - x0, h: Math.max(B.y + B.h, P ? P.y + P.h : 0) - y0, rgba: new Uint8Array(0) };
  { const rgba = new Uint8Array(L.w * L.h * 4); for (let y = 0; y < B.h; y++) rgba.set(B.rgba.subarray(y * B.w * 4, (y + 1) * B.w * 4), ((y + B.y - y0) * L.w + B.x - x0) * 4); L.rgba = rgba; }
  const pad = Math.round(Math.max(L.w, L.h) * PAD), img = newImage(L.w + pad * 2, L.h + pad * 2), [ax, ay] = anchorPoint(g, box);
  for (let i = 0; i < img.data.length; i += 4) img.data.set([...BACK, 255], i);
  // 세 면을 다른 밝기로 칠하고(빛은 왼쪽 위), 면이 바뀌는 자리에 선을 그어요
  const line = Math.max(2, Math.round(scale * W / 160)), tone = [[0, 0, 0], [150, 148, 144], [200, 197, 190], [240, 237, 230]], map = new Uint8Array(L.w * L.h);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.rgba[(y * L.w + x) * 4 + 3]) map[y * L.w + x] = faceAt(g, w, d, h, x + L.x + 0.5, y + L.y + 0.5);
  const k = (x: number, y: number) => (x < 0 || y < 0 || x >= L.w || y >= L.h ? 0 : map[y * L.w + x]);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) { const f = k(x, y); if (!f) continue; let edge = false; for (const [i, j] of [[line, 0], [-line, 0], [0, line], [0, -line]]) if (k(x + i, y + j) !== f) edge = true; img.data.set(edge ? [40, 40, 46, 255] : [...tone[f], 255], ((y + pad) * img.width + x + pad) * 4); }
  const big: [number, number] = [ax - L.x + pad, ay - L.y + pad], small: [number, number] = big.map(v => +(v / scale).toFixed(2)) as [number, number];
  const theta = slopeOf(W, H) * 180 / Math.PI, pitch = pitchOf(W, H) * 180 / Math.PI, r = lookAt(img, g.W, g.H);
  // 막대는 다시 잰 뒤에 그려요. 막대가 있으면 상자의 바닥 변을 재는 데 끼어들어요
  if (P) for (let y = 0; y < P.h; y++) for (let x = 0; x < P.w; x++) { const a = P.rgba[(y * P.w + x) * 4 + 3]; if (a) img.data.set([P.rgba[(y * P.w + x) * 4], P.rgba[(y * P.w + x) * 4 + 1], P.rgba[(y * P.w + x) * 4 + 2], 255], ((y + P.y - y0 + pad) * img.width + x + P.x - x0 + pad) * 4); }
  const ok = r.verdict === '합격' && !!r.cells && Math.abs(r.cells[0] - w) < 0.05 && Math.abs(r.cells[1] - d) < 0.05 && Math.hypot(r.anchor![0] - big[0], r.anchor![1] - big[1]) < 2 * scale;
  const ask = `붙인 밑그림의 상자 안에 [그릴 물체]를 그려 주세요. 물체의 바닥은 상자의 바닥선에 정확히 맞추고, 상자 밖으로 나가지 않게 해 주세요. 원근 없이 평행하게 그리고(카메라 ${pitch.toFixed(0)}도 위, 바닥선 ${theta.toFixed(1)}도), 세로 모서리는 똑바로 세워 주세요. 빛은 왼쪽 위에서 와요. 상자의 선은 지우고, 배경은 밑그림의 초록색 한 가지로 그대로 두고(그릴 물체가 초록색이면 배경 전체를 자홍색 한 가지로 바꾸고), 바닥 그림자는 그리지 말아 주세요.${walker ? ` 상자 옆의 파란 막대는 이 게임에 나오는 사람의 키예요(상자 높이의 ${Math.round(walker[2] / h * 100)}%). 막대는 그리지 말고, 문과 창과 가구의 크기를 맞추는 데만 써 주세요. 문은 사람이 지나갈 수 있게 막대보다 조금 높게(막대의 ${DOOR_PER_PERSON.toFixed(2)}배쯤) 그려 주세요.` : ''}`;
  mkdirSync(out, { recursive: true }); const png = join(out, 'guide.png'), jsonFile = join(out, 'guide.json');
  const doorCells = walker ? walker[2] * DOOR_PER_PERSON : 0, low = walker && h < doorCells;
  writePng(png, img); const json = { tool: 'mareumo guide', verdict: ok ? '합격' : '판정 못 함', tile: [W, H], footprint: size, ...(walker ? { walker, door: { cells: +doorCells.toFixed(2), perPerson: +DOOR_PER_PERSON.toFixed(3) } } : {}), image: { file: 'guide.png', scale, anchor: big }, afterShrink: { by: 1 / scale, anchor: small }, measured: { angles: r.left && r.right ? [r.left.angle, r.right.angle] : null, cells: r.cells ?? null, height: r.height ? r.height / g.zPx : null, anchor: r.anchor ?? null }, request: ask };
  writeFileSync(jsonFile, JSON.stringify(json, null, 2));
  return { verdict: ok ? '합격' : '판정 못 함', files: [png, jsonFile], json, text: [
    ok ? `합격: 바닥 ${w}×${d}칸, 높이 ${h}칸인 밑그림을 만들고, 다시 재서 각도와 크기가 맞는 것을 확인했어요.` : '판정 못 함: 밑그림은 만들었지만 다시 재서 확인하지 못했어요. 크기가 너무 작거나 얇은 상자일 수 있어요.', '',
    'AI에게 밑그림과 함께 줄 글', `"${ask}"`, '',
    ...(walker ? [`- 사람의 키 ${walker[2]}칸을 파란 막대로 그려 넣었어요. 문은 ${doorCells.toFixed(2)}칸쯤이면 사람이 지나가는 것처럼 보여요${low ? `. 상자 높이(${h}칸)가 그보다 낮아서 문 달린 건물이라면 사람이 못 들어가는 것처럼 보일 수 있어요` : ''}`, '- AI가 막대까지 그려 넣었다면, 물체에서 떨어져 있고 상자 밖이라 look --sprite가 빼요. 막대를 보고 크기를 맞춰 주는지는 아직 확인하지 못했어요.'] : ['- 사람의 키를 --walker 0.5x0.5x1.5처럼 적으면 밑그림에 키를 나타내는 막대를 그리고 요청 글에도 넣어요. 문과 창의 크기가 사람과 맞게 나와요.']),
    `- 받은 그림은 1/${scale}로 줄이면 게임 크기(바닥 한 칸 ${W}×${H}px)가 돼요. 그때 anchor는 [${small.join(', ')}]예요.`, '- 받은 그림은 mareumo look으로 다시 재 주세요. AI가 밑그림을 얼마나 잘 따르는지는 아직 확인하지 못했어요.',
  ] };
}

/** 화면의 점이 상자의 어느 면인지. 3 윗면, 2 왼쪽 면, 1 오른쪽 면 */
function faceAt(g: Grid, w: number, d: number, h: number, sx: number, sy: number): number {
  const a = sx / (g.W / 2), b = sy / (g.H / 2), x = (a + b) / 2, y = (b - a) / 2, up = g.H / g.zPx; const t = [w - x, d - y, h / up]; const m = Math.min(...t); return m === t[2] ? 3 : m === t[1] ? 2 : 1;
}

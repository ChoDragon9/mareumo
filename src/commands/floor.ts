// mareumo floor 타일.png [--tile 64x32] [--from square] --out 폴더
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { slopeOf, toScreen, type View } from '../core/coords.ts';
import { checkFloor, fromSquare, insideTile, lay, type FloorReport } from '../core/floor.ts';
import { lookAt } from '../core/look.ts';
import type { Pixels } from '../core/outline.ts';
import { textWidth, writeText } from '../io/font.ts';
import { newImage, PngError, readPng, writePng, type Image } from '../io/png.ts';
import { InputError } from '../io/scene.ts';
import type { Outcome } from '../report.ts';
import { real } from './look.ts';

export interface FloorOptions { tile?: string; view?: string; from?: string }

export function floorCommand(file: string, out: string | null, o: FloorOptions): Outcome {
  const bad: string[] = [], view = (o.view ?? 'diamond') as View; let src: Image | null = null, W = 64, H = 32;
  try { src = readPng(file); } catch (e: any) { bad.push(e instanceof PngError ? `${file}: ${e.message}` : `${file}: 파일을 읽지 못했어요${e.code === 'ENOENT' ? ' (파일이 없어요)' : ` (${e.code ?? e.message})`}`); }
  if (!['diamond', 'square'].includes(view)) bad.push(`--view는 diamond나 square여야 해요 (지금 "${view}")`); if (o.from && o.from !== 'square') bad.push(`--from은 square만 쓸 수 있어요 (지금 "${o.from}")`);
  if (o.tile) { const m = /^(\d+)[x×,](\d+)$/i.exec(o.tile); if (m && +m[1] > 0 && +m[2] > 0) { W = +m[1]; H = +m[2]; } else bad.push(`--tile은 64x32처럼 픽셀 수로 적어 주세요 (지금 "${o.tile}")`); }
  else if (src && !o.from) { W = src.width; H = view === 'diamond' ? Math.round(src.width / 2) : src.height; }
  if (!bad.length && view === 'diamond') { if (H >= W) bad.push(`바닥 한 칸이 ${W}×${H}이면 마름모 시점의 각도가 나오지 않아요. 세로가 가로보다 작아야 해요`); if (W % 2 || H % 2) bad.push(`바닥 한 칸이 ${W}×${H}px이면 이웃 타일이 반 픽셀씩 밀려요. 마름모 타일의 가로와 세로는 짝수로 적어 주세요`); }
  if (o.from && view === 'square') bad.push('네모 타일은 네모 무늬를 그대로 쓰면 돼서 만들 것이 없어요'); if (o.from && !out) bad.push('--from square로 만든 타일을 저장할 --out 폴더를 적어 주세요');
  if (W * H > 4_000_000) bad.push(`바닥 한 칸이 ${W}×${H}px이라 너무 커요`);
  if (bad.length || !src) throw new InputError(bad);

  const text: string[] = [], notes: string[] = [], files: string[] = [], name = basename(file).replace(/\.png$/i, ''); let img: Pixels = src, made: string | null = null;
  if (o.from) { img = fromSquare(src, W, H); made = join(out!, `${name}.tile.png`); if (src.width !== src.height) notes.push(`무늬가 ${src.width}×${src.height}px이라 정사각형이 아니에요. 한 칸에 맞게 한쪽이 눌렸어요`); if (src.width < W || src.height < W) notes.push(`무늬가 ${src.width}×${src.height}px로 작아서 흐리거나 각져 보일 수 있어요. 가로세로 ${W}px 이상이면 좋아요`); }
  const seen = view === 'diamond' && !o.from ? lookAt(img, W, H, 'floor') : null, wrongAngle = seen?.verdict === '불합격', r = checkFloor(img, view, W, H, wrongAngle, o.from ? src : undefined), stands = r.seams.filter(s => s.stands), boxed = view === 'diamond' && filledCorners(img, W, H), verdict = r.verdict === '합격' && (wrongAngle || boxed) ? '확인 필요' : r.verdict, n1 = (v: number) => +v.toFixed(1);
  if (made) text.push(`${verdict}: 네모 무늬로 ${W}×${H}px 마름모 타일을 만들었어요. 깔아 보니 틈 ${r.gap.pixels}개, 겹침 ${r.overlap?.pixels ?? 0}개예요${stands.length ? '. 그런데 무늬의 이음새가 눈에 띄어요' : ''}.`);
  else if (r.verdict === '불합격') text.push(`불합격: 타일을 깔면 배경이 비치는 픽셀이 ${r.gap.pixels}개(${r.gap.percent.toFixed(2)}%) 있어요.`);
  else if (boxed) text.push('확인 필요: 마름모 바깥이 투명하지 않아서, 깔면 타일이 이웃 타일을 덮어요.', '', '- 배경색을 지우고 다시 돌려 주세요. 위에서 내려다본 네모 무늬라면 --from square로 마름모 타일을 만들 수 있어요');
  else if (stands.length) text.push('확인 필요: 틈은 없지만 이어 붙인 자리가 타일 안쪽의 어느 줄보다 튀어요.');
  else if (wrongAngle) text.push('확인 필요: 틈은 없지만 타일의 바닥선이 이 격자와 나란하지 않아요.');
  else text.push('합격: 틈이 없고 이음새도 튀지 않아요.');
  if (r.gap.pixels) text.push('', r.gap.thinnest > 0 ? `- 테두리가 반투명해요(가장 옅은 곳의 투명도 ${r.gap.thinnest}). 부드러운 테두리를 없애고 픽셀마다 꽉 채우거나 비워 주세요` : '- 타일이 바닥 한 칸보다 작거나 모양이 달라요. 줄마다 2, 6, 10… 픽셀로 늘어나는 마름모를 꽉 채워 주세요', '- 위에서 내려다본 네모 무늬가 있으면 --from square로 꼭 맞는 타일을 만들 수 있어요');
  if (!boxed) for (const s of stands) text.push('', `${s.side}: 이웃 픽셀의 차이가 평균 ${n1(s.seam)}예요. 안쪽에서는 가장 큰 줄도 ${n1(s.worstInside)}예요. 무늬의 양 끝이 이어지게 다시 그려 주세요`);
  if (wrongAngle) text.push('', `- 바닥선이 ${seen!.left ? n1(seen!.left.angle) : '?'}도, ${seen!.right ? n1(seen!.right.angle) : '?'}도예요 (맞는 값 ${n1(slopeOf(W, H) * 180 / Math.PI)}도). mareumo look으로 재고 --fix로 고칠 수 있는지 봐 주세요`);
  if (r.overlap?.pixels && !boxed) notes.push(`두 번 칠해지는 픽셀이 ${r.overlap.pixels}개(${r.overlap.percent.toFixed(2)}%)예요. 불투명하면 안 보이지만 물처럼 반투명한 타일이면 줄이 보여요`);
  if (r.thick) notes.push('옆면이 있는 두꺼운 타일로 봐서 겹침은 세지 않았어요'); if (r.verdict !== '불합격' && !r.seams.length) notes.push('타일이 작아서 이음새는 재지 않았어요');
  if (!r.gap.pixels) notes.push('이음새는 타일 자신의 무늬와 견준 거라, 벽돌처럼 굵은 선이 있는 타일에서는 놓칠 수 있어요');
  if (!o.from && stands.length && !boxed && view === 'diamond') notes.push(`이 크기의 타일은 잘 이어져도 ${Math.round(W / 4)}번에 한 번쯤 우연히 걸려요. floor.png에서 선이 안 보이면 괜찮아요`);
  if (!o.from && !r.gap.pixels && view === 'diamond' && W < 128) notes.push('타일의 폭이 128px보다 작아서 고운 무늬의 이음새는 놓칠 수 있어요. 네모 원본이 있으면 --from square로 재는 편이 정확해요');
  notes.push(`바닥 한 칸을 ${W}×${H}px로 보고 쟀어요${o.tile ? '' : o.from ? ' (적지 않으셔서 기본값이에요)' : ' (적지 않으셔서 그림의 폭으로 정했어요. 다르면 --tile 64x32처럼 적어 주세요)'}`); text.push('', ...notes.map(s => `알림: ${s}`));
  const { verdict: _, ...rest } = r, json = { tool: 'mareumo floor', verdict, view, tile: [W, H], ...rest, filledCorners: boxed, ...(seen?.left || seen?.right ? { angles: [seen.left?.angle ?? null, seen.right?.angle ?? null] } : {}), ...(made ? { made } : {}), notes };
  if (out) {
    for (const f of [made, join(out, 'floor.png')]) if (f && real(f) === real(file)) throw new InputError([`${f}은(는) 재 달라고 준 그림이라 덮어쓰지 않았어요. --out에 다른 폴더를 적어 주세요`]);
    mkdirSync(out, { recursive: true }); if (made) { writePng(made, img as Image); files.push(made); } files.push(join(out, 'floor.json'), join(out, 'floor.png')); writeFileSync(join(out, 'floor.json'), JSON.stringify(json, null, 2)); writePng(join(out, 'floor.png'), picture(img, view, W, H, r, verdict));
  }
  return { verdict, text, json, files };
}

/** 마름모 바깥의 네 귀퉁이가 거의 다 칠해져 있는지 */
function filledCorners(img: Pixels, W: number, H: number): boolean { if (img.width < W || img.height < H) return false; const x0 = (img.width - W) >> 1, y0 = img.height - H; let out = 0, on = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!insideTile(W, H, x, y)) { out++; if (img.data[((y + y0) * img.width + x + x0) * 4 + 3] >= 128) on++; } return on > out * 0.8; }

/** 왼쪽은 깔아 본 모습, 오른쪽은 문제가 있는 곳을 칠한 모습 */
function picture(img: Pixels, view: View, W: number, H: number, r: FloorReport, verdict: string): Image {
  const cells = Math.max(2, Math.min(6, Math.round(420 / W))), L = lay(img, view, W, H, cells), k = Math.max(1, Math.floor(420 / L.w)), pad = 14, head = 60, w = L.w * k, h = L.h * k, out = newImage(w * 2 + pad * 3, h + pad * 2 + head);
  const dot = (x: number, y: number, c: ArrayLike<number>) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < out.width && y < out.height) out.data.set([c[0], c[1], c[2], 255], (y * out.width + x) * 4); }; for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) dot(x, y, [30, 33, 40]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = Math.floor(y / k) * L.w + Math.floor(x / k), a = L.rgba[i * 4 + 3], back = ((x >> 3) + (y >> 3)) & 1 ? 90 : 60, c = [0, 1, 2].map(n => L.rgba[i * 4 + n] + back * (1 - a)); dot(x + pad, y + pad + head, c); const hole = a < 0.998, twice = !r.thick && L.count[i] > 1; dot(x + pad * 2 + w, y + pad + head, hole ? [255, 60, 60] : twice ? [255, 190, 60] : c.map(v => v * 0.55)); }
  const g = { view, W, H, zPx: 1 }, X = pad * 2 + w, Y = pad + head; r.seams.forEach((s, n) => { if (!s.stands) return; for (let c = -cells * 2; c <= cells * 3; c++) for (let t = -cells * 2; t < cells * 3; t += 0.25 / W) { const [x, y] = n ? toScreen(g, t, c) : toScreen(g, c, t); if (x >= 0 && y >= 0 && x < L.w && y < L.h) for (let q = 0; q < Math.max(2, k); q++) dot(X + x * k, Y + y * k + q, [255, 90, 220]); } });
  const tone = verdict === '합격' ? [90, 210, 130] : verdict === '불합격' ? [255, 70, 70] : [255, 190, 60]; writeText(verdict, pad, 12, 2, (x, y) => dot(x, y, tone)); writeText('깔아 본 모습', pad, 42, 2, (x, y) => dot(x, y, [255, 255, 255]));
  let at = X; for (const [on, t, c] of [[r.gap.pixels > 0, '틈', [255, 60, 60]], [!!r.overlap?.pixels, '겹침', [255, 190, 60]], [r.seams.some(s => s.stands), '튀는 이음새', [255, 90, 220]]] as const) if (on) { writeText(t, at, 42, 2, (x, y) => dot(x, y, c)); at += textWidth(t, 2) + 16; } if (at === X) writeText('문제 없음', X, 42, 2, (x, y) => dot(x, y, [90, 210, 130]));
  return out;
}

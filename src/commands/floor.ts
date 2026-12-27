// mareumo floor 타일.png [--tile 64x32] [--from square] --out 폴더
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { slopeOf, toScreen, type View } from '../core/coords.ts';
import { checkFloor, findSpots, fromSquare, insideTile, lay, mendSeams, patchSpots, squareSeams, type FloorReport, type Spot } from '../core/floor.ts';
import { lookAt } from '../core/look.ts';
import type { Pixels } from '../core/outline.ts';
import { textWidth, writeText } from '../io/font.ts';
import { newImage, writePng, type Image } from '../io/png.ts';
import { ImageError, readImage } from '../io/image.ts';
import { InputError } from '../io/scene.ts';
import type { Outcome } from '../report.ts';
import { real } from './look.ts';

export interface FloorOptions { tile?: string; view?: string; from?: string; cover?: string; mend?: string; patch?: string }

/** 무늬 한 변의 이만큼을 넘게 걸친 곳은 --patch로도 덮지 않아요. 밝기가 고르지 않은 무늬나 이음새가 넓게 걸리는데, 덮으면 무늬가 망가져요 (4분의 1은 임시. 덮을지에만 쓰고 판정에는 쓰지 않아요) */
const PATCH_SIDE = 1 / 4;

export function floorCommand(file: string, out: string | null, o: FloorOptions): Outcome {
  const bad: string[] = [], view = (o.view ?? 'diamond') as View; let src: Image | null = null, W = 64, H = 32, N = 1;
  try { src = readImage(file); } catch (e: any) { bad.push(e instanceof ImageError ? `${file}: ${e.message}` : `${file}: 파일을 읽지 못했어요${e.code === 'ENOENT' ? ' (파일이 없어요)' : ` (${e.code ?? e.message})`}`); }
  if (!['diamond', 'square'].includes(view)) bad.push(`--view는 diamond나 square여야 해요 (지금 "${view}")`); if (o.from && o.from !== 'square') bad.push(`--from은 square만 쓸 수 있어요 (지금 "${o.from}")`);
  if (o.tile) { const m = /^(\d+)[x×,](\d+)$/i.exec(o.tile); if (m && +m[1] > 0 && +m[2] > 0) { W = +m[1]; H = +m[2]; } else bad.push(`--tile은 64x32처럼 픽셀 수로 적어 주세요 (지금 "${o.tile}")`); }
  else if (src && !o.from) { W = src.width; H = view === 'diamond' ? Math.round(src.width / 2) : src.height; }
  if (!bad.length && view === 'diamond') { if (H >= W) bad.push(`바닥 한 칸이 ${W}×${H}이면 마름모 시점의 각도가 나오지 않아요. 세로가 가로보다 작아야 해요`); if (W % 2 || H % 2) bad.push(`바닥 한 칸이 ${W}×${H}px이면 이웃 타일이 반 픽셀씩 밀려요. 마름모 타일의 가로와 세로는 짝수로 적어 주세요`); }
  if (o.cover !== undefined) { const m = /^(\d+)(?:[x×,](\d+))?$/i.exec(o.cover); if (!o.from) bad.push('--cover는 --from square와 함께 써요. 네모 무늬 한 장이 바닥 몇 칸을 덮는지예요'); else if (!m || +m[1] < 1 || +m[1] > 64) bad.push(`--cover는 4처럼 무늬 한 장이 덮을 칸 수를 1부터 64까지로 적어 주세요 (지금 "${o.cover}")`); else if (m[2] !== undefined && m[2] !== m[1]) bad.push(`--cover는 가로와 세로가 같아야 해요. 4x4나 4처럼 적어 주세요 (지금 "${o.cover}")`); else N = +m[1]; }
  if (o.mend !== undefined && !o.from) bad.push('--mend는 --from square와 함께 써요. 네모 무늬의 이음새를 손봐요'); if (o.patch !== undefined && !o.from) bad.push('--patch는 --from square와 함께 써요. 네모 무늬의 얼룩을 덮어요');
  if (o.from && view === 'square') bad.push('네모 타일은 네모 무늬를 그대로 쓰면 돼서 만들 것이 없어요'); if (o.from && !out) bad.push('--from square로 만든 타일을 저장할 --out 폴더를 적어 주세요');
  if (W * N * H * N > 4_000_000) bad.push(N > 1 ? `만들 타일이 ${W * N}×${H * N}px이라 너무 커요. --cover나 --tile을 줄여 주세요` : `바닥 한 칸이 ${W}×${H}px이라 너무 커요`);
  if (bad.length || !src) throw new InputError(bad);

  const text: string[] = [], notes: string[] = [], files: string[] = [], name = basename(file).replace(/\.(png|webp)$/i, ''); let img: Pixels = src, made: string | null = null;
  // 네모 무늬: 얼룩과 이음새를 보고, --patch면 얼룩을 덮고 --mend면 양 끝을 이은 뒤에 타일을 만들어요 (검수 P37, P38)
  // 얼룩 기준(MAD의 5배)은 출처가 없는 임시 값이라 알림에만 쓰고 판정에는 쓰지 않아요. 덮는 것도 일부러 그린 꽃이나 돌을 지울 수 있어서 --patch를 적었을 때만 해요 (검수 4, 5)
  let pattern: Pixels = src, spots: Spot[] = [], mended: string | null = null; const did: string[] = [], n1 = (v: number) => +v.toFixed(1), TW = W * N, TH = H * N; let mendJson: object | null = null;
  if (o.from) {
    const wide = (p: Spot) => p.at[2] > src.width * PATCH_SIDE || p.at[3] > src.height * PATCH_SIDE;
    const at = (list: Spot[]) => list.slice(0, 3).map(p => `(${p.at[0]}, ${p.at[1]})의 ${p.at[2]}×${p.at[3]}px`).join(', ') + (list.length > 3 ? ' 등' : '');
    spots = findSpots(src); const covered = o.patch !== undefined ? spots.filter(p => !wide(p)) : []; let seams: { before: number[]; after: number[] } | null = null;
    if (covered.length) { pattern = patchSpots(pattern, covered); did.push(`둘레와 다른 얼룩 ${covered.length}곳을 무늬의 다른 곳으로 덮었어요: ${at(covered)}`); }
    if (o.mend !== undefined) {
      const before = squareSeams(pattern);
      if (before.some(q => q.stands)) { pattern = mendSeams(pattern); const after = squareSeams(pattern); seams = { before: before.map(q => q.seam), after: after.map(q => q.seam) }; did.push(`무늬의 양 끝을 섞어 이었어요. 이음새를 건너는 차이가 ${before.map((q, k) => `${k ? '위아래' : '좌우'} ${n1(q.seam)} → ${n1(after[k].seam)}`).join(', ')}이 됐어요`); notes.push('손본 무늬의 합격은 양 끝이 이어지는지만 잰 거예요. 한쪽이 밝고 한쪽이 어두운 무늬는 이어도 칸마다 되풀이되는 격자가 보일 수 있고, 벽돌처럼 줄이 있는 무늬는 줄이 겹쳐 보일 수 있어요. floor.png를 꼭 열어 봐 주세요'); }
      else notes.push('--mend를 적으셨지만 이을 이음새가 없어서 양 끝은 그대로 뒀어요');
    }
    if (o.patch !== undefined) notes.push(covered.length ? '--patch는 일부러 그린 것이나 밝기가 고르지 않은 자리도 덮을 수 있어요. .mended.png를 보고 원하지 않은 곳이 덮였으면 --patch를 빼 주세요' : '--patch를 적으셨지만 덮을 얼룩이 없어요');
    if (did.length) { mended = join(out!, `${name}.mended.png`); spots = findSpots(pattern); mendJson = { spots: covered, seams }; }
    const small = spots.filter(p => !wide(p)), large = spots.filter(wide);
    if (small.length) notes.push(`무늬에 둘레와 다른 얼룩이 ${small.length}곳 ${covered.length ? '남았어요' : '있어요'}: ${at(small)}. 그림 구석의 표시(워터마크)면 깔 때 타일마다 되풀이돼요. 밝기가 고르지 않은 무늬에서도 나와요${o.patch !== undefined ? '' : '. --patch를 붙이면 무늬의 다른 곳으로 덮어요'}. 일부러 그린 꽃이나 돌이면 그대로 두세요. 얼룩 기준은 임시라 판정에는 쓰지 않아요`);
    if (large.length) notes.push(`무늬에 넓게 걸친 곳 ${large.length}곳이 둘레와 달라요: ${at(large)}. 밝기가 고르지 않거나 양 끝이 안 이어져서일 수 있어서 --patch로도 덮지 않아요. 얼룩 기준은 임시라 판정에는 쓰지 않아요`);
    img = fromSquare(pattern, TW, TH); made = join(out!, `${name}.tile.png`);
    if (src.width !== src.height) notes.push(`무늬가 ${src.width}×${src.height}px이라 정사각형이 아니에요. 한 칸에 맞게 한쪽이 눌렸어요`); if (src.width < TW || src.height < TW) notes.push(`무늬가 ${src.width}×${src.height}px로 작아서 흐리거나 각져 보일 수 있어요. 가로세로 ${TW}px 이상이면 좋아요`);
    // 4배는 임시예요. 알림에만 써요
    if (N === 1 && Math.min(src.width, src.height) >= 4 * W) notes.push(`무늬(${src.width}px)를 바닥 한 칸(${W}px)에 다 넣어서 많이 줄였어요. 무늬가 뭉개져 보이면 --cover 4처럼 무늬 한 장이 덮을 칸 수를 적어 주세요. 그 칸 수만큼 큰 타일을 만들어요`);
    if (N > 1) notes.push(`무늬 한 장이 ${N}×${N}칸을 덮는 큰 타일이에요. 게임에서는 ${N}칸마다 한 장씩 깔아요 (게임 모듈의 floorSpots가 자리를 알려 줘요)`);
  }
  const seen = view === 'diamond' && !o.from ? lookAt(img, W, H, 'floor') : null, wrongAngle = seen?.verdict === '불합격', r = checkFloor(img, view, TW, TH, wrongAngle, o.from ? pattern : undefined), stands = r.seams.filter(s => s.stands), boxed = view === 'diamond' && filledCorners(img, TW, TH), verdict = r.verdict === '합격' && (wrongAngle || boxed) ? '확인 필요' : r.verdict;
  if (made) { text.push(`${verdict}: 네모 무늬로 ${TW}×${TH}px 마름모 타일을 만들었어요${N > 1 ? ` (바닥 한 칸 ${W}×${H}px, 한 장이 ${N}×${N}칸)` : ''}. 깔아 보니 틈 ${r.gap.pixels}개, 겹침 ${r.overlap?.pixels ?? 0}개예요${stands.length ? '. 그런데 무늬의 이음새가 눈에 띄어요' : ''}.`); if (did.length) text.push('', ...did.map(d => `- 손본 것: ${d}`), `- 손본 무늬: ${mended}`); }
  else if (r.verdict === '불합격') text.push(`불합격: 타일을 깔면 배경이 비치는 픽셀이 ${r.gap.pixels}개(${r.gap.percent.toFixed(2)}%) 있어요.`);
  else if (boxed) text.push('확인 필요: 마름모 바깥이 투명하지 않아서, 깔면 타일이 이웃 타일을 덮어요.', '', '- 배경색을 지우고 다시 돌려 주세요. 위에서 내려다본 네모 무늬라면 --from square로 마름모 타일을 만들 수 있어요');
  else if (stands.length) text.push('확인 필요: 틈은 없지만 이어 붙인 자리가 타일 안쪽의 어느 줄보다 튀어요.');
  else if (wrongAngle) text.push('확인 필요: 틈은 없지만 타일의 바닥선이 이 격자와 나란하지 않아요.');
  else text.push('합격: 틈이 없고 이음새도 튀지 않아요.');
  if (r.gap.pixels) text.push('', r.gap.thinnest > 0 ? `- 테두리가 반투명해요(가장 옅은 곳의 투명도 ${r.gap.thinnest}). 부드러운 테두리를 없애고 픽셀마다 꽉 채우거나 비워 주세요` : '- 타일이 바닥 한 칸보다 작거나 모양이 달라요. 줄마다 2, 6, 10… 픽셀로 늘어나는 마름모를 꽉 채워 주세요', '- 위에서 내려다본 네모 무늬가 있으면 --from square로 꼭 맞는 타일을 만들 수 있어요');
  if (!boxed) for (const s of stands) text.push('', `${s.side}: 이웃 픽셀의 차이가 평균 ${n1(s.seam)}예요. 안쪽에서는 가장 큰 줄도 ${n1(s.worstInside)}예요. ${o.from ? (o.mend !== undefined ? `손봤지만 아직 튀어요. ${o.patch !== undefined ? '--patch를 빼고 돌려 보거나, ' : ''}무늬의 양 끝이 이어지게 다시 받아 주세요` : '--mend를 붙이면 양 끝을 섞어 이어 줘요. 줄이 있는 무늬면 이어지게 다시 받는 편이 좋아요') : '무늬의 양 끝이 이어지게 다시 그려 주세요'}`);
  if (wrongAngle) text.push('', `- 바닥선이 ${seen!.left ? n1(seen!.left.angle) : '?'}도, ${seen!.right ? n1(seen!.right.angle) : '?'}도예요 (맞는 값 ${n1(slopeOf(W, H) * 180 / Math.PI)}도). mareumo look으로 재고 --fix로 고칠 수 있는지 봐 주세요`);
  if (r.overlap?.pixels && !boxed) notes.push(`두 번 칠해지는 픽셀이 ${r.overlap.pixels}개(${r.overlap.percent.toFixed(2)}%)예요. 불투명하면 안 보이지만 물처럼 반투명한 타일이면 줄이 보여요`);
  if (r.thick) notes.push('옆면이 있는 두꺼운 타일로 봐서 겹침은 세지 않았어요'); if (r.verdict !== '불합격' && !r.seams.length) notes.push('타일이 작아서 이음새는 재지 않았어요');
  if (!r.gap.pixels) notes.push('이음새는 타일 자신의 무늬와 견준 거라, 벽돌처럼 굵은 선이 있는 타일에서는 놓칠 수 있어요');
  if (!o.from && stands.length && !boxed && view === 'diamond') notes.push(`이 크기의 타일은 잘 이어져도 ${Math.round(W / 4)}번에 한 번쯤 우연히 걸려요. floor.png에서 선이 안 보이면 괜찮아요`);
  if (!o.from && !r.gap.pixels && view === 'diamond' && W < 128) notes.push('타일의 폭이 128px보다 작아서 고운 무늬의 이음새는 놓칠 수 있어요. 네모 원본이 있으면 --from square로 재는 편이 정확해요');
  notes.push(`바닥 한 칸을 ${W}×${H}px로 보고 ${o.from ? '만들었어요' : '쟀어요'}${o.tile ? '' : o.from ? ' (적지 않으셔서 기본값이에요)' : ' (적지 않으셔서 그림의 폭으로 정했어요. 다르면 --tile 64x32처럼 적어 주세요)'}`); text.push('', ...notes.map(s => `알림: ${s}`));
  const { verdict: _, ...rest } = r, json = { tool: 'mareumo floor', verdict, view, tile: [W, H], ...(o.from ? { cover: N, made_size: [TW, TH], spots, ...(mendJson ? { mended: { file: mended, ...mendJson } } : {}) } : {}), ...rest, filledCorners: boxed, ...(seen?.left || seen?.right ? { angles: [seen.left?.angle ?? null, seen.right?.angle ?? null] } : {}), ...(made ? { made } : {}), notes };
  if (out) {
    for (const f of [made, join(out, 'floor.png')]) if (f && real(f) === real(file)) throw new InputError([`${f}은(는) 재 달라고 준 그림이라 덮어쓰지 않았어요. --out에 다른 폴더를 적어 주세요`]);
    mkdirSync(out, { recursive: true }); if (mended) { if (real(mended) === real(file)) throw new InputError([`${mended}은(는) 받은 무늬라 덮어쓰지 않았어요. --out에 다른 폴더를 적어 주세요`]); writePng(mended, pattern as Image); files.push(mended); } if (made) { writePng(made, img as Image); files.push(made); } files.push(join(out, 'floor.json'), join(out, 'floor.png')); writeFileSync(join(out, 'floor.json'), JSON.stringify(json, null, 2)); writePng(join(out, 'floor.png'), picture(img, view, TW, TH, r, verdict));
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

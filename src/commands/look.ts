// mareumo look 그림.png... --tile 64x32 --out 폴더 --fix 폴더
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { naturalZPx, pitchOf, slopeOf } from '../core/coords.ts';
import { lookAt, NOTICEABLE, type LookResult } from '../core/look.ts';
import { rotate, scaleY } from '../core/resample.ts';
import { makeSprite, type Sprite } from '../core/sprite.ts';
import { freeName } from '../io/cut-files.ts';
import { lookPicture, sheet } from '../io/look-picture.ts';
import { PngError, readPng, writePng, type Image } from '../io/png.ts';
import { InputError, loadScene } from '../io/scene.ts';
import { list, type Outcome, type Verdict } from '../report.ts';

export interface LookOptions { tile?: string; scene?: string; kind?: string; view?: string; fix?: string; save?: string; sprite?: string; footprint?: string; holes?: string }

export function lookCommand(files: string[], out: string | null, o: LookOptions): Outcome {
  let W = 64, H = 32, zPx = 0, view = o.view ?? 'diamond', assumed = false; const bad: string[] = [];
  if (o.scene) { const s = loadScene(o.scene).grid; W = s.W; H = s.H; zPx = s.zPx; view = o.view ?? s.view; }
  else if (o.tile) { const m = /^(\d+(?:\.\d+)?)[x×,](\d+(?:\.\d+)?)$/i.exec(o.tile); if (m && +m[1] > 0 && +m[2] > 0) { W = +m[1]; H = +m[2]; } else bad.push(`--tile은 64x32처럼 적어 주세요 (지금 "${o.tile}")`); } else assumed = true;
  if (!['diamond', 'square'].includes(view)) bad.push(`--view는 diamond나 square여야 해요 (지금 "${view}")`);
  if (o.kind && !['object', 'floor'].includes(o.kind)) bad.push(`--kind는 object나 floor여야 해요 (지금 "${o.kind}")`);
  if (view === 'diamond' && H >= W) bad.push(`바닥 한 칸이 ${W}×${H}이면 마름모 시점의 각도가 나오지 않아요. 세로가 가로보다 작아야 해요`);
  const foot = o.footprint ? /^\d+(?:\.\d+)?(?:[x×,]\d+(?:\.\d+)?){1,2}$/i.test(o.footprint) ? o.footprint.split(/[x×,]/i).map(Number) : null : undefined;
  if (foot === null || foot?.some(v => v <= 0)) bad.push(`--footprint는 2x3이나 2x3x1.5처럼 바닥의 가로x세로(x높이) 칸 수로 적어 주세요 (지금 "${o.footprint}")`);
  if (o.sprite && !foot && !bad.length) bad.push('--sprite는 --footprint 2x3x1.5처럼 바닥이 몇 칸인지 함께 적어야 해요. 그 크기에 맞춰 줄여요'); if ((foot || o.holes) && !o.sprite) bad.push(`${foot ? '--footprint' : '--holes'}는 --sprite 폴더와 함께 써요`); if (o.holes && !['empty', 'keep'].includes(o.holes)) bad.push(`--holes는 empty(비우기)나 keep(그대로 두기)이어야 해요 (지금 "${o.holes}")`);
  const inputs = new Set(files.map(real)), images: { file: string; image: Image }[] = [];
  if (inputs.size < files.length) files = files.filter((f, i) => files.findIndex(g => real(g) === real(f)) === i);
  for (const file of files) try { images.push({ file, image: readPng(file) }); } catch (e: any) { bad.push(e instanceof PngError ? `${file}: ${e.message}` : `${file}: 파일을 읽지 못했어요${e.code === 'ENOENT' ? ' (파일이 없어요)' : ` (${e.code ?? e.message})`}`); }
  if (bad.length) throw new InputError(bad);
  zPx ||= naturalZPx('diamond', W, H);
  const theta = slopeOf(W, H) * 180 / Math.PI, pitch = pitchOf(W, H) * 180 / Math.PI;
  if (view === 'square') return { verdict: '판정 못 함', text: ['판정 못 함: 네모 타일 시점의 그림은 아직 못 재요. 이 시점의 물체는 아래 윤곽이 V자가 아니라 일자라서 재는 법이 달라요.'], json: { tool: 'mareumo look', verdict: '판정 못 함', view }, files: [] };

  const results = images.map(({ file, image }) => ({ file, image, r: lookAt(image, W, H, (o.kind as 'object' | 'floor') ?? 'object', zPx) }));
  const written: string[] = [], fixes = new Map<string, { saved: string | null; note: string }>();
  const named = nameAll(files); if (o.fix) refuseSource(o.fix, files, named, '--fix');
  if (o.fix) for (const [i, { file, image, r }] of results.entries()) { const f = fixOne(image, r, W, H, (o.kind as 'object' | 'floor') ?? 'object'); if (!f) continue; let saved: string | null = null; if (f.image) { saved = join(o.fix, `${named[i]}.png`); writePng(saved, f.image); written.push(saved); } fixes.set(file, { saved, note: f.note }); }

  const sprites = new Map<string, SpriteMade>();
  if (o.sprite && foot) { refuseSource(o.sprite, files, named, '--sprite'); for (const [i, { file, image, r }] of results.entries()) { const f = fixes.get(file), use = f?.saved ? readPng(f.saved) : image, m = spriteOne(use, f?.saved ? lookAt(use, W, H, 'object', zPx) : r, foot, W, H, zPx, o.holes as 'empty' | 'keep' | undefined); if (m.sprite) { m.saved = join(o.sprite, `${named[i]}.png`); writePng(m.saved, m.sprite.image); written.push(m.saved); if (m.check && results[i].r.verdict === '합격') { results[i].r.verdict = '확인 필요'; results[i].r.reason = m.check; } } sprites.set(file, m); } }

  const order: Verdict[] = ['불합격', '판정 못 함', '확인 필요', '합격'], verdict = order.find(v => results.some(x => x.r.verdict === v))!, text: string[] = [], one = results.length === 1;
  if (one) text.push(`${verdict}: ${results[0].r.reason}`);
  else text.push(`${verdict}: 그림 ${results.length}장 가운데 ${order.map(v => [v, results.filter(x => x.r.verdict === v).length] as const).filter(([, n]) => n).map(([v, n]) => `${v} ${n}장`).join(', ')}이에요.`);
  for (const [i, { file, r }] of results.entries()) {
    const lines: string[] = [];
    if (r.why) lines.push(`까닭: ${r.why}. ${r.whyNote}`);
    if (r.anchor && r.cells) lines.push(`기준점(anchor): [${r.anchor.map(v => +v.toFixed(1)).join(', ')}], 지금 크기 그대로면 바닥 ${r.cells.map(v => v.toFixed(2)).join(' × ')}칸${heightText(r, zPx)}`);
    if (r.wider) lines.push(`알림: 그림이 잰 바닥보다 옆으로 ${Math.round(r.wider * 100)}% 넓어요. 아치문이나 탁자처럼 바닥에 닿는 곳이 여럿이면 앞쪽만 잰 거라, 칸 수를 직접 봐 주세요`);
    if (['왼쪽', '오른쪽', '아래'].every(t => r.touches.includes(t as '왼쪽')) && !r.tight && o.kind !== 'floor') lines.push('알림: 바닥 타일이면 --kind floor로 다시 재 주세요');
    if (r.notParallel) lines.push(`알림: 마주 보는 변의 각도가 ${r.notParallel.toFixed(1)}도 달라요. 약한 원근이거나 지붕처럼 원래 나란하지 않은 변일 수 있어요`);
    if (r.shadow) lines.push('알림: 물체에 붙은 바닥 그림자로 보이는 부분은 빼고 쟀어요');
    if (r.background === 'removed') lines.push('알림: 한 가지 색 배경을 빼고 쟀어요. 원본 파일은 그대로예요');
    if (r.touches.length && (r.tight || r.verdict !== '확인 필요')) lines.push(r.tight ? '알림: 네 변에 모두 닿아 있어서 여백을 잘라 낸 그림으로 봤어요' : `알림: 물체가 그림의 ${r.touches.join(', ')} 끝에 닿아 있어요`);
    const f = fixes.get(file); if (f) lines.push(f.saved ? `고친 그림: ${f.saved}. ${f.note}` : `고치지 않았어요: ${f.note}`);
    const m = sprites.get(file); if (m) lines.push(...(m.saved ? [`게임용 그림: ${m.saved} (${m.sprite!.image.width}×${m.sprite!.image.height}px, 원본의 ${m.sprite!.scale.toFixed(3)}배), 기준점(anchor) [${m.sprite!.anchor.join(', ')}]`, ...m.notes] : [`게임용 그림을 만들지 않았어요: ${m.why}`]));
    if (one) text.push(...lines.map(l => `- ${l}`)); else text.push('', `${i + 1}. ${named[i] === basename(file).replace(/\.png$/i, '') ? basename(file) : `${file} (저장할 때 이름은 ${named[i]})`}: ${r.verdict}. ${r.reason}`, ...list(lines, l => `   - ${l}`));
  }
  if (o.save) { const said = saveProps(o.save, results.map(({ file, r }, i) => { const f = fixes.get(file), name = named[i], m = sprites.get(file); if (m?.saved) return { name, file: m.saved, r: m.again!, size: foot! }; return f?.saved ? { name, file: f.saved, r: lookAt(readPng(f.saved), W, H, (o.kind as 'object' | 'floor') ?? 'object', zPx) } : { name, file, r }; }), zPx); text.push('', ...said.lines); if (said.wrote) written.push(o.save); }
  const ask = results.some(x => x.r.verdict === '불합격') ? requestText(theta, pitch, W, H) : null;
  if (ask) text.push('', '다시 그려 달라고 할 때 붙일 글', ask);
  text.push('', `알림: 바닥 한 칸을 ${W}×${H}px로 보고 쟀어요${assumed ? ' (적지 않으셔서 기본값이에요. 다르면 --tile 128x64처럼 적어 주세요)' : ''}. 맞는 바닥선은 ${theta.toFixed(2)}도, 내려다보는 각도는 ${pitch.toFixed(2)}도예요.`);
  if (out) {
    mkdirSync(out, { recursive: true }); for (const [i, { image, r }] of results.entries()) { const name = join(out, `${named[i]}.look.png`); if (inputs.has(real(name))) throw new InputError([`${name}은(는) 재 달라고 준 그림이라 덮어쓰지 않았어요. --out에 다른 폴더를 적어 주세요`]); writePng(name, lookPicture(image, r, 720, sprites.get(results[i].file)?.sprite?.dropped)); written.push(name); }
    if (!one) { const small = results.map(({ image, r }, i) => ({ image: lookPicture(image, r, 360), label: `${i + 1}` })), name = join(out, 'look.png'); writePng(name, sheet(small)); written.push(name); text.push(`알림: look.png의 번호는 위 목록의 번호와 같아요.`); }
  }
  const json = { tool: 'mareumo look', verdict, tile: [W, H], theta, limits: { check: NOTICEABLE, fail: (30 - Math.atan(0.5) * 180 / Math.PI) / 2 }, images: results.map(({ file, r }, i) => ({ number: i + 1, file, ...r, ...(fixes.has(file) ? { fixed: fixes.get(file) } : {}), ...(sprites.has(file) ? { sprite: spriteJson(sprites.get(file)!) } : {}) })), ...(ask ? { request: ask } : {}) };
  if (out) { const name = join(out, 'look.json'); writeFileSync(name, JSON.stringify(json, null, 2)); written.push(name); }
  return { verdict, text, json, files: written };
}

const heightText = (r: LookResult, zPx: number): string => {
  const n = (v: number) => (v / zPx).toFixed(2); if (r.height) return `, 높이 ${n(r.height)}칸`;
  return r.heights?.side ? `. 높이는 옆 모서리로 재면 ${n(r.heights.side)}칸, 가장 높은 점으로 재면 ${n(r.heights.top)}칸으로 달라서 비워 뒀어요. 직접 적어 주세요` : `. 높이는 잴 수 없어서 직접 적어야 해요${r.heights ? ` (가장 높은 점까지는 ${n(r.heights.top)}칸)` : ''}`;
};

/** 잰 값을 물체 정보 파일(props)로 저장해요. 이미 있는 이름은 덮어쓰지 않아요. */
function saveProps(path: string, items: { name: string; file: string; r: LookResult; size?: number[] }[], zPx: number): { lines: string[]; wrote: boolean } {
  let old: any = { props: {} };
  if (existsSync(path)) { try { old = JSON.parse(readFileSync(path, 'utf8')); } catch (e: any) { throw new InputError([`${path}이 올바른 JSON이 아니라서 더하지 못했어요: ${e.message}`]); } if (!old?.props || typeof old.props !== 'object' || Array.isArray(old.props)) throw new InputError([`${path}에 props 항목이 없어요. 물체 정보 파일이 맞는지 봐 주세요`]); }
  const added: string[] = [], skipped: string[] = [], n2 = (v: number) => +v.toFixed(2);
  for (const { name, file, r, size } of items) {
    if (!r.anchor || !r.cells || r.verdict === '불합격') { skipped.push(`${name}(${r.verdict})`); continue; } if (Object.hasOwn(old.props, name)) { skipped.push(`${name}(이미 있는 이름)`); continue; }
    old.props[name] = { file: relative(dirname(resolve(path)), resolve(file)), anchor: r.anchor.map(v => +v.toFixed(1)), boxes: [{ from: [0, 0, 0], size: size ? [size[0], size[1], size[2] ?? (r.height ? n2(r.height / zPx) : null)] : [n2(r.cells[0]), n2(r.cells[1]), r.height ? n2(r.height / zPx) : null] }] }; added.push(name);
  }
  if (added.length) { mkdirSync(dirname(resolve(path)), { recursive: true }); writeFileSync(path, JSON.stringify(old, null, 2)); }
  return { wrote: added.length > 0, lines: [added.length ? `물체 정보를 ${path}에 저장했어요: ${added.join(', ')}. 장면에서 "prop": "${added[0]}"처럼 불러 쓰면 돼요. 높이가 null이면 재지 못한 것이라 직접 적어야 해요` : '저장할 물체 정보가 없어요', ...(skipped.length ? [`저장하지 않은 것: ${skipped.join(', ')}`] : [])] };
}

interface SpriteMade { sprite: Sprite | null; why?: string; check?: string; notes: string[]; saved?: string; again?: LookResult }
const spriteJson = (m: SpriteMade) => m.sprite ? { file: m.saved, anchor: m.sprite.anchor, width: m.sprite.image.width, height: m.sprite.image.height, scale: m.sprite.scale, uneven: m.sprite.uneven, dropped: m.sprite.dropped, holes: m.sprite.holes, leftover: m.sprite.leftover, backgroundError: m.sprite.backgroundError, ...(m.check ? { check: m.check } : {}) } : { file: null, why: m.why };

/** 게임용 그림을 만들고 다시 재 봐요 (다10). 각도가 틀린 그림은 만들지 않아요. */
export function spriteOne(image: Image, r: LookResult, foot: number[], W: number, H: number, zPx: number, holes?: 'empty' | 'keep'): SpriteMade {
  if (r.verdict === '불합격') return { sprite: null, why: '바닥선의 각도가 틀린 그림이에요. --fix 폴더를 함께 적으면 고칠 수 있는 그림은 고친 뒤에 만들어요', notes: [] };
  if (!r.anchor || !r.cells) return { sprite: null, why: '바닥 변을 잴 수 없어서 몇 배로 줄여야 할지 알 수 없어요', notes: [] };
  const s = makeSprite(image, r, foot, W, H, holes), again = lookAt(s.image, W, H, 'floor', zPx), notes: string[] = []; let check: string | undefined;
  if (s.uneven > 0.05) check = `바닥이 ${foot[0]}×${foot[1]}칸이라고 하셨는데, 그림의 두 변은 ${(r.cells[0] * s.scale).toFixed(2)}×${(r.cells[1] * s.scale).toFixed(2)}칸 비율이에요. 칸 수를 잘못 적었거나 모양이 다른 그림이에요`;
  else if (!again.left || !again.cells) check = '줄인 그림은 너무 작거나 변이 짧아서 다시 재지 못했어요. 눈으로 봐 주세요';
  else if (again.verdict === '불합격' || again.verdict === '확인 필요') check = `줄인 그림을 다시 재니 ${again.reason}`;
  // 변의 끝은 픽셀 단위로만 읽혀서 0.25px을 더 봐줘요
  else if (again.cells.some((c, k) => Math.abs(c - foot[k]) * W / 2 > 1.25)) check = `줄인 그림의 바닥이 ${again.cells.map(c => c.toFixed(2)).join('×')}칸으로, 준 크기와 1px 넘게 달라요`;
  // 배경을 색으로 뺐을 때만: 준 높이로 셈한 키보다 많이 낮으면 배경과 비슷한 위쪽이 지워졌을 수 있어요 (10%는 임시, 검수 P31)
  const tall = foot[2] ? (foot[0] + foot[1]) * H / 2 + foot[2] * zPx : 0; if (!check && r.background === 'removed' && s.anchor[1] < tall * 0.9) check = `만든 그림의 키가 ${s.anchor[1]}px로, 높이 ${foot[2]}칸이면 나와야 할 ${Math.round(tall)}px보다 낮아요. 배경과 비슷한 색인 위쪽이 지워졌을 수 있어요. 뾰족한 지붕이라 원래 낮은 거면 괜찮아요`;
  if (check) notes.push(`확인 필요: ${check}`); else notes.push(`다시 재니 ${again.left!.angle.toFixed(2)}도, ${again.right!.angle.toFixed(2)}도, 바닥 ${again.cells!.map(c => c.toFixed(2)).join('×')}칸이에요`);
  if (s.dropped.length) notes.push(`물체에서 떨어져 있고 상자 밖인 조각 ${s.dropped.length}개를 뺐어요: ${s.dropped.slice(0, 3).map(d => `(${d.at[0]}, ${d.at[1]})의 ${d.at[2]}×${d.at[3]}px`).join(', ')}${s.dropped.length > 3 ? ' 등' : ''}`);
  if (s.holes.spots.length) notes.push(`물체 속에 배경과 같은 색인 자리가 ${s.holes.spots.length}곳 있어서 ${s.holes.emptied ? '비웠어요' : '그대로 뒀어요'}: ${s.holes.spots.slice(0, 3).map(d => `(${d.at[0]}, ${d.at[1]})의 ${d.at[2]}×${d.at[3]}px`).join(', ')}${s.holes.spots.length > 3 ? ' 등' : ''}. ${s.holes.emptied ? '원래 그 색으로 칠한 곳이면 --holes keep을' : '뚫린 곳이면 --holes empty를'} 적어 주세요`);
  if (s.backgroundError !== null) notes.push(`배경을 뺀 그림을 같은 배경 위에 다시 얹으면 가장자리가 원본과 평균 ${s.backgroundError.toFixed(2)} 달라요 (0~255)`);
  if (s.leftover.length) notes.push(`배경색이 남아 보이는 점이 ${s.leftover.length}개 있어요: ${s.leftover.slice(0, 5).map(p => `(${p.join(', ')})`).join(', ')}${s.leftover.length > 5 ? ' 등' : ''}. 눈에 띄면 지워 주세요`);
  if (s.scale > 1) notes.push(`알림: 원본이 작아서 ${s.scale.toFixed(2)}배로 키웠어요. 흐려 보일 수 있어요`);
  // 다시 잰 기준점이 아니라 원본에서 잰 기준점을 옮긴 값을 써요
  return { sprite: s, check, notes, again: { ...(again.cells ? again : r), anchor: s.anchor, verdict: '합격' } };
}

/** 같은 파일인지 견줄 때 쓰는 경로. 맥과 윈도우는 대소문자를 가리지 않아요 */
export const real = (path: string): string => { let p = resolve(path); try { p = realpathSync(p); } catch { try { p = join(realpathSync(dirname(p)), basename(p)); } catch { /* 아직 없는 폴더 */ } } return p.toLowerCase(); };
/** 파일마다 저장할 이름. 폴더가 다르고 이름이 같은 그림에는 번호를 붙여요 (검수 P21) */
export function nameAll(files: string[]): string[] { const taken = new Set<string>(); return files.map(f => freeName(basename(f).replace(/\.png$/i, ''), taken).replace(/\.png$/, '')); }
export function refuseSource(dir: string, files: string[], names: string[], option: string): void {
  const inputs = new Set(files.map(real)), hit = names.map(n => join(dir, `${n}.png`)).find(f => inputs.has(real(f)));
  if (hit) throw new InputError([`${option} 폴더에 저장하면 원본 ${hit}을(를) 덮어써요. 원본이 없는 다른 폴더를 적어 주세요`]);
}

/** 고칠 수 있는 까닭이면 고치고, 고친 그림을 다시 재서 합격할 때만 돌려줘요. */
export function fixOne(image: Image, r: LookResult, W: number, H: number, kind: 'object' | 'floor'): { image: Image | null; note: string } | null {
  if (r.verdict === '합격' || !r.left) return null;
  if (!r.fix) return r.why ? { image: null, note: r.why === '모르겠음' || r.why.startsWith('기울어졌거나') ? '까닭을 확실히 알 수 없어서 손대지 않았어요' : '그림을 늘리거나 돌려서는 고칠 수 없어요. 다시 그려야 해요' } : null;
  const corner = image.data.subarray(0, 4), fill: [number, number, number, number] = r.background === 'removed' ? [corner[0], corner[1], corner[2], 255] : [0, 0, 0, 0];
  const made = r.fix.kind === 'scaleY' ? scaleY(image, r.fix.by) : rotate(image, r.fix.degrees, fill), again = lookAt(made, W, H, kind), upright = [again.leanLeft, again.leanRight].every(v => v === undefined || Math.abs(v) <= NOTICEABLE);
  if (!again.left || Math.max(Math.abs(again.left.angle - again.theta), Math.abs(again.right!.angle - again.theta)) > NOTICEABLE) return { image: null, note: '고쳐 봤지만 다시 재니 각도가 맞지 않았어요' };
  if (!upright) return { image: null, note: '고쳐 봤지만 세로 모서리가 기울어서 저장하지 않았어요' };
  return { image: made, note: `${r.fix.kind === 'scaleY' ? `세로를 ${r.fix.by.toFixed(3)}배로 바꿨어요` : `${r.fix.degrees > 0 ? '시계' : '시계 반대'} 방향으로 ${Math.abs(r.fix.degrees).toFixed(1)}도 돌렸어요`}. 다시 재면 ${again.left.angle.toFixed(2)}도, ${again.right!.angle.toFixed(2)}도예요. 새 기준점은 [${again.anchor!.map(v => +v.toFixed(1)).join(', ')}]` };
}

function requestText(theta: number, pitch: number, W: number, H: number): string {
  const run = H / W, simple = Math.abs(run - 0.5) < 1e-9 ? '가로로 2픽셀 갈 때 세로로 1픽셀' : `가로로 100픽셀 갈 때 세로로 ${(run * 100).toFixed(1)}픽셀`;
  return `"붙인 그림에서 빨간 선은 지금 바닥선이고 초록 선은 맞아야 하는 바닥선이에요. 바닥에 닿은 두 변이 초록 선과 나란하게 다시 그려 주세요. 원근 없이 평행하게 그리고, 카메라는 ${pitch.toFixed(0)}도 위에서 물체의 모서리를 정면으로 내려다봐요. 바닥 변은 양쪽 모두 ${simple} 올라가야 해요(${theta.toFixed(2)}도). 세로 모서리는 똑바로 세우고, 배경은 투명하게, 바닥 그림자는 그리지 말아 주세요."`;
}

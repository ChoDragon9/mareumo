// mareumo look 그림.png... --tile 64x32 --out 폴더 --fix 폴더
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { naturalZPx, pitchOf, slopeOf } from '../core/coords.ts';
import { lookAt, NOTICEABLE, type LookResult } from '../core/look.ts';
import { rotate, scaleY } from '../core/resample.ts';
import { lookPicture, sheet } from '../io/look-picture.ts';
import { PngError, readPng, writePng, type Image } from '../io/png.ts';
import { InputError, loadScene } from '../io/scene.ts';
import { list, type Outcome, type Verdict } from '../report.ts';

export interface LookOptions { tile?: string; scene?: string; kind?: string; view?: string; fix?: string; save?: string }

export function lookCommand(files: string[], out: string | null, o: LookOptions): Outcome {
  let W = 64, H = 32, zPx = 0, view = o.view ?? 'diamond', assumed = false; const bad: string[] = [];
  if (o.scene) { const s = loadScene(o.scene).grid; W = s.W; H = s.H; zPx = s.zPx; view = o.view ?? s.view; }
  else if (o.tile) { const m = /^(\d+(?:\.\d+)?)[x×,](\d+(?:\.\d+)?)$/i.exec(o.tile); if (m && +m[1] > 0 && +m[2] > 0) { W = +m[1]; H = +m[2]; } else bad.push(`--tile은 64x32처럼 적어 주세요 (지금 "${o.tile}")`); } else assumed = true;
  if (!['diamond', 'square'].includes(view)) bad.push(`--view는 diamond나 square여야 해요 (지금 "${view}")`);
  if (o.kind && !['object', 'floor'].includes(o.kind)) bad.push(`--kind는 object나 floor여야 해요 (지금 "${o.kind}")`);
  if (view === 'diamond' && H >= W) bad.push(`바닥 한 칸이 ${W}×${H}이면 마름모 시점의 각도가 나오지 않아요. 세로가 가로보다 작아야 해요`);
  const images: { file: string; image: Image }[] = [];
  for (const file of files) try { images.push({ file, image: readPng(file) }); } catch (e: any) { bad.push(e instanceof PngError ? `${file}: ${e.message}` : `${file}: 파일을 읽지 못했어요${e.code === 'ENOENT' ? ' (파일이 없어요)' : ` (${e.code ?? e.message})`}`); }
  if (bad.length) throw new InputError(bad);
  zPx ||= naturalZPx('diamond', W, H);
  const theta = slopeOf(W, H) * 180 / Math.PI, pitch = pitchOf(W, H) * 180 / Math.PI;
  if (view === 'square') return { verdict: '판정 못 함', text: ['판정 못 함: 네모 타일 시점의 그림은 아직 못 재요. 이 시점의 물체는 아래 윤곽이 V자가 아니라 일자라서 재는 법이 달라요.'], json: { tool: 'mareumo look', verdict: '판정 못 함', view }, files: [] };

  const results = images.map(({ file, image }) => ({ file, image, r: lookAt(image, W, H, (o.kind as 'object' | 'floor') ?? 'object') }));
  const written: string[] = [], fixes = new Map<string, { saved: string | null; note: string }>();
  if (o.fix) for (const { file, image, r } of results) { const f = fixOne(image, r, W, H, (o.kind as 'object' | 'floor') ?? 'object'); if (!f) continue; let saved: string | null = null; if (f.image) { saved = join(o.fix, basename(file)); writePng(saved, f.image); written.push(saved); } fixes.set(file, { saved, note: f.note }); }

  const order: Verdict[] = ['불합격', '판정 못 함', '확인 필요', '합격'], verdict = order.find(v => results.some(x => x.r.verdict === v))!, text: string[] = [], one = results.length === 1;
  if (one) text.push(`${verdict}: ${results[0].r.reason}`);
  else text.push(`${verdict}: 그림 ${results.length}장 가운데 ${order.map(v => [v, results.filter(x => x.r.verdict === v).length] as const).filter(([, n]) => n).map(([v, n]) => `${v} ${n}장`).join(', ')}이에요.`);
  for (const [i, { file, r }] of results.entries()) {
    const lines: string[] = [];
    if (r.why) lines.push(`까닭: ${r.why}. ${r.whyNote}`);
    if (r.anchor && r.cells) lines.push(`기준점(anchor): [${r.anchor.map(v => +v.toFixed(1)).join(', ')}], 지금 크기 그대로면 바닥 ${r.cells.map(v => v.toFixed(2)).join(' × ')}칸${r.wall ? `, 벽 높이 ${(r.wall / zPx).toFixed(2)}칸` : '. 높이는 잴 수 없어서 직접 적어야 해요'}`);
    if (r.notParallel) lines.push(`알림: 마주 보는 변의 각도가 ${r.notParallel.toFixed(1)}도 달라요. 약한 원근이거나 지붕처럼 원래 나란하지 않은 변일 수 있어요`);
    if (r.background === 'removed') lines.push('알림: 한 가지 색 배경을 빼고 쟀어요. 원본 파일은 그대로예요');
    if (r.touches.length && r.verdict !== '확인 필요') lines.push(`알림: 물체가 그림의 ${r.touches.join(', ')} 끝에 닿아 있어요`);
    const f = fixes.get(file); if (f) lines.push(f.saved ? `고친 그림: ${f.saved}. ${f.note}` : `고치지 않았어요: ${f.note}`);
    if (one) text.push(...lines.map(l => `- ${l}`)); else text.push('', `${i + 1}. ${basename(file)}: ${r.verdict}. ${r.reason}`, ...list(lines, l => `   - ${l}`));
  }
  if (o.save) { const said = saveProps(o.save, results.map(({ file, r }) => { const f = fixes.get(file); return f?.saved ? { file: f.saved, r: lookAt(readPng(f.saved), W, H, (o.kind as 'object' | 'floor') ?? 'object') } : { file, r }; }), W, zPx); text.push('', ...said.lines); if (said.wrote) written.push(o.save); }
  const ask = results.some(x => x.r.verdict === '불합격') ? requestText(theta, pitch, W, H) : null;
  if (ask) text.push('', '다시 그려 달라고 할 때 붙일 글', ask);
  text.push('', `알림: 바닥 한 칸을 ${W}×${H}px로 보고 쟀어요${assumed ? ' (적지 않으셔서 기본값이에요. 다르면 --tile 128x64처럼 적어 주세요)' : ''}. 맞는 바닥선은 ${theta.toFixed(2)}도, 내려다보는 각도는 ${pitch.toFixed(2)}도예요.`);
  if (out) {
    mkdirSync(out, { recursive: true }); for (const { file, image, r } of results) { const name = join(out, `${basename(file).replace(/\.png$/i, '')}.look.png`); writePng(name, lookPicture(image, r)); written.push(name); }
    if (!one) { const small = results.map(({ image, r }, i) => ({ image: lookPicture(image, r, 360), label: `${i + 1}` })), name = join(out, 'look.png'); writePng(name, sheet(small)); written.push(name); text.push(`알림: look.png의 번호는 위 목록의 번호와 같아요.`); }
  }
  const json = { tool: 'mareumo look', verdict, tile: [W, H], theta, limits: { check: NOTICEABLE, fail: (30 - Math.atan(0.5) * 180 / Math.PI) / 2 }, images: results.map(({ file, r }, i) => ({ number: i + 1, file, ...r, ...(fixes.has(file) ? { fixed: fixes.get(file) } : {}) })), ...(ask ? { request: ask } : {}) };
  if (out) { const name = join(out, 'look.json'); writeFileSync(name, JSON.stringify(json, null, 2)); written.push(name); }
  return { verdict, text, json, files: written };
}

/** 잰 값을 물체 정보 파일(props)로 저장해요. 이미 있는 이름은 덮어쓰지 않아요. */
function saveProps(path: string, items: { file: string; r: LookResult }[], W: number, zPx: number): { lines: string[]; wrote: boolean } {
  let old: any = { props: {} };
  if (existsSync(path)) { try { old = JSON.parse(readFileSync(path, 'utf8')); } catch (e: any) { throw new InputError([`${path}이 올바른 JSON이 아니라서 더하지 못했어요: ${e.message}`]); } if (!old?.props || typeof old.props !== 'object' || Array.isArray(old.props)) throw new InputError([`${path}에 props 항목이 없어요. 물체 정보 파일이 맞는지 봐 주세요`]); }
  const added: string[] = [], skipped: string[] = [], n2 = (v: number) => +v.toFixed(2);
  for (const { file, r } of items) {
    const name = basename(file).replace(/\.png$/i, ''); if (!r.anchor || !r.cells || r.verdict === '불합격') { skipped.push(`${name}(${r.verdict})`); continue; } if (Object.hasOwn(old.props, name)) { skipped.push(`${name}(이미 있는 이름)`); continue; }
    old.props[name] = { file: relative(dirname(resolve(path)), resolve(file)), anchor: r.anchor.map(v => +v.toFixed(1)), boxes: [{ from: [0, 0, 0], size: [n2(r.cells[0]), n2(r.cells[1]), r.wall ? n2(r.wall / (zPx || W)) : null] }] }; added.push(name);
  }
  if (added.length) { mkdirSync(dirname(resolve(path)), { recursive: true }); writeFileSync(path, JSON.stringify(old, null, 2)); }
  return { wrote: added.length > 0, lines: [added.length ? `물체 정보를 ${path}에 저장했어요: ${added.join(', ')}. 장면에서 "prop": "${added[0]}"처럼 불러 쓰면 돼요. 높이는 벽까지만 잰 값이라 지붕이나 장식이 더 높으면 고쳐 주세요` : '저장할 물체 정보가 없어요', ...(skipped.length ? [`저장하지 않은 것: ${skipped.join(', ')}`] : [])] };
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

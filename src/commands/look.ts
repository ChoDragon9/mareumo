// mareumo look 그림.png... --tile 64x32 --out 폴더 --fix 폴더
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { naturalZPx, pitchOf, slopeOf, type View } from '../core/coords.ts';
import { lookAt, NOTICEABLE, type LookResult } from '../core/look.ts';
import { rotate, scaleY } from '../core/resample.ts';
import { feetOf, lookFigure, makeFigure, type FigureLook, type FigureSprite } from '../core/figure.ts';
import { hard, makeSprite, type Sprite } from '../core/sprite.ts';
import { freeName } from '../io/cut-files.ts';
import { lookPicture, sheet } from '../io/look-picture.ts';
import { writePng, type Image } from '../io/png.ts';
import { ImageError, readImage } from '../io/image.ts';
import { InputError, loadScene } from '../io/scene.ts';
import { list, type Outcome, type Verdict } from '../report.ts';
import { paintedCommand } from './painted.ts';

export interface LookOptions { tile?: string; scene?: string; kind?: string; view?: string; fix?: string; save?: string; sprite?: string; footprint?: string; holes?: string; feet?: string; subject?: string; safe?: string }

/** make는 시험에서 줄인 그림의 검사 결과를 바꿔 넣을 때만 써요. 줄이기가 바닥선을 망가뜨리는 그림은 일부러 만들 수 없어서예요 */
export function lookCommand(files: string[], out: string | null, o: LookOptions, make: typeof spriteOne = spriteOne): Outcome {
  let W = 64, H = 32, zPx = 0, view = o.view ?? 'diamond', assumed = false; const bad: string[] = [];
  if (o.scene) { const s = loadScene(o.scene).grid; W = s.W; H = s.H; zPx = s.zPx; view = o.view ?? s.view; }
  else if (o.tile) { const m = /^(\d+(?:\.\d+)?)[x×,](\d+(?:\.\d+)?)$/i.exec(o.tile); if (m && +m[1] > 0 && +m[2] > 0) { W = +m[1]; H = +m[2]; } else bad.push(`--tile은 64x32처럼 적어 주세요 (지금 "${o.tile}")`); } else assumed = true;
  if (!['diamond', 'square'].includes(view)) bad.push(`--view는 diamond나 square여야 해요 (지금 "${view}")`);
  if (o.kind && !['object', 'floor', 'figure', 'painted'].includes(o.kind)) bad.push(`--kind는 object(물체), floor(바닥 타일), figure(사람, 나무, 통처럼 세워 두는 그림), painted(일러스트 그림 배경) 가운데 하나여야 해요 (지금 "${o.kind}")`);
  if (o.kind === 'painted' && (o.fix || o.sprite || o.save || o.save || o.scene)) bad.push('--kind painted는 그림 배경 진단이라 --fix, --sprite, --save, --scene과 함께 쓸 수 없어요');
  const figure = o.kind === 'figure', feet = o.feet === undefined ? undefined : /^\d+(?:\.\d+)?,\d+(?:\.\d+)?$/.test(o.feet) ? o.feet.split(',').map(Number) as [number, number] : null;
  if (o.feet !== undefined && !figure) bad.push('--feet는 --kind figure와 함께 써요'); else if (feet === null) bad.push(`--feet는 발이 닿은 자리를 원본 그림의 픽셀로 "512,930"처럼 적어 주세요 (지금 "${o.feet}")`); else if (feet && files.length > 1) bad.push('--feet는 그림이 한 장일 때만 쓸 수 있어요. 그림마다 발 자리가 달라요');
  if (figure && o.fix) bad.push('--fix는 --kind figure와 함께 쓸 수 없어요. 세워 두는 그림은 각도를 재지 않아서 고칠 것이 없어요');
  if (view === 'diamond' && H >= W) bad.push(`바닥 한 칸이 ${W}×${H}이면 마름모 시점의 각도가 나오지 않아요. 세로가 가로보다 작아야 해요`);
  const foot = o.footprint ? /^\d+(?:\.\d+)?(?:[x×,]\d+(?:\.\d+)?){1,2}$/i.test(o.footprint) ? o.footprint.split(/[x×,]/i).map(Number) : null : undefined;
  if (foot === null || foot?.some(v => v <= 0)) bad.push(`--footprint는 2x3이나 2x3x1.5처럼 바닥의 가로x세로(x높이) 칸 수로 적어 주세요 (지금 "${o.footprint}")`);
  if (figure && o.sprite && foot && foot.length < 3 && !bad.length) bad.push(`--kind figure의 --footprint는 0.5x0.5x1.25처럼 몸 상자의 가로x세로x키를 모두 적어야 해요. 키에 맞춰 줄여요 (지금 "${o.footprint}")`);
  if (o.sprite && !foot && !bad.length) bad.push('--sprite는 --footprint 2x3x1.5처럼 바닥이 몇 칸인지 함께 적어야 해요. 그 크기에 맞춰 줄여요'); if ((foot || o.holes) && !o.sprite) bad.push(`${foot ? '--footprint' : '--holes'}는 --sprite 폴더와 함께 써요`); if (o.holes && !['empty', 'keep'].includes(o.holes)) bad.push(`--holes는 empty(비우기)나 keep(그대로 두기)이어야 해요 (지금 "${o.holes}")`);
  const inputs = new Set(files.map(real)), images: { file: string; image: Image }[] = [];
  if (inputs.size < files.length) files = files.filter((f, i) => files.findIndex(g => real(g) === real(f)) === i);
  for (const file of files) try { images.push({ file, image: readImage(file) }); } catch (e: any) { bad.push(e instanceof ImageError ? `${file}: ${e.message}` : `${file}: 파일을 읽지 못했어요${e.code === 'ENOENT' ? ' (파일이 없어요)' : ` (${e.code ?? e.message})`}`); }
  if (bad.length) throw new InputError(bad);
  if (o.kind === 'painted') return paintedCommand(images, files, out, o);
  // 높이 한 칸의 픽셀은 투영에서 구해요. 네모 타일 시점에서 가로와 세로가 같거나 세로가 더 길면 바로 위에서 내려다보는 각도라 구할 수 없어서, Hpx로 봐요 (장면의 zPx 안내와 같아요)
  const natural = zPx || naturalZPx(view as View, W, H), zFallback = !(natural > 1e-9); zPx = zFallback ? H : natural;
  const theta = slopeOf(W, H) * 180 / Math.PI, pitch = pitchOf(W, H) * 180 / Math.PI;
  if (figure) { for (const { file, image } of images) if (feet && (feet[0] > image.width || feet[1] > image.height)) throw new InputError([`--feet ${o.feet}이(가) 그림(${image.width}×${image.height}px) 밖이에요: ${file}`]); return figureCommand(images, files, out, o, foot ?? undefined, feet ?? undefined, W, H, zPx, assumed, view as View, zFallback); }
  if (view === 'square') return { verdict: '판정 못 함', text: ['판정 못 함: 네모 타일 시점의 그림은 아직 못 재요. 이 시점의 물체는 아래 윤곽이 V자가 아니라 일자라서 재는 법이 달라요. 사람, 나무, 통처럼 세워 두는 그림이면 --kind figure로 재요'], json: { tool: 'mareumo look', verdict: '판정 못 함', view }, files: [] };

  const results = images.map(({ file, image }) => ({ file, image, r: lookAt(image, W, H, (o.kind as 'object' | 'floor') ?? 'object', zPx) }));
  const written: string[] = [], fixes = new Map<string, { saved: string | null; note: string }>();
  const named = nameAll(files); if (o.fix) refuseSource(o.fix, files, named, '--fix');
  if (o.fix) for (const [i, { file, image, r }] of results.entries()) { const f = fixOne(image, r, W, H, (o.kind as 'object' | 'floor') ?? 'object'); if (!f) continue; let saved: string | null = null; if (f.image) { saved = join(o.fix, `${named[i]}.png`); writePng(saved, f.image); written.push(saved); } fixes.set(file, { saved, note: f.note }); }

  const sprites = new Map<string, SpriteMade>();
  if (o.sprite && foot) { refuseSource(o.sprite, files, named, '--sprite'); for (const [i, { file, image, r }] of results.entries()) { const f = fixes.get(file), use = f?.saved ? readImage(f.saved) : image, m = make(use, f?.saved ? lookAt(use, W, H, 'object', zPx) : r, foot, W, H, zPx, o.holes as 'empty' | 'keep' | undefined); if (m.sprite) { m.saved = join(o.sprite, `${named[i]}.png`); writePng(m.saved, m.sprite.image); written.push(m.saved); if (m.check && results[i].r.verdict === '합격') { results[i].r.verdict = '확인 필요'; results[i].r.reason = m.check; } } sprites.set(file, m); } }

  // 머리글의 판정을 정하기 전에 저장해요. 물체 정보의 상자가 새 그림과 다르면 확인 필요예요 (검수 2)
  const said = o.save ? saveProps(o.save, results.map(({ file, r }, i) => { const f = fixes.get(file), name = named[i], m = sprites.get(file); if (m?.saved) return { name, file: m.saved, r: m.again!, size: [foot![0], foot![1], m.height!.saved], fresh: true }; return f?.saved ? { name, file: f.saved, r: lookAt(readImage(f.saved), W, H, (o.kind as 'object' | 'floor') ?? 'object', zPx), fresh: true } : { name, file, r }; }), zPx) : null;
  for (const [i, { r }] of results.entries()) { const d = said?.differ.get(named[i]); if (d && r.verdict === '합격') { r.verdict = '확인 필요'; r.reason = d; } }

  const order: Verdict[] = ['불합격', '판정 못 함', '확인 필요', '합격'], verdict = order.find(v => results.some(x => x.r.verdict === v))!, text: string[] = [], one = results.length === 1;
  if (one) text.push(`${verdict}: ${results[0].r.reason}`);
  else text.push(`${verdict}: 그림 ${results.length}장 가운데 ${order.map(v => [v, results.filter(x => x.r.verdict === v).length] as const).filter(([, n]) => n).map(([v, n]) => `${v} ${n}장`).join(', ')}이에요.`);
  for (const [i, { file, r }] of results.entries()) {
    const lines: string[] = [];
    if (r.why) lines.push(`까닭: ${r.why}. ${r.whyNote}`);
    if (r.anchor && r.cells) lines.push(`기준점(anchor): [${r.anchor.map(v => +v.toFixed(1)).join(', ')}], 지금 크기 그대로면 바닥 ${r.cells.map(v => v.toFixed(2)).join(' × ')}칸${sprites.get(file)?.sprite ? '' : heightText(r, zPx)}`);
    if (r.verdict === '판정 못 함' && !r.left && !r.right && r.background !== 'unknown') lines.push('알림: 사람, 나무, 통처럼 세워 두는 그림이면 --kind figure로 다시 돌려 주세요. 각도는 재지 않고 발 자리와 키를 맞춰요');
    if (r.verdict === '판정 못 함' && r.background === 'unknown') lines.push('알림: 타일 격자가 없는 일러스트 그림 배경이면 --kind painted로 진단해 보세요. 밝기·글자 대비·지평선·색온도·주인공 읽기를 재요');
    else if (r.oneSided) lines.push('알림: 얇은 벽이 아니라 사람, 나무, 통처럼 세워 두는 그림이면 --kind figure로 다시 돌려 주세요');
    if (r.wider) lines.push(`알림: 그림이 잰 바닥보다 옆으로 ${Math.round(r.wider * 100)}% 넓어요. 아치문이나 탁자처럼 바닥에 닿는 곳이 여럿이면 앞쪽만 잰 거라, 칸 수를 직접 봐 주세요`);
    if (['왼쪽', '오른쪽', '아래'].every(t => r.touches.includes(t as '왼쪽')) && !r.tight && o.kind !== 'floor') lines.push('알림: 바닥 타일이면 --kind floor로 다시 재 주세요');
    if (r.notParallel) lines.push(`알림: 마주 보는 변의 각도가 ${r.notParallel.toFixed(1)}도 달라요. 약한 원근이거나 지붕처럼 원래 나란하지 않은 변일 수 있어요`);
    if (r.shadow) lines.push('알림: 물체에 붙은 바닥 그림자로 보이는 부분은 빼고 쟀어요');
    if (r.background === 'removed') lines.push('알림: 한 가지 색 배경을 빼고 쟀어요. 원본 파일은 그대로예요');
    if (r.touches.length && (r.tight || r.verdict !== '확인 필요')) lines.push(r.tight ? '알림: 네 변에 모두 닿아 있어서 여백을 잘라 낸 그림으로 봤어요' : `알림: 물체가 그림의 ${r.touches.join(', ')} 끝에 닿아 있어요`);
    const f = fixes.get(file); if (f) lines.push(f.saved ? `고친 그림: ${f.saved}. ${f.note}` : `고치지 않았어요: ${f.note}`);
    const m = sprites.get(file); if (m) lines.push(...(m.saved ? [`게임용 그림: ${m.saved} (${m.sprite!.image.width}×${m.sprite!.image.height}px, 원본의 ${m.sprite!.scale.toFixed(3)}배), 기준점(anchor) [${m.sprite!.anchor.join(', ')}]`, ...m.notes] : [`게임용 그림을 만들지 않았어요: ${m.why}`]));
    if (one) text.push(...lines.map(l => `- ${l}`)); else text.push('', `${i + 1}. ${named[i] === stem(file) ? basename(file) : `${file} (저장할 때 이름은 ${named[i]})`}: ${r.verdict}. ${r.reason}`, ...list(lines, l => `   - ${l}`));
  }
  if (said) { text.push('', ...said.lines); if (said.wrote) written.push(o.save!); }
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

/** 정말 같은 파일인지. 이름의 대소문자만 다른 두 파일은 리눅스에서는 다른 파일이라, 이름이 아니라 파일 번호로 견줘요 */
function sameFile(a: string, b: string): boolean { try { const x = statSync(a, { bigint: true }), y = statSync(b, { bigint: true }); return x.dev === y.dev && x.ino === y.ino; } catch { return false; } }

/** 상자들을 모두 두른 크기 [가로, 세로, 높이](칸). 높이를 비워 둔 상자가 있으면 높이는 null이에요. 모양이 틀렸으면 null */
function extent(boxes: any): (number | null)[] | null {
  if (!Array.isArray(boxes) || !boxes.length || !boxes.every(b => Array.isArray(b?.from) && Array.isArray(b?.size) && [0, 1].every(a => Number.isFinite(b.from[a]) && Number.isFinite(b.size[a])))) return null;
  return [0, 1, 2].map(a => (boxes.every(b => Number.isFinite(b.from[a]) && Number.isFinite(b.size[a])) ? Math.max(...boxes.map(b => b.from[a] + b.size[a])) - Math.min(...boxes.map(b => b.from[a])) : null));
}

/** 잰 값을 물체 정보 파일(props)로 저장해요. 이미 있는 이름은 덮어쓰지 않아요. */
function saveProps(path: string, items: { name: string; file: string; r: LookResult; size?: (number | null)[]; /** 이번에 다시 쓴 그림 */ fresh?: boolean; /** 높이가 그림의 배율을 정하는 그림(세워 두는 그림) */ tall?: boolean }[], zPx: number): { lines: string[]; wrote: boolean; differ: Map<string, string> } {
  let old: any = { props: {} };
  if (existsSync(path)) { try { old = JSON.parse(readFileSync(path, 'utf8')); } catch (e: any) { throw new InputError([`${path}이 올바른 JSON이 아니라서 더하지 못했어요: ${e.message}`]); } if (!old?.props || typeof old.props !== 'object' || Array.isArray(old.props)) throw new InputError([`${path}에 props 항목이 없어요. 물체 정보 파일이 맞는지 봐 주세요`]); }
  const added: string[] = [], skipped: string[] = [], moved: string[] = [], notes: string[] = [], differ = new Map<string, string>(), n2 = (v: number) => +v.toFixed(2); let blank = false;
  for (const { name, file, r, size, fresh, tall } of items) {
    if (!r.anchor || !r.cells || r.verdict === '불합격') { skipped.push(`${name}(${r.verdict})`); continue; }
    const anchor = r.anchor.map(v => +v.toFixed(1)), box = size ?? [n2(r.cells[0]), n2(r.cells[1]), r.height ? n2(r.height / zPx) : null];
    // 방금 다시 쓴 파일을 가리키는 항목은 이름이 달라도(손으로 바꿨어도) 기준점을 새 그림의 값으로 고쳐요. 안 그러면 PNG와 물체 정보가 말없이 어긋나요 (검수 2)
    const same = fresh ? Object.keys(old.props).filter(k => typeof old.props[k]?.file === 'string' && sameFile(resolve(dirname(resolve(path)), old.props[k].file), file)) : [];
    if (same.length) {
      for (const key of same) {
        const was = old.props[key];
        // 상자는 손으로 고쳤을 수 있어서 덮어쓰지 않고, 전체를 두른 크기만 견줘요. 그림의 배율을 정하는 값(가로, 세로, 세워 두는 그림의 키)이 적어 준 것과 다르면 확인 필요예요
        const have = extent(was.boxes), wide = !have || [0, 1].some(a => Math.abs(have[a]! - box[a]!) > 1e-6), high = !!have && have[2] !== null && box[2] !== null && Math.abs(have[2] - box[2]) > 1e-6, shown = have ? have.map(v => (v === null ? '?' : +v.toFixed(3))).join('×') : '모름';
        // 같은 그림을 다른 상자로 함께 쓰는 항목은 손으로 맞춘 기준점일 수 있어요. 이름도 상자 크기도 다르고 항목이 여럿이면 기준점을 두고 알려요
        const keep = !!size && wide && key !== name && same.length > 1;
        if (!keep && JSON.stringify(was.anchor) !== JSON.stringify(anchor)) { moved.push(`${key}의 기준점을 [${Array.isArray(was.anchor) ? was.anchor.join(', ') : '없음'}] → [${anchor.join(', ')}]로 고쳤어요`); was.anchor = [...anchor]; }
        const said = `${path}의 "${key}" 상자(${shown}칸)가 이번 그림의 상자 ${box.map(v => v ?? '?').join('×')}칸과 달라요. 상자${keep ? '와 기준점' : ''}은 손대지 않았어요`;
        if (size && (wide || (tall && high))) differ.set(name, [...(differ.has(name) ? [differ.get(name)] : []), `${said}. --footprint를 저장된 값에 맞추거나, 상자를 고치거나 그 항목을 지우고 다시 돌려 주세요`].join(' ')); else if (wide || high) notes.push(`알림: ${said}`);
      }
      continue;
    }
    if (Object.hasOwn(old.props, name)) { skipped.push(`${name}(이미 있는 이름)`); continue; }
    old.props[name] = { file: relative(dirname(resolve(path)), resolve(file)), anchor, boxes: [{ from: [0, 0, 0], size: box }] }; if (box[2] === null) blank = true; added.push(name);
  }
  const wrote = added.length > 0 || moved.length > 0; if (wrote) { mkdirSync(dirname(resolve(path)), { recursive: true }); writeFileSync(path, JSON.stringify(old, null, 2)); }
  const said = [...(added.length ? [`물체 정보를 ${path}에 저장했어요: ${added.join(', ')}. 장면에서 "prop": "${added[0]}"처럼 불러 쓰면 돼요${blank ? '. 높이가 null인 것은 재지 못한 것이라 직접 적어야 해요' : ''}`] : []), ...moved.map(m => `${path}: ${m}. 그림을 다시 만들었기 때문이에요`), ...differ.values(), ...notes];
  return { wrote, differ, lines: [...(said.length ? said : ['저장할 물체 정보가 없어요']), ...(skipped.length ? [`저장하지 않은 것: ${skipped.join(', ')}`] : [])] };
}

interface SpriteMade { sprite: Sprite | null; why?: string; check?: string; /** 판정을 바꾸지 않는 알림 */ notices?: string[]; notes: string[]; saved?: string; again?: LookResult; /** 높이(칸): 준 값, 줄인 그림에서 두 방법으로 잰 값, props에 저장할 값 */ height?: { given: number | null; side: number | null; top: number | null; saved: number | null } }
const spriteJson = (m: SpriteMade) => m.sprite ? { file: m.saved, anchor: m.sprite.anchor, width: m.sprite.image.width, height: m.sprite.image.height, scale: m.sprite.scale, cells: m.sprite.cells, boxHeight: m.height, uneven: m.sprite.uneven, dropped: m.sprite.dropped, holes: m.sprite.holes, leftover: m.sprite.leftover, cleared: m.sprite.cleared, backgroundError: m.sprite.backgroundError, ...(m.check ? { check: m.check } : {}), notices: m.notices } : { file: null, why: m.why };

/** 준 칸 수와 그림의 두 변이 이만큼 넘게 다르면 알려요 (5%, 임시). 출처가 없는 값이라 알림에만 쓰고 판정에는 쓰지 않아요 */
const UNEVEN = 0.05;
/** 두 방법으로 잰 높이가 이만큼(칸) 안으로 같을 때만 잰 값을 믿어요 (다6, 임시) */
const HEIGHT_AGREE = 0.1;

/** 게임용 그림을 만들고 다시 재 봐요 (다10). 각도가 틀린 그림은 만들지 않아요.
 * 판정은 원본에서 잰 값으로 내요. 줄인 그림을 다시 잰 값은 줄이면서 모양이 달라졌는지 보는 데만 쓰고, 원본에서 잰 값과 견줘요.
 * 그래야 같은 그림의 판정이 바닥 한 칸의 크기에 따라 바뀌지 않아요 (검수 P35) */
export function spriteOne(image: Image, r: LookResult, foot: number[], W: number, H: number, zPx: number, holes?: 'empty' | 'keep'): SpriteMade {
  if (r.verdict === '불합격') return { sprite: null, why: '바닥선의 각도가 틀린 그림이에요. --fix 폴더를 함께 적으면 고칠 수 있는 그림은 고친 뒤에 만들어요', notes: [] };
  if (!r.anchor || !r.cells || !r.left || !r.right) return { sprite: null, why: '바닥 변을 잴 수 없어서 몇 배로 줄여야 할지 알 수 없어요. 사람, 나무, 통처럼 세워 두는 그림이면 --kind figure를 붙여 주세요', notes: [] };
  const s = makeSprite(image, r, foot, W, H, holes), notes: string[] = [], n2 = (v: number) => v.toFixed(2); let check: string | undefined;
  // 줄인 그림을 세 가지로 다시 재요: 반 넘게 찬 점만, 그대로, 조금이라도 찬 점까지. 가장자리를 어떻게 읽느냐에 따라 못 재는 크기가 달라서예요 (검수 P35)
  const tries = [hard(s.image), s.image, hard(s.image, 64)].map(im => lookAt(im, W, H, 'floor', zPx)).filter(a => a.left && a.right && a.cells);
  // 줄여도 각도는 그대로여야 해요. 사람이 알아채는 차이(1.04도)에 두 번 잰 값의 흔들림을 더한 만큼까지는 같은 것으로 봐요
  const turned = (a: LookResult) => [a.left!.angle - r.left!.angle, a.right!.angle - r.right!.angle].some((d, k) => Math.abs(d) > NOTICEABLE + (r.blur?.[k] ?? 0) + (a.blur?.[k] ?? 0)), again = tries.find(a => !turned(a)) ?? tries[0] ?? null;
  // 세 가지로 재서 모두 원본과 다를 때만 달라졌다고 봐요. 못 잰 것은 틀렸다는 증거가 아니라서 알림만 해요. 그래야 같은 그림의 판정이 바닥 한 칸의 크기에 따라 바뀌지 않아요
  if (again && turned(again)) check = `줄인 그림의 바닥선이 원본과 달라졌어요 (왼쪽 ${n2(r.left.angle)}도 → ${n2(again.left!.angle)}도, 오른쪽 ${n2(r.right.angle)}도 → ${n2(again.right!.angle)}도)`;
  // 아래 두 검사의 기준(5%, 10%)은 출처가 없는 임시 값이라 알리기만 하고 판정(check)에는 넣지 않아요
  const notices: string[] = [];
  if (s.uneven > UNEVEN) notices.push(`바닥이 ${foot[0]}×${foot[1]}칸이라고 하셨는데, 그림의 두 변은 ${n2(s.cells[0])}×${n2(s.cells[1])}칸 비율이에요. 칸 수를 잘못 적었거나 모양이 다른 그림일 수 있어요. 그림은 적어 주신 칸 수에 맞춰 만들었어요. 5%는 임시 값이라 판정에는 쓰지 않아요`);
  // 배경을 색으로 뺐을 때만: 준 높이로 셈한 키보다 많이 낮으면 배경과 비슷한 위쪽이 지워졌을 수 있어요 (10%는 임시, 검수 P31)
  const tall = foot[2] ? (foot[0] + foot[1]) * H / 2 + foot[2] * zPx : 0; if (r.background === 'removed' && s.anchor[1] < tall * 0.9) notices.push(`만든 그림의 키가 ${s.anchor[1]}px로, 높이 ${foot[2]}칸이면 나와야 할 ${Math.round(tall)}px보다 낮아요. 배경과 비슷한 색인 위쪽이 지워졌을 수 있어요. 뾰족한 지붕이라 원래 낮은 거면 괜찮아요. 10%는 임시 값이라 판정에는 쓰지 않아요`);
  if (check) notes.push(`확인 필요: ${check}`); else if (again) notes.push(`다시 재니 ${n2(again.left!.angle)}도, ${n2(again.right!.angle)}도, 바닥 ${again.cells!.map(n2).join('×')}칸이에요`);
  else notes.push(`알림: 줄인 그림(${s.image.width}×${s.image.height}px)에서는 바닥 변을 다시 재지 못했어요. 판정은 원본에서 잰 값이에요. 그림이 작거나 모서리가 둥글면 못 재요`);
  notes.push(...notices.map(n => `알림: ${n}`));
  // 준 칸 수와의 차이는 칸으로 적어요. 픽셀로는 바닥 한 칸이 클수록 커 보여서, 판정이 아니라 알림이에요
  const far = Math.max(...s.cells.map((c, k) => Math.abs(c - foot[k]))); if (!check && s.uneven <= UNEVEN && far * W / 2 >= 1) notes.push(`알림: 그림의 바닥은 ${s.cells.map(n2).join('×')}칸 비율이에요. 준 ${foot[0]}×${foot[1]}칸과 가장 큰 차이가 ${n2(far)}칸(이 크기에서 ${Math.round(far * W / 2)}px)이에요. 5%(임시) 안이라 그대로 맞췄어요`);
  // 높이는 줄인 뒤의 칸으로 말해요. 준 값이 있으면 그 값을 저장하고, 잰 값은 견줘 보라고 알려요 (검수 P36)
  const side = r.heights && r.heights.side !== null ? r.heights.side * s.scale / zPx : null, top = r.heights ? r.heights.top * s.scale / zPx : null, agree = side !== null && top !== null && Math.abs(side - top) <= HEIGHT_AGREE, given = foot[2] ?? null, height = { given, side, top, saved: given ?? (agree ? +top!.toFixed(2) : null) };
  const measured = top === null ? '' : side === null ? `가장 높은 점까지 ${n2(top)}칸` : `옆 모서리로 ${n2(side)}칸, 가장 높은 점으로 ${n2(top)}칸`;
  if (given !== null) notes.push(`높이는 주신 ${given}칸을 저장해요${measured ? `. 줄인 그림에서 재면 ${measured}이에요${agree && Math.abs(top! - given) <= HEIGHT_AGREE ? '' : ' (지붕이나 굴뚝처럼 상자 밖으로 나온 곳이 있으면 달라요)'}` : ''}`);
  else if (height.saved !== null) notes.push(`높이는 ${n2(height.saved)}칸으로 쟀어요`);
  else notes.push(`높이는 ${side === null ? `옆 모서리를 잴 수 없어서` : `${measured}으로 달라서`} 비워 뒀어요(null)${side === null && measured ? ` (${measured})` : ''}. --footprint ${foot[0]}x${foot[1]}x1.5처럼 높이까지 적어 주세요`);
  if (s.dropped.length) notes.push(`물체에서 떨어져 있고 상자 밖인 조각 ${s.dropped.length}개를 뺐어요: ${s.dropped.slice(0, 3).map(d => `(${d.at[0]}, ${d.at[1]})의 ${d.at[2]}×${d.at[3]}px`).join(', ')}${s.dropped.length > 3 ? ' 등' : ''}`);
  notes.push(...cleanupNotes(s));
  if (s.scale > 1) notes.push(`알림: 원본이 작아서 ${s.scale.toFixed(2)}배로 키웠어요. 흐려 보일 수 있어요`);
  // 다시 잰 기준점이 아니라 원본에서 잰 기준점을 옮긴 값을 써요
  return { sprite: s, check, notices, notes, height, again: { ...(again ?? r), anchor: s.anchor, verdict: '합격' } };
}

/** 구멍, 배경 빼기, 남은 배경색에 대한 알림. 물체와 세워 두는 그림이 함께 써요 */
function cleanupNotes(s: Sprite): string[] {
  const notes: string[] = [];
  if (s.holes.spots.length) notes.push(`물체 속에 배경과 같은 색인 자리가 ${s.holes.spots.length}곳 있어서 ${s.holes.emptied ? '비웠어요' : '그대로 뒀어요'}: ${s.holes.spots.slice(0, 3).map(d => `(${d.at[0]}, ${d.at[1]})의 ${d.at[2]}×${d.at[3]}px`).join(', ')}${s.holes.spots.length > 3 ? ' 등' : ''}. ${s.holes.emptied ? '원래 그 색으로 칠한 곳이면 --holes keep을' : '뚫린 곳이면 --holes empty를'} 적어 주세요`);
  if (s.backgroundError !== null) notes.push(`배경을 뺀 그림을 같은 배경 위에 다시 얹으면 가장자리가 원본과 평균 ${s.backgroundError.toFixed(2)} 달라요 (0~255)`);
  if (s.cleared) notes.push(`배경색이 남아 있던 점 ${s.cleared}개를 둘레의 색으로 고치거나 지웠어요`);
  if (s.leftover.length) notes.push(`배경색이 남아 보이는 점이 ${s.leftover.length}개 있어요: ${s.leftover.slice(0, 5).map(p => `(${p.join(', ')})`).join(', ')}${s.leftover.length > 5 ? ' 등' : ''}. 수가 많아서 손대지 않았어요. 물체가 배경과 비슷한 색이면 배경색을 바꿔 다시 받아 주세요`);
  return notes;
}

/** 같은 파일인지 견줄 때 쓰는 경로. 맥과 윈도우는 대소문자를 가리지 않아요 */
export const real = (path: string): string => { let p = resolve(path); try { p = realpathSync(p); } catch { try { p = join(realpathSync(dirname(p)), basename(p)); } catch { /* 아직 없는 폴더 */ } } return p.toLowerCase(); };
/** 파일마다 저장할 이름. 폴더가 다르고 이름이 같은 그림에는 번호를 붙여요 (검수 P21) */
export function nameAll(files: string[]): string[] { const taken = new Set<string>(); return files.map(f => freeName(stem(f), taken).replace(/\.png$/, '')); }
/** 파일 이름에서 확장자(.png, .webp)를 뗀 값. 저장할 이름을 정할 때 써요 */
const stem = (f: string): string => basename(f).replace(/\.(png|webp)$/i, '');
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

/** 세워 두는 그림(사람, 나무, 통): 각도는 재지 않고, 배경을 가르고 발 자리와 키를 맞춰요 (검수 P34) */
function figureCommand(images: { file: string; image: Image }[], files: string[], out: string | null, o: LookOptions, body: number[] | undefined, feet: [number, number] | undefined, W: number, H: number, zPx: number, assumed: boolean, view: View, zFallback: boolean): Outcome {
  const named = nameAll(files), written: string[] = [], theta = slopeOf(W, H) * 180 / Math.PI, n1 = (v: number) => +v.toFixed(1); if (o.sprite) refuseSource(o.sprite, files, named, '--sprite');
  const results = images.map(({ file, image }, i) => {
    const f = lookFigure(image, { feet, holes: o.holes as 'empty' | 'keep' | undefined }), lines: string[] = [];
    if (typeof f === 'string') return { file, image, f: null, verdict: '판정 못 함' as Verdict, reason: f, lines, made: null as FigureSprite | null, saved: null as string | null };
    const at = feetOf(f, W, H), how = { given: '직접 적어 주신 값', two: '두 발의 가운데로 어림한 값', one: '밑동의 가운데로 어림한 값' }[f.feetFrom]; let verdict: Verdict = '합격', reason = '배경을 가르고, 적어 주신 발 자리를 썼어요. 세워 두는 그림이라 바닥선 각도는 재지 않았어요';
    if (f.feetFrom !== 'given') { verdict = '확인 필요'; reason = `발이 바닥에 닿은 자리를 어림으로 잡았어요. ${out ? `${named[i]}.look.png에서 흰 십자가` : '--out 폴더를 적으면 나오는 그림에서 흰 십자가'} 발이 닿은 곳의 한가운데에 있으면 --feet ${Math.round(at[0])},${Math.round(at[1])}을 붙여 다시 돌려 주세요. 아니면 맞는 자리를 적어 주세요`; }
    if (f.touches.length) { verdict = '확인 필요'; reason = `그림이 ${f.touches.join(', ')} 끝에 닿아 있어요. 잘린 그림인지 봐 주세요${f.feetFrom === 'given' ? '' : '. 발 자리도 어림으로 잡았어요'}`; }
    // 적어 준 발 자리가 그림이 있는 네모 밖이거나 가장 높은 점보다 위면 --sprite가 없어도 확인 필요예요 (검수 3). 네모 안에서 틀린 값은 이 검사로 못 잡아요
    const [left, top, right, bottom] = f.box; if (f.feetFrom === 'given' && (at[0] < left || at[0] > right || at[1] > bottom || at[1] - top < 1)) { verdict = '확인 필요'; reason = `적어 주신 발 자리 [${n1(at[0])}, ${n1(at[1])}]가 그림이 있는 곳(가로 ${left}~${right}, 세로 ${top}~${bottom})의 밖이거나 가장 높은 점보다 위예요. 떠 있는 것이 아니라면 --feet를 다시 봐 주세요`; }
    // 한 그림에 둘을 그렸거나 함께 그려야 할 것이 떨어져 있으면, 여기서 빠진 것을 보고 알 수 있어요 (검수 9)
    if (f.dropped.length) { const kept = f.on.reduce((a, v) => a + v, 0); lines.push(`떨어져 있는 조각 ${f.dropped.length}개를 뺐어요: ${f.dropped.slice(0, 3).map(d => `(${d.at[0]}, ${d.at[1]})의 ${d.at[2]}×${d.at[3]}px`).join(', ')}${f.dropped.length > 3 ? ' 등' : ''}. 가장 큰 조각은 남긴 그림의 ${Math.round(f.dropped[0].pixels / Math.max(1, kept) * 100)}% 크기예요`); }
    lines.push(`발 자리: [${n1(at[0])}, ${n1(at[1])}] (원본 픽셀, ${how}). 가장 높은 점까지 ${Math.round(at[1] - f.box[1])}px이에요`);
    if (f.background === 'removed') lines.push('알림: 한 가지 색 배경을 빼고 쟀어요. 원본 파일은 그대로예요');
    let made: FigureSprite | null = null, saved: string | null = null;
    if (o.sprite && body) {
      const m = makeFigure(image, f, body, W, H, zPx, view);
      if (typeof m === 'string') { lines.push(`게임용 그림을 만들지 않았어요: ${m}`); if (verdict === '합격') { verdict = '확인 필요'; reason = m; } }
      else {
        made = m; saved = join(o.sprite, `${named[i]}.png`); writePng(saved, m.image as Image); written.push(saved);
        lines.push(`게임용 그림: ${saved} (${m.image.width}×${m.image.height}px, 원본의 ${m.scale.toFixed(3)}배), 기준점(anchor) [${m.anchor.join(', ')}]`, `키 ${body[2]}칸에 맞춰 줄였어요. 몸 상자 ${body[0]}×${body[1]}칸의 바닥 가운데가 발 자리예요. 기준점은 그 상자의 앞 꼭짓점이라 발보다 아래에 있어요`);
        lines.push(...cleanupNotes(m)); if (m.scale > 1) lines.push(`알림: 원본이 작아서 ${m.scale.toFixed(2)}배로 키웠어요. 흐려 보일 수 있어요`);
      }
    }
    return { file, image, f, verdict, reason, lines, made, saved };
  });
  const said = o.save ? saveProps(o.save, results.flatMap((x, i) => (x.made && x.saved ? [{ name: named[i], file: x.saved, r: { verdict: '합격', reason: '', theta, background: x.f!.background, touches: [], anchor: x.made.anchor, cells: [body![0], body![1]] } as LookResult, size: body!, fresh: true, tall: true }] : [])), zPx) : null;
  for (const [i, x] of results.entries()) { const d = said?.differ.get(named[i]); if (d && x.verdict === '합격') { x.verdict = '확인 필요'; x.reason = d; } }
  const order: Verdict[] = ['불합격', '판정 못 함', '확인 필요', '합격'], verdict = order.find(v => results.some(x => x.verdict === v))!, text: string[] = [], one = results.length === 1;
  if (one) text.push(`${verdict}: ${results[0].reason}`, ...results[0].lines.map(l => `- ${l}`));
  else { text.push(`${verdict}: 그림 ${results.length}장 가운데 ${order.map(v => [v, results.filter(x => x.verdict === v).length] as const).filter(([, n]) => n).map(([v, n]) => `${v} ${n}장`).join(', ')}이에요.`); results.forEach((x, i) => text.push('', `${i + 1}. ${basename(x.file)}: ${x.verdict}. ${x.reason}`, ...list(x.lines, l => `   - ${l}`))); }
  if (said) { text.push('', ...said.lines); if (said.wrote) written.push(o.save!); }
  if (!o.sprite) text.push('', '알림: 게임용 그림은 --sprite 폴더 --footprint 0.5x0.5x1.25처럼 몸 상자의 가로x세로x키(칸)를 적으면 만들어요');
  text.push('', `알림: 세워 두는 그림으로 봐서 바닥선 각도는 재지 않았어요${view === 'square' ? ' (네모 타일 시점에서도 세워 두는 그림은 재요)' : ''}. 바닥 한 칸은 ${W}×${H}px로 봤어요${assumed ? ' (적지 않으셔서 기본값이에요. 다르면 --tile 128x64처럼 적어 주세요)' : ''}${zFallback ? `. 높이 한 칸은 ${H}px로 봤어요. 네모 타일 시점에서 세로가 가로 이상이면 바로 위에서 내려다보는 각도라 투영으로 높이를 구할 수 없어요. 다르면 zPx를 적은 장면을 --scene으로 주세요` : ''}.`);
  if (out) {
    mkdirSync(out, { recursive: true }); const inputs = new Set(files.map(real));
    for (const [i, x] of results.entries()) {
      const name = join(out, `${named[i]}.look.png`); if (inputs.has(real(name))) throw new InputError([`${name}은(는) 재 달라고 준 그림이라 덮어쓰지 않았어요. --out에 다른 폴더를 적어 주세요`]);
      const r: LookResult = { verdict: x.verdict as LookResult['verdict'], reason: x.reason, theta, background: x.f?.background ?? 'unknown', touches: x.f?.touches ?? [] }, at = x.f ? feetOf(x.f, W, H) : null, k = x.made ? 1 / x.made.scale : 0;
      // 몸 상자의 바닥을 발 자리에 그려요 (마름모 시점은 마름모, 네모 타일 시점은 직사각형)
      const c = (a: number, b: number): [number, number] => view === 'diamond' ? [at![0] + (a - b) * W / 2 * k, at![1] + (a + b) * H / 2 * k] : [at![0] + a * W * k, at![1] + b * H * k], hw = (body?.[0] ?? 0) / 2, hd = (body?.[1] ?? 0) / 2, corners = at && k ? [c(-hw, -hd), c(hw, -hd), c(hw, hd), c(-hw, hd)] : [];
      writePng(name, lookPicture(x.image, r, 720, x.f?.dropped ?? [], at ? { cross: at, lines: corners.map((p, n) => [p, corners[(n + 1) % 4]] as [[number, number], [number, number]]) } : undefined)); written.push(name);
    }
  }
  const json = { tool: 'mareumo look', kind: 'figure', view, verdict, tile: [W, H], images: results.map((x, i) => ({ number: i + 1, file: x.file, verdict: x.verdict, reason: x.reason, ...(x.f ? { background: x.f.background, touches: x.f.touches, feet: feetOf(x.f, W, H), feetFrom: x.f.feetFrom, box: x.f.box, dropped: x.f.dropped } : {}), ...(x.made ? { sprite: { file: x.saved, anchor: x.made.anchor, width: x.made.image.width, height: x.made.image.height, scale: x.made.scale, body, holes: x.made.holes, leftover: x.made.leftover, cleared: x.made.cleared, backgroundError: x.made.backgroundError } } : {}) })) };
  if (out) { const name = join(out, 'look.json'); writeFileSync(name, JSON.stringify(json, null, 2)); written.push(name); }
  return { verdict, text, json, files: written };
}

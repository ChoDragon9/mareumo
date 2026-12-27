// 장면 파일 읽기와 확인 (기준표 3절, 나7). 빠진 정보는 짐작해서 채우지 않고 어느 물체의 무엇인지 알려요.
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { naturalZPx, pitchOf, slopeOf, type Grid, type Vec3, type View } from '../core/coords.ts';
import type { Box } from '../core/occlude.ts';
import type { Image } from './png.ts';
import { ImageError, readImage } from './image.ts';

export interface SceneObject {
  id: string; at: Vec3; boxes: Box[]; solid?: boolean;
  sprite?: { file: string; path: string; anchor: [number, number]; image: Image };
}
export interface Scene { grid: Grid; objects: SceneObject[]; walker?: { size: Vec3 }; map?: { size: [number, number] }; start?: [number, number]; targets: { id: string; at: [number, number] }[]; /** 게임이 주인공을 가리는 물체를 흐리게 그리는가 (검수 P39) */ hiders?: 'fade' | 'solid'; notes: string[]; file: string; raw: any }

/** 입력이 틀렸을 때. 찾은 것을 모두 담아요. */
export class InputError extends Error {
  problems: string[];
  constructor(problems: string[]) { super(problems.join('\n')); this.problems = problems; }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(isNum);
const show = (v: unknown): string => { const s = JSON.stringify(v); return s === undefined ? '없음' : s.length > 60 ? s.slice(0, 57) + '...' : s; };

export function loadScene(file: string, allowEmpty = false): Scene {
  let text: string, raw: any;
  try { text = readFileSync(file, 'utf8'); } catch (e: any) { throw new InputError([e.code === 'ENOENT' ? `장면 파일이 없어요: ${file}` : `장면 파일을 읽지 못했어요: ${file} (${e.code ?? e.message})`]); }
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e: any) { throw new InputError([`장면 파일이 올바른 JSON이 아니에요: ${e.message}`]); }
  return parseScene(raw, file, allowEmpty);
}

export function parseScene(raw: any, file = '장면.json', allowEmpty = false): Scene {
  const bad: string[] = [], notes: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new InputError(['장면 파일의 맨 바깥은 { } 이어야 해요']);
  raw = expandProps(structuredClone(raw), file, bad);
  const known = (o: any, keys: string[], where: string) => { for (const k of Object.keys(o)) if (!keys.includes(k)) notes.push(`${where}의 "${k}"은(는) 모르는 항목이라 쓰지 않았어요`); };
  known(raw, ['view', 'tile', 'zPx', 'objects', 'walker', 'map', 'start', 'targets', 'hiders', 'floor'], '장면');
  let hiders: Scene['hiders']; if (raw.hiders !== undefined) { if (raw.hiders === 'fade' || raw.hiders === 'solid') hiders = raw.hiders; else bad.push(`hiders는 "fade"(게임이 가리는 물체를 흐리게 그려요)나 "solid"(그대로 그려요)여야 해요 (지금 ${show(raw.hiders)})`); }
  // floor는 게임이 바닥을 까는 데 쓰는 항목이에요. 검사에는 쓰지 않고 모양만 봐요
  if (raw.floor !== undefined) { const f = raw.floor; if (!f || typeof f !== 'object' || Array.isArray(f) || typeof f.file !== 'string' || !f.file) bad.push(`floor는 { "file": "바닥.png", "cover": 4 } 모양이어야 해요 (지금 ${show(f)})`); else { known(f, ['file', 'cover'], 'floor'); if (f.cover !== undefined && !(Number.isInteger(f.cover) && f.cover >= 1)) bad.push(`floor의 cover는 타일 한 장이 덮는 칸 수(1 이상의 정수)여야 해요 (지금 ${show(f.cover)})`); } }

  let view: View = 'diamond';
  if (raw.view !== undefined) { if (raw.view === 'diamond' || raw.view === 'square') view = raw.view; else bad.push(`view는 "diamond"나 "square"여야 해요 (지금 ${show(raw.view)})`); }
  let W = 64, H = 32;
  if (raw.tile !== undefined) { if (isVec(raw.tile, 2) && raw.tile[0] > 0 && raw.tile[1] > 0) [W, H] = raw.tile; else bad.push(`tile은 0보다 큰 숫자 두 개 [가로, 세로]여야 해요 (지금 ${show(raw.tile)})`); }
  let zPx = naturalZPx(view, W, H);
  if (raw.zPx !== undefined) {
    if (!isNum(raw.zPx) || raw.zPx <= 0) bad.push(`zPx는 0보다 큰 숫자여야 해요 (지금 ${show(raw.zPx)})`);
    else {
      // 적은 자릿수에서 달라 보일 때만 알려요. 39.19라고 적은 것은 39.1918과 같은 뜻이에요 (가3)
      const digits = (String(raw.zPx).split('.')[1] ?? '').length;
      if (H <= W && Math.abs(raw.zPx - zPx) > 0.5 * 10 ** -digits + 1e-12) notes.push(`높이 한 칸을 ${raw.zPx}px로 적으셨어요. ${W}×${H} 바닥에서 투영대로면 ${zPx.toFixed(2)}px예요. 일부러 정한 값이면 그대로 두면 돼요`);
      zPx = raw.zPx;
    }
  } else if (H > W) bad.push(`바닥 한 칸이 가로보다 세로가 길면(${W}×${H}) 내려다보는 각도를 구할 수 없어요. zPx를 적어 주세요. 보통 zPx를 H와 같게(${H}) 적어요`);
  else if (zPx < 1e-9) bad.push(`바닥 한 칸이 ${W}×${H}이면 바로 위에서 내려다보는 각도라 높이 한 칸의 픽셀을 구할 수 없어요. zPx를 적어 주세요. 보통 zPx를 H와 같게(${H}) 적어요`);

  let walker: Scene['walker'];
  if (raw.walker !== undefined) {
    const z = raw.walker?.size;
    if (isVec(z, 3) && z.every(v => v > 0)) walker = { size: z as Vec3 }; else bad.push(`walker의 size는 0보다 큰 숫자 세 개 [가로, 세로, 키]여야 해요 (지금 ${show(z)})`);
    if (raw.walker && typeof raw.walker === 'object') known(raw.walker, ['size'], 'walker');
  }
  let map: Scene['map'], start: Scene['start']; const targets: Scene['targets'] = [];
  if (raw.map !== undefined) { const z = raw.map?.size; if (isVec(z, 2) && z.every(v => v > 0)) map = { size: z as [number, number] }; else bad.push(`map의 size는 0보다 큰 숫자 두 개 [가로, 세로] 칸이어야 해요 (지금 ${show(z)})`); }
  if (raw.start !== undefined) { if (isVec(raw.start, 2)) start = raw.start as [number, number]; else bad.push(`start는 숫자 두 개 [x, y]여야 해요 (지금 ${show(raw.start)})`); }
  if (raw.targets !== undefined) {
    if (!Array.isArray(raw.targets)) bad.push('targets는 목록이어야 해요'); else raw.targets.forEach((t: any, i: number) => {
      const id = typeof t?.id === 'string' && t.id ? t.id : null; if (!id) bad.push(`${i + 1}번째 목표에 id가 없어요`); else if (targets.some(v => v.id === id)) bad.push(`목표 id "${id}"이(가) 겹쳐요`);
      if (!isVec(t?.at, 2)) bad.push(`${id ? `목표 "${id}"` : `${i + 1}번째 목표`}의 at은 숫자 두 개 [x, y]여야 해요 (지금 ${show(t?.at)})`); else if (id) targets.push({ id, at: t.at });
    });
  }
  const objects: SceneObject[] = [], seen = new Map<string, number>();
  if (!Array.isArray(raw.objects)) bad.push('objects 목록이 없어요');
  else if (!raw.objects.length && !allowEmpty) bad.push('objects가 비어 있어요. 검사할 물체가 없어요');
  else raw.objects.forEach((o: any, i: number) => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) { bad.push(`${i + 1}번째 물체가 { } 모양이 아니에요`); return; }
    const named = typeof o.id === 'string' && o.id !== '', who = named ? `물체 "${o.id}"` : `${i + 1}번째 물체`, before = bad.length;
    if (!named) bad.push(`${who}에 id가 없어요`);
    else if (seen.has(o.id)) bad.push(`id "${o.id}"이(가) 겹쳐요 (${seen.get(o.id)! + 1}번째와 ${i + 1}번째 물체)`); else seen.set(o.id, i);
    known(o, ['id', 'at', 'boxes', 'sprite', 'solid'], who);
    if (o.solid !== undefined && typeof o.solid !== 'boolean') bad.push(`${who}의 solid는 true나 false여야 해요 (지금 ${show(o.solid)})`);
    if (!isVec(o.at, 3)) bad.push(`${who}의 at은 숫자 세 개 [x, y, z]여야 해요 (지금 ${show(o.at)})`);
    const boxes: Box[] = [];
    if (o.boxes === undefined) bad.push(`${who}에 boxes가 없어요. 바닥 몇 칸을 차지하고 얼마나 높은지 적어 주세요`);
    else if (!Array.isArray(o.boxes) || !o.boxes.length) bad.push(`${who}의 boxes가 비어 있거나 목록이 아니에요`);
    else o.boxes.forEach((b: any, k: number) => {
      const which = `${who}의 ${k + 1}번째 상자`;
      if (!b || typeof b !== 'object') { bad.push(`${which}가 { } 모양이 아니에요`); return; }
      known(b, ['from', 'size'], which);
      const okFrom = isVec(b.from, 3), okSize = isVec(b.size, 3);
      if (!okFrom) bad.push(`${which}의 from은 숫자 세 개여야 해요 (지금 ${show(b.from)})`);
      if (!okSize) bad.push(`${which}의 size는 숫자 세 개여야 해요 (지금 ${show(b.size)})`);
      else if (b.size[0] <= 0 || b.size[1] <= 0) bad.push(`${which}의 size에서 가로와 세로는 0보다 커야 해요 (지금 ${show(b.size)})`);
      else if (b.size[2] < 0) bad.push(`${which}의 size에서 높이는 0 이상이어야 해요 (지금 ${show(b.size)})`);
      if (okFrom && okSize && isVec(o.at, 3)) boxes.push({ lo: [0, 1, 2].map(n => o.at[n] + b.from[n]) as Vec3, hi: [0, 1, 2].map(n => o.at[n] + b.from[n] + b.size[n]) as Vec3 });
    });
    let sprite: SceneObject['sprite'];
    if (o.sprite !== undefined) {
      const s = o.sprite;
      if (!s || typeof s !== 'object') bad.push(`${who}의 sprite가 { } 모양이 아니에요`);
      else {
        known(s, ['file', 'anchor'], `${who}의 sprite`);
        const okFile = typeof s.file === 'string' && s.file !== '', okAnchor = isVec(s.anchor, 2);
        if (!okFile) bad.push(`${who}의 그림에 file이 없어요`);
        if (s.anchor === undefined) bad.push(`${who}의 그림에 anchor가 없어요. 상자의 앞 꼭짓점이 그림의 몇 번째 픽셀인지 [가로, 세로]로 적어 주세요`);
        else if (!okAnchor) bad.push(`${who}의 anchor는 숫자 두 개 [가로, 세로]여야 해요 (지금 ${show(s.anchor)})`);
        if (okFile) {
          const path = resolve(dirname(file), s.file);
          try { const image = readImage(path); if (okAnchor) sprite = { file: s.file, path, anchor: s.anchor, image }; }
          catch (e: any) { bad.push(e instanceof ImageError ? `${who}의 그림 ${s.file}: ${e.message}` : `${who}의 그림 파일을 읽지 못했어요: ${s.file}${e.code === 'ENOENT' ? ' (파일이 없어요)' : ''}`); }
        }
      }
    }
    if (bad.length === before) objects.push({ id: o.id, at: o.at, boxes, ...(sprite ? { sprite } : {}), ...(o.solid === undefined ? {} : { solid: o.solid }) });
  });
  if (bad.length) throw new InputError(bad);
  return { grid: { view, W, H, zPx }, objects, ...(walker ? { walker } : {}), ...(map ? { map } : {}), ...(start ? { start } : {}), targets, ...(hiders ? { hiders } : {}), notes, file, raw };
}

/** "prop": 이름을 물체 정보 목록(props)에서 찾아 상자와 그림으로 바꿔 넣어요. 목록은 장면에 바로 적거나 파일 이름으로 적어요. */
function expandProps(raw: any, file: string, bad: string[]): any {
  let props = raw.props, base = dirname(file); delete raw.props;
  if (typeof props === 'string') {
    const path = resolve(base, props);
    try { const v = JSON.parse(readFileSync(path, 'utf8')); props = v?.props ?? v; base = dirname(path); } catch (e: any) { bad.push(e.code === 'ENOENT' ? `props 파일이 없어요: ${props}` : `props 파일을 읽지 못했어요: ${props} (${e.message})`); props = {}; }
  }
  if (props !== undefined && (!props || typeof props !== 'object' || Array.isArray(props))) { bad.push('props는 { 이름: 정보 } 모양이거나 파일 이름이어야 해요'); props = {}; }
  if (Array.isArray(raw.objects)) for (const [i, o] of raw.objects.entries()) {
    if (!o || typeof o !== 'object' || o.prop === undefined) continue; const who = typeof o.id === 'string' ? `물체 "${o.id}"` : `${i + 1}번째 물체`;
    const p = props && typeof o.prop === 'string' && Object.hasOwn(props, o.prop) ? props[o.prop] : null; if (!p) bad.push(`${who}이 부르는 prop "${o.prop}"이(가) props에 없어요`);
    else if (o.boxes !== undefined || o.sprite !== undefined) bad.push(`${who}에 prop과 boxes나 sprite를 함께 적었어요. 하나만 적어 주세요`);
    else { if (Array.isArray(p.boxes) && p.boxes.some((b: any) => Array.isArray(b?.size) && b.size[2] === null)) bad.push(`prop "${o.prop}"의 높이가 비어 있어요. size의 세 번째 값에 높이를 칸 수로 적어 주세요`); o.boxes = p.boxes; if (p.file !== undefined) o.sprite = { file: typeof p.file === 'string' ? relative(dirname(file), resolve(base, p.file)) : p.file, ...(p.anchor === undefined ? {} : { anchor: p.anchor }) }; if (p.solid !== undefined && o.solid === undefined) o.solid = p.solid; }
    delete o.prop;
  }
  return raw;
}

export const describeGrid = (g: Grid): string => {
  const deg = (r: number) => +(r * 180 / Math.PI).toFixed(2), size = `바닥 한 칸 ${g.W}×${g.H}px, 높이 한 칸 ${+g.zPx.toFixed(2)}px`;
  if (g.H > g.W) return size;
  return g.view === 'diamond' ? `마름모 시점, ${size} (내려다보는 각도 ${deg(pitchOf(g.W, g.H))}도, 바닥선 ${deg(slopeOf(g.W, g.H))}도)` : `네모 타일 시점, ${size}`;
};

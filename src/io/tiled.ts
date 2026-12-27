// Tiled(mapeditor.org)의 마름모 지도(.tmj, .json)를 읽어 장면으로 바꾸고, 순서를 되돌려 써요 (기준표 사)
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import * as zlib from 'node:zlib';
import { naturalZPx, toScreen, toTile, type Grid, type Vec3 } from '../core/coords.ts';
import { lookAt } from '../core/look.ts';
import { bounds, type Box } from '../core/occlude.ts';
import { newImage, type Image } from './png.ts';
import { ImageError, readImage } from './image.ts';
import { InputError, loadScene, type Scene, type SceneObject } from './scene.ts';

export interface TiledObject { id: string; /** 지도 파일의 물체 번호 */ number: number; layer: string; /** 그려지는 순서대로 센 층의 번호 */ layerIndex: number }
export interface TiledInfo { raw: any; dir: string; objects: Map<string, TiledObject>; /** 읽지 않은 물체와 층 */ skipped: string[]; /** 그림 없는 막힌 자리 (순서에는 넣지 않아요) */ walls: { id: string; boxes: Box[] }[]; assets: string[]; layers: string[] }
export interface TiledScene extends Scene { tiled: TiledInfo }
interface Tile { image: () => Image; path: string; width: number; height: number; props: Map<string, any>; type: string }
interface TileSet { first: number; tiles: (id: number) => Tile | null; offset: [number, number]; align: string }

export const isTiled = (raw: any): boolean => !!raw && typeof raw === 'object' && raw.type === 'map' && Array.isArray(raw.layers);
const propsOf = (o: any): Map<string, any> => new Map((Array.isArray(o?.properties) ? o.properties : []).map((p: any) => [String(p.name), p.value]));
const numbers = (s: unknown): number[] | null => { const v = String(s ?? '').trim().split(/\s*[x×,]\s*/i).map(Number); return v.length && v.every(Number.isFinite) && String(s).trim() !== '' ? v : null; };

/** 장면 파일(.json)이나 Tiled 지도(.tmj)를 읽어요. 이름이 아니라 내용을 보고 갈라요 */
export function loadAny(file: string, allowEmpty = false): Scene | TiledScene {
  let raw: any = null; try { raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { /* 아래에서 까닭을 알려요 */ }
  if (/\.tmx$/i.test(file)) throw new InputError(['.tmx는 못 읽어요. Tiled에서 다른 이름으로 저장할 때 JSON 지도(.tmj)로 골라 주세요']);
  if (!isTiled(raw)) return loadScene(file, allowEmpty); const s = loadTiled(file, raw); if (!s.objects.length && !allowEmpty) throw new InputError([`지도에 검사할 물체가 없어요${s.tiled.skipped.length ? `. 읽지 않은 것: ${s.tiled.skipped.slice(0, 5).join(' / ')}` : '. 물체 층에 타일 그림을 놓아 주세요'}`]); return s;
}

export function loadTiled(file: string, raw: any): TiledScene {
  const bad: string[] = [], skipped: string[] = [], notes: string[] = [], dir = dirname(file), W = raw.tilewidth, H = raw.tileheight, mapProps = propsOf(raw);
  if (raw.orientation !== 'isometric') throw new InputError([`마름모(isometric) 지도만 읽을 수 있어요. 이 지도는 ${raw.orientation === 'orthogonal' ? '네모(orthogonal)' : raw.orientation === 'staggered' ? '엇갈린(staggered)' : raw.orientation === 'hexagonal' ? '육각(hexagonal)' : String(raw.orientation)} 지도예요`]);
  if (raw.infinite) throw new InputError(['무한 지도는 아직 못 읽어요. Tiled의 지도 속성에서 "무한(Infinite)"을 끄고 저장해 주세요']);
  if (!(W > 0 && H > 0 && H < W)) throw new InputError([`타일 크기가 ${W}×${H}px이라 마름모 시점의 각도가 나오지 않아요`]);
  let zPx = naturalZPx('diamond', W, H); if (mapProps.has('zPx')) { const v = Number(mapProps.get('zPx')); if (v > 0) zPx = v; else bad.push(`지도 속성 zPx는 0보다 큰 숫자여야 해요 (지금 "${mapProps.get('zPx')}")`); }
  const grid: Grid = { view: 'diamond', W, H, zPx }, assets: string[] = [], sets = (raw.tilesets ?? []).map((t: any) => tileSet(t, dir, assets, bad)).sort((a: TileSet, b: TileSet) => b.first - a.first) as TileSet[];
  let walker: Scene['walker']; if (mapProps.has('walker')) { const v = numbers(mapProps.get('walker')); if (v?.length === 3 && v.every(n => n > 0)) walker = { size: v as Vec3 }; else bad.push(`지도 속성 walker는 "0.5x0.5x1.5"처럼 사람의 가로x세로x높이 칸 수여야 해요 (지금 "${mapProps.get('walker')}")`); }
  const objects: SceneObject[] = [], info = new Map<string, TiledObject>(), walls: TiledInfo['walls'] = [], targets: Scene['targets'] = [], layers: string[] = []; let start: Scene['start'];

  const layer = (l: any, ox: number, oy: number, path: string): void => {
    const name = `${path}${l.name || `층 ${l.id}`}`, x = ox + (l.offsetx ?? 0), y = oy + (l.offsety ?? 0); if (l.visible === false) { skipped.push(`"${name}" 층: 숨긴 층이에요`); return; }
    if ((l.parallaxx ?? 1) !== 1 || (l.parallaxy ?? 1) !== 1) { skipped.push(`"${name}" 층: 시차(parallax)를 준 층이에요`); return; }
    if (l.type === 'group') { for (const c of l.layers ?? []) layer(c, x, y, `${name}/`); return; }
    if (l.type === 'tilelayer') { if (propsOf(l).get('solid') === true) solidCells(l, name); return; }
    if (l.type !== 'objectgroup') { skipped.push(`"${name}" 층: 그림 층이에요`); return; }
    const index = layers.length; layers.push(name); for (const o of l.objects ?? []) object(o, x, y, name, index);
  };
  const solidCells = (l: any, name: string): void => {
    const data = cellsOf(l); if (!data) { skipped.push(`"${name}" 층: 이 압축 방식은 못 풀어요`); return; } const boxes: Box[] = [];
    for (let y = 0; y < l.height; y++) for (let x = 0; x < l.width; x++) { if (!data[y * l.width + x]) continue; let e = x + 1; while (e < l.width && data[y * l.width + e]) e++; boxes.push({ lo: [l.x + x, l.y + y, 0], hi: [l.x + e, l.y + y + 1, 1000] }); x = e; }
    if (boxes.length) walls.push({ id: name, boxes });
  };
  const object = (o: any, ox: number, oy: number, layerName: string, index: number): void => {
    const who = `${o.name ? `"${o.name}"(${o.id}번)` : `${o.id}번 물체`}`, own = propsOf(o), type = o.type || o.class || ''; if (o.visible === false) { skipped.push(`${who}: 숨긴 물체예요`); return; }
    if (o.template) { skipped.push(`${who}: 틀(template)로 만든 물체예요. Tiled에서 틀과 떼어 놓으면 읽어요`); return; }
    const tx = o.x / H, ty = o.y / H; // 마름모 지도에서는 x도 tileheight로 나눠요
    if (o.point) { if (o.name === 'start' || type === 'start') start = [tx, ty]; else if (type === 'target') targets.push({ id: free(o.name || `#${o.id}`, id => targets.some(t => t.id === id), o.id), at: [tx, ty] }); return; }
    if (o.rotation) { skipped.push(`${who}: 돌려 놓은 물체예요`); return; }
    if (o.gid === undefined) {
      if (o.ellipse || o.polygon || o.polyline || o.text) { skipped.push(`${who}: ${o.text ? '글' : o.ellipse ? '타원' : '다각형'}이에요. 막힌 자리는 네모로 그려 주세요`); return; }
      if (!(o.width > 0 && o.height > 0)) { skipped.push(`${who}: 크기가 없는 네모예요`); return; }
      if (own.get('solid') !== false) walls.push({ id: o.name || `${o.id}번 네모`, boxes: [{ lo: [tx, ty, 0], hi: [tx + o.width / H, ty + o.height / H, 1000] }] }); return;
    }
    const gid = o.gid >>> 0; if (gid & 0xf0000000) { skipped.push(`${who}: 뒤집은 그림이에요`); return; }
    const set = sets.find(s => s.first <= gid), tile = set?.tiles(gid - set.first); if (!set || !tile) { bad.push(`${who}: 타일 번호 ${gid}의 그림을 찾지 못했어요`); return; }
    if (Math.abs(o.width - tile.width) > 0.01 || Math.abs(o.height - tile.height) > 0.01) { skipped.push(`${who}: 크기를 바꾼 물체예요 (그림은 ${tile.width}×${tile.height}px, 지도에서는 ${+o.width.toFixed(1)}×${+o.height.toFixed(1)}px)`); return; }
    const get = (k: string) => own.get(k) ?? tile.props.get(k); let boxes: Box[] | null = null;
    if (get('boxes') !== undefined) { let v: any; try { v = JSON.parse(String(get('boxes'))); } catch { /* 아래에서 알려요 */ } if (Array.isArray(v) && v.length && v.every((b: any) => [b?.from, b?.size].every(q => Array.isArray(q) && q.length === 3 && q.every(Number.isFinite)) && b.size[0] > 0 && b.size[1] > 0 && b.size[2] >= 0)) boxes = v.map((b: any) => ({ lo: b.from, hi: b.from.map((f: number, k: number) => f + b.size[k]) })); else { bad.push(`${who}의 boxes는 [{"from":[0,0,0],"size":[2,1,1.5]}]처럼 상자 목록이어야 해요`); return; } }
    else if (get('footprint') !== undefined) { const v = numbers(get('footprint')); if (v?.length === 3 && v[0] > 0 && v[1] > 0 && v[2] >= 0) boxes = [{ lo: [0, 0, 0], hi: v as Vec3 }]; else { bad.push(`${who}의 footprint는 "4x1x2"처럼 가로x세로x높이 칸 수여야 해요 (지금 "${get('footprint')}")`); return; } }
    if (!boxes) { bad.push(`${who}에 footprint가 없어요. 물체나 타일의 속성에 footprint를 문자열로 더하고 "4x1x2"처럼 가로x세로x높이 칸 수를 적어 주세요`); return; }
    let image: Image; try { image = tile.image(); } catch (e: any) { bad.push(`${who}의 그림 ${relative(dir, tile.path)}: ${e instanceof ImageError ? e.message : e.code === 'ENOENT' ? '파일이 없어요' : `읽지 못했어요 (${e.code ?? e.message})`}`); return; }
    const all = bounds(boxes), w = all.hi[0] - all.lo[0], d = all.hi[1] - all.lo[1]; let anchor: [number, number];
    if (get('anchor') !== undefined) { const v = numbers(get('anchor')); if (v?.length !== 2) { bad.push(`${who}의 anchor는 "96,140"처럼 앞 꼭짓점의 픽셀 두 개여야 해요 (지금 "${get('anchor')}")`); return; } anchor = v as [number, number]; }
    else { const why = whyAnchor(image, w, d); if (why) { const seen = lookAt(image, W, H, 'floor').anchor; bad.push(`${who}에 anchor가 없어요. ${why} 앞 꼭짓점이 그림의 몇 번째 픽셀인지 anchor 속성에 "96,140"처럼 적어 주세요${seen ? ` (재 보니 "${Math.round(seen[0])},${Math.round(seen[1])}"쯤이에요)` : ''}`); return; } anchor = [image.width / 2, image.height]; }
    // 그림은 물체의 자리에 아래 가운데가 놓여요. 타일셋의 놓는 자리와 밀기도 함께 봐요
    const [fx, fy] = ALIGN[set.align] ?? ALIGN.bottom, [sx, sy] = toScreen(grid, tx, ty), left = sx + ox + set.offset[0] - image.width * fx, top = sy + oy + set.offset[1] - image.height * fy, z = Number(get('z') ?? 0); if (!Number.isFinite(z)) { bad.push(`${who}의 z는 바닥에서 떠 있는 높이(칸)를 적는 숫자여야 해요 (지금 "${get('z')}")`); return; }
    const [X, Y] = toTile(grid, left + anchor[0], top + anchor[1], z), at: Vec3 = [tidy(X - all.hi[0]), tidy(Y - all.hi[1]), z], id = free(o.name || `#${o.id}`, v => info.has(v), o.id);
    info.set(id, { id, number: o.id, layer: layerName, layerIndex: index }); const solid = get('solid');
    objects.push({ id, at, boxes: boxes.map(b => ({ lo: b.lo.map((v, k) => v + at[k]) as Vec3, hi: b.hi.map((v, k) => v + at[k]) as Vec3 })), ...(typeof solid === 'boolean' ? { solid } : {}), sprite: { file: relative(dir, tile.path), path: tile.path, anchor, image } });
  };
  for (const l of raw.layers) layer(l, 0, 0, '');
  if (bad.length) throw new InputError(bad);
  const plain = { tiles: true, view: 'diamond', tile: [W, H], zPx, objects: objects.map(o => ({ id: o.id, at: o.at, boxes: o.boxes.map(b => ({ from: b.lo.map((v, k) => tidy(v - o.at[k])), size: b.hi.map((v, k) => tidy(v - b.lo[k])) })), sprite: { file: o.sprite!.file, anchor: o.sprite!.anchor }, ...(o.solid === undefined ? {} : { solid: o.solid }) })), ...(walker ? { walker } : {}) };
  if (skipped.length) notes.push(`읽지 않은 것이 ${skipped.length}개 있어요. 검사에서 빠졌어요: ${skipped.slice(0, 6).join(' / ')}${skipped.length > 6 ? ' 등' : ''}`);
  let hiders: Scene['hiders']; if (mapProps.has('hiders')) { const v = mapProps.get('hiders'); if (v === 'fade' || v === 'solid') hiders = v; else throw new InputError([`지도 속성 hiders는 "fade"나 "solid"여야 해요 (지금 "${v}")`]); }
  return { grid, objects, ...(walker ? { walker } : {}), ...(hiders ? { hiders } : {}), map: { size: [raw.width, raw.height] }, ...(start ? { start } : {}), targets, notes, file, raw: plain, tiled: { raw, dir, objects: info, skipped, walls, assets: [...new Set(assets)], layers } };
}

const tidy = (v: number) => +v.toFixed(9);
const ALIGN: Record<string, [number, number]> = { unspecified: [0.5, 1], bottom: [0.5, 1], bottomleft: [0, 1], bottomright: [1, 1], left: [0, 0.5], center: [0.5, 0.5], right: [1, 0.5], topleft: [0, 0], top: [0.5, 0], topright: [1, 0] };
function free(name: string, taken: (id: string) => boolean, number: number): string { if (!taken(name)) return name; let id = `${name}#${number}`; while (taken(id)) id += "'"; return id; }

/** 앞 꼭짓점을 그림의 아래 가운데로 봐도 되는지 (검수 P16). 안 되면 까닭 */
function whyAnchor(img: Image, w: number, d: number): string | null {
  if (Math.abs(w - d) > 1e-6) return `바닥이 ${+w.toFixed(3)}×${+d.toFixed(3)}칸이라 앞 꼭짓점이 그림의 아래 가운데가 아니에요.`;
  // 바닥이 소수 칸이면 꼭짓점이 픽셀 하나보다 작아서 맨 아래 한 줄이 빌 수 있어요
  let a = -1, b = -1; for (let y = img.height - 1; y >= Math.max(0, img.height - 2) && a < 0; y--) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] >= 128) { if (a < 0) a = x; b = x; }
  if (a < 0) return '그림 아래에 투명한 여백이 있어서, 아래 가운데를 앞 꼭짓점으로 보면 물체가 떠 보여요.'; return Math.abs((a + b + 1) / 2 - img.width / 2) > 1 ? '그림의 맨 아래 점이 가운데에서 벗어나 있어요.' : null;
}

/** 타일 층의 칸 번호 목록. 못 푸는 압축이면 null */
function cellsOf(l: any): number[] | null {
  if (Array.isArray(l.data)) return l.data; if (typeof l.data !== 'string' || l.encoding !== 'base64') return null; let b: Buffer = Buffer.from(l.data, 'base64'); const zstd = (zlib as any).zstdDecompressSync;
  try { if (l.compression === 'zlib') b = zlib.inflateSync(b); else if (l.compression === 'gzip') b = zlib.gunzipSync(b); else if (l.compression === 'zstd' && zstd) b = zstd(b); else if (l.compression) return null; } catch { return null; }
  return Array.from({ length: b.length >> 2 }, (_, i) => b.readUInt32LE(i * 4));
}

function tileSet(t: any, dir: string, assets: string[], bad: string[]): TileSet {
  let set = t, base = dir; const none: TileSet = { first: t.firstgid, tiles: () => null, offset: [0, 0], align: 'bottom' };
  if (t.source) {
    const path = resolve(dir, t.source); base = dirname(path); assets.push(path);
    try { const text = readFileSync(path, 'utf8'); set = /^\s*</.test(text.replace(/^\uFEFF/, '')) ? parseTsx(text) : JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e: any) { bad.push(`타일셋 ${t.source}을(를) 읽지 못했어요${e.code === 'ENOENT' ? ' (파일이 없어요)' : ` (${e.message})`}`); return none; }
  }
  const files = new Map<string, Image>(), read = (f: string): Image => { const path = resolve(base, f); let im = files.get(path); if (!im) files.set(path, (im = readImage(path))); return im; };
  const list = new Map<number, any>((set.tiles ?? []).map((q: any) => [q.id, q])); if (set.image) assets.push(resolve(base, set.image)); for (const q of list.values()) if (q.image) assets.push(resolve(base, q.image));
  return {
    first: t.firstgid, offset: [set.tileoffset?.x ?? 0, set.tileoffset?.y ?? 0], align: set.objectalignment ?? 'unspecified',
    tiles: id => {
      const q = list.get(id), props = propsOf(q), type = q?.type || q?.class || '';
      if (q?.image) return { image: () => { const im = read(q.image); return q.width && (q.width !== im.width || q.height !== im.height) ? crop(im, q.x ?? 0, q.y ?? 0, q.width, q.height) : im; }, path: resolve(base, q.image), width: q.width ?? q.imagewidth, height: q.height ?? q.imageheight, props, type };
      if (!set.image || id < 0 || id >= (set.tilecount ?? Infinity)) return null; const m = set.margin ?? 0, s = set.spacing ?? 0, cols = set.columns || Math.floor((set.imagewidth - m * 2 + s) / (set.tilewidth + s));
      return { image: () => crop(read(set.image), m + (id % cols) * (set.tilewidth + s), m + Math.floor(id / cols) * (set.tileheight + s), set.tilewidth, set.tileheight), path: resolve(base, set.image), width: set.tilewidth, height: set.tileheight, props, type };
    },
  };
}
function crop(im: Image, x0: number, y0: number, w: number, h: number): Image { const out = newImage(w, h); for (let y = 0; y < h && y + y0 < im.height; y++) out.data.set(im.data.subarray(((y + y0) * im.width + x0) * 4, ((y + y0) * im.width + Math.min(im.width, x0 + w)) * 4), y * w * 4); return out; }

/** Tiled의 타일셋 파일(.tsx)에서 우리가 쓰는 것만 읽어요 */
function parseTsx(text: string): any {
  const plain = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[e.toLowerCase()] ?? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))), num = (v: any) => (v === undefined ? undefined : Number(v));
  const set: any = { tiles: [] }, stack: string[] = []; let tile: any = null, open: any = null;
  for (const m of text.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/)?([\w:-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?>([^<]*)/g)) {
    const [, end, tag, attrs, self, body] = m, a: Record<string, string> = {}; for (const q of attrs.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[q[1]] = plain(q[2] ?? q[3]);
    if (end) { stack.pop(); if (tag === 'tile') tile = null; if (tag === 'property') open = null; continue; }
    const parent = stack[stack.length - 1];
    if (tag === 'tileset') Object.assign(set, { name: a.name, tilewidth: num(a.tilewidth), tileheight: num(a.tileheight), spacing: num(a.spacing), margin: num(a.margin), tilecount: num(a.tilecount), columns: num(a.columns), objectalignment: a.objectalignment });
    else if (tag === 'tileoffset') set.tileoffset = { x: num(a.x), y: num(a.y) };
    else if (tag === 'tile' && parent === 'tileset') { tile = { id: num(a.id), type: a.type ?? a.class, x: num(a.x), y: num(a.y), width: num(a.width), height: num(a.height) }; set.tiles.push(tile); }
    else if (tag === 'image' && parent === 'tileset') Object.assign(set, { image: a.source, imagewidth: num(a.width), imageheight: num(a.height) });
    else if (tag === 'image' && parent === 'tile' && tile) Object.assign(tile, { image: a.source, imagewidth: num(a.width), imageheight: num(a.height) });
    else if (tag === 'property' && tile && stack.length === 3) { open = { name: a.name, value: a.type === 'bool' ? a.value === 'true' : a.type === 'int' || a.type === 'float' ? num(a.value) : a.value ?? plain(body).trim() }; (tile.properties ??= []).push(open); }
    if (!self) stack.push(tag);
  }
  void open; return set;
}

/** 층마다 통째로 그려서 순서를 섞을 수 없는 쌍 (사4) */
export function layerClashes(info: TiledInfo, pairs: { back: string; front: string }[]): { back: TiledObject; front: TiledObject }[] {
  return pairs.map(p => ({ back: info.objects.get(p.back)!, front: info.objects.get(p.front)! })).filter(p => p.back.layerIndex > p.front.layerIndex);
}

/** 물체의 순서와 그 층의 draworder만 바꾼 새 지도를 써요. 원본은 건드리지 않아요 (사2, 사3) */
export function writeTiled(scene: TiledScene, order: string[], out: string): { path: string; files: string[]; notes: string[] } {
  const { raw, dir, objects, assets } = scene.tiled, next = structuredClone(raw), rank = new Map(order.map((id, i) => [objects.get(id)!.number, i])), path = join(out, basename(scene.file)), notes: string[] = []; if (resolve(path).toLowerCase() === resolve(scene.file).toLowerCase()) throw new InputError([`--out이 원본 지도와 같은 폴더라서 원본을 덮어쓰게 돼요. 다른 폴더를 적어 주세요`]);
  const layer = (l: any): void => {
    for (const c of l.layers ?? []) layer(c); if (l.type !== 'objectgroup' || !(l.objects ?? []).some((o: any) => rank.has(o.id))) return;
    // 읽지 않은 물체는 원래 그려지던 차례에서 바로 앞에 있던 물체 뒤에 둬요
    const was = [...l.objects]; if ((l.draworder ?? 'topdown') === 'topdown') was.sort((a: any, b: any) => a.y - b.y); const lead: any[] = [], tail = new Map<any, any[]>(); let last: any = null; for (const o of was) { if (rank.has(o.id)) last = o; else if (last) tail.set(last, [...(tail.get(last) ?? []), o]); else lead.push(o); }
    l.objects = [...lead, ...was.filter((o: any) => rank.has(o.id)).sort((a: any, b: any) => rank.get(a.id)! - rank.get(b.id)!).flatMap((o: any) => [o, ...(tail.get(o) ?? [])])]; l.draworder = 'index';
  };
  for (const l of next.layers) layer(l);
  const text = readFileSync(scene.file, 'utf8'), indent = /^\{\s*\n( +|\t)/.exec(text)?.[1]; mkdirSync(out, { recursive: true }); writeFileSync(path, JSON.stringify(next, null, indent ?? (text.includes('\n') ? 1 : undefined)));
  // 새 지도가 그 자리에서 바로 열리게, 지도가 부르는 그림과 타일셋을 같은 상대 경로로 옮겨 둬요
  const files = [path], away: string[] = []; for (const a of assets) { const rel = relative(resolve(dir), a), to = resolve(out, rel); if (rel.startsWith('..')) { away.push(rel); continue; } if (!existsSync(a) || to === a) continue; mkdirSync(dirname(to), { recursive: true }); copyFileSync(a, to); }
  if (away.length) notes.push(`새 지도는 원본과 같은 폴더에 두어야 그림이 보여요. 지도 폴더 밖의 파일(${away[0]}${away.length > 1 ? ` 등 ${away.length}개` : ''})을 쓰고 있어요`);
  return { path, files, notes };
}

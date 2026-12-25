import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { naturalZPx, toScreen, type Grid, type Vec3 } from '../src/core/coords.ts';
import type { Box } from '../src/core/occlude.ts';
import { anchorPoint, solveOrder } from '../src/core/order.ts';
import { drawBoxes, truth } from '../src/core/raster.ts';
import { newImage, readPng, writePng, type Image } from '../src/io/png.ts';
import { loadAny, type TiledScene } from '../src/io/tiled.ts';

const G: Grid = { view: 'diamond', W: 64, H: 32, zPx: naturalZPx('diamond', 64, 32) }, CLI = new URL('../bin/mareumo.js', import.meta.url).pathname, tmp = () => mkdtempSync(join(tmpdir(), 'tiled-'));
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
interface Item { id: string; at: Vec3; boxes: [Vec3, Vec3][]; layer?: string; pad?: number; noAnchor?: boolean; more?: object; noFoot?: boolean }
const prop = (name: string, value: unknown) => ({ name, type: typeof value === 'boolean' ? 'bool' : 'string', value });
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.codePointAt(0)!) % 997, 7);
const boxesAt = (i: Item): Box[] => i.boxes.map(([f, s]) => ({ lo: f.map((v, k) => v + i.at[k]) as Vec3, hi: f.map((v, k) => v + s[k] + i.at[k]) as Vec3 }));
/** 상자를 그린 그림과 앞 꼭짓점. 폭은 짝수로 맞춰요 */
function art(i: Item): { image: Image; anchor: [number, number]; left: number; top: number } {
  const b = boxesAt(i), L = drawBoxes(G, b, [90 + hash(i.id) % 160, 60 + hash(`${i.id}g`) % 180, 80 + hash(`${i.id}b`) % 170]), pad = i.pad ?? 0, w = L.w + (L.w & 1), image = newImage(w, L.h + pad); for (let y = 0; y < L.h; y++) image.data.set(L.rgba.subarray(y * L.w * 4, (y + 1) * L.w * 4), y * w * 4);
  const [ax, ay] = anchorPoint(G, b); return { image, anchor: [ax - L.x, ay - L.y], left: L.x, top: L.y };
}
/** 규격대로 지도를 써요: 마름모 지도의 물체 자리는 x, y 모두 tileheight 단위이고, 그림의 아래 가운데가 거기 놓여요 */
function write(dir: string, items: Item[], o: { draworder?: string; order?: number[]; extra?: any[]; props?: object[]; layerMore?: Record<string, object> } = {}): string {
  const tiles: object[] = [], names = [...new Set(items.map(i => i.layer ?? '물체'))], layers: any[] = names.map((name, n) => ({ id: n + 2, name, type: 'objectgroup', draworder: o.draworder ?? 'topdown', x: 0, y: 0, opacity: 1, visible: true, objects: [], ...(o.layerMore?.[name] ?? {}) }));
  items.forEach((i, n) => {
    const { image, anchor, left, top } = art(i), file = `그림/${n}.png`; writePng(join(dir, file), image); tiles.push({ id: n, image: file, imagewidth: image.width, imageheight: image.height }); const off = o.layerMore?.[i.layer ?? '물체'] as any, sx = left + image.width / 2 - (off?.offsetx ?? 0), sy = top + image.height - (off?.offsety ?? 0);
    const foot = i.boxes.length === 1 ? prop('footprint', i.boxes[0][1].join('x')) : prop('boxes', JSON.stringify(i.boxes.map(([from, size]) => ({ from, size }))));
    layers[names.indexOf(i.layer ?? '물체')].objects.push({ id: n + 1, name: i.id, type: '', gid: n + 1, x: sy + sx / 2, y: sy - sx / 2, width: image.width, height: image.height, rotation: 0, visible: true, properties: [...(i.noFoot ? [] : [foot]), ...(i.noAnchor ? [] : [prop('anchor', anchor.join(','))]), ...(i.at[2] ? [prop('z', String(i.at[2]))] : [])], ...(i.more ?? {}) });
  });
  if (o.order) for (const l of layers) l.objects.sort((a: any, b: any) => o.order!.indexOf(a.id - 1) - o.order!.indexOf(b.id - 1));
  const map = { type: 'map', version: '1.10', tiledversion: '1.10.2', orientation: 'isometric', renderorder: 'right-down', width: 12, height: 12, tilewidth: 64, tileheight: 32, infinite: false, compressionlevel: -1, nextlayerid: 9, nextobjectid: 99, layers: [{ id: 1, name: '바닥', type: 'tilelayer', x: 0, y: 0, width: 12, height: 12, opacity: 1, visible: true, data: new Array(144).fill(0) }, ...layers, ...(o.extra ?? [])], tilesets: [{ firstgid: 1, name: '소품', tilewidth: 64, tileheight: 64, tilecount: tiles.length, columns: 0, margin: 0, spacing: 0, tiles }], ...(o.props ? { properties: o.props } : {}) };
  const path = join(dir, '마을.tmj'); writeFileSync(path, JSON.stringify(map, null, 2)); return path;
}
/** 시험용으로 따로 짠 Tiled 그리기. 층 순서대로, topdown이면 y 순서로, index면 적힌 순서로 그림의 아래 가운데를 물체 자리에 놓아요 */
function render(file: string): (x: number, y: number) => number {
  const m = JSON.parse(readFileSync(file, 'utf8')), px = new Map<string, number>(), tiles = m.tilesets[0].tiles;
  for (const l of m.layers) { if (l.type !== 'objectgroup') continue; const list = [...l.objects]; if (l.draworder !== 'index') list.sort((a: any, b: any) => a.y - b.y);
    for (const q of list) { if (!q.gid) continue; const im = readPng(resolve(dirname(file), tiles[q.gid - 1].image)), X = q.x / 32, Y = q.y / 32, left = Math.round((X - Y) * 32 - im.width / 2 + (l.offsetx ?? 0)), top = Math.round((X + Y) * 16 - im.height + (l.offsety ?? 0)); for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) { const i = (y * im.width + x) * 4; if (im.data[i + 3]) px.set(`${x + left},${y + top}`, im.data[i] << 16 | im.data[i + 1] << 8 | im.data[i + 2]); } } }
  return (x, y) => px.get(`${x},${y}`) ?? -1;
}
/** 참값: 상자의 깊이로 점마다 맨 앞을 고른 그림과 다른 점의 수 */
function wrong(items: Item[], at: (x: number, y: number) => number): number {
  const layers = items.map(i => drawBoxes(G, boxesAt(i), [90 + hash(i.id) % 160, 60 + hash(`${i.id}g`) % 180, 80 + hash(`${i.id}b`) % 170])), x0 = Math.min(...layers.map(l => l.x)), y0 = Math.min(...layers.map(l => l.y)), v = { x: x0, y: y0, w: Math.max(...layers.map(l => l.x + l.w)) - x0, h: Math.max(...layers.map(l => l.y + l.h)) - y0 }, t = truth(v, layers); let n = 0;
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) { const i = (y * v.w + x) * 4, want = t[i + 3] ? t[i] << 16 | t[i + 1] << 8 | t[i + 2] : -1; if (want !== at(x + v.x, y + v.y)) n++; } return n;
}
const run = (...a: string[]) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8' });
const one = (id: string, x: number, y: number, w: number, d: number, h: number, more: Partial<Item> = {}): Item => ({ id, at: [x, y, 0], boxes: [[[0, 0, 0], [w, d, h]]], ...more });
const HOUSE = one('집', 3, 4, 4, 1, 2), MAN = one('사람', 3.4, 5.2, 0.5, 0.5, 1);

test('사1 사2 사3 집 앞의 사람: 원본은 집이 사람을 덮고, 고친 지도는 맞아요. 순서와 draworder만 바뀌어요', () => {
  const dir = tmp(), file = write(dir, [MAN, HOUSE]), before = readFileSync(file); assert.ok(wrong([MAN, HOUSE], render(file)) > 50, '원본은 틀리게 그려져야 시험이 돼요');
  const r = run('order', file, '--out', join(dir, 'out')); assert.equal(r.status, 0, r.stdout + r.stderr); const made = join(dir, 'out/마을.tmj'); assert.equal(wrong([MAN, HOUSE], render(made)), 0); assert.deepEqual(readFileSync(file), before, '원본을 바꾸면 안 돼요');
  const strip = (f: string) => { const m = JSON.parse(readFileSync(f, 'utf8')); for (const l of m.layers) if (l.type === 'objectgroup') { delete l.draworder; l.objects.sort((a: any, b: any) => a.id - b.id); } return m; }; assert.deepEqual(strip(made), strip(file)); assert.equal(JSON.parse(readFileSync(made, 'utf8')).layers[1].draworder, 'index');
  const same = run('order', file, '--out', dir); assert.equal(same.status, 3); assert.deepEqual(readFileSync(file), before);
});
test('사1 자리: 읽은 상자가 놓은 자리와 같아요. x를 tilewidth로 나누면 틀려요. 층의 밀기와 묶음 층도 봐요', () => {
  const items = [HOUSE, one('궤짝', 7.25, 2.5, 1, 1, 1), one('화분', 7.5, 2.75, 0.5, 0.5, 0.5, { at: [7.5, 2.75, 1] })], dir = tmp(), file = write(dir, items, { layerMore: { 물체: { offsetx: 13, offsety: -7 } } }), check = (f: string) => { const s = loadAny(f); for (const i of items) { const got = s.objects.find(o => o.id === i.id)!; got.at.forEach((v, k) => assert.ok(Math.abs(v - i.at[k]) < 1e-6, `${i.id} ${got.at}`)); } }; check(file);
  const m = JSON.parse(readFileSync(file, 'utf8')), g = m.layers[1]; m.layers = [{ id: 20, name: '묶음', type: 'group', visible: true, offsetx: 5, offsety: 4, layers: [{ ...g, offsetx: 8, offsety: -11 }] }]; writeFileSync(file, JSON.stringify(m)); check(file);
  const wrongX = structuredClone(m); for (const o of wrongX.layers[0].layers[0].objects) o.x /= 2; const bad = join(dir, 'x.tmj'); writeFileSync(bad, JSON.stringify(wrongX)); assert.throws(() => check(bad));
});
test('사2 무작위 지도 24장: 고친 지도를 규격대로 그리면 참값과 같아요', () => {
  let flips = 0, knots = 0; for (let seed = 1; seed <= 24; seed++) {
    const r = random(seed), items: Item[] = [], q = (a: number, b: number) => Math.round((a + r() * (b - a)) * 4) / 4; for (let n = 0; n < 60 && items.length < 9; n++) { const w = 0.5 + Math.floor(r() * 6) / 2, d = r() < 0.5 ? 0.5 : 1 + Math.floor(r() * 2), bent = seed % 4 === 0 && r() < 0.4, i: Item = bent ? { id: `o${n}`, at: [q(0, 8), q(0, 8), 0], boxes: [[[0, 0, 0], [0.5, 2, 1.5]], [[0.5, 1.5, 0], [1.5, 0.5, 1.5]]] } : one(`o${n}`, q(0, 8), q(0, 8), w, d, 0.5 + Math.floor(r() * 4) / 2, { pad: seed % 5 === 0 ? 6 : 0 }); if (!items.some(p => boxesAt(p).some(a => boxesAt(i).some(b => [0, 1].every(k => a.lo[k] < b.hi[k] && b.lo[k] < a.hi[k]))))) items.push(i); }
    const dir = tmp(), order = items.map((_, i) => i).sort(() => r() - 0.5), file = write(dir, items, { order, draworder: seed % 2 ? 'topdown' : 'index' }), scene = loadAny(file) as TiledScene, solved = solveOrder(scene.grid, scene.objects); if (!solved.order) { knots++; continue; } if (wrong(items, render(file))) flips++;
    if (seed % 6 === 0) { assert.equal(run('order', file, '--out', join(dir, 'out')).status, 0); assert.equal(wrong(items, render(join(dir, 'out/마을.tmj'))), 0, `씨앗 ${seed}`); } else { const m = structuredClone(scene.tiled.raw), rank = new Map(solved.order.map((id, i) => [scene.tiled.objects.get(id)!.number, i])); m.layers[1].objects.sort((a: any, b: any) => rank.get(a.id)! - rank.get(b.id)!); m.layers[1].draworder = 'index'; const f = join(dir, 'n.tmj'); writeFileSync(f, JSON.stringify(m)); assert.equal(wrong(items, render(f)), 0, `씨앗 ${seed}`); }
  } assert.ok(flips > 10 && knots < 8, `${flips} ${knots}`);
});
test('사4 층이 나뉘어 있어 못 맞추는 순서는 불합격이고 두 물체와 두 층을 적어요', () => {
  const back = one('사람', 3.4, 3.2, 0.5, 0.5, 1, { layer: '사람들' }), dir = tmp(), file = write(dir, [{ ...HOUSE, layer: '건물' }, back]), r = run('order', file, '--out', join(dir, 'out')); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /층이 나뉘어/); for (const w of ['집', '사람', '건물', '사람들']) assert.ok(r.stdout.includes(w)); assert.ok(!existsSync(join(dir, 'out/마을.tmj')));
  const dir2 = tmp(), ok = run('order', write(dir2, [{ ...HOUSE, layer: '건물' }, { ...MAN, layer: '사람들' }]), '--out', join(dir2, 'out')); assert.equal(ok.status, 0, ok.stdout);
});
test('사5 P16 빠진 정보: footprint 없음, 긴 집에 anchor 없음, 아래 여백이 있는데 anchor 없음', () => {
  const say = (i: Item) => { const r = run('order', write(tmp(), [i])); assert.equal(r.status, 3, r.stdout); return r.stdout + r.stderr; };
  assert.match(say({ ...HOUSE, noFoot: true }), /"집"\(1번\)에 footprint가 없어요.*4x1x2/); assert.match(say({ ...HOUSE, noAnchor: true }), /anchor가 없어요.*4×1칸/); assert.match(say(one('나무', 3, 3, 1, 1, 1.5, { pad: 12, noAnchor: true })), /여백/);
  assert.equal(run('order', write(tmp(), [one('나무', 3, 3, 1, 1, 1.5, { noAnchor: true })])).status, 0, '1×1칸이고 여백이 없으면 안 적어도 돼요');
});
test('읽지 않은 것은 조용히 넘기지 않아요: 돌린 물체, 뒤집은 물체, 크기를 바꾼 물체, 글, 다른 모양의 지도', () => {
  const dir = tmp(), file = write(dir, [HOUSE, MAN, one('돌린것', 8, 8, 1, 1, 1, { more: { rotation: 30 } }), one('뒤집은것', 1, 8, 1, 1, 1, { more: { gid: (4 | 0x80000000) >>> 0 } }), one('늘린것', 9, 1, 1, 1, 1, { more: { width: 200 } })], { extra: [{ id: 8, name: '메모', type: 'objectgroup', draworder: 'topdown', visible: true, objects: [{ id: 50, name: '글', x: 5, y: 5, width: 50, height: 20, text: { text: '안녕' } }] }] });
  const r = run('order', file, '--out', join(dir, 'out')); assert.equal(r.status, 0, r.stdout); for (const w of ['읽지 않은 것이 4개', '돌린것', '뒤집은것', '늘린것', '글']) assert.ok(r.stdout.includes(w), w); assert.equal(JSON.parse(readFileSync(join(dir, 'out/마을.tmj'), 'utf8')).layers[1].objects.length, 5, '읽지 않은 물체도 새 지도에 남아요');
  const m = JSON.parse(readFileSync(file, 'utf8')); for (const [k, v] of [['orientation', 'orthogonal'], ['infinite', true]] as const) { const f = join(dir, 'b.tmj'); writeFileSync(f, JSON.stringify({ ...m, [k]: v })); assert.equal(run('order', f).status, 3); }
});
test('타일셋 파일 .tsx와 .tsj, 한 장짜리 타일셋을 읽어요', () => {
  const dir = tmp(), file = write(dir, [HOUSE, MAN]), m = JSON.parse(readFileSync(file, 'utf8')), want = loadAny(file).objects.map(o => [o.id, o.at]), set = m.tilesets[0], esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;'); mkdirSync(join(dir, '셋'));
  for (const o of m.layers[1].objects) { set.tiles[o.gid - 1].properties = o.properties; delete o.properties; }
  writeFileSync(join(dir, '셋/소품.tsx'), `<?xml version="1.0" encoding="UTF-8"?>\n<tileset version="1.10" name="소품" tilewidth="64" tileheight="64" tilecount="2" columns="0">\n <!-- <tile id="9"/> -->\n <grid orientation="orthogonal" width="1" height="1"/>\n${set.tiles.map((t: any) => ` <tile id="${t.id}">\n  <properties>\n${t.properties.map((p: any) => `   <property name="${p.name}" value="${esc(p.value)}"/>`).join('\n')}\n  </properties>\n  <image source="../${t.image}" width="${t.imagewidth}" height="${t.imageheight}"/>\n </tile>`).join('\n')}\n</tileset>\n`);
  writeFileSync(join(dir, '셋/소품.tsj'), JSON.stringify({ ...set, tiles: set.tiles.map((t: any) => ({ ...t, image: `../${t.image}` })) })); for (const source of ['셋/소품.tsx', '셋/소품.tsj']) { m.tilesets = [{ firstgid: 1, source }]; const f = join(dir, '밖.tmj'); writeFileSync(f, JSON.stringify(m)); assert.deepEqual(loadAny(f).objects.map(o => [o.id, o.at]), want, source); }
  const r = run('order', join(dir, '밖.tmj'), '--out', join(dir, 'out')); assert.equal(r.status, 0, r.stdout); assert.ok(existsSync(join(dir, 'out/셋/소품.tsj')) && readdirSync(join(dir, 'out/그림')).length === 2);
  // 여백 2px, 사이 1px으로 두 칸을 붙인 한 장짜리 타일셋에서 두 번째 칸
  const cell = art(one('궤짝', 0, 0, 1, 1, 1)).image, w = cell.width, h = cell.height, sheet = newImage(2 * w + 5, h + 4); for (let y = 0; y < h; y++) sheet.data.set(cell.data.subarray(y * w * 4, (y + 1) * w * 4), ((y + 2) * sheet.width + 2 + w + 1) * 4); writePng(join(dir, '한장.png'), sheet); m.tilesets = [{ firstgid: 1, name: '한장', image: '한장.png', imagewidth: sheet.width, imageheight: sheet.height, tilewidth: w, tileheight: h, margin: 2, spacing: 1, columns: 2, tilecount: 2, tiles: [{ id: 1, properties: [prop('footprint', '1x1x1')] }] }]; const [sx, sy] = toScreen(G, 5, 5); m.layers[1].objects = [{ id: 1, name: '궤짝', gid: 2, x: sy + sx / 2, y: sy - sx / 2, width: w, height: h, rotation: 0, visible: true }]; const f = join(dir, '한장.tmj'); writeFileSync(f, JSON.stringify(m)); const s = loadAny(f); assert.deepEqual(s.objects[0].at, [4, 4, 0]); assert.deepEqual([...s.objects[0].sprite!.image.data], [...cell.data]);
});
test('Tiled 지도로 map: start와 target 점, 네모 막힌 자리, solid 타일 층(압축), 사람 크기는 지도 속성', () => {
  const dir = tmp(), cells = new Uint32Array(144); for (let x = 0; x < 12; x++) if (x !== 5) cells[6 * 12 + x] = 1; const marks = (extra: any[]) => ({ id: 7, name: '표시', type: 'objectgroup', draworder: 'topdown', visible: true, objects: [{ id: 60, name: 'start', point: true, x: 2 * 32, y: 2 * 32, width: 0, height: 0 }, { id: 61, name: '보물', type: 'target', point: true, x: 9 * 32, y: 10 * 32, width: 0, height: 0 }, ...extra] }), wall = { id: 6, name: '벽', type: 'tilelayer', x: 0, y: 0, width: 12, height: 12, visible: true, encoding: 'base64', compression: 'zlib', data: deflateSync(Buffer.from(cells.buffer)).toString('base64'), properties: [prop('solid', true)] };
  const file = (extra: any[], props = [prop('walker', '0.5x0.5x1.5')]) => write(tmp(), [one('궤짝', 9, 2, 1, 1, 0.5)], { extra: [wall, marks(extra)], props }); const ok = run('map', file([])); assert.equal(ok.status, 0, ok.stdout);
  const shut = run('map', file([{ id: 62, name: '마개', x: 5 * 32, y: 6 * 32, width: 32, height: 32, rotation: 0, visible: true }]), '--out', join(dir, 'o')); assert.equal(shut.status, 1, shut.stdout); assert.match(shut.stdout, /- 보물/); assert.ok(existsSync(join(dir, 'o/map.png')));
  const no = run('map', file([], [])); assert.equal(no.status, 3); assert.match(no.stdout, /walker/);
});

test('P39 검수6 Tiled 지도 속성 hiders: fade면 가려지는 자리를 세지 않고, 없거나 solid면 확인 필요, 틀린 값은 입력 오류예요', () => {
  const marks = { id: 7, name: '표시', type: 'objectgroup', draworder: 'topdown', visible: true, objects: [{ id: 60, name: 'start', point: true, x: 2 * 32, y: 9 * 32, width: 0, height: 0 }, { id: 61, name: '보물', type: 'target', point: true, x: 10 * 32, y: 10 * 32, width: 0, height: 0 }] };
  const map = (hiders?: string) => run('map', write(tmp(), [one('탑', 5, 5, 3, 3, 3)], { extra: [marks], props: [prop('walker', '0.5x0.5x1.5'), ...(hiders === undefined ? [] : [prop('hiders', hiders)])] }));
  for (const none of [map(), map('solid')]) { assert.equal(none.status, 2, none.stdout); assert.match(none.stdout, /완전히 가려지는 자리/); }
  const fade = map('fade'); assert.equal(fade.status, 0, fade.stdout); assert.match(fade.stdout, /흐리게/);
  for (const bad of ['Fade', 'blur', '']) { const r = map(bad); assert.equal(r.status, 3, `${bad}: ${r.stdout}`); assert.match(r.stdout, /hiders/); }
});

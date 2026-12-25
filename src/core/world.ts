// 게임에 넣는 모듈 (기준표 라). 화면은 그리지 않고 숫자만 돌려줘서 어떤 엔진에도 붙어요. order 명령과 같은 코드로 풀어요.
import { eyeDir, naturalZPx, toScreen, toTile, type Grid, type Vec3, type View } from './coords.ts';
import { moveBody, type Blocker, type Move } from './move.ts';
import { bounds, type Box } from './occlude.ts';
import { anchorPoint, cmpId, drawOrder, findKnots, relate, screenBox, screensTouch, yKey } from './order.ts';
import { drawBoxes, type Layer } from './raster.ts';

export interface BoxSpec { from: Vec3; size: Vec3 }
/** 그림의 투명도. 가려짐과 고르기를 그림의 점대로 재고 싶을 때만 넣어요. 없으면 상자로 재요 */
export interface Alpha { width: number; height: number; alpha: ArrayLike<number>; anchor: [number, number] }
export interface WorldObject { id: string; at: Vec3; boxes: BoxSpec[]; /** false면 지나갈 수 있어요 */ solid?: boolean; image?: Alpha; /** 그림 파일과, 상자의 앞 꼭짓점이 그림의 몇 번째 픽셀인지 */ file?: string; anchor?: [number, number] }
export interface WorldOptions { view?: View; tile?: [number, number]; zPx?: number; /** 몸이 나갈 수 없는 바닥 범위 [x0, y0, x1, y1] */ limit?: [number, number, number, number] }

/** order와 map이 읽는 장면 파일의 모양. 물체 정보(props)를 이름으로 불러 쓸 수 있어요 */
export interface SceneData { view?: View; tile?: [number, number]; zPx?: number; map?: { size: [number, number] }; props?: PropList | string; objects: { id: string; at: Vec3; prop?: string; boxes?: BoxSpec[]; solid?: boolean; sprite?: { file: string; anchor: [number, number] } }[] }
type PropList = Record<string, { file?: string; anchor?: [number, number]; boxes: BoxSpec[]; solid?: boolean }>;
/** 그림 파일마다의 투명도. World.from에 주면 가려짐과 고르기를 그림의 점대로 재요 (검수 P40) */
export type ImageList = Record<string, { width: number; height: number; alpha: ArrayLike<number> }>;

interface Entry { o: WorldObject; boxes: Box[]; around: Box; screen: [number, number, number, number]; key: number; front: Set<string>; back: Set<string>; dirty: boolean; layer?: Layer }

const NAMES = ['오른쪽', '오른쪽 아래', '아래', '왼쪽 아래', '왼쪽', '왼쪽 위', '위', '오른쪽 위'] as const;

/** 방향키나 스틱(화면 기준, 아래가 +)을 바닥에서 걸을 방향으로 바꿔요. 바닥에서의 빠르기는 어느 쪽이든 같아요 (라6) */
export function walkDirection(view: View, kx: number, ky: number): [number, number] {
  const v: [number, number] = view === 'diamond' ? [kx + ky, ky - kx] : [kx, ky], n = Math.hypot(v[0], v[1]); return n ? [v[0] / n, v[1] / n] : [0, 0];
}

/** 바닥에서 (dx, dy)로 움직일 때 몸이 보는 방향 (라7). 0이 화면 오른쪽이고 시계 방향으로 늘어요. 경계는 화면이 아니라 바닥에서 똑같이 나눠요 */
export function facing(g: Pick<Grid, 'view' | 'W' | 'H'>, dx: number, dy: number, count = 8): { index: number; name: string | null; screenAngle: number } {
  const from = g.view === 'diamond' ? Math.atan2(dx + dy, dx - dy) : Math.atan2(dy, dx), step = Math.PI * 2 / count, index = ((Math.round(from / step) % count) + count) % count, a = index * step;
  const [sx, sy] = [Math.cos(a) * g.W, Math.sin(a) * g.H], deg = Math.atan2(sy, sx) * 180 / Math.PI;
  return { index, name: count === 8 ? NAMES[index] : null, screenAngle: +(((deg % 360) + 360) % 360).toFixed(9) };
}

/** 바닥의 반지름 r칸 원은 화면에서 타원이에요 (라9) */
export const groundCircle = (g: Pick<Grid, 'view' | 'W' | 'H'>, r: number): { rx: number; ry: number } => (g.view === 'diamond' ? { rx: r * g.W / Math.SQRT2, ry: r * g.H / Math.SQRT2 } : { rx: r * g.W, ry: r * g.H });

/** 숫자가 아닌 값이 들어오면 물체가 말없이 사라지기 전에 바로 알려요 (라13) */
function numbers(id: string, what: string, v: ArrayLike<number> | undefined, count = v?.length ?? 0): void { const a = v ? Array.from(v) : []; if (a.length !== count || !a.every(n => Number.isFinite(n))) throw new Error(`"${id}"의 ${what}이(가) 올바른 숫자가 아니에요 (지금 ${v ? `[${a.join(', ')}]` : '없음'})`); }

/** 틀린 투명도는 조용히 상자로 재거나 안 보이는 것으로 치게 돼서, 넣을 때 알려요 (검수 10) */
function checkAlpha(what: string, im: { width: number; height: number; alpha: ArrayLike<number> } | null): void {
  if (!im) throw new Error(`${what}의 투명도가 비어 있어요. 안 쓰려면 항목을 빼 주세요`);
  if (!(Number.isInteger(im.width) && Number.isInteger(im.height) && im.width > 0 && im.height > 0)) throw new Error(`${what}의 투명도는 width와 height가 1 이상의 정수여야 해요 (지금 ${im.width}×${im.height})`);
  if (im.alpha?.length !== im.width * im.height) throw new Error(`${what}의 투명도는 가로 × 세로(${im.width}×${im.height})개의 값이어야 해요 (지금 ${im.alpha?.length ?? '없음'}개)`);
  if (im.alpha instanceof Uint8Array || im.alpha instanceof Uint8ClampedArray) return;
  for (let i = 0; i < im.alpha.length; i++) { const a = im.alpha[i]; if (!(Number.isInteger(a) && a >= 0 && a <= 255)) throw new Error(`${what}의 투명도는 0부터 255까지의 정수여야 해요 (지금 ${a}). 0~1로 적은 값이면 255를 곱해 주세요`); }
}

export class World {
  readonly grid: Grid;
  limit?: [number, number, number, number];
  #all = new Map<string, Entry>();
  #answer: { order: string[]; knots: string[][] } | null = null;

  constructor(o: WorldOptions = {}) {
    const view = o.view ?? 'diamond', [W, H] = o.tile ?? [64, 32], zPx = o.zPx ?? naturalZPx(view, W, H);
    if (!(W > 0 && H > 0 && zPx > 1e-9)) throw new Error('tile과 zPx를 확인해 주세요. 네모 타일 시점에서 가로와 세로가 같으면 zPx를 꼭 적어야 해요');
    this.grid = { view, W, H, zPx }; this.limit = o.limit;
  }

  /** 검사한 장면 파일(JSON)과 물체 정보 파일을 그대로 읽어 세계를 만들어요 (라15). map의 size가 있으면 지도 끝도 막아요 */
  static from(scene: SceneData, props?: PropList | { props: PropList } | null, options: { images?: ImageList } | null = {}): World {
    const images = options?.images ?? {}, used = new Set<string>(), missing = new Set<string>(), inside = typeof scene.props === 'object' ? scene.props : undefined, given = props && 'props' in props && !Array.isArray((props as PropList).props?.boxes) ? (props as { props: PropList }).props : (props as PropList | undefined), list: PropList = { ...inside, ...given };
    if (typeof scene.props === 'string' && !given) throw new Error(`장면이 물체 정보 파일 "${scene.props}"을(를) 불러요. 그 파일의 내용을 두 번째로 넣어 주세요: World.from(장면, 물체정보)`);
    const w = new World({ view: scene.view, tile: scene.tile, zPx: scene.zPx, ...(scene.map ? { limit: [0, 0, scene.map.size[0], scene.map.size[1]] } : {}) });
    for (const o of scene.objects) {
      const p = o.prop === undefined ? undefined : Object.hasOwn(list, o.prop) ? list[o.prop] : null; if (p === null) throw new Error(`물체 "${o.id}"이(가) 부르는 prop "${o.prop}"이(가) 물체 정보에 없어요`); if (w.#all.has(o.id)) throw new Error(`id "${o.id}"이(가) 겹쳐요`);
      const solid = o.solid ?? p?.solid, file = o.sprite?.file ?? p?.file, anchor = o.sprite?.anchor ?? p?.anchor, has = file !== undefined && Object.hasOwn(images, file) && images[file] !== undefined, im = has ? images[file] : undefined;
      if (file !== undefined) (has ? used : missing).add(file); if (has) checkAlpha(`그림 "${file}"`, im!);
      if (im && !anchor) throw new Error(`물체 "${o.id}"의 그림 "${file}"에 anchor가 없어서 투명도를 놓을 자리를 알 수 없어요`);
      w.put({ id: o.id, at: o.at, boxes: (o.boxes ?? p?.boxes)!, ...(solid === undefined ? {} : { solid }), ...(file === undefined ? {} : { file }), ...(anchor === undefined ? {} : { anchor }), ...(im ? { image: { width: im.width, height: im.height, alpha: im.alpha, anchor: anchor! } } : {}) });
    }
    // 폴더를 빼거나 더 붙여 적으면 그 물체는 말없이 상자로 재요. 폴더를 뺐거나, 폴더가 있는 이름에 앞을 더 붙였으면 알려요. 그 밖의 안 쓰는 그림은 그냥 둬요 (검수 10)
    const parts = (path: string) => `/${path.replace(/\\/g, '/').replace(/^(\.\/)+/, '')}`.toLowerCase();
    for (const name of Object.keys(images)) if (!used.has(name) && images[name] !== undefined) { const a = parts(name), near = [...missing].find(file => { const b = parts(file); return b.endsWith(a) || (b.indexOf('/', 1) > 0 && a.endsWith(b)); }); if (near !== undefined) throw new Error(`images의 이름 "${name}"은(는) 물체가 부르는 "${near}"과(와) 달라요. 이름은 물체 정보의 file과 똑같이 적어 주세요`); }
    return w;
  }

  /** 물체를 넣거나, 같은 id가 있으면 바꿔요. 투명도 배열을 넣은 뒤에 그 자리에서 고쳤으면 다시 put 해야 반영돼요 */
  put(o: WorldObject): this {
    if (o.image !== undefined && o.image !== null) { checkAlpha(`물체 "${o.id}"`, o.image); numbers(o.id, 'image.anchor', o.image.anchor, 2); }
    if (!o.boxes?.length) throw new Error(`물체 "${o.id}"에 boxes가 없어요`); numbers(o.id, 'at', o.at, 3); o.boxes.forEach((b, i) => { numbers(o.id, `boxes[${i}].from`, b.from, 3); numbers(o.id, `boxes[${i}].size`, b.size, 3); if (!(b.size[0] > 0 && b.size[1] > 0 && b.size[2] >= 0)) throw new Error(`물체 "${o.id}"의 boxes[${i}].size는 가로와 세로가 0보다 크고 높이가 0 이상이어야 해요 (지금 ${b.size})`); });
    this.remove(o.id);
    const e: Entry = { o: { ...o, at: [...o.at] }, boxes: [], around: { lo: [0, 0, 0], hi: [0, 0, 0] }, screen: [0, 0, 0, 0], key: 0, front: new Set(), back: new Set(), dirty: true };
    this.#place(e); this.#all.set(o.id, e); this.#answer = null; return this;
  }
  remove(id: string): boolean { const e = this.#all.get(id); if (!e) return false; this.#unlink(e); this.#answer = null; return this.#all.delete(id); }
  /** 물체를 옮겨요. 막히는지는 보지 않아요. 막히게 하려면 walk를 써요 */
  moveTo(id: string, x: number, y: number, z?: number): void { const e = this.#get(id); numbers(id, '옮길 자리', z === undefined ? [x, y] : [x, y, z]); if (e.o.at[0] === x && e.o.at[1] === y && (z === undefined || z === e.o.at[2])) return; e.o.at = [x, y, z ?? e.o.at[2]]; this.#place(e); e.dirty = true; this.#answer = null; }
  /** 그림의 왼쪽 위를 놓을 장면 좌표 (라14). 상자 전체의 앞 꼭짓점(x와 y가 가장 큰 곳)에 anchor 픽셀이 오게 해요. 뒤 꼭짓점(at)에 놓으면 물체 크기만큼 어긋나요 */
  drawAt(id: string, anchor?: [number, number]): { x: number; y: number; file?: string } {
    const e = this.#get(id), a = anchor ?? e.o.anchor ?? e.o.image?.anchor; if (!a) throw new Error(`"${id}"에 anchor가 없어요. put할 때 anchor를 넣거나 drawAt(id, [가로, 세로])로 적어 주세요`); numbers(id, 'anchor', a, 2);
    const [sx, sy] = anchorPoint(this.grid, e.boxes); return { x: Math.round(sx - a[0]), y: Math.round(sy - a[1]), ...(e.o.file === undefined ? {} : { file: e.o.file }) };
  }
  at(id: string): Vec3 { return [...this.#get(id).o.at]; }
  ids(): string[] { return [...this.#all.keys()]; }

  #get(id: string): Entry { const e = this.#all.get(id); if (!e) throw new Error(`"${id}"라는 물체가 없어요`); return e; }
  #place(e: Entry): void {
    const [x, y, z] = e.o.at; e.boxes = e.o.boxes.map(({ from: f, size: s }) => ({ lo: [x + f[0], y + f[1], z + f[2]], hi: [x + f[0] + s[0], y + f[1] + s[1], z + f[2] + s[2]] }));
    e.around = bounds(e.boxes); e.screen = screenBox(this.grid, e.around); e.key = yKey(anchorPoint(this.grid, e.boxes)[1]);
    // 그림으로 재는 층은 옮겨도 점이 그대로라 자리만 바꿔요. 상자로 그린 층은 반 픽셀만 옮겨도 점이 달라져서 다시 그려요 (검수 P42)
    const im = e.o.image; if (im && e.layer) { const [ax, ay] = anchorPoint(this.grid, e.boxes); e.layer.x = Math.round(ax - im.anchor[0]); e.layer.y = Math.round(ay - im.anchor[1]); } else e.layer = undefined;
  }
  #unlink(e: Entry): void { for (const id of e.front) this.#all.get(id)!.back.delete(e.o.id); for (const id of e.back) this.#all.get(id)!.front.delete(e.o.id); e.front.clear(); e.back.clear(); }

  /** 뒤에서 앞으로 그릴 순서 (라1~라3). 움직인 물체의 관계만 다시 풀어요. 물고 물리면 고리를 끊은 순서와 함께 그 묶음을 알려요 */
  order(): { order: string[]; knots: string[][] } {
    if (this.#answer) return this.#answer;
    const d = eyeDir(this.grid), moved = [...this.#all.values()].filter(e => e.dirty); for (const e of moved) this.#unlink(e);
    for (const e of moved) {
      for (const q of this.#all.values()) {
        if (q === e || (q.dirty && q.o.id < e.o.id) || !screensTouch(e.screen, q.screen)) continue; const r = relate(e.boxes, q.boxes, d);
        if (r.ij) { e.back.add(q.o.id); q.front.add(e.o.id); } if (r.ji) { e.front.add(q.o.id); q.back.add(e.o.id); }
      }
    }
    for (const e of moved) e.dirty = false;
    const list = [...this.#all.values()].sort((a, b) => cmpId(a.o.id, b.o.id)), at = new Map(list.map((e, i) => [e.o.id, i])), after = list.map(e => [...e.front].map(id => at.get(id)!));
    const order = drawOrder(after, (a, b) => list[a].key - list[b].key || a - b).map(i => list[i].o.id);
    const knots = findKnots(after).map(k => k.map(i => list[i].o.id).sort(cmpId)).sort((a, b) => cmpId(a[0], b[0]));
    return (this.#answer = { order, knots });
  }

  /** 몸을 바닥에서 (dx, dy)칸 움직여요. 벽에 닿으면 멈추고 벽을 따라 미끄러져요 (라4, 라5) */
  walk(id: string, dx: number, dy: number): Move {
    numbers(id, '움직일 거리', [dx, dy]); const e = this.#get(id), a = e.around, cx = (a.lo[0] + a.hi[0]) / 2, cy = (a.lo[1] + a.hi[1]) / 2, size: Vec3 = [a.hi[0] - a.lo[0], a.hi[1] - a.lo[1], a.hi[2] - a.lo[2]];
    const m = this.slide(cx, cy, size, dx, dy, a.lo[2], id); this.moveTo(id, e.o.at[0] + m.x - cx, e.o.at[1] + m.y - cy); return m;
  }
  /** 물체로 넣지 않은 몸(화살, 미리 보기)을 움직여 봐요. x, y는 몸의 가운데 */
  slide(x: number, y: number, size: Vec3, dx: number, dy: number, z = 0, ignore?: string): Move {
    numbers('몸', '자리와 크기와 거리', [x, y, z, ...size, dx, dy]); const blockers: Blocker[] = []; for (const e of this.#all.values()) if (e.o.id !== ignore && e.o.solid !== false) for (const box of e.boxes) blockers.push({ id: e.o.id, box });
    return moveBody(x, y, z, size, dx, dy, blockers, this.limit);
  }

  #layer(e: Entry): Layer {
    if (e.layer) return e.layer; const im = e.o.image; if (!im) return (e.layer = drawBoxes(this.grid, e.boxes, [255, 255, 255]));
    const [ax, ay] = anchorPoint(this.grid, e.boxes), rgba = new Uint8Array(im.width * im.height * 4); for (let i = 0; i < im.width * im.height; i++) rgba[i * 4 + 3] = im.alpha[i];
    return (e.layer = { x: Math.round(ax - im.anchor[0]), y: Math.round(ay - im.anchor[1]), w: im.width, h: im.height, rgba, depth: new Float64Array(0) });
  }

  /** 이 물체를 가리는 물체들과, 가려진 비율 (라8). 흐리게 할지는 게임이 정해요 */
  hiders(id: string): { by: { id: string; share: number }[]; visible: number } {
    const me = this.#get(id), A = this.#layer(me), seen = new Uint8Array(A.w * A.h), by: { id: string; share: number }[] = []; let all = 0, hidden = 0;
    for (let i = 0; i < A.w * A.h; i++) if (A.rgba[i * 4 + 3]) all++;
    // 나뭇잎이나 처마는 상자 밖으로 나온 그림이라, 상자가 안 만나도 나중에 그려지면 가릴 수 있어요. 그래서 그리는 순서에서 뒤에 오는 것을 모두 봐요
    const { order } = this.order();
    for (const other of order.slice(order.indexOf(id) + 1).sort(cmpId)) {
      const E = this.#get(other), im = E.o.image, [ax, ay] = im ? anchorPoint(this.grid, E.boxes) : [0, 0], R = im ? [ax - im.anchor[0] - 1, ax - im.anchor[0] + im.width + 1, ay - im.anchor[1] - 1, ay - im.anchor[1] + im.height + 1] : [E.screen[0] - 1, E.screen[1] + 1, E.screen[2] - 1, E.screen[3] + 1]; if (R[0] > A.x + A.w || R[1] < A.x || R[2] > A.y + A.h || R[3] < A.y) continue;
      const B = this.#layer(E); let n = 0;
      for (let y = Math.max(A.y, B.y); y < Math.min(A.y + A.h, B.y + B.h); y++) for (let x = Math.max(A.x, B.x); x < Math.min(A.x + A.w, B.x + B.w); x++) { const i = (y - A.y) * A.w + x - A.x; if (!A.rgba[i * 4 + 3] || !B.rgba[((y - B.y) * B.w + x - B.x) * 4 + 3]) continue; n++; if (!seen[i]) { seen[i] = 1; hidden++; } }
      if (n) by.push({ id: other, share: n / all });
    }
    return { by, visible: all ? 1 - hidden / all : 0 };
  }

  /** 화면의 점(장면 좌표)에 그려진 맨 앞 물체와, 높이 z인 바닥에서의 칸 (라11) */
  pick(sx: number, sy: number, z = 0): { id: string | null; ground: [number, number] } {
    const X = Math.floor(sx), Y = Math.floor(sy), { order } = this.order(); let id: string | null = null;
    for (let i = order.length - 1; i >= 0 && id === null; i--) { const e = this.#get(order[i]); if (!e.o.image && (sx < e.screen[0] - 1 || sx > e.screen[1] + 1 || sy < e.screen[2] - 1 || sy > e.screen[3] + 1)) continue; const L = this.#layer(e), x = X - L.x, y = Y - L.y; if (x >= 0 && y >= 0 && x < L.w && y < L.h && L.rgba[(y * L.w + x) * 4 + 3]) id = order[i]; }
    const t = toTile(this.grid, sx, sy, z); return { id, ground: [t[0], t[1]] };
  }

  /** 게임 화면 위에 겹쳐 그릴 선과 이름표 (라12). 모두 장면 좌표예요. watch를 주면 그 물체를 가리는 물체도 알려요 */
  overlay(watch?: string): { lines: { id: string; from: [number, number]; to: [number, number] }[]; labels: { id: string; number: number; at: [number, number] }[]; blocked: { id: string; points: [number, number][] }[]; hiding: string[]; knots: string[][] } {
    const g = this.grid, { order, knots } = this.order(), lines: { id: string; from: [number, number]; to: [number, number] }[] = [], blocked: { id: string; points: [number, number][] }[] = [];
    const labels = order.map((id, i) => { const a = this.#get(id).around; return { id, number: i + 1, at: toScreen(g, (a.lo[0] + a.hi[0]) / 2, (a.lo[1] + a.hi[1]) / 2, a.hi[2]) }; });
    for (const id of order) { const e = this.#get(id); for (const { lo, hi } of e.boxes) {
      const p = (i: number) => toScreen(g, i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]);
      for (const [a, b] of [[0, 1], [0, 2], [1, 3], [2, 3], [4, 5], [4, 6], [5, 7], [6, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) lines.push({ id, from: p(a), to: p(b) });
      if (e.o.solid !== false && hi[2] > lo[2]) blocked.push({ id, points: [p(0), p(1), p(3), p(2)] });
    } }
    return { lines, labels, blocked, hiding: watch ? this.hiders(watch).by.map(v => v.id) : [], knots };
  }
}

/** 바닥 타일을 놓을 자리 (검수 P38). size는 지도의 [가로, 세로] 칸, cover는 타일 한 장이 덮는 칸 수(floor --cover). 돌려주는 값은 타일 그림의 왼쪽 위(장면 좌표)예요. 뒤에서 앞으로 줄을 세워 줘요 */
export function floorSpots(g: Grid, size: [number, number], cover = 1): { x: number; y: number }[] {
  if (!(Number.isInteger(cover) && cover >= 1)) throw new Error(`cover는 1 이상의 정수여야 해요 (지금 ${cover})`); numbers('바닥', '지도의 크기', size, 2);
  const out: { x: number; y: number }[] = []; for (let y = 0; y < size[1]; y += cover) for (let x = 0; x < size[0]; x += cover) { const [sx, sy] = toScreen(g, x, y); out.push(g.view === 'diamond' ? { x: Math.round(sx - cover * g.W / 2), y: Math.round(sy) } : { x: Math.round(sx), y: Math.round(sy) }); }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

export { eyeDir, naturalZPx, toScreen, toTile } from './coords.ts';

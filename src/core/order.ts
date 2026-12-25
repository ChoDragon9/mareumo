// 그리는 순서 풀기 (기준표 나1, 나3, 나4, 나5, 나9)
import { EPS, eyeDir, toScreen, type Grid, type Vec3 } from './coords.ts';
import { bounds, boxesOverlap, boxHides, flatsClash, type Box } from './occlude.ts';

export interface Thing { id: string; boxes: Box[] }
export interface Pair { back: string; front: string }
export interface YFlip extends Pair { backY: number; frontY: number; tie: boolean }
export interface OrderResult {
  /** 뒤에서 앞으로. 물고 물린 묶음이 있으면 올바른 순서가 없으므로 null */
  order: string[] | null;
  /** 가림 관계 전부: back을 먼저, front를 나중에 */
  pairs: Pair[];
  /** 물고 물린 묶음마다 id 전부 */
  knots: string[][];
  /** 속이 겹친 쌍 */
  overlaps: [string, string][];
  /** 같은 높이에서 겹친 납작한 그림. 정의상 앞뒤가 없어요 */
  flatTies: [string, string][];
  /** 앞 꼭짓점의 화면 Y로만 정렬하면 뒤집히는 쌍 */
  yFlips: YFlip[];
  /** 엔진 기본 정렬과 견줄 때 바닥으로 보고 뺀 물체 */
  floor: string[];
}

/** 정렬에 지역 설정이 끼어들지 않게 코드값으로만 견줘요. */
export const cmpId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 상자 전체를 감싼 네모의 앞 꼭짓점(바닥 높이)의 화면 좌표. 그림의 anchor가 놓이는 자리예요. */
export function anchorPoint(g: Grid, boxes: Box[]): [number, number] {
  const b = bounds(boxes);
  return toScreen(g, g.view === 'diamond' ? b.hi[0] : b.lo[0], b.hi[1], b.lo[2]);
}

/** 상자가 화면에서 차지하는 네모 [왼쪽, 오른쪽, 위, 아래]. 이것이 안 겹치면 가림 관계도 없어요 */
export function screenBox(g: Grid, b: Box): [number, number, number, number] {
  const p = [toScreen(g, b.lo[0], b.lo[1], b.lo[2]), toScreen(g, b.hi[0], b.lo[1], b.lo[2]), toScreen(g, b.lo[0], b.hi[1], b.lo[2]), toScreen(g, b.hi[0], b.hi[1], b.lo[2])], up = (b.hi[2] - b.lo[2]) * g.zPx;
  return [Math.min(...p.map(v => v[0])), Math.max(...p.map(v => v[0])), Math.min(...p.map(v => v[1])) - up, Math.max(...p.map(v => v[1]))];
}
export const screensTouch = (a: number[], b: number[]): boolean => a[0] < b[1] && b[0] < a[1] && a[2] <= b[3] && b[2] <= a[3];

/** 두 물체의 관계. ij: 앞의 것이 뒤의 것을 가림, ji: 그 반대. 툴과 게임 모듈이 함께 써요 */
export function relate(A: Box[], B: Box[], d: Vec3): { ij: boolean; ji: boolean; inside: boolean; tie: boolean } {
  let ij = false, ji = false, inside = false, tie = false;
  for (const a of A) for (const b of B) {
    // 파고든 자리에서는 누가 앞인지 정할 수 없으니 순서를 만들지 않고 따로 알려요 (나5)
    if (boxesOverlap(a, b)) { inside = true; continue; }
    if (flatsClash(a, b)) { tie = true; continue; }
    if (!ij && boxHides(a, b, d)) ij = true;
    if (!ji && boxHides(b, a, d)) ji = true;
  }
  return { ij, ji, inside, tie };
}

export function solveOrder(g: Grid, input: Thing[]): OrderResult {
  // 입력 순서가 결과에 남지 않게 먼저 id로 줄을 세워요 (나3)
  const things = [...input].sort((a, b) => cmpId(a.id, b.id));
  const n = things.length, d = eyeDir(g);
  const around = things.map(t => bounds(t.boxes));
  const shadow = around.map(b => screenBox(g, b));
  const Y = things.map(t => anchorPoint(g, t.boxes)[1]);
  const after: number[][] = things.map(() => []);
  const pairs: Pair[] = [], overlaps: [string, string][] = [], flatTies: [string, string][] = [], yFlips: YFlip[] = [], ground = floorOf(around);

  const link = (back: number, front: number) => {
    after[back].push(front);
    pairs.push({ back: things[back].id, front: things[front].id });
    const gap = Y[front] - Y[back];
    if (gap <= EPS * g.H && !ground.has(back) && !ground.has(front)) yFlips.push({ back: things[back].id, front: things[front].id, backY: Y[back], frontY: Y[front], tie: Math.abs(gap) <= EPS * g.H });
  };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (!screensTouch(shadow[i], shadow[j])) continue;
    const { ij, ji, inside, tie } = relate(things[i].boxes, things[j].boxes, d);
    if (inside) overlaps.push([things[i].id, things[j].id]);
    if (tie) flatTies.push([things[i].id, things[j].id]);
    if (ij) link(j, i);
    if (ji) link(i, j);
  }

  const knots = findKnots(after).map(k => k.map(i => things[i].id).sort(cmpId)).sort((a, b) => cmpId(a[0], b[0]));
  // 가림 관계가 없는 물체끼리의 약속: 앞 꼭짓점의 화면 Y, 그다음 id
  const key = Y.map(yKey);
  const byYThenId = (a: number, b: number) => key[a] - key[b] || cmpId(things[a].id, things[b].id);
  const order = knots.length ? null : drawOrder(after, byYThenId).map(i => things[i].id);
  return { order, pairs, knots, overlaps, flatTies, yFlips, floor: things.filter((_, i) => ground.has(i)).map(t => t.id) };
}

/** 바닥으로 볼 물체의 번호. 윗면이 바닥이 아닌 모든 물체의 아랫면보다 높지 않은 것들이에요 (나9). 게임은 보통 바닥을 따로 먼저 그려요. */
function floorOf(around: Box[]): Set<number> {
  for (const level of [...new Set(around.map(b => b.hi[2]))].sort((a, b) => a - b)) {
    const under = around.map(b => b.hi[2] <= level + EPS); if (under.every(v => v)) break;
    if (around.every((b, i) => under[i] || b.lo[2] >= level - EPS)) return new Set(under.flatMap((v, i) => (v ? [i] : [])));
  }
  return new Set();
}

/** 소수 오차로 순서가 갈리지 않게 백만분의 1픽셀로 맞춘 값 */
export const yKey = (y: number): number => Math.round(y * 1e6);

/** 뒤에 놓일 것이 남지 않은 물체 가운데 cmp가 가장 작은 것부터 꺼내요. 물고 물려서 막히면, 뒤에서 가장 먼저 풀리는 묶음에서 cmp가 가장 작은 것을 꺼내 고리를 끊어요 (라3). */
export function drawOrder(after: number[][], cmp: (a: number, b: number) => number): number[] {
  const waits = new Array<number>(after.length).fill(0);
  for (const list of after) for (const j of list) waits[j]++;
  const heap: number[] = [];
  const push = (v: number) => {
    let i = heap.push(v) - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (cmp(heap[p], heap[i]) <= 0) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = (): number => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < heap.length && cmp(heap[l], heap[m]) < 0) m = l;
        if (r < heap.length && cmp(heap[r], heap[m]) < 0) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
      }
    }
    return top;
  };
  waits.forEach((w, i) => { if (!w) push(i); });
  const out: number[] = [];
  const done = new Uint8Array(after.length);
  for (;;) {
    while (heap.length) { const i = pop(); if (done[i]) continue; done[i] = 1; out.push(i); for (const j of after[i]) if (!--waits[j] && !done[j]) push(j); }
    if (out.length === after.length) return out;
    const left = after.map((list, i) => (done[i] ? [] : list.filter(j => !done[j]))), group = new Int32Array(after.length).fill(-1); findKnots(left).forEach((k, n) => k.forEach(i => { group[i] = n; }));
    const fed = new Set<number>(); left.forEach((list, i) => { for (const j of list) if (group[j] >= 0 && group[i] !== group[j]) fed.add(group[j]); });
    let pick = -1; for (let i = 0; i < after.length; i++) if (group[i] >= 0 && !fed.has(group[i]) && (pick < 0 || cmp(i, pick) < 0)) pick = i;
    push(pick);
  }
}

/** 서로 앞이면서 뒤인 묶음(강한 연결 요소, 크기 2 이상)을 모두 찾아요. 깊은 장면에서도 넘치지 않게 반복문으로 돌아요. */
export function findKnots(after: number[][]): number[][] {
  const n = after.length, index = new Int32Array(n).fill(-1), low = new Int32Array(n), on = new Uint8Array(n), next = new Int32Array(n);
  const stack: number[] = [], out: number[][] = []; let count = 0;
  for (let s = 0; s < n; s++) {
    if (index[s] >= 0) continue;
    const call = [s]; index[s] = low[s] = count++; stack.push(s); on[s] = 1;
    while (call.length) {
      const v = call[call.length - 1];
      if (next[v] < after[v].length) {
        const w = after[v][next[v]++];
        if (index[w] < 0) { index[w] = low[w] = count++; stack.push(w); on[w] = 1; call.push(w); }
        else if (on[w]) low[v] = Math.min(low[v], index[w]);
      } else {
        call.pop();
        if (call.length) { const p = call[call.length - 1]; low[p] = Math.min(low[p], low[v]); }
        if (low[v] === index[v]) { const group: number[] = []; let w: number; do { w = stack.pop()!; on[w] = 0; group.push(w); } while (w !== v); if (group.length > 1) out.push(group); }
      }
    }
  }
  return out;
}

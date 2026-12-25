// 그리는 순서 풀기 (기준표 나1, 나3, 나4, 나5, 나9)
import { EPS, eyeDir, toScreen, type Grid } from './coords.ts';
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
}

/** 정렬에 지역 설정이 끼어들지 않게 코드값으로만 견줘요. */
const cmpId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 상자 전체를 감싼 네모의 앞 꼭짓점(바닥 높이)의 화면 좌표. 그림의 anchor가 놓이는 자리예요. */
export function anchorPoint(g: Grid, boxes: Box[]): [number, number] {
  const b = bounds(boxes);
  return toScreen(g, g.view === 'diamond' ? b.hi[0] : b.lo[0], b.hi[1], b.lo[2]);
}

export function solveOrder(g: Grid, input: Thing[]): OrderResult {
  // 입력 순서가 결과에 남지 않게 먼저 id로 줄을 세워요 (나3)
  const things = [...input].sort((a, b) => cmpId(a.id, b.id));
  const n = things.length, d = eyeDir(g);
  const around = things.map(t => bounds(t.boxes));
  // 눈 쪽 방향을 따라 바닥에 내린 자리. 이것이 안 겹치면 화면에서도 안 겹쳐요
  const shadow = around.map(b => { const p = [toScreen(g, b.lo[0], b.lo[1], b.lo[2]), toScreen(g, b.hi[0], b.lo[1], b.lo[2]), toScreen(g, b.lo[0], b.hi[1], b.lo[2]), toScreen(g, b.hi[0], b.hi[1], b.lo[2])], up = (b.hi[2] - b.lo[2]) * g.zPx; return [Math.min(...p.map(v => v[0])), Math.max(...p.map(v => v[0])), Math.min(...p.map(v => v[1])) - up, Math.max(...p.map(v => v[1]))]; });
  const screensTouch = (a: number[], b: number[]) => a[0] < b[1] && b[0] < a[1] && a[2] <= b[3] && b[2] <= a[3];
  const Y = things.map(t => anchorPoint(g, t.boxes)[1]);
  const after: number[][] = things.map(() => []);
  const pairs: Pair[] = [], overlaps: [string, string][] = [], flatTies: [string, string][] = [], yFlips: YFlip[] = [];

  const link = (back: number, front: number) => {
    after[back].push(front);
    pairs.push({ back: things[back].id, front: things[front].id });
    const gap = Y[front] - Y[back];
    if (gap <= EPS * g.H) yFlips.push({ back: things[back].id, front: things[front].id, backY: Y[back], frontY: Y[front], tie: Math.abs(gap) <= EPS * g.H });
  };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (!screensTouch(shadow[i], shadow[j])) continue;
    let ij = false, ji = false, inside = false, tie = false;
    for (const a of things[i].boxes) for (const b of things[j].boxes) {
      // 파고든 자리에서는 누가 앞인지 정할 수 없으니 순서를 만들지 않고 따로 알려요 (나5)
      if (boxesOverlap(a, b)) { inside = true; continue; }
      if (flatsClash(a, b)) { tie = true; continue; }
      if (!ij && boxHides(a, b, d)) ij = true;
      if (!ji && boxHides(b, a, d)) ji = true;
    }
    if (inside) overlaps.push([things[i].id, things[j].id]);
    if (tie) flatTies.push([things[i].id, things[j].id]);
    if (ij) link(j, i);
    if (ji) link(i, j);
  }

  const knots = findKnots(after).map(k => k.map(i => things[i].id).sort(cmpId)).sort((a, b) => cmpId(a[0], b[0]));
  // 가림 관계가 없는 물체끼리의 약속: 앞 꼭짓점의 화면 Y, 그다음 id. 소수 오차로 순서가 갈리지 않게 백만분의 1픽셀로 맞춰요.
  const key = Y.map(v => Math.round(v * 1e6));
  const byYThenId = (a: number, b: number) => key[a] - key[b] || cmpId(things[a].id, things[b].id);
  const order = knots.length ? null : topological(after, byYThenId).map(i => things[i].id);
  return { order, pairs, knots, overlaps, flatTies, yFlips };
}

/** 앞에 놓일 것이 남지 않은 물체 가운데 cmp가 가장 작은 것부터 꺼내요. */
function topological(after: number[][], cmp: (a: number, b: number) => number): number[] {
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
  while (heap.length) { const i = pop(); out.push(i); for (const j of after[i]) if (!--waits[j]) push(j); }
  return out;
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

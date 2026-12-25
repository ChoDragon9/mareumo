// 받은 그림 한 장이 프로젝트의 바닥 격자에 맞게 그려졌는지 재요 (기준표 다1~다8, 마름모 시점)
import { pitchOf, slopeOf } from './coords.ts';
import { columnEdge, dropSpecks, lengthOf, refit, rowEdge, straightRuns, type Line, type Mask, type Pixels } from './outline.ts';

const DEG = 180 / Math.PI;
/** 사람이 비스듬한 선의 차이를 알아채는 값 (Vogels, Orban 1986) */
export const NOTICEABLE = 1.04;
/** 2:1과 진짜 아이소메트릭의 차이 3.435도의 절반. 이보다 멀면 다른 격자에 더 가까워요 */
export const OTHER_GRID = (30 - Math.atan(0.5) * DEG) / 2;
// 아래는 출처가 없는 임시 값이에요. 불합격을 내는 데는 쓰지 않아요.
/** 불투명한 점으로 볼 투명도 */
export const OPAQUE = 128;
const LONG = 26, CLEAN = 12, WHY_SLACK = 0.5, PARALLEL_NEAR = 5, BG_TOLERANCE = 16, BG_SHARE = 0.75, SPECK = 0.005, REFERENCE_WIDTH = 256;

export type Why = '내려다보는 각도가 다름' | '그림이 기울어짐' | '물체가 바닥에서 돌아감' | '원근이 있음' | '기울어졌거나 돌아갔는데 어느 쪽인지 모르겠음' | '모르겠음';
export interface Edge { /** 바닥 변의 기울기(도) */ angle: number; /** 잰 구간의 가로 길이(px) */ length: number; /** 잰 구간의 양 끝 */ from: [number, number]; to: [number, number] }
export interface LookResult {
  verdict: '합격' | '불합격' | '확인 필요' | '판정 못 함';
  /** 판정의 까닭 한 줄 */
  reason: string;
  theta: number;
  background: 'transparent' | 'removed' | 'unknown';
  left?: Edge; right?: Edge;
  /** 세로 모서리가 시계 방향으로 기운 각도 (잴 수 있을 때) */
  leanLeft?: number; leanRight?: number;
  why?: Why; whyNote?: string;
  /** 앞 꼭짓점이 그림의 몇 번째 픽셀인지 */
  anchor?: [number, number];
  /** 지금 크기 그대로 놓았을 때의 칸 수 [x, y] */
  cells?: [number, number];
  /** 세로 모서리로 잰 벽의 높이(px). 못 재면 없어요 */
  wall?: number;
  /** 한쪽 바닥 변만 잴 수 있었는가 */
  oneSided?: boolean;
  /** 그림의 끝에 닿은 변 */
  touches: ('왼쪽' | '오른쪽' | '위' | '아래')[];
  /** 마주 보는 변이 나란하지 않은 정도 (다5, 알림) */
  notParallel?: number;
  fix?: { kind: 'scaleY'; by: number } | { kind: 'rotate'; degrees: number };
}

/** 배경을 갈라 불투명한 점만 남겨요. 원본은 바꾸지 않아요 (다7). */
export function findObject(img: Pixels): { mask: Mask; background: LookResult['background'] } {
  const { width: w, height: h, data } = img, on = new Uint8Array(w * h); let clear = 0;
  for (let i = 0; i < w * h; i++) { on[i] = data[i * 4 + 3] >= OPAQUE ? 1 : 0; if (!on[i]) clear++; }
  const mask = { width: w, height: h, on };
  const rim: number[] = []; for (let x = 0; x < w; x++) rim.push(x, (h - 1) * w + x); for (let y = 1; y < h - 1; y++) rim.push(y * w, y * w + w - 1);
  if (clear && rim.some(i => !on[i])) return { mask, background: 'transparent' };
  const middle = [0, 1, 2].map(k => { const v = rim.map(i => data[i * 4 + k]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const like = (i: number) => Math.max(Math.abs(data[i * 4] - middle[0]), Math.abs(data[i * 4 + 1] - middle[1]), Math.abs(data[i * 4 + 2] - middle[2])) <= BG_TOLERANCE;
  if (rim.filter(like).length < rim.length * BG_SHARE) return { mask, background: 'unknown' };
  const stack = rim.filter(like); for (const i of stack) on[i] = 0;
  while (stack.length) { const i = stack.pop()!, x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && on[j] && like(j)) { on[j] = 0; stack.push(j); } }
  return { mask, background: 'removed' };
}

interface Vee { left: Line; right: Line; x: number; y: number; armLeft: number; armRight: number }

/** 아래 윤곽에서 앞 꼭짓점에서 만나는 두 변을 찾아요. 못 찾으면 까닭을 돌려줘요. */
function findVee(bottom: Float64Array, t: number): Vee | string {
  const usable = (l: Line) => { const a = Math.abs(Math.atan(l.k) * DEG); return a > 5 && a < 75; };
  const runs = [...straightRuns(bottom, t, Math.ceil(LONG * t)), ...(t === 1 ? straightRuns(bottom, 0.5, CLEAN) : [])].filter(usable);
  const lefts = runs.filter(l => l.k > 0), rights = runs.filter(l => l.k < 0);
  if (!lefts.length || !rights.length) return `${!lefts.length && !rights.length ? '바닥에 닿은' : !lefts.length ? '왼쪽' : '오른쪽'} 변이 짧거나 곧지 않아서 각도를 잴 수 없어요`;
  const lowest = bottom.reduce((m, v) => (v > m ? v : m), -Infinity);
  let best: (Vee & { score: number }) | null = null;
  let round = false;
  for (const l0 of lefts) for (const r0 of rights) {
    if (l0.from >= r0.from || l0.to > r0.from + 8 * t) continue;
    // 허용 폭만큼 꼭짓점을 넘어간 끝부분이 기울기를 흐리지 않게, 양 끝을 덜어 내고 다시 맞춰요
    const x0 = (r0.c - l0.c) / (l0.k - r0.k), l = refit(bottom, l0, l0.from + (l0.from > 0 ? t : 0), x0 - 1 - t), r = refit(bottom, r0, x0 + 1 + t, r0.to - t);
    const x = (r.c - l.c) / (l.k - r.k), y = l.k * x + l.c, armLeft = reach(bottom, l, -1, t), armRight = reach(bottom, r, 1, t);
    const slack = Math.max(2 * t, 0.05 * Math.min(x - armLeft, armRight - x)); // 앞 꼭짓점이 뾰족한지 보는 임시 값
    let near = -Infinity; for (let p = Math.floor(x - 2 * t); p <= Math.ceil(x + 2 * t); p++) if (bottom[p] > near) near = bottom[p];
    if (Math.abs(near - y) > slack || lowest - y > slack) continue;
    // 상자라면 바닥 변의 바깥 끝에서 윤곽이 끊기거나 벽 높이만큼 껑충 올라가요. 스르르 이어지면 둥근 물체예요
    if (!endsSharply(bottom, armLeft, -1, t) || !endsSharply(bottom, armRight, 1, t)) { round = true; continue; }
    // 짧은 변은 깨끗한 도트 그림일 때만 믿어요. 이때는 바닥 변 전체가 직선에서 1px 안이어야 해요. 작은 통의 둥근 바닥이 여기서 걸러져요
    if (lengthOf(l0) < LONG * t || lengthOf(r0) < LONG * t) { let worst = 0; for (let p = armLeft; p <= armRight; p++) if (!Number.isNaN(bottom[p])) worst = Math.max(worst, Math.abs(bottom[p] - (p < x ? l.k * p + l.c : r.k * p + r.c))); if (worst > 1) { round = true; continue; } }
    // 두 변이 모두 가운데가 불룩하면 곧은 모서리가 아니라 둥근 바닥이에요
    const limit = Math.min(lengthOf(l0), lengthOf(r0)) < LONG * t ? 0.2 : 0.3 * t; // 임시. 상자는 0.16까지 나왔어요
    if (bulge(bottom, armLeft, x - 1 - t) > limit && bulge(bottom, x + 1 + t, armRight) > limit) { round = true; continue; }
    const score = lengthOf(l) + lengthOf(r); if (!best || score > best.score) best = { left: l, right: r, x, y, armLeft, armRight, score };
  }
  return best ?? (round ? '바닥 변이 모서리에서 끝나지 않고 둥글게 이어져서 잴 수 없어요 (둥근 물체거나 풀, 돌, 그림자가 바닥선을 가렸을 수 있어요)' : '두 바닥 변이 만나는 앞 꼭짓점이 또렷하지 않아서 잴 수 없어요 (둥근 물체거나 풀, 돌, 그림자가 바닥선을 가렸을 수 있어요)');
}

/** 한쪽 바닥 변만 잴 수 있는 그림(얇은 벽)에서 그 변을 찾아요. 앞 꼭짓점에서 시작해 바깥 모서리에서 끊기는 긴 변만 믿어요. */
function findOneEdge(bottom: Float64Array, t: number): { line: Line; side: 'left' | 'right' } | null {
  const lowest = bottom.reduce((m, v) => (v > m ? v : m), -Infinity); let best: { line: Line; side: 'left' | 'right' } | null = null;
  for (const l0 of straightRuns(bottom, t, Math.ceil(LONG * t))) {
    const a = Math.abs(Math.atan(l0.k) * DEG); if (a < 5 || a > 75) continue;
    const side = l0.k > 0 ? 'left' as const : 'right' as const, l = refit(bottom, l0, l0.from + 2 * t, l0.to - 2 * t), inner = side === 'left' ? l0.to : l0.from, outer = side === 'left' ? reach(bottom, l, -1, t) : reach(bottom, l, 1, t);
    if (lowest - (l.k * inner + l.c) > 3 * t || !endsSharply(bottom, outer, side === 'left' ? -1 : 1, t) || bulge(bottom, Math.min(inner, outer) + t, Math.max(inner, outer) - t) > 0.3 * t) continue;
    if (!best || lengthOf(l) > lengthOf(best.line)) best = { line: l, side };
  }
  return best;
}

function endsSharply(edge: Float64Array, end: number, step: 1 | -1, t: number): boolean {
  for (let p = end - step * Math.ceil(2 * t), n = 0; n < Math.ceil(7 * t); n++, p += step) { const a = edge[p], b = edge[p + step]; if (p + step < 0 || p + step >= edge.length || Number.isNaN(b)) return true; if (Math.abs(b - a) >= 5 * t) return true; }
  return false;
}

/** 구간의 가운데 3분의 1이 양쪽 3분의 1보다 아래로 얼마나 불룩한지(px). 곧은 선은 흔들려도 평균이 0에 가까워요 */
export function bulge(edge: Float64Array, from: number, to: number): number {
  const a = Math.ceil(from), b = Math.floor(to), n = b - a + 1; if (n < 6) return 0; const third = n / 3, mean = [0, 0, 0], at = [0, 0, 0], count = [0, 0, 0];
  for (let p = a; p <= b; p++) if (!Number.isNaN(edge[p])) { const k = Math.min(2, Math.floor((p - a) / third)); mean[k] += edge[p]; at[k] += p; count[k]++; }
  if (count.some(c => !c)) return 0; for (let k = 0; k < 3; k++) { mean[k] /= count[k]; at[k] /= count[k]; }
  return mean[1] - (mean[0] + (mean[2] - mean[0]) * (at[1] - at[0]) / (at[2] - at[0]));
}

/** 잰 직선을 따라 윤곽이 어디까지 이어지는지 */
function reach(edge: Float64Array, l: Line, step: 1 | -1, t: number): number {
  let end = step < 0 ? l.from : l.to; for (let p = end + step, miss = 0; p >= 0 && p < edge.length && miss <= 3 * t; p += step) { if (Math.abs(edge[p] - (l.k * p + l.c)) <= 2 * t) { end = p; miss = 0; } else miss++; } return end;
}

/** 바닥의 왼쪽 끝이나 오른쪽 끝에서 위로 올라가는 세로 모서리의 기울기. 시계 방향이 양수 */
function lean(edge: Float64Array, cornerY: number, t: number): { degrees: number; blur: number; height: number } | null {
  const runs = straightRuns(edge, t, Math.ceil(LONG * t)).filter(l => Math.abs(Math.atan(l.k) * DEG) < 15 && Math.abs(l.to - cornerY) <= Math.max(4 * t, 0.15 * lengthOf(l)));
  if (!runs.length) return null; const l = runs.reduce((a, b) => (lengthOf(b) > lengthOf(a) ? b : a));
  return { degrees: -Math.atan(l.k) * DEG, blur: Math.atan(t / lengthOf(l)) * DEG, height: cornerY - reach(edge, l, -1, t) };
}

export function lookAt(img: Pixels, W: number, H: number, kind: 'object' | 'floor' = 'object'): LookResult {
  const theta = slopeOf(W, H) * DEG, { mask, background } = findObject(img), touches: LookResult['touches'] = [];
  const cannot = (reason: string): LookResult => ({ verdict: '판정 못 함', reason, theta, background, touches });
  if (background === 'unknown') return cannot('배경을 가를 수 없어요. 투명하거나 한 가지 색인 배경이 필요해요');
  dropSpecks(mask, SPECK);
  const bottom = columnEdge(mask, 'bottom'), cols = [...bottom.keys()].filter(x => !Number.isNaN(bottom[x]));
  if (!cols.length) return cannot('그림이 비어 있어요');
  const w = img.width, h = img.height; for (let y = 0; y < h; y++) { if (mask.on[y * w] && !touches.includes('왼쪽')) touches.push('왼쪽'); if (mask.on[y * w + w - 1] && !touches.includes('오른쪽')) touches.push('오른쪽'); } if (mask.on.subarray(0, w).some(v => v)) touches.push('위'); if (mask.on.subarray((h - 1) * w).some(v => v)) touches.push('아래');
  // 큰 그림은 게임에 넣을 때 줄이니, 물체 폭 256px로 줄였을 때의 1px을 흔들림의 한계로 봐요 (임시)
  const t = Math.max(1, (cols[cols.length - 1] - cols[0] + 1) / REFERENCE_WIDTH), vee = findVee(bottom, t);
  if (typeof vee === 'string') {
    const one = findOneEdge(bottom, t); if (!one) return cannot(vee);
    const angle = Math.abs(Math.atan(one.line.k) * DEG), l = one.line, off = Math.abs(angle - theta), edge: Edge = { angle, length: lengthOf(l), from: [l.from + 0.5, l.k * l.from + l.c], to: [l.to + 0.5, l.k * l.to + l.c] }, where = one.side === 'left' ? '왼쪽' : '오른쪽';
    return { verdict: off > OTHER_GRID ? '불합격' : '확인 필요', reason: `${where} 바닥 변만 잴 수 있었어요. ${angle.toFixed(2)}도예요 (맞는 값 ${theta.toFixed(2)}도)${off > NOTICEABLE ? '' : '. 잰 쪽은 맞지만 다른 쪽은 눈으로 봐 주세요'}`, theta, background, touches, oneSided: true, [one.side]: edge };
  }

  const a = Math.atan(vee.left.k) * DEG, b = -Math.atan(vee.right.k) * DEG, at = (l: Line, p: number): [number, number] => [p + 0.5, l.k * p + l.c];
  const res: LookResult = {
    verdict: '합격', reason: '', theta, background, touches, anchor: [vee.x + 0.5, vee.y], cells: [(vee.x + 0.5 - vee.armLeft) / (W / 2), (vee.armRight + 0.5 - vee.x) / (W / 2)],
    left: { angle: a, length: lengthOf(vee.left), from: at(vee.left, vee.left.from), to: at(vee.left, vee.left.to) }, right: { angle: b, length: lengthOf(vee.right), from: at(vee.right, vee.right.from), to: at(vee.right, vee.right.to) },
  };
  const vl = lean(rowEdge(mask, 'left'), vee.left.k * vee.armLeft + vee.left.c, t), vr = lean(rowEdge(mask, 'right'), vee.right.k * vee.armRight + vee.right.c, t);
  if (vl) res.leanLeft = vl.degrees; if (vr) res.leanRight = vr.degrees;
  if (vl || vr) res.wall = Math.max(vl?.height ?? 0, vr?.height ?? 0);

  // 위쪽 윤곽의 곧은 변. 왼쪽 아래 변은 오른쪽 위 변과, 오른쪽 아래 변은 왼쪽 위 변과 마주 봐요
  const tops = [...straightRuns(columnEdge(mask, 'top'), t, Math.ceil(LONG * t)), ...(t === 1 ? straightRuns(columnEdge(mask, 'top'), 0.5, CLEAN) : [])], angles = (sign: number) => tops.filter(l => l.k * sign > 0).map(l => Math.abs(Math.atan(l.k) * DEG)).filter(v => v > 5);
  const facingA = angles(1), facingB = angles(-1), gapOf = (list: number[], base: number) => (list.length ? list.reduce((m, v) => (Math.abs(v - base) < Math.abs(m) ? v - base : m), Infinity) : null), gapA = gapOf(facingA, a), gapB = gapOf(facingB, b);
  const nearTheta = (list: number[]) => list.length > 0 && list.some(v => Math.abs(v - theta) <= PARALLEL_NEAR);
  if (gapA !== null && gapB !== null && nearTheta(facingA) && nearTheta(facingB)) { const worst = Math.max(Math.abs(gapA), Math.abs(gapB)); if (worst > NOTICEABLE) res.notParallel = worst; }

  const off = Math.max(Math.abs(a - theta), Math.abs(b - theta)), say = `바닥선이 왼쪽 ${a.toFixed(2)}도, 오른쪽 ${b.toFixed(2)}도예요 (맞는 값 ${theta.toFixed(2)}도)`;
  if (off > OTHER_GRID) { res.verdict = '불합격'; res.reason = say; } else if (off > NOTICEABLE) { res.verdict = '확인 필요'; res.reason = say; } else res.reason = say;
  if (off > NOTICEABLE) explain(res, a, b, theta, W, H, vl, vr, gapA, gapB);
  if (touches.length && kind !== 'floor' && res.verdict === '합격') { res.verdict = '확인 필요'; res.reason = `각도는 맞지만 물체가 그림의 ${touches.join(', ')} 끝에 닿아 있어요. 잘린 그림인지 봐 주세요`; }
  return res;
}

type Lean = { degrees: number; blur: number; height: number } | null;
/** 왜 틀렸는지 (다4). 판정에는 쓰지 않아요. */
function explain(res: LookResult, a: number, b: number, theta: number, W: number, H: number, vl: Lean, vr: Lean, gapA: number | null, gapB: number | null): void {
  const mean = (a + b) / 2, tilt = (a - b) / 2, tan = (d: number) => Math.tan(d / DEG), sides = [vl, vr].filter(v => v !== null);
  const slack = Math.max(WHY_SLACK, ...sides.map(v => v.blur)), converge = vl && vr && Math.abs(vl.degrees - vr.degrees) > NOTICEABLE + vl.blur + vr.blur;
  const flatter = gapA !== null && gapB !== null && gapA < -NOTICEABLE && gapB < -NOTICEABLE, perspective = !!converge || flatter;
  const parallel = [gapA, gapB].some(v => v !== null && Math.abs(v) <= NOTICEABLE);
  const set = (why: Why, note: string, fix?: LookResult['fix']) => { res.why = why; res.whyNote = note; if (fix) res.fix = fix; };
  if (Math.abs(a - b) <= 2 * WHY_SLACK) {
    if (perspective) return set('원근이 있음', '바닥 두 변은 비슷하지만 마주 보는 변이 나란하지 않아요. 세로로 줄여도 고쳐지지 않으니 원근 없이 다시 그려야 해요');
    if (!parallel) return set('모르겠음', '위쪽에 바닥과 나란한 변이 없어서, 각도가 다른 것인지 원근이 있는 것인지 가를 수 없어요');
    const by = tan(theta) / tan(mean), pitch = pitchOf(1, Math.min(1, tan(mean))) * DEG, tall = vl || vr;
    return set('내려다보는 각도가 다름', `${pitch.toFixed(1)}도에서 내려다본 그림이에요 (맞는 값 ${(pitchOf(W, H) * DEG).toFixed(1)}도). 세로를 ${by.toFixed(3)}배로 바꾸면 바닥선이 맞아요${tall ? tallNote(pitch, pitchOf(W, H) * DEG, by) : ''}`, { kind: 'scaleY', by });
  }
  const isTilt = Math.abs(mean - theta) <= WHY_SLACK, isTurn = Math.abs(Math.atan(Math.sqrt(tan(a) * tan(b))) * DEG - theta) <= WHY_SLACK;
  if (isTilt || isTurn) {
    const leaned = sides.length > 0 && sides.every(v => Math.abs(v.degrees - tilt) <= slack), upright = sides.length > 0 && sides.every(v => Math.abs(v.degrees) <= slack);
    if (isTilt && leaned && !upright) return set('그림이 기울어짐', `그림 전체가 ${tilt > 0 ? '시계' : '시계 반대'} 방향으로 ${Math.abs(tilt).toFixed(1)}도 기울었어요. 반대로 그만큼 돌리면 돼요`, { kind: 'rotate', degrees: -tilt });
    if (isTurn && upright && !leaned) return set('물체가 바닥에서 돌아감', `세로 모서리는 곧은데 바닥의 두 방향이 격자와 달라요. 격자와 나란한 방향으로 다시 그려야 해요`);
    if (!sides.length || leaned === upright) return set('기울어졌거나 돌아갔는데 어느 쪽인지 모르겠음', sides.length ? '세로 모서리가 두 경우 모두와 맞거나 어느 쪽과도 맞지 않아요. 잘못 고칠 수 있어서 고치지 않아요' : '세로 모서리를 잴 수 없어서 가를 수 없어요. 잘못 고칠 수 있어서 고치지 않아요');
  }
  if (perspective) return set('원근이 있음', '마주 보는 변이 나란하지 않아요. 원근 없이 다시 그려야 해요');
  set('모르겠음', '기울어짐, 돌아감, 각도 차이 가운데 하나로 설명되지 않아요. 여러 가지가 섞였을 수 있어요');
}

/** 세로로 줄이면 키 있는 물체의 높이도 함께 바뀌어요. 맞는 투영에서 보여야 할 높이와 견준 비율 */
function tallNote(from: number, to: number, by: number): string {
  const p = (Math.cos(from / DEG) * by / Math.cos(to / DEG) - 1) * 100; return `. 키가 있는 물체는 높이도 함께 바뀌어 약 ${Math.abs(p).toFixed(0)}% ${p < 0 ? '낮아' : '높아'} 보여요`;
}

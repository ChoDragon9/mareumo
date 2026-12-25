// mareumo 게임 모듈. mareumo game 명령이 src/core에서 만든 파일이니 직접 고치지 마세요.
// 브라우저와 Node에서 바로 import해서 써요. 다른 파일이나 패키지가 필요 없어요.

// ---- coords ----
// 좌표 약속 (기준표 3절, 가1~가3). 게임에서도 쓸 수 있게 Node 기능을 쓰지 않아요.

/** 소수 계산 오차를 거르는 값이에요. 이보다 얕은 겹침은 닿은 것으로 봐요 (0.1 + 0.2가 0.3보다 큰 것 같은 일). 합격선이 아니에요. 단위는 칸. */
const EPS = 1e-6;

/** 내려다보는 각도(라디안) = asin(H ÷ W) */
const pitchOf = (W        , H        )         => Math.asin(H / W);
/** 마름모 바닥선의 화면 기울기(라디안) = atan(H ÷ W) */
const slopeOf = (W        , H        )         => Math.atan(H / W);

/** 높이 한 칸이 화면에서 몇 픽셀인지 투영에서 구해요. 바닥 한 칸의 실제 길이가 마름모는 W ÷ √2, 네모는 W예요. */
function naturalZPx(view      , W        , H        )         {
  const edge = view === 'diamond' ? W / Math.SQRT2 : W;
  return edge * Math.sqrt(Math.max(0, 1 - (H / W) ** 2));
}

/** 칸 → 화면 */
function toScreen(g      , x        , y        , z = 0)                   {
  return g.view === 'diamond'
    ? [(x - y) * g.W / 2, (x + y) * g.H / 2 - z * g.zPx]
    : [x * g.W, y * g.H - z * g.zPx];
}

/** 화면 → 칸. 화면의 한 점은 높이를 알아야 칸이 정해져요. */
function toTile(g      , sx        , sy        , z = 0)       {
  const gy = sy + z * g.zPx;
  if (g.view === 'square') return [sx / g.W, gy / g.H, z];
  const a = sx / (g.W / 2), b = gy / (g.H / 2);
  return [(a + b) / 2, (b - a) / 2, z];
}

/** 눈 쪽을 보는 방향. 이 방향으로 움직인 점은 화면에서 제자리예요. */
const eyeDir = (g      )       =>
  g.view === 'diamond' ? [1, 1, g.H / g.zPx] : [0, 1, g.H / g.zPx];

// ---- occlude ----
// 가림 계산 (기준표 5절 "가림을 재는 법")

/** 칸 단위의 상자. lo와 hi는 각각 가장 작은, 가장 큰 꼭짓점 */

/** 높이 0인 납작한 그림(러그, 핏자국, 탁자 위의 천)인가 */
const isFlat = (b     )          => b.hi[2] - b.lo[2] <= EPS;

/** 상자 A가 상자 B를 가리는가: B를 눈 쪽으로 t(> 0)만큼 밀었을 때 A와 속이 겹치는 t가 있는가 */
function boxHides(a     , b     , d      )          {
  // 납작한 것 둘은 겹치는 t가 한 점뿐이라, 그 한 점에서 바닥 자리가 겹치는지 봐요 (나11)
  if (isFlat(a) && isFlat(b)) {
    const up = a.lo[2] - b.lo[2], t = up / d[2]; if (up <= EPS) return false;
    return [0, 1].every(i => Math.min(a.hi[i], b.hi[i] + d[i] * t) - Math.max(a.lo[i], b.lo[i] + d[i] * t) > EPS);
  }
  let lo = 0, hi = Infinity;
  for (let i = 0; i < 3; i++) {
    if (d[i] === 0) {
      if (Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]) <= EPS) return false;
    } else {
      lo = Math.max(lo, (a.lo[i] - b.hi[i]) / d[i]);
      hi = Math.min(hi, (a.hi[i] - b.lo[i]) / d[i]);
    }
  }
  return hi - lo > EPS;
}

/** 두 상자의 속이 겹치는가. 면이나 모서리만 닿으면 아니에요. 납작한 그림은 다른 상자의 속을 가로지르면 파고든 거예요. */
function boxesOverlap(a     , b     )          {
  if (isFlat(a) !== isFlat(b)) {
    const [f, s] = isFlat(a) ? [a, b] : [b, a];
    return f.lo[2] - s.lo[2] > EPS && s.hi[2] - f.lo[2] > EPS && [0, 1].every(i => Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]) > EPS);
  }
  for (let i = 0; i < 3; i++) if (Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]) <= EPS) return false;
  return true;
}

/** 같은 높이의 납작한 그림 둘이 겹치는가. 정의상 앞뒤가 없어요 (나11) */
function flatsClash(a     , b     )          {
  if (!isFlat(a) || !isFlat(b) || Math.abs(a.lo[2] - b.lo[2]) > EPS) return false;
  return [0, 1].every(i => Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]) > EPS);
}

function bounds(boxes       )      {
  const lo       = [Infinity, Infinity, Infinity], hi       = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b.lo[i]); hi[i] = Math.max(hi[i], b.hi[i]); }
  return { lo, hi };
}

// ---- order ----
// 그리는 순서 풀기 (기준표 나1, 나3, 나4, 나5, 나9)

/** 정렬에 지역 설정이 끼어들지 않게 코드값으로만 견줘요. */
const cmpId = (a        , b        )         => (a < b ? -1 : a > b ? 1 : 0);

/** 상자 전체를 감싼 네모의 앞 꼭짓점(바닥 높이)의 화면 좌표. 그림의 anchor가 놓이는 자리예요. */
function anchorPoint(g      , boxes       )                   {
  const b = bounds(boxes);
  return toScreen(g, g.view === 'diamond' ? b.hi[0] : b.lo[0], b.hi[1], b.lo[2]);
}

/** 상자가 화면에서 차지하는 네모 [왼쪽, 오른쪽, 위, 아래]. 이것이 안 겹치면 가림 관계도 없어요 */
function screenBox(g      , b     )                                   {
  const p = [toScreen(g, b.lo[0], b.lo[1], b.lo[2]), toScreen(g, b.hi[0], b.lo[1], b.lo[2]), toScreen(g, b.lo[0], b.hi[1], b.lo[2]), toScreen(g, b.hi[0], b.hi[1], b.lo[2])], up = (b.hi[2] - b.lo[2]) * g.zPx;
  return [Math.min(...p.map(v => v[0])), Math.max(...p.map(v => v[0])), Math.min(...p.map(v => v[1])) - up, Math.max(...p.map(v => v[1]))];
}
const screensTouch = (a          , b          )          => a[0] < b[1] && b[0] < a[1] && a[2] <= b[3] && b[2] <= a[3];

/** 두 물체의 관계. ij: 앞의 것이 뒤의 것을 가림, ji: 그 반대. 툴과 게임 모듈이 함께 써요 */
function relate(A       , B       , d      )                                                              {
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

function solveOrder(g      , input         )              {
  // 입력 순서가 결과에 남지 않게 먼저 id로 줄을 세워요 (나3)
  const things = [...input].sort((a, b) => cmpId(a.id, b.id));
  const n = things.length, d = eyeDir(g);
  const around = things.map(t => bounds(t.boxes));
  const shadow = around.map(b => screenBox(g, b));
  const Y = things.map(t => anchorPoint(g, t.boxes)[1]);
  const after             = things.map(() => []);
  const pairs         = [], overlaps                     = [], flatTies                     = [], yFlips          = [], ground = floorOf(around);

  const link = (back        , front        ) => {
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
  const byYThenId = (a        , b        ) => key[a] - key[b] || cmpId(things[a].id, things[b].id);
  const order = knots.length ? null : drawOrder(after, byYThenId).map(i => things[i].id);
  return { order, pairs, knots, overlaps, flatTies, yFlips, floor: things.filter((_, i) => ground.has(i)).map(t => t.id) };
}

/** 바닥으로 볼 물체의 번호. 윗면이 바닥이 아닌 모든 물체의 아랫면보다 높지 않은 것들이에요 (나9). 게임은 보통 바닥을 따로 먼저 그려요. */
function floorOf(around       )              {
  for (const level of [...new Set(around.map(b => b.hi[2]))].sort((a, b) => a - b)) {
    const under = around.map(b => b.hi[2] <= level + EPS); if (under.every(v => v)) break;
    if (around.every((b, i) => under[i] || b.lo[2] >= level - EPS)) return new Set(under.flatMap((v, i) => (v ? [i] : [])));
  }
  return new Set();
}

/** 소수 오차로 순서가 갈리지 않게 백만분의 1픽셀로 맞춘 값 */
const yKey = (y        )         => Math.round(y * 1e6);

/** 뒤에 놓일 것이 남지 않은 물체 가운데 cmp가 가장 작은 것부터 꺼내요. 물고 물려서 막히면, 뒤에서 가장 먼저 풀리는 묶음에서 cmp가 가장 작은 것을 꺼내 고리를 끊어요 (라3). */
function drawOrder(after            , cmp                                  )           {
  const waits = new Array        (after.length).fill(0);
  for (const list of after) for (const j of list) waits[j]++;
  const heap           = [];
  const push = (v        ) => {
    let i = heap.push(v) - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (cmp(heap[p], heap[i]) <= 0) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = ()         => {
    const top = heap[0], last = heap.pop() ;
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
  const out           = [];
  const done = new Uint8Array(after.length);
  for (;;) {
    while (heap.length) { const i = pop(); if (done[i]) continue; done[i] = 1; out.push(i); for (const j of after[i]) if (!--waits[j] && !done[j]) push(j); }
    if (out.length === after.length) return out;
    const left = after.map((list, i) => (done[i] ? [] : list.filter(j => !done[j]))), group = new Int32Array(after.length).fill(-1); findKnots(left).forEach((k, n) => k.forEach(i => { group[i] = n; }));
    const fed = new Set        (); left.forEach((list, i) => { for (const j of list) if (group[j] >= 0 && group[i] !== group[j]) fed.add(group[j]); });
    let pick = -1; for (let i = 0; i < after.length; i++) if (group[i] >= 0 && !fed.has(group[i]) && (pick < 0 || cmp(i, pick) < 0)) pick = i;
    push(pick);
  }
}

/** 서로 앞이면서 뒤인 묶음(강한 연결 요소, 크기 2 이상)을 모두 찾아요. 깊은 장면에서도 넘치지 않게 반복문으로 돌아요. */
function findKnots(after            )             {
  const n = after.length, index = new Int32Array(n).fill(-1), low = new Int32Array(n), on = new Uint8Array(n), next = new Int32Array(n);
  const stack           = [], out             = []; let count = 0;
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
        if (low[v] === index[v]) { const group           = []; let w        ; do { w = stack.pop() ; on[w] = 0; group.push(w); } while (w !== v); if (group.length > 1) out.push(group); }
      }
    }
  }
  return out;
}

// ---- raster ----
// 물체를 점으로 찍기. 참값 그림과 덮어 그린 그림이 같은 규칙을 쓰도록 물체마다 한 번만 찍어 두고 함께 써요 (나2).

/** 화면의 한 조각. depth는 눈 쪽으로 얼마나 가까운지예요 (클수록 앞). 비어 있는 점은 -Infinity */

function screenRect(g      , boxes       )       {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) for (const x of [b.lo[0], b.hi[0]]) for (const y of [b.lo[1], b.hi[1]]) for (const z of [b.lo[2], b.hi[2]]) {
    const [sx, sy] = toScreen(g, x, y, z); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  x0 = Math.floor(x0); y0 = Math.floor(y0); return { x: x0, y: y0, w: Math.ceil(x1) - x0, h: Math.ceil(y1) - y0 };
}

/** 점의 가운데를 지나는 보는 선이 상자를 지나는지, 어디로 나오는지 계산해서 찍어요. */
function drawBoxes(g      , boxes       , color     )        {
  const r = screenRect(g, boxes), L        = { ...r, rgba: new Uint8Array(r.w * r.h * 4), depth: new Float64Array(r.w * r.h).fill(-Infinity) }, d = eyeDir(g);
  const unit = [g.W / 2, g.W / 2, g.zPx]; // 모서리 선의 굵기를 화면 1픽셀쯤으로 맞추는 값
  for (const b of boxes) {
    const q = screenRect(g, [b]), flat = isFlat(b);
    for (let py = q.y; py < q.y + q.h; py++) for (let px = q.x; px < q.x + q.w; px++) {
      const p = toTile(g, px + 0.5, py + 0.5); let lo = -Infinity, hi = Infinity, face = 2;
      for (let i = 0; i < 3; i++) {
        // 납작한 그림은 두께가 없어서 윗면 하나만 봐요. 같은 높이의 윗면 위에 놓였을 때 앞에 보이도록 아주 조금(소수 오차보다 작게) 띄워요
        if (flat && i === 2) { const t = (b.hi[2] - p[2]) / d[2] + EPS / 10; if (t < lo || t >= hi) { hi = -Infinity; break; } lo = -Infinity; hi = t; face = 2; continue; }
        if (d[i] === 0) { if (p[i] <= b.lo[i] || p[i] >= b.hi[i]) { hi = -Infinity; break; } continue; }
        lo = Math.max(lo, (b.lo[i] - p[i]) / d[i]); const t = (b.hi[i] - p[i]) / d[i]; if (t < hi) { hi = t; face = i; }
      }
      if (!(hi - lo > EPS)) continue;
      const i = (py - r.y) * r.w + px - r.x; if (hi <= L.depth[i]) continue;
      L.depth[i] = hi;
      let shade = face === 2 ? 1 : face === 1 ? 0.8 : 0.62;
      for (let k = 0; k < 3; k++) if (k !== face) { const v = p[k] + d[k] * hi; if (Math.min(v - b.lo[k], b.hi[k] - v) * unit[k] < 0.8) shade *= 0.72; }
      L.rgba[i * 4] = color[0] * shade; L.rgba[i * 4 + 1] = color[1] * shade; L.rgba[i * 4 + 2] = color[2] * shade; L.rgba[i * 4 + 3] = 255;
    }
  }
  return L;
}

function unionRect(rects        )       {
  const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y));
  return { x, y, w: Math.max(...rects.map(r => r.x + r.w)) - x, h: Math.max(...rects.map(r => r.y + r.h)) - y };
}

/** 순서대로 덮어 그려요. 반투명한 점은 섞어요. */
function paint(view      , layers         )             {
  const out = new Uint8Array(view.w * view.h * 4);
  for (const L of layers) for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const i = (y * L.w + x) * 4, a = L.rgba[i + 3]; if (!a) continue;
    const X = x + L.x - view.x, Y = y + L.y - view.y; if (X < 0 || Y < 0 || X >= view.w || Y >= view.h) continue;
    const o = (Y * view.w + X) * 4;
    if (a === 255) { out[o] = L.rgba[i]; out[o + 1] = L.rgba[i + 1]; out[o + 2] = L.rgba[i + 2]; out[o + 3] = 255; continue; }
    const s = a / 255, b = out[o + 3] / 255, t = s + b * (1 - s);
    for (let k = 0; k < 3; k++) out[o + k] = Math.round((L.rgba[i + k] * s + out[o + k] * b * (1 - s)) / t);
    out[o + 3] = Math.round(t * 255);
  }
  return out;
}

/** 점마다 가장 앞에 있는 것을 고른 참값 그림. 깊이가 있는 층(상자로 그린 것)만 넣어요. */
function truth(view      , layers         )             {
  const out = new Uint8Array(view.w * view.h * 4), best = new Float64Array(view.w * view.h).fill(-Infinity);
  for (const L of layers) for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const i = y * L.w + x; if (L.depth[i] === -Infinity) continue;
    const o = (y + L.y - view.y) * view.w + x + L.x - view.x; if (L.depth[i] <= best[o]) continue;
    best[o] = L.depth[i]; out.set(L.rgba.subarray(i * 4, i * 4 + 4), o * 4);
  }
  return out;
}

function countDiff(a            , b            )         {
  let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) n++;
  return n;
}

// ---- move ----
// 충돌 (기준표 라4, 라5). 움직이는 길 전체를 보고 처음 닿는 곳에서 멈춘 뒤, 벽과 나란한 만큼만 이어서 움직여요.

/** 이 높이의 몸을 막는 상자인가. 납작한 그림과 머리 위의 것은 안 막아요 */
const blocks = (b     , z        , height        )          => !isFlat(b) && b.lo[2] < z + height - EPS && b.hi[2] > z + EPS;

/** 가운데가 (x, y)이고 크기가 size인 몸을 (dx, dy)만큼 움직여요. limit은 몸이 나갈 수 없는 바닥 범위 [x0, y0, x1, y1] */
function moveBody(x        , y        , z        , size      , dx        , dy        , blockers           , limit                                   )       {
  const [a, b] = [size[0] / 2, size[1] / 2], hits               = [], inside           = [];
  // 몸을 점으로 줄이고 막는 상자를 그만큼 부풀려요
  const x0 = Math.min(x, x + dx), x1 = Math.max(x, x + dx), y0 = Math.min(y, y + dy), y1 = Math.max(y, y + dy), rects                                                        = [];
  for (const { id, box } of blockers) {
    if (!blocks(box, z, size[2])) continue; const r                                   = [box.lo[0] - a, box.lo[1] - b, box.hi[0] + a, box.hi[1] + b];
    if (r[0] > x1 || r[2] < x0 || r[1] > y1 || r[3] < y0) continue;
    if (x > r[0] + EPS && x < r[2] - EPS && y > r[1] + EPS && y < r[3] - EPS) { inside.push(id); continue; }
    rects.push({ id, r });
  }
  const wall = (p        , d        , lo        , hi        )                          => {
    // 이 축에서 [들어가는 때, 나가는 때]. 닿아 있는 것은 밖이에요
    if (p <= lo + EPS) return d > 0 ? [Math.max(0, lo - p) / d, (hi - p) / d] : null;
    if (p >= hi - EPS) return d < 0 ? [Math.max(0, p - hi) / -d, (p - lo) / -d] : null;
    return [-Infinity, d > 0 ? (hi - p) / d : d < 0 ? (p - lo) / -d : Infinity];
  };
  for (let turn = 0; turn < 4 && (dx || dy); turn++) {
    let first                                                                                        = null;
    const meet = (t        , axis       , stop        , id        , normal                  ) => { if (t <= 1 && (!first || t < first.t || (t === first.t && id < first.id))) first = { t, axis, stop, id, normal }; };
    for (const { id, r } of rects) {
      const u = wall(x, dx, r[0], r[2]), v = wall(y, dy, r[1], r[3]); if (!u || !v) continue; const into = Math.max(u[0], v[0]), out = Math.min(u[1], v[1]); if (into < 0 || out - into <= 1e-12) continue;
      if (u[0] >= v[0]) meet(into, 0, dx > 0 ? r[0] : r[2], id, [dx > 0 ? -1 : 1, 0]); else meet(into, 1, dy > 0 ? r[1] : r[3], id, [0, dy > 0 ? -1 : 1]);
    }
    if (limit) {
      if (dx > 0 && x + dx > limit[2] - a) meet(Math.max(0, limit[2] - a - x) / dx, 0, Math.max(x, limit[2] - a), '', [-1, 0]); if (dx < 0 && x + dx < limit[0] + a) meet(Math.max(0, x - limit[0] - a) / -dx, 0, Math.min(x, limit[0] + a), '', [1, 0]);
      if (dy > 0 && y + dy > limit[3] - b) meet(Math.max(0, limit[3] - b - y) / dy, 1, Math.max(y, limit[3] - b), '', [0, -1]); if (dy < 0 && y + dy < limit[1] + b) meet(Math.max(0, y - limit[1] - b) / -dy, 1, Math.min(y, limit[1] + b), '', [0, 1]);
    }
    if (!first) { x += dx; y += dy; break; }
    const { t, axis, stop, id, normal } = first                                                                                  ; hits.push({ id, normal });
    // 닿은 축은 벽의 자리로 딱 맞추고, 남은 움직임에서 벽 쪽 성분을 빼요
    if (axis === 0) { y += dy * t; x = stop; dy *= 1 - t; dx = 0; } else { x += dx * t; y = stop; dx *= 1 - t; dy = 0; }
  }
  return { x, y, hits, inside };
}

// ---- world ----
// 게임에 넣는 모듈 (기준표 라). 화면은 그리지 않고 숫자만 돌려줘서 어떤 엔진에도 붙어요. order 명령과 같은 코드로 풀어요.

/** 그림의 투명도. 가려짐과 고르기를 그림의 점대로 재고 싶을 때만 넣어요. 없으면 상자로 재요 */

/** order와 map이 읽는 장면 파일의 모양. 물체 정보(props)를 이름으로 불러 쓸 수 있어요 */

/** 그림 파일마다의 투명도. World.from에 주면 가려짐과 고르기를 그림의 점대로 재요 (검수 P40) */

const NAMES = ['오른쪽', '오른쪽 아래', '아래', '왼쪽 아래', '왼쪽', '왼쪽 위', '위', '오른쪽 위']         ;

/** 방향키나 스틱(화면 기준, 아래가 +)을 바닥에서 걸을 방향으로 바꿔요. 바닥에서의 빠르기는 어느 쪽이든 같아요 (라6) */
function walkDirection(view      , kx        , ky        )                   {
  const v                   = view === 'diamond' ? [kx + ky, ky - kx] : [kx, ky], n = Math.hypot(v[0], v[1]); return n ? [v[0] / n, v[1] / n] : [0, 0];
}

/** 바닥에서 (dx, dy)로 움직일 때 몸이 보는 방향 (라7). 0이 화면 오른쪽이고 시계 방향으로 늘어요. 경계는 화면이 아니라 바닥에서 똑같이 나눠요 */
function facing(g                                , dx        , dy        , count = 8)                                                              {
  const from = g.view === 'diamond' ? Math.atan2(dx + dy, dx - dy) : Math.atan2(dy, dx), step = Math.PI * 2 / count, index = ((Math.round(from / step) % count) + count) % count, a = index * step;
  const [sx, sy] = [Math.cos(a) * g.W, Math.sin(a) * g.H], deg = Math.atan2(sy, sx) * 180 / Math.PI;
  return { index, name: count === 8 ? NAMES[index] : null, screenAngle: +(((deg % 360) + 360) % 360).toFixed(9) };
}

/** 바닥의 반지름 r칸 원은 화면에서 타원이에요 (라9) */
const groundCircle = (g                                , r        )                             => (g.view === 'diamond' ? { rx: r * g.W / Math.SQRT2, ry: r * g.H / Math.SQRT2 } : { rx: r * g.W, ry: r * g.H });

/** 숫자가 아닌 값이 들어오면 물체가 말없이 사라지기 전에 바로 알려요 (라13) */
function numbers(id        , what        , v                               , count = v?.length ?? 0)       { const a = v ? Array.from(v) : []; if (a.length !== count || !a.every(n => Number.isFinite(n))) throw new Error(`"${id}"의 ${what}이(가) 올바른 숫자가 아니에요 (지금 ${v ? `[${a.join(', ')}]` : '없음'})`); }

/** 틀린 투명도는 조용히 상자로 재거나 안 보이는 것으로 치게 돼서, 넣을 때 알려요 (검수 10) */
function checkAlpha(what        , im                                                                    )       {
  if (!im) throw new Error(`${what}의 투명도가 비어 있어요. 안 쓰려면 항목을 빼 주세요`);
  if (!(Number.isInteger(im.width) && Number.isInteger(im.height) && im.width > 0 && im.height > 0)) throw new Error(`${what}의 투명도는 width와 height가 1 이상의 정수여야 해요 (지금 ${im.width}×${im.height})`);
  if (im.alpha?.length !== im.width * im.height) throw new Error(`${what}의 투명도는 가로 × 세로(${im.width}×${im.height})개의 값이어야 해요 (지금 ${im.alpha?.length ?? '없음'}개)`);
  if (im.alpha instanceof Uint8Array || im.alpha instanceof Uint8ClampedArray) return;
  for (let i = 0; i < im.alpha.length; i++) { const a = im.alpha[i]; if (!(Number.isInteger(a) && a >= 0 && a <= 255)) throw new Error(`${what}의 투명도는 0부터 255까지의 정수여야 해요 (지금 ${a}). 0~1로 적은 값이면 255를 곱해 주세요`); }
}

class World {
           grid      ;
  limit                                   ;
  #all = new Map               ();
  #answer                                                = null;

  constructor(o               = {}) {
    const view = o.view ?? 'diamond', [W, H] = o.tile ?? [64, 32], zPx = o.zPx ?? naturalZPx(view, W, H);
    if (!(W > 0 && H > 0 && zPx > 1e-9)) throw new Error('tile과 zPx를 확인해 주세요. 네모 타일 시점에서 가로와 세로가 같으면 zPx를 꼭 적어야 해요');
    this.grid = { view, W, H, zPx }; this.limit = o.limit;
  }

  /** 검사한 장면 파일(JSON)과 물체 정보 파일을 그대로 읽어 세계를 만들어요 (라15). map의 size가 있으면 지도 끝도 막아요 */
  static from(scene           , props                                        , options                                = {})        {
    const images = options?.images ?? {}, used = new Set        (), missing = new Set        (), inside = typeof scene.props === 'object' ? scene.props : undefined, given = props && 'props' in props && !Array.isArray((props            ).props?.boxes) ? (props                       ).props : (props                        ), list           = { ...inside, ...given };
    if (typeof scene.props === 'string' && !given) throw new Error(`장면이 물체 정보 파일 "${scene.props}"을(를) 불러요. 그 파일의 내용을 두 번째로 넣어 주세요: World.from(장면, 물체정보)`);
    const w = new World({ view: scene.view, tile: scene.tile, zPx: scene.zPx, ...(scene.map ? { limit: [0, 0, scene.map.size[0], scene.map.size[1]] } : {}) });
    for (const o of scene.objects) {
      const p = o.prop === undefined ? undefined : Object.hasOwn(list, o.prop) ? list[o.prop] : null; if (p === null) throw new Error(`물체 "${o.id}"이(가) 부르는 prop "${o.prop}"이(가) 물체 정보에 없어요`); if (w.#all.has(o.id)) throw new Error(`id "${o.id}"이(가) 겹쳐요`);
      const solid = o.solid ?? p?.solid, file = o.sprite?.file ?? p?.file, anchor = o.sprite?.anchor ?? p?.anchor, has = file !== undefined && Object.hasOwn(images, file) && images[file] !== undefined, im = has ? images[file] : undefined;
      if (file !== undefined) (has ? used : missing).add(file); if (has) checkAlpha(`그림 "${file}"`, im );
      if (im && !anchor) throw new Error(`물체 "${o.id}"의 그림 "${file}"에 anchor가 없어서 투명도를 놓을 자리를 알 수 없어요`);
      w.put({ id: o.id, at: o.at, boxes: (o.boxes ?? p?.boxes) , ...(solid === undefined ? {} : { solid }), ...(file === undefined ? {} : { file }), ...(anchor === undefined ? {} : { anchor }), ...(im ? { image: { width: im.width, height: im.height, alpha: im.alpha, anchor: anchor  } } : {}) });
    }
    // 폴더를 빼거나 더 붙여 적으면 그 물체는 말없이 상자로 재요. 폴더를 뺐거나, 폴더가 있는 이름에 앞을 더 붙였으면 알려요. 그 밖의 안 쓰는 그림은 그냥 둬요 (검수 10)
    const parts = (path        ) => `/${path.replace(/\\/g, '/').replace(/^(\.\/)+/, '')}`.toLowerCase();
    for (const name of Object.keys(images)) if (!used.has(name) && images[name] !== undefined) { const a = parts(name), near = [...missing].find(file => { const b = parts(file); return b.endsWith(a) || (b.indexOf('/', 1) > 0 && a.endsWith(b)); }); if (near !== undefined) throw new Error(`images의 이름 "${name}"은(는) 물체가 부르는 "${near}"과(와) 달라요. 이름은 물체 정보의 file과 똑같이 적어 주세요`); }
    return w;
  }

  /** 물체를 넣거나, 같은 id가 있으면 바꿔요. 투명도 배열을 넣은 뒤에 그 자리에서 고쳤으면 다시 put 해야 반영돼요 */
  put(o             )       {
    if (o.image !== undefined && o.image !== null) { checkAlpha(`물체 "${o.id}"`, o.image); numbers(o.id, 'image.anchor', o.image.anchor, 2); }
    if (!o.boxes?.length) throw new Error(`물체 "${o.id}"에 boxes가 없어요`); numbers(o.id, 'at', o.at, 3); o.boxes.forEach((b, i) => { numbers(o.id, `boxes[${i}].from`, b.from, 3); numbers(o.id, `boxes[${i}].size`, b.size, 3); if (!(b.size[0] > 0 && b.size[1] > 0 && b.size[2] >= 0)) throw new Error(`물체 "${o.id}"의 boxes[${i}].size는 가로와 세로가 0보다 크고 높이가 0 이상이어야 해요 (지금 ${b.size})`); });
    this.remove(o.id);
    const e        = { o: { ...o, at: [...o.at] }, boxes: [], around: { lo: [0, 0, 0], hi: [0, 0, 0] }, screen: [0, 0, 0, 0], key: 0, front: new Set(), back: new Set(), dirty: true };
    this.#place(e); this.#all.set(o.id, e); this.#answer = null; return this;
  }
  remove(id        )          { const e = this.#all.get(id); if (!e) return false; this.#unlink(e); this.#answer = null; return this.#all.delete(id); }
  /** 물체를 옮겨요. 막히는지는 보지 않아요. 막히게 하려면 walk를 써요 */
  moveTo(id        , x        , y        , z         )       { const e = this.#get(id); numbers(id, '옮길 자리', z === undefined ? [x, y] : [x, y, z]); if (e.o.at[0] === x && e.o.at[1] === y && (z === undefined || z === e.o.at[2])) return; e.o.at = [x, y, z ?? e.o.at[2]]; this.#place(e); e.dirty = true; this.#answer = null; }
  /** 그림의 왼쪽 위를 놓을 장면 좌표 (라14). 상자 전체의 앞 꼭짓점(x와 y가 가장 큰 곳)에 anchor 픽셀이 오게 해요. 뒤 꼭짓점(at)에 놓으면 물체 크기만큼 어긋나요 */
  drawAt(id        , anchor                   )                                          {
    const e = this.#get(id), a = anchor ?? e.o.anchor ?? e.o.image?.anchor; if (!a) throw new Error(`"${id}"에 anchor가 없어요. put할 때 anchor를 넣거나 drawAt(id, [가로, 세로])로 적어 주세요`); numbers(id, 'anchor', a, 2);
    const [sx, sy] = anchorPoint(this.grid, e.boxes); return { x: Math.round(sx - a[0]), y: Math.round(sy - a[1]), ...(e.o.file === undefined ? {} : { file: e.o.file }) };
  }
  at(id        )       { return [...this.#get(id).o.at]; }
  ids()           { return [...this.#all.keys()]; }

  #get(id        )        { const e = this.#all.get(id); if (!e) throw new Error(`"${id}"라는 물체가 없어요`); return e; }
  #place(e       )       {
    const [x, y, z] = e.o.at; e.boxes = e.o.boxes.map(({ from: f, size: s }) => ({ lo: [x + f[0], y + f[1], z + f[2]], hi: [x + f[0] + s[0], y + f[1] + s[1], z + f[2] + s[2]] }));
    e.around = bounds(e.boxes); e.screen = screenBox(this.grid, e.around); e.key = yKey(anchorPoint(this.grid, e.boxes)[1]);
    // 그림으로 재는 층은 옮겨도 점이 그대로라 자리만 바꿔요. 상자로 그린 층은 반 픽셀만 옮겨도 점이 달라져서 다시 그려요 (검수 P42)
    const im = e.o.image; if (im && e.layer) { const [ax, ay] = anchorPoint(this.grid, e.boxes); e.layer.x = Math.round(ax - im.anchor[0]); e.layer.y = Math.round(ay - im.anchor[1]); } else e.layer = undefined;
  }
  #unlink(e       )       { for (const id of e.front) this.#all.get(id) .back.delete(e.o.id); for (const id of e.back) this.#all.get(id) .front.delete(e.o.id); e.front.clear(); e.back.clear(); }

  /** 뒤에서 앞으로 그릴 순서 (라1~라3). 움직인 물체의 관계만 다시 풀어요. 물고 물리면 고리를 끊은 순서와 함께 그 묶음을 알려요 */
  order()                                         {
    if (this.#answer) return this.#answer;
    const d = eyeDir(this.grid), moved = [...this.#all.values()].filter(e => e.dirty); for (const e of moved) this.#unlink(e);
    for (const e of moved) {
      for (const q of this.#all.values()) {
        if (q === e || (q.dirty && q.o.id < e.o.id) || !screensTouch(e.screen, q.screen)) continue; const r = relate(e.boxes, q.boxes, d);
        if (r.ij) { e.back.add(q.o.id); q.front.add(e.o.id); } if (r.ji) { e.front.add(q.o.id); q.back.add(e.o.id); }
      }
    }
    for (const e of moved) e.dirty = false;
    const list = [...this.#all.values()].sort((a, b) => cmpId(a.o.id, b.o.id)), at = new Map(list.map((e, i) => [e.o.id, i])), after = list.map(e => [...e.front].map(id => at.get(id) ));
    const order = drawOrder(after, (a, b) => list[a].key - list[b].key || a - b).map(i => list[i].o.id);
    const knots = findKnots(after).map(k => k.map(i => list[i].o.id).sort(cmpId)).sort((a, b) => cmpId(a[0], b[0]));
    return (this.#answer = { order, knots });
  }

  /** 몸을 바닥에서 (dx, dy)칸 움직여요. 벽에 닿으면 멈추고 벽을 따라 미끄러져요 (라4, 라5) */
  walk(id        , dx        , dy        )       {
    numbers(id, '움직일 거리', [dx, dy]); const e = this.#get(id), a = e.around, cx = (a.lo[0] + a.hi[0]) / 2, cy = (a.lo[1] + a.hi[1]) / 2, size       = [a.hi[0] - a.lo[0], a.hi[1] - a.lo[1], a.hi[2] - a.lo[2]];
    const m = this.slide(cx, cy, size, dx, dy, a.lo[2], id); this.moveTo(id, e.o.at[0] + m.x - cx, e.o.at[1] + m.y - cy); return m;
  }
  /** 물체로 넣지 않은 몸(화살, 미리 보기)을 움직여 봐요. x, y는 몸의 가운데 */
  slide(x        , y        , size      , dx        , dy        , z = 0, ignore         )       {
    numbers('몸', '자리와 크기와 거리', [x, y, z, ...size, dx, dy]); const blockers            = []; for (const e of this.#all.values()) if (e.o.id !== ignore && e.o.solid !== false) for (const box of e.boxes) blockers.push({ id: e.o.id, box });
    return moveBody(x, y, z, size, dx, dy, blockers, this.limit);
  }

  #layer(e       )        {
    if (e.layer) return e.layer; const im = e.o.image; if (!im) return (e.layer = drawBoxes(this.grid, e.boxes, [255, 255, 255]));
    const [ax, ay] = anchorPoint(this.grid, e.boxes), rgba = new Uint8Array(im.width * im.height * 4); for (let i = 0; i < im.width * im.height; i++) rgba[i * 4 + 3] = im.alpha[i];
    return (e.layer = { x: Math.round(ax - im.anchor[0]), y: Math.round(ay - im.anchor[1]), w: im.width, h: im.height, rgba, depth: new Float64Array(0) });
  }

  /** 이 물체를 가리는 물체들과, 가려진 비율 (라8). 흐리게 할지는 게임이 정해요 */
  hiders(id        )                                                           {
    const me = this.#get(id), A = this.#layer(me), seen = new Uint8Array(A.w * A.h), by                                  = []; let all = 0, hidden = 0;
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
  pick(sx        , sy        , z = 0)                                                  {
    const X = Math.floor(sx), Y = Math.floor(sy), { order } = this.order(); let id                = null;
    for (let i = order.length - 1; i >= 0 && id === null; i--) { const e = this.#get(order[i]); if (!e.o.image && (sx < e.screen[0] - 1 || sx > e.screen[1] + 1 || sy < e.screen[2] - 1 || sy > e.screen[3] + 1)) continue; const L = this.#layer(e), x = X - L.x, y = Y - L.y; if (x >= 0 && y >= 0 && x < L.w && y < L.h && L.rgba[(y * L.w + x) * 4 + 3]) id = order[i]; }
    const t = toTile(this.grid, sx, sy, z); return { id, ground: [t[0], t[1]] };
  }

  /** 게임 화면 위에 겹쳐 그릴 선과 이름표 (라12). 모두 장면 좌표예요. watch를 주면 그 물체를 가리는 물체도 알려요 */
  overlay(watch         )                                                                                                                                                                                                                                        {
    const g = this.grid, { order, knots } = this.order(), lines                                                                 = [], blocked                                               = [];
    const labels = order.map((id, i) => { const a = this.#get(id).around; return { id, number: i + 1, at: toScreen(g, (a.lo[0] + a.hi[0]) / 2, (a.lo[1] + a.hi[1]) / 2, a.hi[2]) }; });
    for (const id of order) { const e = this.#get(id); for (const { lo, hi } of e.boxes) {
      const p = (i        ) => toScreen(g, i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]);
      for (const [a, b] of [[0, 1], [0, 2], [1, 3], [2, 3], [4, 5], [4, 6], [5, 7], [6, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) lines.push({ id, from: p(a), to: p(b) });
      if (e.o.solid !== false && hi[2] > lo[2]) blocked.push({ id, points: [p(0), p(1), p(3), p(2)] });
    } }
    return { lines, labels, blocked, hiding: watch ? this.hiders(watch).by.map(v => v.id) : [], knots };
  }
}

/** 바닥 타일을 놓을 자리 (검수 P38). size는 지도의 [가로, 세로] 칸, cover는 타일 한 장이 덮는 칸 수(floor --cover). 돌려주는 값은 타일 그림의 왼쪽 위(장면 좌표)예요. 뒤에서 앞으로 줄을 세워 줘요 */
function floorSpots(g      , size                  , cover = 1)                             {
  if (!(Number.isInteger(cover) && cover >= 1)) throw new Error(`cover는 1 이상의 정수여야 해요 (지금 ${cover})`); numbers('바닥', '지도의 크기', size, 2);
  const out                             = []; for (let y = 0; y < size[1]; y += cover) for (let x = 0; x < size[0]; x += cover) { const [sx, sy] = toScreen(g, x, y); out.push(g.view === 'diamond' ? { x: Math.round(sx - cover * g.W / 2), y: Math.round(sy) } : { x: Math.round(sx), y: Math.round(sy) }); }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

export { World, walkDirection, facing, groundCircle, floorSpots, toScreen, toTile, naturalZPx, eyeDir };

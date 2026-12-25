// 받은 그림 시험 장면의 로직과 그리기.
// 브라우저(index.html)와 Node 시험(run.mjs)이 이 파일을 똑같이 써요.
// 자리, 순서, 막힘, 가림은 모두 mareumo 게임 모듈(mareumo-game.js, mareumo game 명령이 꺼낸 파일을 이름만 바꾼 것)이 계산해요. 여기서는 그 답대로 그리기만 해요.
import { World, walkDirection, groundCircle, floorSpots, toScreen } from './mareumo-game.js';

export const HERO = 'hero';

// 아래 넷은 합격선이 아니라 게임 느낌을 정하는 값이에요. 출처가 없어서 모두 임시예요.
export const SPEED = 2.6;        // 걷는 빠르기 (칸/초)
export const FADE_SHARE = 0.1;   // 캐릭터 그림의 이 비율 넘게 가리는 물체만 흐리게 해요
export const FADE_ALPHA = 0.4;   // 흐리게 한 물체의 불투명도 (mareumo README 예제의 값)
const FADE_PER_SECOND = 8;       // 흐려지고 돌아오는 빠르기
const BOB_PX = 3;                // 걸을 때 위아래로 흔들리는 폭 (화면의 CSS px)
const BACKDROP = '#141b18';

/** 그림 한 장의 투명도만 뽑아요. mareumo의 hiders가 그림의 점대로 가림을 재는 데 써요 (기준표 라8) */
export function alphaOf(img, makeCanvas) {
  try {
    const c = makeCanvas(img.width, img.height), x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height).data, a = new Uint8Array(img.width * img.height);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
    return a;
  } catch {
    return null;   // 브라우저가 그림의 점을 읽지 못하게 막은 경우. 그러면 가림을 상자로 재요
  }
}

function mirrored(alpha, w, h) {
  const out = new Uint8Array(alpha.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = alpha[y * w + (w - 1 - x)];
  return out;
}

/**
 * scene: 검사한 장면 파일, props: mareumo look이 저장한 물체 정보(캐릭터 hero도 look --kind figure가 저장해요),
 * images: { 'img/집.png': 그림 }, makeCanvas(w, h): 캔버스 만드는 함수, saved: 지난번에 서 있던 자리
 */
export function createGame({ scene, props, images, makeCanvas, saved }) {
  saved = saved ?? {};
  const list = props.props ?? props;
  const alphas = new Map();                     // 그림 → 투명도. 같은 그림은 한 번만 읽어요
  const alpha = (img) => { if (!alphas.has(img)) alphas.set(img, alphaOf(img, makeCanvas)); return alphas.get(img); };
  const things = new Map();                     // id → { img, fade }
  // 물체가 쓰는 그림 파일마다 투명도를 읽어요. 하나라도 못 읽으면 가림을 모두 상자로 재요 (섞으면 물체마다 기준이 달라져요)
  const shapes = {}; let byPixels = true;       // 가림을 그림의 점으로 재는지
  for (const o of scene.objects) {
    const file = o.sprite?.file ?? (o.prop === undefined ? undefined : list[o.prop]?.file);
    if (!file) continue;
    const img = images[file];
    if (!img) throw new Error(`그림 "${file}"을(를) 불러오지 못했어요`);
    const a = alpha(img); if (a) shapes[file] = { width: img.width, height: img.height, alpha: a }; else byPixels = false;
    things.set(o.id, { img, fade: 1 });
  }
  const heroProp = list[HERO], heroImg = images[heroProp?.file];
  if (!heroImg) throw new Error(`그림 "${heroProp?.file}"을(를) 불러오지 못했어요`);
  const heroAlpha = alpha(heroImg); if (!heroAlpha) byPixels = false;
  // 검사한 JSON을 그대로 읽어요 (라15). 그림의 투명도도 함께 넘겨서, 물체를 게임 코드에서 다시 넣지 않아요
  const world = World.from(scene, props, byPixels ? { images: shapes } : {});
  const g = world.grid;

  // 캐릭터. 몸의 크기는 map 명령이 걸어 본 것과 같은 walker.size를 써요
  const size = scene.walker.size;
  const heroBox = heroProp.boxes?.[0]?.size;
  if (!heroBox || heroBox.join() !== size.join()) throw new Error(`캐릭터의 몸 크기가 물체 정보(${heroBox})와 장면의 walker.size(${size})에서 달라요`);
  const faces = {
    false: { anchor: heroProp.anchor, alpha: heroAlpha },
    true: { anchor: [heroImg.width - heroProp.anchor[0], heroProp.anchor[1]], alpha: heroAlpha && mirrored(heroAlpha, heroImg.width, heroImg.height) },
  };
  const state = { flip: !!saved.flip, walking: false, phase: 0, hits: [], hiding: [], faded: new Set(), visible: 1, moved: true };
  const fits = (c) => Array.isArray(c) && c.length === 2 && c.every(Number.isFinite)
    && c[0] >= size[0] / 2 && c[1] >= size[1] / 2 && c[0] <= scene.map.size[0] - size[0] / 2 && c[1] <= scene.map.size[1] - size[1] / 2;

  function putHero(cx, cy) {
    const f = faces[state.flip];
    world.put({
      id: HERO, at: [cx - size[0] / 2, cy - size[1] / 2, 0], boxes: [{ from: [0, 0, 0], size }], solid: false, anchor: f.anchor,
      ...(byPixels ? { image: { width: heroImg.width, height: heroImg.height, alpha: f.alpha, anchor: f.anchor } } : {}),
    });
    state.moved = true;
  }
  const center = () => { const a = world.at(HERO); return [a[0] + size[0] / 2, a[1] + size[1] / 2]; };
  // 지난번 자리가 이상하거나, 지도 밖이거나, (장면이 바뀌어) 물체 속이면 시작 자리에서 시작해요
  const free = (c) => world.slide(c[0], c[1], size, 0, 0, 0, HERO).inside.length === 0;
  const startAt = fits(saved.at) && free(saved.at) ? saved.at : scene.start;
  putHero(startAt[0], startAt[1]);

  // 바닥은 한 번만 깔아 둬요. 조각마다 따로 늘려 그리면 조각 사이에 가는 줄이 생겨요.
  // 타일 한 장이 cover칸을 덮어요 (mareumo floor --cover로 만든 큰 타일). 놓을 자리는 게임 모듈의 floorSpots가 알려 줘요
  const [mx, my] = scene.map.size, floorInfo = scene.floor, tile = images[floorInfo.file];
  if (!tile) throw new Error(`그림 "${floorInfo.file}"을(를) 불러오지 못했어요`);
  const floorX = -my * g.W / 2, floor = makeCanvas((mx + my) * g.W / 2, (mx + my) * g.H / 2);
  {
    const f = floor.getContext('2d'), corner = (x, y) => { const [sx, sy] = toScreen(g, x, y); return [sx - floorX, sy]; };
    f.beginPath(); [[0, 0], [mx, 0], [mx, my], [0, my]].forEach(([x, y], i) => { const [sx, sy] = corner(x, y); i ? f.lineTo(sx, sy) : f.moveTo(sx, sy); }); f.closePath(); f.clip();
    if (tile.width !== (floorInfo.cover ?? 1) * g.W) throw new Error(`바닥 타일의 폭(${tile.width}px)이 장면의 floor.cover(${floorInfo.cover ?? 1}칸)와 안 맞아요`);
    for (const p of floorSpots(g, [mx, my], floorInfo.cover ?? 1)) f.drawImage(tile, p.x - floorX, p.y);
  }

  /** 화면 방향(kx, ky: 오른쪽과 아래가 +, 크기 0~1)으로 dt초 걸어요 */
  function update(dt, kx, ky) {
    if (!(dt > 0) || !Number.isFinite(dt) || !Number.isFinite(kx) || !Number.isFinite(ky)) return false;
    dt = Math.min(dt, 0.05);
    let changed = false;
    const push = Math.min(1, Math.hypot(kx, ky));
    if (push > 0.01) {
      // 그림이 한 방향뿐이라, 화면 왼쪽으로 갈 때만 좌우로 뒤집어요
      const flip = kx < -0.2 ? true : kx > 0.2 ? false : state.flip;
      if (flip !== state.flip) { state.flip = flip; const [cx, cy] = center(); putHero(cx, cy); }
      const [dx, dy] = walkDirection(g.view, kx, ky), step = SPEED * push * dt;
      const before = world.at(HERO), m = world.walk(HERO, dx * step, dy * step), after = world.at(HERO);
      state.hits = [...new Set(m.hits.map(h => h.id || '지도 끝'))];
      const went = before[0] !== after[0] || before[1] !== after[1];
      if (went) { state.moved = true; state.phase += dt * 10 * push; } else state.phase = 0;   // 벽에 막혀 제자리면 흔들리지 않아요
      state.walking = went; changed = true;
    } else if (state.walking) { state.walking = false; state.phase = 0; state.hits = []; changed = true; }

    if (state.moved) {
      const h = world.hiders(HERO);               // 그리는 순서에서 나중이면서 그림의 점이 겹치는 물체 (라8)
      state.hiding = h.by.map(v => ({ id: v.id, share: v.share })).sort((a, b) => b.share - a.share);
      state.faded = new Set(state.hiding.filter(v => v.share >= FADE_SHARE).map(v => v.id));
      state.visible = h.visible; state.moved = false; changed = true;
    }
    for (const [id, t] of things) {
      const want = state.faded.has(id) ? FADE_ALPHA : 1;
      if (t.fade === want) continue;
      const d = FADE_PER_SECOND * dt;
      t.fade = Math.abs(want - t.fade) <= d ? want : t.fade + Math.sign(want - t.fade) * d;
      changed = true;
    }
    return changed;
  }

  /** 캐릭터가 선 바닥 자리의 화면 좌표(장면 좌표) */
  function heroOnScreen() { const [cx, cy] = center(); return toScreen(g, cx, cy, 0); }

  /**
   * ctx에 한 화면을 그려요. width, height는 캔버스의 실제 픽셀 수, scale은 장면 1px이 몇 픽셀인지.
   * options: { whole: 지도의 가운데를 화면 가운데에 둘지, overlay: 검사 선을 겹쳐 그릴지, still: 흔들림을 끌지, pixelRatio: 기기 픽셀 비율(선과 글자 굵기용) }
   */
  function render(ctx, width, height, scale, options = {}) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = BACKDROP; ctx.fillRect(0, 0, width, height);
    const [hx, hy] = heroOnScreen();
    // 가까이 볼 때는 캐릭터의 몸 가운데쯤이, 지도 전체를 볼 때는 지도의 가운데가 화면 가운데에 오게 해요
    const [fx, fy] = options.whole ? toScreen(g, mx / 2, my / 2, 0) : [hx, hy - size[2] * g.zPx / 2];
    const tx = Math.round(width / 2 - fx * scale), ty = Math.round(height / 2 - fy * scale);
    ctx.setTransform(scale, 0, 0, scale, tx, ty);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(floor, floorX, 0);

    const { order } = world.order();              // 뒤에서 앞으로. 엔진의 Y 정렬과 섞지 않아요
    for (const id of order) {
      const { x, y } = world.drawAt(id);          // 그림의 왼쪽 위 (라14)
      if (id === HERO) {
        const r = groundCircle(g, 0.2);           // 발밑 그림자. 바닥의 원은 화면에서 타원이에요 (라9)
        ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(12, 22, 10, 0.34)';
        ctx.beginPath(); ctx.ellipse(hx, hy, r.rx, r.ry, 0, 0, Math.PI * 2); ctx.fill();
        const lift = state.walking && !options.still ? Math.abs(Math.sin(state.phase)) * BOB_PX * (options.pixelRatio > 0 ? options.pixelRatio : 1) / scale : 0;
        if (state.flip) { ctx.save(); ctx.translate(x + heroImg.width, y - lift); ctx.scale(-1, 1); ctx.drawImage(heroImg, 0, 0); ctx.restore(); }
        else ctx.drawImage(heroImg, x, y - lift);
        continue;
      }
      const t = things.get(id); if (!t) continue;
      ctx.globalAlpha = t.fade; ctx.drawImage(t.img, x, y);
    }
    ctx.globalAlpha = 1;
    if (options.overlay) drawOverlay(ctx, scale, options.pixelRatio > 0 ? options.pixelRatio : 1, !!options.whole);
  }

  /** mareumo가 보는 대로: 물체의 상자, 그리는 순서 번호, 막힌 바닥, 캐릭터를 가리는 물체 (라12) */
  function drawOverlay(ctx, scale, pixelRatio, numbersOnly) {
    const o = world.overlay(HERO), hiding = new Set(o.hiding), px = pixelRatio / scale;   // 화면의 1px이 장면에서 얼마인지
    ctx.fillStyle = 'rgba(255, 96, 72, 0.14)';
    for (const b of o.blocked) { if (b.id === HERO) continue; ctx.beginPath(); b.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); }
    ctx.lineWidth = 1.5 * px;
    for (const kind of ['other', 'hiding', 'hero']) {
      ctx.strokeStyle = kind === 'hero' ? '#7fe3ff' : kind === 'hiding' ? '#ffd166' : 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      for (const l of o.lines) { const k = l.id === HERO ? 'hero' : hiding.has(l.id) ? 'hiding' : 'other'; if (k !== kind) continue; ctx.moveTo(l.from[0], l.from[1]); ctx.lineTo(l.to[0], l.to[1]); }
      ctx.stroke();
    }
    const fs = 12 * px;
    ctx.font = `600 ${fs}px system-ui, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const l of o.labels) {
      const text = l.id === HERO || numbersOnly ? `${l.number}` : `${l.number} ${l.id}`,   // 지도 전체를 볼 때는 이름표가 겹쳐서 번호만 적어요
      w = ctx.measureText(text).width + fs * 0.9, h = fs * 1.55;
      ctx.fillStyle = l.id === HERO ? 'rgba(10, 60, 78, 0.88)' : hiding.has(l.id) ? 'rgba(92, 64, 0, 0.88)' : 'rgba(16, 22, 20, 0.8)';
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(l.at[0] - w / 2, l.at[1] - h / 2, w, h, h / 2); else ctx.rect(l.at[0] - w / 2, l.at[1] - h / 2, w, h); ctx.fill();
      ctx.fillStyle = '#f4f6f2'; ctx.fillText(text, l.at[0], l.at[1] + fs * 0.04);
    }
  }

  return {
    world, state, update, render, heroOnScreen,
    /** 가림을 그림의 점으로 재고 있는지. 브라우저가 그림 읽기를 막으면 상자로 재요 */
    byPixels: () => byPixels,
    snapshot: () => ({ at: center(), flip: state.flip }),
    /** 가까이 볼 때의 배율. 세로 화면이면 가로로 바닥 4칸쯤, 가로 화면이면 7칸쯤 보여요 (보기 좋게 고른 임시 값) */
    closeScale: (width, height) => width / ((width >= height ? 7 : 4.2) * g.W),
    /** 지도 전체가 들어오는 배율. 위로 솟은 물체가 잘리지 않게 높이 2칸만큼 여유를 둬요 */
    wholeScale: (width, height) => Math.min(width / ((mx + my) * g.W / 2 * 1.06), height / (((mx + my) * g.H / 2 + 2 * g.zPx) * 1.06)),
    fades: () => Object.fromEntries([...things].map(([id, t]) => [id, t.fade])),
  };
}

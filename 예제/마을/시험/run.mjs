// 장면 페이지의 코드(game.js)를 Node에서 그대로 돌려 봐요. 브라우저 대신 @napi-rs/canvas로 그려요.
// 쓰는 법: node run.mjs <page 폴더> <결과 폴더>   (@napi-rs/canvas가 깔린 폴더에서)
// index.html의 터치, 버튼, 화면 크기 맞추기는 여기서 못 돌려요. 실제 브라우저에서 봐야 해요.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(path.join(process.cwd(), 'x.js'));
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const [page, out] = process.argv.slice(2).map(p => path.resolve(p));
await mkdir(out, { recursive: true });
const { createGame, HERO, FADE_ALPHA, SPEED } = await import(pathToFileURL(path.join(page, 'game.js')));
const { walkDirection, toScreen } = await import(pathToFileURL(path.join(page, 'mareumo-game.js')));
const scene = JSON.parse(await readFile(path.join(page, 'scene.json'), 'utf8'));
const props = JSON.parse(await readFile(path.join(page, 'props.json'), 'utf8'));
const list = props.props;
const files = new Set([scene.floor.file, list[HERO].file, ...scene.objects.map(o => list[o.prop].file)]);
const images = {}; for (const f of files) images[f] = await loadImage(path.join(page, f));
const makeCanvas = (w, h) => createCanvas(w, h);
const fresh = (saved, p = props, mc = makeCanvas) => createGame({ scene, props: p, images, makeCanvas: mc, saved });
const heroImg = images[list[HERO].file], [mx, my] = scene.map.size, body = scene.walker.size;

let failed = 0;
const check = (name, ok, note = '') => { console.log(`${ok ? '통과' : '실패'}  ${name}${note ? '  ' + note : ''}`); if (!ok) failed++; };
/** 틀린 예: 검사가 잡아야(거짓을 돌려줘야) 통과예요 */
const mustCatch = (name, caught, note = '') => check(`[틀린 예] ${name}`, caught, caught ? '잡았어요' + (note ? ' ' + note : '') : '못 잡았어요');
const settle = (g, n = 60) => { for (let i = 0; i < n; i++) g.update(1 / 60, 0, 0); };
const run = (g, kx, ky, seconds, each) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) { g.update(1 / 60, kx, ky); const bad = each?.(); if (bad) return bad; } return null; };
/** 바닥 방향(dx, dy)으로 가려면 화면에서 어느 쪽으로 밀어야 하는지. walkDirection의 거꾸로예요 */
const pushFor = (dx, dy) => { const k = [(dx - dy) / 2, (dx + dy) / 2], n = Math.hypot(...k); return [k[0] / n, k[1] / n]; };

// 장면의 막는 상자들 (장면 파일에서 직접 계산해요. 게임 모듈의 답과 따로 견주려고요)
const solids = scene.objects.flatMap(o => list[o.prop].boxes.map(b => ({ id: o.id, lo: [o.at[0] + b.from[0], o.at[1] + b.from[1], o.at[2] + b.from[2]], hi: [o.at[0] + b.from[0] + b.size[0], o.at[1] + b.from[1] + b.size[1], o.at[2] + b.from[2] + b.size[2]] })));
const insideBox = (c) => { for (const s of solids) { if (s.lo[2] >= body[2] || s.hi[2] <= 0) continue; const dx = Math.min(c[0] + body[0] / 2, s.hi[0]) - Math.max(c[0] - body[0] / 2, s.lo[0]), dy = Math.min(c[1] + body[1] / 2, s.hi[1]) - Math.max(c[1] - body[1] / 2, s.lo[1]); if (dx > 1e-6 && dy > 1e-6) return s.id; } return null; };
const outsideMap = (c) => c[0] < body[0] / 2 - 1e-6 || c[1] < body[1] / 2 - 1e-6 || c[0] > mx - body[0] / 2 + 1e-6 || c[1] > my - body[1] / 2 + 1e-6;

/** 한 화면을 그리면서 drawImage가 불린 차례, 그림, 화면 위의 자리, 불투명도, 좌우 뒤집힘을 적어요 */
function record(game, { w = 412, h = 915, ratio = 2.625, whole = false, overlay = false, still = true, sort, tamper } = {}) {
  const W = Math.round(w * ratio), H = Math.round(h * ratio), canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), calls = [];
  const real = ctx.drawImage.bind(ctx);
  ctx.drawImage = (img, x, y, ...r) => { if (tamper) [img, x, y] = tamper(img, x, y); const t = ctx.getTransform(), p = [t.a * x + t.e, t.d * y + t.f], q = [t.a * (x + img.width) + t.e, t.d * (y + img.height) + t.f]; calls.push({ img, box: [Math.min(p[0], q[0]), p[1], Math.max(p[0], q[0]), q[1]], alpha: ctx.globalAlpha, flipped: t.a < 0, scale: Math.abs(t.a), shift: [t.e, t.f] }); return real(img, x, y, ...r); };
  let restore = null;
  if (sort) { const o = game.world.order.bind(game.world); game.world.order = () => { const a = o(); return { ...a, order: sort(a.order) }; }; restore = () => { game.world.order = o; }; }
  const scale = whole ? game.wholeScale(W, H) : game.closeScale(W, H);
  game.render(ctx, W, H, scale, { whole, overlay, still, pixelRatio: ratio });
  restore?.();
  // 장면 좌표 → 화면 픽셀 (render가 실제로 쓴 값이 아니라 여기서 따로 계산해요)
  const [hx, hy] = game.heroOnScreen(), g = game.world.grid, focus = whole ? toScreen(g, mx / 2, my / 2, 0) : [hx, hy - body[2] * g.zPx / 2];
  const toPx = (x, y) => [Math.round(W / 2 - focus[0] * scale) + x * scale, Math.round(H / 2 - focus[1] * scale) + y * scale];
  return { canvas, ctx, calls, W, H, scale, toPx };
}
/** 그린 것이 맞는지: 바닥 먼저, 그다음 mareumo의 순서대로, 물체마다 제 그림을 drawAt 자리에 */
function drawnRight(game, opt) {
  const r = record(game, opt), want = game.world.order().order, problems = [];
  const floorW = (mx + my) * game.world.grid.W / 2;
  if (r.calls[0]?.img.width !== floorW) problems.push('바닥을 먼저 그리지 않았어요');
  const rest = r.calls.slice(1);
  if (rest.length !== want.length) problems.push(`그림 ${rest.length}장을 그렸는데 물체는 ${want.length}개예요`);
  rest.forEach((c, i) => {
    const id = want[i]; if (!id) return;
    const img = id === HERO ? heroImg : images[list[scene.objects.find(o => o.id === id).prop].file], at = game.world.drawAt(id), p = r.toPx(at.x, at.y), q = r.toPx(at.x + img.width, at.y + img.height);
    if (c.img !== img) problems.push(`${i + 1}번째(${id})에 다른 그림을 그렸어요`);
    // 걸을 때의 흔들림은 위로만, 화면 3 CSS px까지예요
    else if (Math.abs(c.box[0] - p[0]) > 0.51 || Math.abs(c.box[2] - q[0]) > 0.51 || Math.abs(c.box[3] - q[1]) > 0.51) problems.push(`${id}의 자리가 drawAt과 달라요 (${c.box.map(v => v.toFixed(1))} ≠ ${[...p, ...q].map(v => v.toFixed(1))})`);
    if (id === HERO && c.flipped !== game.state.flip) problems.push('캐릭터의 좌우가 state.flip과 달라요');
    if (id !== HERO && c.flipped) problems.push(`${id}이(가) 뒤집혀 그려졌어요`);
  });
  return { problems, r, want };
}

// 1. 조작: 화면에서 민 쪽으로 가는가, 왼쪽으로 갈 때만 뒤집히는가, 빠르기가 맞는가
{
  const open = [10.8, 9];   // 둘레가 빈 자리
  const moved = (kx, ky, flipIn = v => v) => { const g = fresh({ at: open }); const a = g.heroOnScreen(); run(g, ...flipIn([kx, ky]), 0.5); const b = g.heroOnScreen(); return { dx: b[0] - a[0], dy: b[1] - a[1], flip: g.state.flip, g }; };
  const right = (f) => { const r = moved(1, 0, f), l = moved(-1, 0, f), d = moved(0, 1, f), u = moved(0, -1, f); return r.dx > 20 && Math.abs(r.dy) < 1 && !r.flip && l.dx < -20 && l.flip && d.dy > 10 && Math.abs(d.dx) < 1 && u.dy < -10; };
  check('화면 오른쪽, 왼쪽, 아래, 위로 밀면 그쪽으로 가고, 왼쪽으로 갈 때만 좌우가 뒤집혀요', right());
  mustCatch('좌우 입력이 바뀌면 같은 검사가 잡아요', !right(([x, y]) => [-x, y]));
  mustCatch('입력을 무시하고 서 있으면 같은 검사가 잡아요', !right(() => [0, 0]));
  const g = fresh({ at: [10.8, 6] }), a = g.snapshot().at; run(g, ...pushFor(0, 1), 1); const b = g.snapshot().at, went = Math.hypot(b[0] - a[0], b[1] - a[1]);
  check(`빈 땅에서 1초 동안 ${SPEED}칸을 걸어요 (바닥 방향과 상관없이)`, Math.abs(went - SPEED) < SPEED * 0.02, `${went.toFixed(3)}칸`);
  const g2 = fresh({ at: [10.8, 6] }), a2 = g2.snapshot().at; run(g2, ...pushFor(-1, 1), 1); const b2 = g2.snapshot().at;
  check('대각선으로도 같은 빠르기예요 (기준표 라6)', Math.abs(Math.hypot(b2[0] - a2[0], b2[1] - a2[1]) - SPEED) < SPEED * 0.02);
}

// 2. 막힘: 페이지의 update로 걸어도 물체와 지도 끝을 뚫지 않는가 (라4)
{
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([x, y]) => { const n = Math.hypot(x, y); return [x / n, y / n]; });
  const starts = [scene.start, ...scene.targets.map(t => t.at), [1, 1], [11, 11], [7.5, 7.75], [9.5, 0.5]];
  let bad = null, steps = 0, travelled = 0;
  for (const s of starts) for (const d of dirs) {
    const g = fresh({ at: s }), a = g.snapshot().at;
    bad ??= run(g, d[0], d[1], 12, () => { steps++; const c = g.snapshot().at, hit = insideBox(c) ?? (outsideMap(c) ? '지도 밖' : null); return hit ? `${hit} @ ${c.map(v => v.toFixed(3))} (시작 ${s}, 방향 ${d.map(v => v.toFixed(2))})` : null; });
    const b = g.snapshot().at; travelled += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  check('여덟 방향으로 걸어도 물체와 지도 끝을 뚫지 않아요', !bad && travelled > 100, bad ?? `${steps}걸음, 시작에서 끝까지 모두 ${travelled.toFixed(0)}칸`);
  // 틀린 예: 막힘을 보지 않고 옮기는 코드. 지도 안에서 물체 속으로 들어간 것만 세요
  const g = fresh({ at: [6.5, 4.5] }); let caught = null;
  for (let i = 0; i < 100 && !caught; i++) { const a = g.world.at(HERO); g.world.moveTo(HERO, a[0] - 0.02, a[1]); caught = insideBox(g.snapshot().at); }
  mustCatch('막힘을 보지 않고 옮기면 집 속으로 들어가요', caught === '집', `(${caught})`);
}

// 3. 집으로 걸어가면 벽 앞에서 멈추고, 무엇에 막혔는지 알려 주고, 제자리에서는 걷는 흔들림이 꺼지는가
{
  const g = fresh({ at: [6.5, 4.5] }); run(g, ...pushFor(-1, 0), 3);
  const at = g.snapshot().at;
  check('집 쪽으로 걸으면 집 벽 앞(x = 5.25)에서 멈추고 "집"에 막혔다고 알려요', Math.abs(at[0] - 5.25) < 1e-6 && g.state.hits.includes('집') && !g.state.walking, `x = ${at[0]}, 막은 것: ${g.state.hits}, 걷는 중: ${g.state.walking}`);
  const e = fresh({ at: [11.5, 6] }); run(e, ...pushFor(1, 0), 2);
  check('지도 끝에서 멈추고 "지도 끝"에 막혔다고 알려요', Math.abs(e.snapshot().at[0] - (mx - body[0] / 2)) < 1e-6 && e.state.hits.includes('지도 끝'), `x = ${e.snapshot().at[0]}, 막은 것: ${e.state.hits}`);
}

// 4. 이어 붙인 담 두 장(담1, 담2)을 비스듬히 밀며 걸으면 이음매(y = 4)에서 멈추지 않고 미끄러지는가 (라5)
{
  const slides = (g) => { let stuck = 0, last = g.snapshot().at[1]; run(g, ...pushFor(-1, 1), 4, () => { const c = g.snapshot().at; if (c[1] - last < 1e-4 && c[1] < 6.5) stuck++; last = c[1]; }); const c = g.snapshot().at; return { ok: stuck === 0 && c[1] > 6.5 && Math.abs(c[0] - 9.25) < 1e-6 || (stuck === 0 && c[1] > 6.5), stuck, c }; };
  const a = slides(fresh({ at: [9.25, 1.5] }));
  check('담에 비스듬히 밀며 걸어도 이음매에서 멈추지 않아요', a.ok, `멈춘 걸음 ${a.stuck}, 끝 자리 ${a.c.map(v => v.toFixed(2))}`);
  // 틀린 예: 닿으면 미끄러지지 않고 그 자리에 서 버리는 걷기
  const g = fresh({ at: [9.25, 1.5] }), w = g.world, at0 = () => w.at(HERO);
  w.walk = (id, dx, dy) => { const p = at0(), c = [p[0] + body[0] / 2, p[1] + body[1] / 2], m = w.slide(c[0], c[1], body, dx, dy, 0, id); if (!m.hits.length) w.moveTo(id, p[0] + dx, p[1] + dy); return m; };
  mustCatch('닿으면 서 버리는 걷기는 같은 검사가 잡아요', !slides(g).ok);
}

// 5. 그리기: 바닥 먼저, mareumo의 순서대로, 물체마다 제 그림을 drawAt 자리에
{
  const spots = [scene.start, [2.2, 2.2], [7.75, 3.5], [1.75, 7.75], [5.5, 4.4], [10.5, 6], [3.2, 7.4], [6.9, 7.7]];
  let bad = null, n = 0;
  for (const s of spots) for (const flip of [false, true]) for (const whole of [false, true]) { const g = fresh({ at: s, flip }); settle(g, 2); const d = drawnRight(g, { whole }); n++; if (d.problems.length) bad ??= `자리 ${s}: ${d.problems[0]}`; }
  check(`그린 그림, 자리, 차례, 좌우가 모두 맞아요 (${n}화면)`, !bad, bad ?? '');
  const g = fresh({ at: scene.start }); settle(g, 2);
  const want = g.world.order().order, anchorY = id => g.world.drawAt(id).y + (id === HERO ? list[HERO].anchor : list[scene.objects.find(o => o.id === id).prop].anchor)[1];
  const ySorted = record(g, { sort: order => [...order].sort((a, b) => anchorY(a) - anchorY(b) || (a < b ? -1 : 1)) }).calls.slice(1).map(c => [...g.world.ids()].find(id => { const at = g.world.drawAt(id), p = record(g).toPx(at.x, at.y); return Math.abs(p[0] - c.box[0]) < 0.51 && Math.abs(p[1] - c.box[1]) < 0.51 && (id === HERO) === (c.img === heroImg); }));
  mustCatch('앞 꼭짓점의 화면 Y로 정렬해 그리면 순서가 달라요 (쌓은 상자에서)', ySorted.join() !== want.join() && ySorted.indexOf('상자4') < ySorted.indexOf('상자3'), `(상자4가 상자3보다 먼저 그려짐)`);
  // 틀린 예: 그리는 코드가 상자를 40px 옆에 그리거나, 집 자리에 다른 그림을 그리는 경우 (그리기 함수를 바꿔치기해서 흉내 내요)
  const crate = images[list.crate.file], house = images[list.house.file];
  mustCatch('상자를 40px 옆에 그리면 같은 검사가 잡아요', drawnRight(g, { tamper: (img, x, y) => (img === crate ? [img, x + 40, y] : [img, x, y]) }).problems.length > 0);
  mustCatch('집 자리에 상자 그림을 그리면 같은 검사가 잡아요', drawnRight(g, { tamper: (img, x, y) => (img === house ? [crate, x, y] : [img, x, y]) }).problems.length > 0);
  mustCatch('바닥 자리에 다른 그림을 그리면 같은 검사가 잡아요', drawnRight(g, { tamper: (img, x, y) => (img.width === (mx + my) * g.world.grid.W / 2 ? [crate, x, y] : [img, x, y]) }).problems.length > 0);
}

// 6. 화면에 실제로 찍힌 점: 바닥이 깔렸는가, 카메라가 캐릭터를 따라가는가
{
  const g = fresh({ at: [10.8, 9] }); settle(g, 2);
  const r = record(g), px = (x, y) => { const d = r.ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data; return [d[0], d[1], d[2]]; };
  const [hx, hy] = g.heroOnScreen(), feet = r.toPx(hx, hy), ground = px(feet[0] + 150, feet[1]), isGrass = c => c[1] > c[0] + 15 && c[1] > c[2] + 15;
  check('캐릭터 옆 빈 땅의 점이 풀색이에요 (바닥이 깔림)', isGrass(ground), `색 ${ground}`);
  mustCatch('지도 밖의 점은 풀색이 아니에요 (같은 검사)', !isGrass(px(5, 5)), `(색 ${px(5, 5)})`);
  const hero = r.calls.find(c => c.img === heroImg), cx = (hero.box[0] + hero.box[2]) / 2, cy = (hero.box[1] + hero.box[3]) / 2;
  check('가까이 볼 때 캐릭터가 화면 가운데에 있어요', Math.abs(cx - r.W / 2) < heroImg.width * r.scale && Math.abs(cy - r.H / 2) < heroImg.height * r.scale / 2, `그림 가운데 (${cx.toFixed(0)}, ${cy.toFixed(0)}), 화면 ${r.W}×${r.H}`);
  run(g, -1, 0, 1); const r2 = record(g), hero2 = r2.calls.find(c => c.img === heroImg);
  check('걸어간 뒤에도 화면 가운데에 있어요 (카메라가 따라감)', Math.abs((hero2.box[0] + hero2.box[2]) / 2 - r2.W / 2) < heroImg.width * r2.scale);
  const rw = record(g, { whole: true }), corners = [[0, 0], [mx, 0], [mx, my], [0, my]].map(([x, y]) => rw.toPx(...toScreen(g.world.grid, x, y, 0)));
  check('전체 보기에서 지도의 네 꼭짓점이 모두 화면 안에 있어요', corners.every(([x, y]) => x >= 0 && y >= 0 && x <= rw.W && y <= rw.H));
  const rl = record(g, { whole: true, w: 915, h: 412 }), cl = [[0, 0], [mx, 0], [mx, my], [0, my]].map(([x, y]) => rl.toPx(...toScreen(g.world.grid, x, y, 0)));
  check('가로 화면의 전체 보기에서도 그래요', cl.every(([x, y]) => x >= 0 && y >= 0 && x <= rl.W && y <= rl.H));
}

// 7. 가림: 담 뒤에 서면 담이 흐리게 그려지고, 걸어 나오면 돌아오는가 (라8)
{
  const alphaOfThing = (g, id) => { const d = drawnRight(g); return d.r.calls[1 + d.want.indexOf(id)].alpha; };
  const g = fresh({ at: [7.75, 5.5] }); settle(g);
  const hid = g.state.hiding.map(h => `${h.id} ${(h.share * 100).toFixed(0)}%`), a = alphaOfThing(g, '담2');
  check('담 뒤(7.75, 5.5)에 서면 담2가 불투명도 0.4로 그려져요', Math.abs(a - FADE_ALPHA) < 1e-6 && alphaOfThing(g, '집') === 1, `그린 불투명도 ${a}, 가리는 것: ${hid}`);
  run(g, ...pushFor(-1, 0), 1.2); settle(g);   // 담에서 멀어지는 쪽으로 걸어 나와요
  const after = alphaOfThing(g, '담2');
  check('같은 게임에서 걸어 나오면 담2가 다시 또렷해져요 (가림을 다시 잼)', after === 1 && !g.state.hiding.some(h => h.id === '담2'), `자리 ${g.snapshot().at.map(v => v.toFixed(2))}, 불투명도 ${after}`);
  const front = fresh({ at: [9.5, 5.5] }); settle(front);
  mustCatch('담 앞(9.5, 5.5)에 서면 "담2가 흐리다"는 검사가 거짓이에요', Math.abs(alphaOfThing(front, '담2') - FADE_ALPHA) > 1e-6);
  // 지붕과 굴뚝은 상자 밖으로 나온 그림이에요. 상자로만 재면 덜 가려진 것으로 나오는지 견줘요
  const blind = (w, h) => { const c = createCanvas(w, h), real = c.getContext.bind(c); c.getContext = (t) => { const x = real(t); x.getImageData = () => { throw new Error('막힘'); }; return x; }; return c; };
  const byPx = fresh({ at: scene.start }), byBox = fresh({ at: scene.start }, props, blind); settle(byBox, 2);
  check('브라우저가 그림의 점 읽기를 막아도 장면이 열리고, 가림을 상자로 재요', byBox.byPixels() === false && byPx.byPixels() === true && drawnRight(byBox).problems.length === 0);
  // 참고: 걸을 수 있는 자리를 0.25칸 간격으로 세워 보고, 그림의 점으로 잰 것과 상자로 잰 것이 가장 크게 갈리는 자리를 적어요
  let worst = { gap: -1 };
  for (let x = 0.25; x < mx; x += 0.25) for (let y = 0.25; y < my; y += 0.25) {
    if (insideBox([x, y])) continue;
    byPx.world.moveTo(HERO, x - body[0] / 2, y - body[1] / 2); byBox.world.moveTo(HERO, x - body[0] / 2, y - body[1] / 2);
    const a = byPx.world.hiders(HERO).visible, b = byBox.world.hiders(HERO).visible;
    if (Math.abs(a - b) > worst.gap) worst = { gap: Math.abs(a - b), at: [x, y], px: a, box: b };
  }
  console.log(`      참고: (${worst.at})에 서면 캐릭터가 보이는 비율이 그림의 점으로는 ${(worst.px * 100).toFixed(0)}%, 상자로는 ${(worst.box * 100).toFixed(0)}%로 가장 크게 갈려요`);
}

// 8. 걸을 때의 흔들림: 걷는 동안만, 위로만, 화면 3 CSS px까지. 멈추거나 '움직임 줄이기'면 없음
{
  const g = fresh({ at: [10.8, 9] }), ratio = 2.625, lifts = [];
  for (let i = 0; i < 40; i++) { g.update(1 / 60, 0, 1); const r = record(g, { still: false }), c = r.calls.find(k => k.img === heroImg), at = g.world.drawAt(HERO); lifts.push((r.toPx(at.x, at.y)[1] - c.box[1]) / ratio); }
  const max = Math.max(...lifts), min = Math.min(...lifts);
  check('걷는 동안 캐릭터가 위로 0~3 CSS px 흔들려요', min >= -0.01 && max > 2 && max <= 3.01, `가장 클 때 ${max.toFixed(2)}px`);
  const r = record(g, { still: true }), c = r.calls.find(k => k.img === heroImg), at = g.world.drawAt(HERO);
  check("'움직임 줄이기'를 켠 기기에서는 흔들리지 않아요", Math.abs(r.toPx(at.x, at.y)[1] - c.box[1]) < 0.01);
}

// 9. 발이 선 자리에 닿는가: 화면에 그려진 캐릭터의 두 발 가운데가 몸 상자의 바닥 가운데와 같아야 해요.
//    기준점을 그렇게 정했으니 정의상 같아야 하고, 어긋남은 기준점과 그릴 자리를 정수로 맞춘 만큼(각 0.5px, 합쳐 1px)까지예요
const feetOfPicture = (() => {
  const c = createCanvas(heroImg.width, heroImg.height), x = c.getContext('2d'); x.drawImage(heroImg, 0, 0);
  const d = x.getImageData(0, 0, heroImg.width, heroImg.height).data, runs = (y) => { const out = []; for (let i = 0; i < heroImg.width; i++) if (d[(y * heroImg.width + i) * 4 + 3] > 128) { if (out.length && out.at(-1)[1] === i - 1) out.at(-1)[1] = i; else out.push([i, i]); } return out; };
  let low = heroImg.height - 1; while (!runs(low).length) low--;
  const first = runs(low)[0], lowX = (first[0] + first[1] + 1) / 2; let y = low; while (runs(y).length < 2) y--;
  const other = runs(y).sort((p, q) => Math.abs((q[0] + q[1] + 1) / 2 - lowX) - Math.abs((p[0] + p[1] + 1) / 2 - lowX))[0];
  return [(lowX + (other[0] + other[1] + 1) / 2) / 2, (low + 1 + y + 1) / 2];   // 그림 안에서 두 발 가운데
})();
function feetOff(game, opt) {
  const r = record(game, opt), c = r.calls.find(k => k.img === heroImg), [hx, hy] = game.heroOnScreen(), want = r.toPx(hx, hy);
  const x = c.flipped ? c.box[2] - feetOfPicture[0] * r.scale : c.box[0] + feetOfPicture[0] * r.scale, y = c.box[1] + feetOfPicture[1] * r.scale;
  const dx = (x - want[0]) / r.scale, dy = (y - want[1]) / r.scale;   // 장면 px
  return { dx, dy, ok: Math.abs(dx) <= 1.01 && Math.abs(dy) <= 1.01 };
}
{
  const a = feetOff(fresh({ at: scene.start })), b = feetOff(fresh({ at: scene.start, flip: true })), w = fresh({ at: [10.8, 9] }); run(w, -1, 0, 0.5); const c = feetOff(w);
  check('그려진 캐릭터의 두 발 가운데가 선 자리와 같아요 (바로, 뒤집어서, 왼쪽으로 걸은 뒤)', a.ok && b.ok && c.ok, [a, b, c].map(v => `가로 ${v.dx.toFixed(2)}px 세로 ${v.dy.toFixed(2)}px`).join(' / '));
  const wrong = structuredClone(props); wrong.props[HERO].anchor = [0, 0];
  mustCatch('기준점을 그림의 왼쪽 위로 잘못 적으면 발이 떠요', !feetOff(fresh({ at: scene.start }, wrong)).ok);
  const off = structuredClone(props); off.props[HERO].anchor = [heroImg.width - list[HERO].anchor[0], list[HERO].anchor[1]];
  const m = feetOff(fresh({ at: scene.start }, off));
  mustCatch('뒤집은 기준점을 안 뒤집은 그림에 쓰면 발이 어긋나요', !m.ok, `(가로 ${m.dx.toFixed(1)}px)`);
  const f = fresh({ at: scene.start, flip: true }); settle(f, 2); f.state.flip = false;   // 세계에는 뒤집힌 기준점이 들어 있는데 그릴 때만 안 뒤집는 경우
  const n = feetOff(f);
  mustCatch('뒤집힌 캐릭터를 안 뒤집고 그리면 발이 어긋나요', !n.ok, `(가로 ${n.dx.toFixed(1)}px)`);
}

// 10. 이상한 값 (라13)
{
  const g = fresh({ at: scene.start }), before = g.snapshot().at;
  g.update(NaN, 1, 0); g.update(1 / 60, NaN, 0); g.update(Infinity, 1, 1); g.update(-1, 1, 0);
  check('시간이나 방향에 숫자가 아닌 값이 와도 자리가 그대로예요', before.join() === g.snapshot().at.join());
  const starts = (saved) => { try { return fresh(saved).snapshot().at.join() === scene.start.join(); } catch (e) { return `오류: ${e.message}`; } };
  check('저장된 자리가 없거나(null) 이상하거나, 지도 밖이거나, 집 속이면 시작 자리에서 시작해요', [null, undefined, {}, { at: [NaN, 3] }, { at: 'x' }, { at: [500, 500] }, { at: [3.5, 3.5] }].every(s => starts(s) === true), [null, { at: [3.5, 3.5] }].map(starts).join(', '));
  mustCatch('멀쩡한 저장 자리는 시작 자리로 바뀌지 않아요 (같은 검사)', starts({ at: [10.8, 9] }) === false);
  const bad = structuredClone(props); bad.props[HERO].boxes[0].size = [0.5, 0.5, 1.5];
  let threw = ''; try { fresh({}, bad); } catch (e) { threw = e.message; }
  mustCatch('캐릭터의 몸 크기가 물체 정보와 장면에서 다르면 열 때 알려요', threw.includes('몸 크기'));
}

// 11. 화면 찍기 (휴대폰 세로 412×915 CSS px, 픽셀 비율 2.625). 눈으로 볼 것이라 판정은 없어요
async function shot(name, saved, { walk, ...opt } = {}) {
  const g = fresh(saved); if (walk) run(g, walk[0], walk[1], walk[2]); settle(g, 40);
  await writeFile(path.join(out, name), await record(g, opt).canvas.encode('png'));
}
await shot('1_시작.png', { at: scene.start });
await shot('2_전체_검사선.png', { at: scene.start }, { whole: true, overlay: true });
await shot('3_담_뒤.png', { at: [7.75, 3.5] });
await shot('4_집_뒤_검사선.png', { at: [3.75, 2.6] }, { overlay: true });
await shot('5_문_앞_뒤집힘.png', { at: [5.5, 4.4], flip: true });
await shot('6_가로_화면.png', { at: [3.2, 7.2] }, { w: 915, h: 412 });
await shot('7_쌓은_상자_뒤.png', { at: [1.75, 7.7] });
await shot('8_가로_전체.png', { at: scene.start }, { w: 915, h: 412, whole: true });

console.log(failed ? `\n실패 ${failed}개` : '\n모두 통과');
process.exit(failed ? 1 : 0);

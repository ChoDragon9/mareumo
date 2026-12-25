// mareumo order 장면.json --out 폴더
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { planCuts, type Cut } from '../core/cut.ts';
import { checkOrder, drawAll } from '../core/order-check.ts';
import type { BadSpot } from '../core/walk-in.ts';
import { writeCutScene } from '../io/cut-files.ts';
import { orderPicture } from '../io/order-picture.ts';
import { writePng } from '../io/png.ts';
import { describeGrid, loadScene, type SceneObject } from '../io/scene.ts';
import { layerClashes, loadAny, writeTiled } from '../io/tiled.ts';
import { list, type Outcome } from '../report.ts';

export function orderCommand(file: string, out: string | null): Outcome {
  const scene = loadAny(file), tiled = 'tiled' in scene ? scene.tiled : null, g = scene.grid, r = checkOrder(g, scene.objects, scene.walker?.size), text: string[] = [], n = scene.objects.length;
  const badSpots = r.walk?.bad ?? [], groups = groupSpots(badSpots), plan = r.knots.length || badSpots.length ? planCuts(g, scene.objects, r.knots, r.walk ?? undefined) : null;
  const clashes = tiled && r.order ? layerClashes(tiled, r.pairs) : [], verdict = clashes.length ? '불합격' as const : r.verdict;
  if (clashes.length && r.verdict !== '불합격') text.push(`불합격: 층이 나뉘어 있어서 앞뒤를 맞출 수 없는 쌍이 ${clashes.length}개 있어요.`);
  else if (r.verdict === '합격') text.push(`합격: 물체 ${n}개를 아래 순서로 그리면 앞뒤가 모두 맞아요.`);
  else if (r.verdict === '확인 필요') text.push(`확인 필요: 순서는 풀렸지만 앞뒤를 정할 수 없는 곳이 ${r.unsure.length + r.flatTies.length}곳 있어요.`);
  else text.push(`불합격: ${[r.knots.length ? `어떤 순서로도 그릴 수 없는 묶음이 ${r.knots.length}개` : '', r.overlaps.length ? `서로 파고든 쌍이 ${r.overlaps.length}개` : '', badSpots.length ? `사람이 서면 그릴 수 없게 되는 자리가 ${groups.length}곳` : ''].filter(Boolean).join(', ')} 있어요.`);
  if (clashes.length) text.push('', '층 때문에 뒤집히는 쌍 (Tiled는 층을 통째로 그려요. 두 물체를 같은 층에 두어 주세요)', ...list(clashes, c => `- ${c.front.id}("${c.front.layer}" 층)이(가) 앞이어야 하는데, ${c.back.id}("${c.back.layer}" 층)이(가) 나중에 그려져요`));
  for (const [i, k] of r.knots.entries()) text.push('', `물고 물린 묶음 ${i + 1}: ${k.join(', ')}`, ...list(r.pairs.filter(p => k.includes(p.back) && k.includes(p.front)), p => `- 앞: ${p.front}, 뒤: ${p.back}`));
  if (groups.length) text.push('', `사람(${r.walk!.size.join('×')}칸)이 서면 물체의 앞이면서 뒤가 되는 자리`, ...list(groups, s => `- ${s.with.join(', ')}: 넓이 ${round(s.area)}칸 (예: 사람의 가운데가 x ${round(s.at[0])}, y ${round(s.at[1])}칸일 때)`));
  if (plan) {
    text.push('', '이렇게 자르면 풀려요', ...list(plan.cuts, c => `- ${sayCut(c, scene.objects, plan.pieces.filter(p => p.owner === c.owner).length)}`));
    text.push(out ? '- 자른 장면을 cut 폴더의 cut.json에 저장했어요. 그 파일로 다시 돌리면 순서가 나와요' : '- --out 폴더를 적으면 자른 장면과 그림을 저장해 드려요');
  }
  if (r.overlaps.length) text.push('', '파고든 쌍 (자리를 옮기거나 상자를 줄여 주세요)', ...list(r.overlaps, ([a, b]) => `- ${a}, ${b}`));
  if (r.flatTies.length) text.push('', '같은 높이에 겹쳐 깔린 납작한 그림 (위에 깔 것의 z를 0.01 올려 주세요)', ...list(r.flatTies, ([a, b]) => `- ${a}, ${b}`));
  if (r.unsure.length) text.push('', '상자로는 앞뒤를 알 수 없는 곳 (상자를 키우거나 그림을 나눠 주세요)', ...list(r.unsure, u => `- ${u.a}, ${u.b}: ${u.pixels}픽셀 겹침 (상자 밖으로 나온 그림: ${u.from.join(', ')})`));
  if (r.order) text.push('', `그리는 순서 (뒤에서 앞으로): ${n <= 40 ? r.order.join(' → ') : `${r.order.slice(0, 12).join(' → ')} → … (모두 ${n}개는 order.json에)`}`);

  const notes: string[] = [];
  if (r.order) notes.push(...(r.yFlips.length
    ? [`알림: 엔진 기본 정렬(앞 꼭짓점의 화면 Y)로 그리면 ${r.yFlips.length}쌍이 뒤집혀요.`, ...list(r.yFlips, f => `- 앞: ${f.front} (Y ${+f.frontY.toFixed(1)}), 뒤: ${f.back} (Y ${+f.backY.toFixed(1)})${f.tie ? '. Y가 같아서 순서를 장담할 수 없어요' : ''}`)]
    : ['알림: 이 장면은 엔진 기본 정렬(앞 꼭짓점의 화면 Y)로도 앞뒤가 맞아요.']), ...(r.floor.length ? [`알림: 엔진 정렬과 견줄 때 바닥은 뺐어요. 바닥으로 본 것: ${r.floor.slice(0, 6).join(', ')}${r.floor.length > 6 ? ` 등 ${r.floor.length}개` : ''}`] : []));
  if (r.softPixels) notes.push(`알림: 부드러운 가장자리 때문에 상자 밖 1px 안에서만 겹치거나 거의 투명한 점 ${r.softPixels}개는 세지 않았어요.`);
  const outside = r.outside.filter(o => o.pixels);
  if (outside.length) notes.push('알림: 상자의 화면 윤곽 밖으로 나온 그림이 있어요. 비율이 크면 상자 크기나 anchor를 잘못 적었을 수 있어요.', ...list([...outside].sort((a, b) => b.percent - a.percent), o => `- ${o.id}: ${o.pixels}픽셀 (그림의 ${o.percent}%)`));
  notes.push(r.walk ? `알림: 걸어 들어가는 검사는 앞뒤가 바뀔 수 있는 선으로 바닥을 나눠 ${r.walk.checked}조각을 모두 봤어요.` : '알림: 걸어 들어가는 검사는 하지 않았어요. ' + (tiled ? '지도 속성 walker에 "0.5x0.5x1.5"처럼 사람 크기를 적으면 해요.' : '장면에 "walker": {"size": [0.5, 0.5, 1.5]}처럼 사람 크기를 적으면 해요.'));
  notes.push(...scene.notes.map(s => `알림: ${s}`));
  if (r.drawn.huge) notes.push(`알림: 장면이 화면에서 ${r.drawn.view.w}×${r.drawn.view.h}px이라 그림은 건너뛰었어요. at에 픽셀을 적지 않았는지 봐 주세요. at과 boxes의 단위는 칸이에요.`);
  if (r.diffPixels) notes.push(`알림: 순서대로 그린 그림이 참값과 ${r.diffPixels}픽셀 달라요. mareumo의 버그일 수 있으니 이 장면 파일을 알려 주세요.`);

  const files: string[] = []; let labels: Record<string, string> = {}, newMap: string | null = null;
  if (out) {
    mkdirSync(out, { recursive: true }); files.push(join(out, 'order.json')); if (!r.drawn.huge) files.push(join(out, 'order.png'));
    let after: Parameters<typeof orderPicture>[3];
    if (plan) {
      files.push(...writeCutScene(scene, plan, join(out, 'cut')));
      const made = loadScene(join(out, 'cut', 'cut.json')).objects; if (!r.drawn.huge) after = { order: plan.order, drawn: drawAll(g, made, id => plan.pieces.find(p => p.id === id)?.owner ?? id) };
    }
    if (tiled && r.order && !clashes.length) { const w = writeTiled(scene as Parameters<typeof writeTiled>[0], r.order, out); files.push(...w.files); newMap = w.path; text.push('', `순서를 고친 지도: ${w.path}. 물체의 순서와 층의 그리기 순서(draworder)만 바꿨고 원본은 그대로예요`); notes.push(...w.notes.map(s => `알림: ${s}`)); }
    if (!r.drawn.huge) { const pic = orderPicture(g, scene.objects, r, after); labels = pic.labels; writePng(join(out, 'order.png'), pic.image); }
    const numbered = Object.entries(labels).filter(([id, label]) => !label.includes(id));
    const say = (v: [string, string][]) => v.map(([id, label]) => `${label} = ${id}`).join(', '), isPiece = (id: string) => plan?.pieces.some(p => p.id === id), first = numbered.filter(([id]) => !isPiece(id)), later = numbered.filter(([id]) => isPiece(id));
    if (numbered.length > 40) text.push('', '그림의 번호가 무엇인지는 order.json의 labels에 있어요'); else if (numbered.length) text.push('', ...(first.length ? [`그림의 번호: ${say(first)}`] : []), ...(later.length ? [`자른 뒤 그림의 번호: ${say(later)}`] : []));
  }
  const json = {
    tool: 'mareumo order', verdict, scene: file, grid: { ...g, about: describeGrid(g) },
    order: r.order, index: r.order ? Object.fromEntries(r.order.map((id, i) => [id, i])) : null,
    knots: r.knots, overlaps: r.overlaps, flatTies: r.flatTies, unsure: r.unsure, softPixels: r.softPixels, outside: r.outside, walk: r.walk, cut: plan, ySortFlips: r.order ? r.yFlips : [], floor: r.floor, pairs: r.pairs, diffPixels: r.diffPixels, labels, notes: scene.notes,
    ...(tiled ? { tiled: { newMap, layerClashes: clashes, layers: tiled.layers, objects: [...tiled.objects.values()], skipped: tiled.skipped } } : {}),
  };
  if (out) writeFileSync(join(out, 'order.json'), JSON.stringify(json, null, 2));
  return { verdict, text: [...text, '', ...notes], json, files };
}

const round = (v: number) => +v.toFixed(3);

/** 같은 물체들과 물리는 조각을 하나로 묶고, 가장 넓은 조각을 예로 들어요. */
function groupSpots(bad: BadSpot[]): { with: string[]; area: number; at: [number, number]; best: number }[] {
  const m = new Map<string, { with: string[]; area: number; at: [number, number]; best: number }>();
  for (const b of bad) { const k = b.with.join('\0'), g = m.get(k); if (!g) m.set(k, { with: b.with, area: b.area, at: b.at, best: b.area }); else { g.area += b.area; if (b.area > g.best) { g.best = b.area; g.at = b.at; } } }
  return [...m.values()].sort((a, b) => b.area - a.area);
}

function sayCut(c: Cut, objects: SceneObject[], pieces: number): string {
  if (c.kind === 'boxes') return `${c.owner}: 나눠 적은 상자를 떼어 그림 ${pieces}장으로 나눠요`;
  const k = { x: 0, y: 1, z: 2 }[c.axis!], at = objects.find(o => o.id === c.owner)!.at[k], where = { x: 'x(오른쪽 아래)', y: 'y(왼쪽 아래)', z: '높이' }[c.axis!];
  return `${c.owner}: ${where} ${round(c.at!)}칸 자리에서 잘라요 (물체 안에서는 ${round(c.at! - at)}칸)`;
}

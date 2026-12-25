// mareumo order 장면.json --out 폴더
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { planCuts, type Cut } from '../core/cut.ts';
import { checkOrder, drawAll, type Placed } from '../core/order-check.ts';
import { writeCutScene } from '../io/cut-files.ts';
import { orderPicture } from '../io/order-picture.ts';
import { writePng } from '../io/png.ts';
import { describeGrid, loadScene } from '../io/scene.ts';
import { list, type Outcome } from '../report.ts';

export function orderCommand(file: string, out: string | null): Outcome {
  const scene = loadScene(file), g = scene.grid, r = checkOrder(g, scene.objects), text: string[] = [], n = scene.objects.length;
  const plan = r.knots.length ? planCuts(g, scene.objects, r.knots) : null;
  if (r.verdict === '합격') text.push(`합격: 물체 ${n}개를 아래 순서로 그리면 앞뒤가 모두 맞아요.`);
  else if (r.verdict === '확인 필요') text.push(`확인 필요: 순서는 풀렸지만, 상자 밖으로 나온 그림이 다른 물체와 겹치는 곳이 ${r.unsure.length}곳 있어요.`);
  else text.push(`불합격: ${[r.knots.length ? `어떤 순서로도 그릴 수 없는 묶음이 ${r.knots.length}개` : '', r.overlaps.length ? `서로 파고든 쌍이 ${r.overlaps.length}개` : ''].filter(Boolean).join(', ')} 있어요.`);
  for (const [i, k] of r.knots.entries()) {
    text.push(``, `물고 물린 묶음 ${i + 1}: ${k.join(', ')}`);
    const inside = r.pairs.filter(p => k.includes(p.back) && k.includes(p.front));
    for (const p of inside.slice(0, 12)) text.push(`- 앞: ${p.front}, 뒤: ${p.back}`);
    if (inside.length > 12) text.push(`- 그 밖에 ${inside.length - 12}쌍`);
  }
  if (plan) {
    text.push('', '이렇게 자르면 풀려요', ...list(plan.cuts, c => `- ${sayCut(c, scene.objects, plan.pieces.filter(p => p.owner === c.owner).length)}`));
    text.push(out ? '- 자른 장면을 cut.json에 저장했어요. 그 파일로 다시 돌리면 순서가 나와요' : '- --out 폴더를 적으면 자른 장면과 그림을 저장해 드려요');
  }
  if (r.overlaps.length) text.push(``, '파고든 쌍 (자리를 옮기거나 상자를 줄여 주세요)', ...list(r.overlaps, ([a, b]) => `- ${a} 와 ${b}`));
  if (r.unsure.length) text.push(``, '상자로는 앞뒤를 알 수 없는 곳 (상자를 키우거나 그림을 나눠 주세요)', ...list(r.unsure, u => `- ${u.a} 와 ${u.b}: ${u.pixels}픽셀 (상자 밖으로 나온 그림: ${u.from.join(', ')})`));
  if (r.order) text.push(``, `그리는 순서 (뒤에서 앞으로): ${n <= 40 ? r.order.join(' → ') : `${r.order.slice(0, 12).join(' → ')} → … (모두 ${n}개는 order.json에)`}`);
  if (r.order) text.push('', ...(r.yFlips.length
    ? [`알림: 엔진 기본 정렬(앞 꼭짓점의 화면 Y)로 그리면 ${r.yFlips.length}쌍이 뒤집혀요.`, ...list(r.yFlips, f => `- 앞: ${f.front} (Y ${+f.frontY.toFixed(1)}), 뒤: ${f.back} (Y ${+f.backY.toFixed(1)})${f.tie ? '. Y가 같아서 순서를 장담할 수 없어요' : ''}`)]
    : ['알림: 이 장면은 엔진 기본 정렬(앞 꼭짓점의 화면 Y)로도 앞뒤가 맞아요.']));
  if (scene.notes.length) text.push(...(r.order ? [] : ['']), ...scene.notes.map(s => `알림: ${s}`));
  if (r.diffPixels) text.push(`알림: 순서대로 그린 그림이 참값과 ${r.diffPixels}픽셀 달라요. mareumo의 버그일 수 있으니 이 장면 파일을 알려 주세요.`);

  const { drawn, ...data } = r;
  const json = {
    tool: 'mareumo order', verdict: r.verdict, scene: file, grid: { ...g, about: describeGrid(g) },
    order: r.order, index: r.order ? Object.fromEntries(r.order.map((id, i) => [id, i])) : null,
    knots: r.knots, overlaps: r.overlaps, unsure: r.unsure, cut: plan, ySortFlips: r.yFlips, pairs: r.pairs, diffPixels: data.diffPixels, notes: scene.notes,
  };
  const files: string[] = [];
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'order.json'), JSON.stringify(json, null, 2)); files.push(join(out, 'order.json'), join(out, 'order.png'));
    let after: Parameters<typeof orderPicture>[3];
    if (plan) {
      files.push(...writeCutScene(scene, plan, join(out, 'cut')));
      const made = loadScene(join(out, 'cut', 'cut.json')).objects; after = { order: plan.order, drawn: drawAll(g, made as Placed[], id => plan.pieces.find(p => p.id === id)?.owner ?? id) };
    }
    writePng(join(out, 'order.png'), orderPicture(g, scene.objects, r, after));
  }
  return { verdict: r.verdict, text, json, files };
}

function sayCut(c: Cut, objects: { id: string; at: number[] }[], pieces: number): string {
  if (c.kind === 'boxes') return `${c.owner}: 나눠 적은 상자를 떼어 그림 ${pieces}장으로 나눠요`;
  const k = { x: 0, y: 1, z: 2 }[c.axis!], at = objects.find(o => o.id === c.owner)!.at[k], where = { x: 'x(오른쪽 아래)', y: 'y(왼쪽 아래)', z: '높이' }[c.axis!];
  return `${c.owner}: ${where} ${+c.at!.toFixed(3)}칸 자리에서 잘라요 (물체 안에서는 ${+(c.at! - at).toFixed(3)}칸)`;
}

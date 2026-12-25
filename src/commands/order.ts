// mareumo order 장면.json --out 폴더
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkOrder } from '../core/order-check.ts';
import { orderPicture } from '../io/order-picture.ts';
import { writePng } from '../io/png.ts';
import { describeGrid, loadScene } from '../io/scene.ts';
import { list, type Outcome } from '../report.ts';

export function orderCommand(file: string, out: string | null): Outcome {
  const scene = loadScene(file), g = scene.grid, r = checkOrder(g, scene.objects), text: string[] = [], n = scene.objects.length;
  if (r.verdict === '합격') text.push(`합격: 물체 ${n}개를 아래 순서로 그리면 앞뒤가 모두 맞아요.`);
  else if (r.verdict === '확인 필요') text.push(`확인 필요: 순서는 풀렸지만, 상자 밖으로 나온 그림이 다른 물체와 겹치는 곳이 ${r.unsure.length}곳 있어요.`);
  else text.push(`불합격: ${[r.knots.length ? `어떤 순서로도 그릴 수 없는 묶음이 ${r.knots.length}개` : '', r.overlaps.length ? `서로 파고든 쌍이 ${r.overlaps.length}개` : ''].filter(Boolean).join(', ')} 있어요.`);
  for (const [i, k] of r.knots.entries()) {
    text.push(``, `물고 물린 묶음 ${i + 1}: ${k.join(', ')}`);
    const inside = r.pairs.filter(p => k.includes(p.back) && k.includes(p.front));
    for (const p of inside.slice(0, 12)) text.push(`- 앞: ${p.front}, 뒤: ${p.back}`);
    if (inside.length > 12) text.push(`- 그 밖에 ${inside.length - 12}쌍`);
  }
  if (r.overlaps.length) text.push(``, '파고든 쌍 (자리를 옮기거나 상자를 줄여 주세요)', ...list(r.overlaps, ([a, b]) => `- ${a} 와 ${b}`));
  if (r.unsure.length) text.push(``, '상자로는 앞뒤를 알 수 없는 곳 (상자를 키우거나 그림을 나눠 주세요)', ...list(r.unsure, u => `- ${u.a} 와 ${u.b}: ${u.pixels}픽셀 (상자 밖으로 나온 그림: ${u.from.join(', ')})`));
  if (r.order) text.push(``, `그리는 순서 (뒤에서 앞으로): ${n <= 40 ? r.order.join(' → ') : `${r.order.slice(0, 12).join(' → ')} → … (모두 ${n}개는 order.json에)`}`);
  text.push('');
  if (r.order) text.push(...(r.yFlips.length
    ? [`알림: 엔진 기본 정렬(앞 꼭짓점의 화면 Y)로 그리면 ${r.yFlips.length}쌍이 뒤집혀요.`, ...list(r.yFlips, f => `- 앞: ${f.front} (Y ${+f.frontY.toFixed(1)}), 뒤: ${f.back} (Y ${+f.backY.toFixed(1)})${f.tie ? '. Y가 같아서 순서를 장담할 수 없어요' : ''}`)]
    : ['알림: 이 장면은 엔진 기본 정렬(앞 꼭짓점의 화면 Y)로도 앞뒤가 맞아요.']));
  for (const s of scene.notes) text.push(`알림: ${s}`);
  if (r.diffPixels) text.push(`알림: 순서대로 그린 그림이 참값과 ${r.diffPixels}픽셀 달라요. mareumo의 버그일 수 있으니 이 장면 파일을 알려 주세요.`);

  const { drawn, ...data } = r;
  const json = {
    tool: 'mareumo order', verdict: r.verdict, scene: file, grid: { ...g, about: describeGrid(g) },
    order: r.order, index: r.order ? Object.fromEntries(r.order.map((id, i) => [id, i])) : null,
    knots: r.knots, overlaps: r.overlaps, unsure: r.unsure, ySortFlips: r.yFlips, pairs: r.pairs, diffPixels: data.diffPixels, notes: scene.notes,
  };
  const files: string[] = [];
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'order.json'), JSON.stringify(json, null, 2)); writePng(join(out, 'order.png'), orderPicture(g, scene.objects, r));
    files.push(join(out, 'order.json'), join(out, 'order.png'));
  }
  return { verdict: r.verdict, text, json, files };
}

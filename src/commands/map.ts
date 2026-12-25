// mareumo map 장면.json --out 폴더
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkMap, type MapInput } from '../core/map-check.ts';
import { solveOrder } from '../core/order.ts';
import { mapPicture } from '../io/map-picture.ts';
import { writePng } from '../io/png.ts';
import { describeGrid, InputError, type Scene } from '../io/scene.ts';
import { loadAny, type TiledScene } from '../io/tiled.ts';
import { list, type Outcome } from '../report.ts';

const n2 = (v: number) => +v.toFixed(2), spot = (p: number[]) => `(${p.map(n2).join(', ')})`;

export function mapCommand(file: string, out: string | null, o: { hiders?: string } = {}): Outcome {
  if (o.hiders !== undefined && o.hiders !== 'fade' && o.hiders !== 'solid') throw new InputError([`--hiders는 fade(게임이 가리는 물체를 흐리게 그려요)나 solid(그대로 그려요)여야 해요 (지금 "${o.hiders}")`]);
  return mapOutcome(loadAny(file, true), out, o.hiders as 'fade' | 'solid' | undefined);
}

/** hiders: 명령에 적은 값. 없으면 장면 파일의 hiders를 써요 */
export function mapOutcome(scene: Scene | TiledScene, out: string | null, hiders?: 'fade' | 'solid'): Outcome {
  const missing: string[] = [], tiled = 'tiled' in scene ? scene.tiled : null;
  if (!scene.map) missing.push('지도의 크기가 없어요. "map": {"size": [20, 20]}처럼 가로와 세로 칸 수를 적어 주세요');
  if (!scene.walker) missing.push(tiled ? '사람의 크기가 없어요. 지도 속성에 walker를 문자열로 더하고 "0.5x0.5x1.5"처럼 적어 주세요' : '사람의 크기가 없어요. "walker": {"size": [0.5, 0.5, 1.5]}처럼 적어 주세요');
  if (!scene.start) missing.push(tiled ? '시작 자리가 없어요. 물체 층에 점을 놓고 이름을 start로 적어 주세요' : '시작 자리가 없어요. "start": [2.5, 2.5]처럼 사람이 선 자리의 가운데를 적어 주세요');
  if (missing.length) throw new InputError(missing);
  const fade = (hiders ?? scene.hiders) === 'fade', m: MapInput = { grid: scene.grid, objects: scene.objects, size: scene.map!.size, walker: scene.walker!.size, start: scene.start!, targets: scene.targets, ...(tiled?.walls.length ? { walls: tiled.walls } : {}), fade };
  if (m.size[0] * m.size[1] > 250000) throw new InputError([`지도가 ${m.size.join('×')}칸이라 너무 커요. 픽셀이 아니라 칸 수를 적었는지 봐 주세요`]);
  const r = checkMap(m), text: string[] = [], bad: string[] = [], look: string[] = [];
  if (r.misplaced.length) bad.push(`막힌 자리나 지도 밖에 놓인 것이 ${r.misplaced.length}개`); if (r.unreachable.length) bad.push(`시작에서 갈 수 없는 목표가 ${r.unreachable.length}개`); if (r.broken.length) bad.push(`서면 앞뒤가 깨지는 자리가 ${r.broken.length}조각`);
  if (r.gaps.length) look.push(`사람보다 좁은 틈이 ${r.gaps.length}곳`); if (!fade && r.hidden.full.length) look.push(`서면 완전히 가려지는 자리가 ${r.hidden.full.length}군데`); if (!fade && r.hiddenTargets.length) look.push(`가려져서 안 보이는 목표가 ${r.hiddenTargets.length}개`);
  const faded = fade && (r.hidden.full.length || r.hiddenTargets.length) ? ` 가려지는 자리가 ${r.hidden.full.length}군데 있지만, 게임이 가리는 물체를 흐리게 그린다고 하셔서 확인 필요로 세지 않았어요.` : '';
  text.push(r.verdict === '합격' ? `합격: 시작에서 목표 ${m.targets.length}개에 모두 갈 수 있고, ${faded ? '끼는 곳이 없어요.' + faded : '끼거나 가려지는 곳이 없어요.'}` : r.verdict === '불합격' ? `불합격: ${bad.join(', ')} 있어요.` : `확인 필요: 목표에는 모두 갈 수 있지만 ${look.join(', ')} 있어요.`);
  if (r.misplaced.length) text.push('', '자리를 옮겨야 하는 것', ...list(r.misplaced, p => `- ${p.id}: ${p.why}${p.by.length ? ` (${p.by.join(', ')}와(과) 겹쳐요)` : ''}${p.over ? `. 사람을 세우면 지도 끝을 ${p.over < 0.01 ? +p.over.toPrecision(1) : n2(p.over)}칸 넘어요` : ''}`));
  if (r.unreachable.length) text.push('', '갈 수 없는 목표 (길을 막은 물체를 옮기거나 문을 넓혀 주세요)', ...list(r.unreachable, id => `- ${id}${r.misplaced.some(p => p.id === id) ? ' (놓인 자리부터 막혔어요)' : ''}`));
  if (r.gaps.length) text.push('', `사람(${m.walker.slice(0, 2).join('×')}칸)보다 좁은 틈 (넓히거나 메워 주세요)`, ...list([...r.gaps].sort((a, b) => b.width - a.width), p => `- ${p.between.join('와(과) ')} 사이: 폭 ${n2(p.width)}칸, ${spot(p.rect.slice(0, 2))}~${spot(p.rect.slice(2))}`));
  if (r.broken.length) text.push('', '서면 앞뒤가 깨지는 자리 (mareumo order로 어디를 자를지 볼 수 있어요)', ...list([...new Map(r.broken.map(b => [b.with.join(', '), b])).values()], b => `- ${b.with.join(', ')} 옆, 예: ${spot(b.at)}`));
  if (r.hiddenTargets.length) text.push('', fade ? '가려지는 목표 (게임이 가리는 물체를 흐리게 그리면 보여요)' : '가려져서 안 보이는 목표 (가리는 물체를 옮기거나 흐리게 그려 주세요. 게임이 흐리게 그리면 장면에 "hiders": "fade"를 적어 주세요)', ...list(r.hiddenTargets, t => `- ${t.id}: ${t.by.join(', ')} 뒤`));
  if (r.hidden.full.length) text.push('', fade ? '서면 완전히 가려지는 자리 (게임이 가리는 물체를 흐리게 그려야 보여요)' : '서면 완전히 가려지는 자리 (벽을 낮추거나, 게임에서 가리는 물체를 흐리게 그려 주세요. 게임이 흐리게 그리면 장면에 "hiders": "fade"를 적거나 --hiders fade를 붙여 주세요)', ...list(r.hidden.full, h => `- ${h.by.join(', ')} 뒤, ${spot(h.at)} 둘레 (잰 자리 ${h.spots}개)`));
  const notes = [`갈 수 있는 넓이는 ${n2(r.reachableArea)}칸이에요. 사람의 가운데가 움직이는 넓이라 바닥보다 좁아요.`];
  if (r.pockets.length) notes.push(`시작에서 못 가는 갇힌 자리가 ${r.pockets.length}군데 있어요. 거기에 적을 놓으면 못 나와요: ${r.pockets.slice(0, 5).map(p => `${spot(p.at)} 둘레 ${n2(p.area)}칸`).join(', ')}${r.pockets.length > 5 ? ' 등' : ''}`);
  notes.push(`가려짐은 ${r.hidden.step}칸 간격으로 ${r.hidden.checked}자리에 사람을 세워 봤어요. 이 간격보다 좁은 자리는 놓칠 수 있어요.${r.hidden.mostly ? ` 절반 넘게 가려지는 자리는 ${r.hidden.mostly}개예요.` : ''}`);
  if (fade) notes.push('가리는 물체를 흐리게 그리는지는 게임 쪽 일이라 이 툴은 확인하지 못해요. 게임 모듈의 hiders가 가리는 물체를 알려 줘요.');
  if (!m.targets.length) notes.push('목표(targets)를 적지 않으셔서 갈 수 있는지는 보지 않았어요.');
  const knots = solveOrder(scene.grid, scene.objects).knots; if (knots.length) notes.push(`사람이 없어도 순서를 못 푸는 물체가 있어요: ${knots.map(k => k.join(', ')).join(' / ')}. mareumo order로 먼저 풀어 주세요.`);
  notes.push(...scene.notes, describeGrid(scene.grid)); text.push('', ...notes.map(s => `알림: ${s}`));
  const { floor: _, verdict, ...rest } = r, json = { tool: 'mareumo map', verdict, hiders: fade ? 'fade' : 'solid', map: m.size, walker: m.walker, start: m.start, targets: m.targets, ...rest, knots, notes: scene.notes }, files: string[] = [];
  if (out) { mkdirSync(out, { recursive: true }); files.push(join(out, 'map.json'), join(out, 'map.png')); writeFileSync(files[0], JSON.stringify(json, null, 2)); writePng(files[1], mapPicture(m, r)); }
  return { verdict: r.verdict, text, json, files };
}

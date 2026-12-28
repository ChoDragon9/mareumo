// mareumo path 길.json [--out 폴더] [--json]
// 그림(px) 위에서 걸을 수 있는 도형 합집합과 막는 원을 받아, 갇힌 섬·좁은 길목·걸리는 모서리를 찾고
// 장면 그림 위에 반투명 덮개(path.png)를 그려요.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { checkPath, type Obstacle, type PathInput, type Shape } from '../core/path-check.ts';
import { readImage } from '../io/image.ts';
import { pathPicture } from '../io/path-picture.ts';
import { writePng, type Image } from '../io/png.ts';
import { InputError } from '../io/scene.ts';
import { list, type Outcome } from '../report.ts';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPt = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(isNum);

/** 길 파일을 읽어 검사 입력으로 바꿔요. 틀린 곳은 모두 모아 InputError로 알려요 */
export function parseWalkFile(file: string): { input: PathInput; image: string | null } {
  let raw: any;
  try { raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e: any) { throw new InputError([e.code === 'ENOENT' ? `길 파일이 없어요: ${file}` : `길 파일이 올바른 JSON이 아니에요: ${file} (${e.message})`]); }
  const bad: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new InputError(['길 파일의 맨 바깥은 { } 이어야 해요']);
  const known = ['image', 'size', 'walker', 'radius', 'start', 'targets', 'shapes', 'blockers', 'narrow', 'minIsland', 'step'];
  for (const k of Object.keys(raw)) if (!known.includes(k)) bad.push(`길 파일의 "${k}"은(는) 모르는 항목이에요. 쓸 수 있는 것: ${known.join(', ')}`);
  const imagePath: string | null = typeof raw.image === 'string' && raw.image ? resolve(dirname(file), raw.image) : null;
  if (raw.image !== undefined && !imagePath) bad.push('image는 그림 파일 이름이어야 해요');
  let size: [number, number] | null = null, img: Image | null = null;
  if (imagePath) { try { img = readImage(imagePath); size = [img.width, img.height]; } catch (e: any) { bad.push(`image ${raw.image}을(를) 읽지 못했어요: ${e.message ?? e.code}`); } }
  if (raw.size !== undefined) { if (!isPt(raw.size) || raw.size[0] <= 0 || raw.size[1] <= 0) bad.push(`size는 0보다 큰 숫자 두 개 [가로, 세로] px여야 해요 (지금 ${JSON.stringify(raw.size)})`); else size = raw.size as [number, number]; }
  if (!size) bad.push('그림 크기를 알 수 없어요. "size": [756, 1344]처럼 px로 적거나 "image"에 그림을 적어 주세요');
  let radius = 0, narrow: number | undefined;
  if (raw.radius !== undefined) { if (!isNum(raw.radius) || raw.radius < 0) bad.push(`radius는 0 이상의 숫자(px)여야 해요 (지금 ${JSON.stringify(raw.radius)})`); else radius = raw.radius; }
  if (raw.walker !== undefined) {
    const w = raw.walker;
    if (w && typeof w === 'object' && !Array.isArray(w)) {
      if (isNum(w.radius) && w.radius >= 0) radius = w.radius;
      else if (isPt(w.size) && w.size[0] > 0 && w.size[1] > 0) radius = Math.min(w.size[0], w.size[1]) / 2;
      else bad.push('walker는 { "radius": 9 }이나 { "size": [18, 12] } 모양이어야 해요');
    } else bad.push('walker는 { "radius": 9 }이나 { "size": [18, 12] } 모양이어야 해요');
  }
  if (raw.narrow !== undefined) { if (!isNum(raw.narrow) || raw.narrow <= 0) bad.push(`narrow는 0보다 큰 숫자(px)여야 해요 (지금 ${JSON.stringify(raw.narrow)})`); else narrow = raw.narrow; }
  const shapes: Shape[] = [];
  if (!Array.isArray(raw.shapes) || !raw.shapes.length) bad.push('shapes 목록이 없거나 비어 있어요. 걸을 수 있는 바닥 도형을 적어 주세요');
  else raw.shapes.forEach((s: any, i: number) => {
    const who = `shapes ${i + 1}번째`, k = s?.kind;
    if (k === 'rect') { const r = s.rect; if (Array.isArray(r) && r.length === 4 && r.every(isNum) && r[2] !== r[0] && r[3] !== r[1]) shapes.push({ kind: 'rect', x0: Math.min(r[0], r[2]), y0: Math.min(r[1], r[3]), x1: Math.max(r[0], r[2]), y1: Math.max(r[1], r[3]) }); else bad.push(`${who} rect는 [x0, y0, x1, y1] 숫자 네 개여야 해요`); }
    else if (k === 'polygon') { const p = s.points; if (Array.isArray(p) && p.length >= 3 && p.every(isPt)) shapes.push({ kind: 'polygon', points: p as [number, number][] }); else bad.push(`${who} polygon은 [x, y] 점 세 개 이상이어야 해요`); }
    else if (k === 'circle') { if (isPt(s.at ?? s.center) && isNum(s.r) && s.r > 0) { const c = (s.at ?? s.center) as [number, number]; shapes.push({ kind: 'circle', x: c[0], y: c[1], r: s.r }); } else bad.push(`${who} circle은 "at": [x, y]와 0보다 큰 r이 있어야 해요`); }
    else if (k === 'capsule') { if (isPt(s.a) && isPt(s.b) && isNum(s.r) && s.r > 0) shapes.push({ kind: 'capsule', ax: s.a[0], ay: s.a[1], bx: s.b[0], by: s.b[1], r: s.r }); else bad.push(`${who} capsule은 a, b [x, y]와 0보다 큰 r이 있어야 해요 (계단·다리 손잡이를 그대로 그려요)`); }
    else if (k === 'stair') { if (isPt(s.from) && isPt(s.to) && isNum(s.width) && s.width > 0) shapes.push({ kind: 'capsule', ax: s.from[0], ay: s.from[1], bx: s.to[0], by: s.to[1], r: s.width / 2 }); else bad.push(`${who} stair는 from, to [x, y]와 0보다 큰 width가 있어야 해요`); }
    else bad.push(`${who}의 kind는 rect, polygon, circle, capsule, stair 가운데 하나여야 해요 (지금 ${JSON.stringify(k)})`);
  });
  const blockers: Obstacle[] = [];
  if (raw.blockers !== undefined) { if (!Array.isArray(raw.blockers)) bad.push('blockers는 목록이어야 해요'); else raw.blockers.forEach((b: any, i: number) => { if (isPt(b?.at) && isNum(b.r) && b.r > 0) blockers.push({ id: typeof b.id === 'string' && b.id ? b.id : `막는 것 ${i + 1}`, x: b.at[0], y: b.at[1], r: b.r }); else bad.push(`blockers ${i + 1}번째는 "at": [x, y]와 0보다 큰 r이 있어야 해요`); }); }
  if (!isPt(raw.start)) bad.push('start가 없어요. "start": [588, 1225]처럼 px 자리를 적어 주세요');
  const targets: { id: string; at: [number, number] }[] = [];
  if (raw.targets !== undefined) { if (!Array.isArray(raw.targets)) bad.push('targets는 목록이어야 해요'); else raw.targets.forEach((t: any, i: number) => { if (typeof t?.id === 'string' && t.id && isPt(t.at)) { if (targets.some(q => q.id === t.id)) bad.push(`목표 id "${t.id}"이(가) 겹쳐요`); else targets.push({ id: t.id, at: t.at }); } else bad.push(`targets ${i + 1}번째에 id와 at [x, y]가 있어야 해요`); }); }
  if (raw.step !== undefined && (!isNum(raw.step) || raw.step <= 0)) bad.push('step은 0보다 큰 숫자(px)여야 해요');
  if (raw.minIsland !== undefined && (!isNum(raw.minIsland) || raw.minIsland < 0)) bad.push('minIsland는 0 이상의 숫자(px²)여야 해요');
  if (bad.length) throw new InputError(bad);
  const input: PathInput = { size: size!, shapes, blockers, radius, ...(narrow !== undefined ? { narrow } : {}), start: raw.start, targets, ...(raw.minIsland !== undefined ? { minIsland: raw.minIsland } : {}), ...(raw.step !== undefined ? { step: raw.step } : {}) };
  return { input, image: imagePath ? (img ? imagePath : null) : null };
}

const n1 = (v: number) => +v.toFixed(1);
const pt = (p: number[]) => `(${p.map(n1).join(', ')})`;

export function pathOutcome(inp: PathInput, src: Image | null, out: string | null, imagePath: string | null): Outcome {
  const { report: r, grid } = checkPath(inp), text: string[] = [];
  if (r.verdict === '합격') text.push(`합격: 걸을 수 있는 넓이 ${Math.round(r.reachableArea)}px², 시작에서 모든 목표(${inp.targets.length}개)에 갈 수 있고 갇힌 섬·좁은 길목·걸리는 모서리가 없어요.`);
  else if (r.verdict === '불합격') text.push(`불합격: ${[...r.misplaced.map(m => `${m.id} ${m.why}`), ...(r.unreachable.length ? [`갈 수 없는 목표 ${r.unreachable.length}개`] : [])].join(', ')}예요.`);
  else text.push(`확인 필요: 목표에는 모두 갈 수 있지만 ${[r.islands.length ? `갇힌 섬 ${r.islands.length}곳` : '', r.bottlenecks.length ? `좁은 길목 ${r.bottlenecks.length}곳` : '', r.snags.length ? `걸리는 모서리 ${r.snags.length}곳` : ''].filter(Boolean).join(', ')}이 있어요.`);
  if (r.misplaced.length) text.push('', '걸을 수 있는 곳 밖에 놓인 것 (자리를 옮기거나 도형을 넓혀 주세요)', ...r.misplaced.map(m => `- ${m.id}: ${m.why}`));
  if (r.unreachable.length) text.push('', '갈 수 없는 목표 (길을 막는 원이나 좁은 목을 넓혀 주세요)', ...list(r.unreachable, id => `- ${id}`));
  if (r.islands.length) text.push('', '시작에서 못 가는 갇힌 섬 (걸을 수 있는데 길이 이어지지 않아요)', ...list(r.islands, i => `- ${pt(i.at)} 둘레: 넓이 ${Math.round(i.area)}px² (${i.cells}칸)`));
  if (r.bottlenecks.length) text.push('', `좁은 길목 (폭 ${r.narrowWidth}px 미만 — 몸 너비의 1.5배 기준, 임시)`, ...list(r.bottlenecks, b => `- ${pt(b.at)}: 폭 ${b.width}px, ${b.targets.join(', ')} 가는 길`));
  if (r.snags.length) text.push('', '걸리는 모서리 (가장자리 가까이에서 막힌 각도가 60~150도로 좁게 트인 자리 — 임시 기준)', ...list(r.snags, s => `- ${pt(s.at)}: 막힌 각도 ${s.angle}도`));
  if (r.startMoved !== null) text.push('', `알림: 시작 자리가 걸을 수 있는 곳 밖이라 가장 가까운 자리로 ${r.startMoved}px 옮겨 봤어요`);
  text.push('', ...r.notes.map(s => `알림: ${s}`));
  const files: string[] = [];
  const json = { tool: 'mareumo path', ...r, shapes: inp.shapes.length, blockers: inp.blockers.length, start: inp.start, targets: inp.targets };
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'path.json'), JSON.stringify(json, null, 2)); files.push(join(out, 'path.json'));
    writePng(join(out, 'path.png'), pathPicture(inp, r, grid, src)); files.push(join(out, 'path.png'));
    text.push('', `그림: ${join(out, 'path.png')}${src ? ` (${imagePath} 위에 겹쳐 그렸어요)` : ' (그림이 없어 도형만 그렸어요)'}`);
    if (!existsSync(join(out, 'path.png'))) files.pop();
  }
  return { verdict: r.verdict, text, json, files };
}

export function pathCommand(file: string, out: string | null): Outcome {
  const { input, image } = parseWalkFile(file);
  let src: Image | null = null;
  if (image) { try { src = readImage(image); } catch { src = null; } }
  return pathOutcome(input, src, out, image);
}

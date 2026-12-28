// mareumo move 움직임.json [--out 폴더] [--json]
// 여덟 방향 그림 ↔ 움직임 벡터, 좌우 뒤집기, 크기·발 기준선, 걷는 속도와 그림 프레임(fps×보폭)이 맞는지 재요.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkMove, DIRS, DIR_VECTOR, type Dir, type DirEntry, type Frame, type MoveInput } from '../core/move-check.ts';
import { InputError } from '../io/scene.ts';
import { list, type Outcome } from '../report.ts';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseMoveFile(file: string): MoveInput {
  let raw: any;
  try { raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e: any) { throw new InputError([e.code === 'ENOENT' ? `움직임 파일이 없어요: ${file}` : `움직임 파일이 올바른 JSON이 아니에요: ${file} (${e.message})`]); }
  const bad: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new InputError(['움직임 파일의 맨 바깥은 { } 이어야 해요']);
  const known = ['speed', 'fps', 'stride', 'faces', 'directions'];
  for (const k of Object.keys(raw)) if (!known.includes(k)) bad.push(`움직임 파일의 "${k}"은(는) 모르는 항목이에요. 쓸 수 있는 것: ${known.join(', ')}`);
  for (const k of ['speed', 'fps', 'stride'] as const) if (raw[k] !== undefined && (!isNum(raw[k]) || raw[k] <= 0)) bad.push(`${k}는 0보다 큰 숫자여야 해요 (지금 ${JSON.stringify(raw[k])})`);
  if (raw.faces !== undefined && raw.faces !== 'right' && raw.faces !== 'left') bad.push('faces는 "right"나 "left"여야 해요. 그림 시트가 향한 쪽이에요');
  const directions: Partial<Record<Dir, DirEntry>> = {};
  const put = (name: any, e: any, where: string) => {
    if (typeof name !== 'string' || !DIRS.includes(name.trim().toUpperCase() as Dir)) { bad.push(`${where}의 방향 이름은 ${DIRS.join(', ')} 가운데 하나여야 해요 (지금 ${JSON.stringify(name)})`); return; }
    const d = name.trim().toUpperCase() as Dir;
    if (directions[d]) { bad.push(`방향 ${d}이(가) 두 번 나와요`); return; }
    if (!e || typeof e !== 'object' || Array.isArray(e)) { bad.push(`${d} 방향이 { } 모양이 아니에요`); return; }
    const ks = ['sprite', 'sheet', 'vector', 'flip', 'frames', 'name', 'dir'];
    for (const k of Object.keys(e)) if (!ks.includes(k)) bad.push(`${d} 방향의 "${k}"은(는) 모르는 항목이에요`);
    const sprite = typeof e.sprite === 'string' && e.sprite ? e.sprite : typeof e.sheet === 'string' && e.sheet ? e.sheet : null;
    if (e.sprite !== undefined && !sprite) bad.push(`${d} 방향의 sprite는 그림 파일 이름이어야 해요`);
    let vector: [number, number] | undefined;
    if (e.vector !== undefined) { if (Array.isArray(e.vector) && e.vector.length === 2 && e.vector.every(isNum)) vector = e.vector as [number, number]; else bad.push(`${d} 방향의 vector는 숫자 두 개 [dx, dy]여야 해요 (지금 ${JSON.stringify(e.vector)})`); }
    if (e.flip !== undefined && typeof e.flip !== 'boolean') bad.push(`${d} 방향의 flip은 true나 false여야 해요`);
    const frames: Frame[] = [];
    if (e.frames !== undefined) {
      if (!Array.isArray(e.frames)) bad.push(`${d} 방향의 frames는 목록이어야 해요`);
      else e.frames.forEach((f: any, i: number) => {
        if (!f || typeof f !== 'object' || Array.isArray(f)) { bad.push(`${d} 방향 ${i + 1}번째 프레임이 { } 모양이 아니에요`); return; }
        const good = ['w', 'h', 'ow', 'oh', 'ax', 'by', 'ox', 'oy'].every(k => f[k] === undefined || isNum(f[k]));
        if (!good) bad.push(`${d} 방향 ${i + 1}번째 프레임의 크기·기준점 값은 숫자여야 해요`);
        else frames.push({ w: f.w, h: f.h, ow: f.ow, oh: f.oh, ax: f.ax, by: f.by, ox: f.ox, oy: f.oy });
      });
    }
    directions[d] = { sprite, ...(vector ? { vector } : {}), flip: !!e.flip, frames };
  };
  if (Array.isArray(raw.directions)) raw.directions.forEach((e: any, i: number) => put(e?.name ?? e?.dir, e, `directions ${i + 1}번째`));
  else if (raw.directions && typeof raw.directions === 'object') for (const [n, e] of Object.entries(raw.directions)) put(n, e, `directions의 ${n}`);
  else bad.push('directions가 없어요. { "N": {...}, ... } 나 [{ "name": "N", ... }] 모양이어야 해요');
  if (bad.length) throw new InputError(bad);
  return { ...(raw.speed !== undefined ? { speed: raw.speed } : {}), ...(raw.fps !== undefined ? { fps: raw.fps } : {}), ...(raw.stride !== undefined ? { stride: raw.stride } : {}), ...(raw.faces ? { faces: raw.faces } : {}), directions };
}

export function moveCommand(file: string, out: string | null): Outcome {
  const r = checkMove(parseMoveFile(file)), text: string[] = [];
  if (r.verdict === '합격') text.push(`합격: 여덟 방향이 다 있고, 방향 이름·벡터·뒤집기·크기·발 기준선·걷는 속도가 서로 맞아요.`);
  else if (r.verdict === '불합격') text.push(`불합격: ${r.problems.length}곳이 서로 안 맞아요.`);
  else text.push(`확인 필요: 틀린 곳은 없지만 알림이 ${r.warnings.length}개 있어요.`);
  if (r.problems.length) text.push('', '틀린 곳 (그림과 방향이 서로 안 맞아요)', ...list(r.problems, p => `- ${p}`));
  if (r.missing.length) text.push('', `빠진 방향: ${r.missing.join(', ')}`);
  text.push('', '방향 ↔ 벡터 (화면 x 오른쪽, y 아래)');
  for (const v of r.vectors) text.push(`- ${v.dir}: ${v.given ? `[${v.given.join(', ')}] 길이 ${v.length}, 이름이 뜻하는 쪽 [${v.expected.map(x => +x.toFixed(2)).join(', ')}]과 ${v.angleOff}도 차이` : `벡터 없음 (뜻하는 쪽 [${v.expected.map(x => +x.toFixed(2)).join(', ')}])`}`);
  if (r.flips.length) text.push('', '좌우 뒤집기', ...list(r.flips, f => `- ${f.dir}: ${f.sprite ?? '시트 없음'}${f.flip ? ' (좌우 뒤집음)' : ''}`));
  if (r.spriteGroups.some(g => g.dirs.length > 1)) text.push(...list(r.spriteGroups.filter(g => g.dirs.length > 1), g => `- ${g.sprite} → ${g.dirs.join(', ')} ${g.ok ? '맞음' : '안 맞음: ' + (g.why ?? '')}`));
  if (r.scale.length) {
    text.push('', '방향별 그림 크기와 발 기준선', ...list(r.scale, s => `- ${s.dir}: 프레임 ${s.frames}장, 높이 가운데 ${s.medianH}px${s.ratioH !== null ? ` (캔버스의 ${(s.ratioH * 100).toFixed(1)}%)` : ''}`));
    if (r.scaleSpread !== null) text.push(`- 방향 사이 크기 차이: ${(r.scaleSpread * 100).toFixed(1)}%${r.scaleSpread > r.thresholds.scaleSpread ? ' (기준 넘음)' : ''}`);
    if (r.feetSpreadPct !== null) text.push(`- 방향 사이 발 기준선 차이: 캔버스의 ${(r.feetSpreadPct * 100).toFixed(1)}%`);
    if (r.feetJitterPx !== null) text.push(`- 프레임 사이 발 기준선 흔들림(가장 큰 방향): 캔버스의 ${r.feetJitterPx.toFixed(2)}%`);
    if (r.anchorJitterPct !== null) text.push(`- 프레임 사이 기준점 x 흔들림(가장 큰 방향): ${(r.anchorJitterPct * 100).toFixed(1)}%`);
  }
  if (r.speed.speed !== null || r.speed.animSpeed !== null) text.push('', '걷는 속도 ↔ 그림', `- 실제 이동 ${r.speed.speed ?? '?'}px/s, 그림 ${r.speed.fps ?? '?'}프레임/초 × 보폭 ${r.speed.stride ?? '?'}px = ${r.speed.animSpeed ?? '?'}px/s${r.speed.ratio !== null ? ` (비율 ${r.speed.ratio}, ${r.speed.ok ? '맞음' : '안 맞음'})` : ''}`, ...(r.speed.fixFps ? [`- 맞추는 법: fps ${r.speed.fixFps} 또는 보폭 ${r.speed.fixStride}px`] : []));
  if (r.cadence.cyclesPerSec !== null) text.push(`- 그림 한 바퀴(${r.cadence.frames}장): ${r.cadence.secondsPerCycle}초 (초당 ${r.cadence.cyclesPerSec}바퀴)${r.cadence.ok ? '' : ' — 임시 기준 밖'}`);
  if (r.warnings.length) text.push('', '알림 (출처가 없는 임시 문턱값으로 잰 것이라 불합격은 아니에요)', ...list(r.warnings, w => `- ${w}`));
  text.push('', `알림: 불합격은 방향 이름과 벡터·뒤집기 짝이 서로 맞지 않을 때만 내요. 크기·발 기준선·속도·걸음 빈도의 문턱값은 임시 값(속도 ${(r.thresholds.speed * 100)}%, 크기 ${(r.thresholds.scaleSpread * 100)}%, 발 ${(r.thresholds.feetSpreadPct * 100)}%)이라 확인 필요로만 알려요.`);
  const files: string[] = [];
  if (out) { mkdirSync(out, { recursive: true }); const name = join(out, 'move.json'); writeFileSync(name, JSON.stringify({ tool: 'mareumo move', ...r }, null, 2)); files.push(name); }
  return { verdict: r.verdict, text, json: { tool: 'mareumo move', ...r }, files };
}
void DIR_VECTOR;

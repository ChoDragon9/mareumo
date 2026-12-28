// 여덟 방향 그림과 움직임 점검 (기준표 아). 방향 이름(N→위, E→오른쪽)과 벡터·뒤집기·크기·발 기준선·
// 걷는 속도(px/s)와 그림 프레임(fps×보폭)이 서로 맞는지 재요.
// 화면 좌표는 x가 오른쪽, y가 아래쪽이에요.
export type Dir = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
export const DIRS: Dir[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export interface DirVec { dx: number; dy: number }
/** 방향 이름이 뜻하는 단위 벡터 (y는 아래가 +) */
export const DIR_VECTOR: Record<Dir, DirVec> = {
  N: { dx: 0, dy: -1 }, NE: { dx: Math.SQRT1_2, dy: -Math.SQRT1_2 }, E: { dx: 1, dy: 0 }, SE: { dx: Math.SQRT1_2, dy: Math.SQRT1_2 },
  S: { dx: 0, dy: 1 }, SW: { dx: -Math.SQRT1_2, dy: Math.SQRT1_2 }, W: { dx: -1, dy: 0 }, NW: { dx: -Math.SQRT1_2, dy: -Math.SQRT1_2 },
};
export interface Frame { w?: number; h?: number; ow?: number; oh?: number; ax?: number; by?: number; ox?: number; oy?: number }
export interface DirEntry { sprite: string | null; vector?: [number, number]; flip: boolean; frames: Frame[] }
export interface MoveInput {
  speed?: number; fps?: number; stride?: number;
  /** 그림 시트가 향한 쪽. 기본 'right' (오른쪽을 보는 시트를 flip으로 왼쪽에 써요) */
  faces?: 'right' | 'left';
  directions: Partial<Record<Dir, DirEntry>>;
}

export interface MoveReport {
  verdict: '합격' | '불합격' | '확인 필요';
  present: Dir[]; missing: Dir[];
  vectors: { dir: Dir; given: [number, number] | null; angleOff: number | null; length: number | null; expected: [number, number] }[];
  flips: { dir: Dir; sprite: string | null; flip: boolean }[];
  spriteGroups: { sprite: string; dirs: Dir[]; ok: boolean; why?: string }[];
  scale: { dir: Dir; medianH: number; medianW: number; ratioH: number | null; frames: number }[];
  scaleSpread: number | null; feetSpreadPct: number | null; feetJitterPx: number | null; anchorJitterPct: number | null;
  speed: { speed: number | null; fps: number | null; stride: number | null; animSpeed: number | null; ratio: number | null; ok: boolean; fixFps: number | null; fixStride: number | null };
  cadence: { frames: number | null; cyclesPerSec: number | null; secondsPerCycle: number | null; ok: boolean };
  problems: string[]; warnings: string[]; thresholds: { speed: number; scaleSpread: number; feetSpreadPct: number; feetJitterPct: number; anchorJitterPct: number; cadenceLo: number; cadenceHi: number; sectorDeg: number };
}

/** 출처가 없는 임시 문턱값이에요. '불합격'에는 쓰지 않아요 */
export const T = { speed: 0.15, scaleSpread: 0.10, feetSpreadPct: 0.03, feetJitterPct: 0.025, anchorJitterPct: 0.05, cadenceLo: 0.8, cadenceHi: 3.0, sectorDeg: 22.5 };
const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

export function checkMove(inp: MoveInput): MoveReport {
  const problems: string[] = [], warnings: string[] = [], faces = inp.faces ?? 'right';
  const present = DIRS.filter(d => !!inp.directions[d]), missing = DIRS.filter(d => !inp.directions[d]);
  if (missing.length) warnings.push(`빠진 방향: ${missing.join(', ')}. 여덟 방향이 다 있어야 그 방향으로 걸을 때 그림이 바뀌어요`);
  // ---- 1) 방향 이름 ↔ 움직임 벡터 ----
  const vectors: MoveReport['vectors'] = [];
  for (const d of present) {
    const e = inp.directions[d]!, ex = DIR_VECTOR[d], g = e.vector ?? null;
    if (!g) { vectors.push({ dir: d, given: null, angleOff: null, length: null, expected: [ex.dx, ex.dy] }); warnings.push(`${d} 방향에 vector가 없어요. "vector": [${ex.dx.toFixed(2)}, ${ex.dy.toFixed(2)}]처럼 움직임 벡터(정규화 전이어도 돼요)를 적어 주세요`); continue; }
    const len = Math.hypot(g[0], g[1]);
    if (!(len > 1e-9)) { problems.push(`${d} 방향의 vector가 [0, 0]이에요. 움직이는 방향이 없어요`); vectors.push({ dir: d, given: g, angleOff: null, length: 0, expected: [ex.dx, ex.dy] }); continue; }
    const dot = (g[0] * ex.dx + g[1] * ex.dy) / len, off = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
    vectors.push({ dir: d, given: g, angleOff: +off.toFixed(2), length: +len.toFixed(3), expected: [ex.dx, ex.dy] });
    if (off > T.sectorDeg + 1e-6) problems.push(`${d} 방향 그림에 벡터 [${g[0]}, ${g[1]}]가 붙었어요. ${d}은 [${+ex.dx.toFixed(2)}, ${+ex.dy.toFixed(2)}] 쪽이라 ${off.toFixed(1)}도나 달라요. 그림과 벡터 가운데 무엇이 틀렸는지 봐 주세요`);
    else if (Math.abs(len - 1) > 0.05) warnings.push(`${d} 방향 벡터 길이가 ${len.toFixed(3)}이에요. 대각선은 √2로 나눠 1로 맞춰야 대각선이 더 빨라지지 않아요 (차이 ${pct(Math.abs(len - 1))})`);
  }
  // ---- 2) 같은 시트를 뒤집어 쓰는 짝 ----
  const flips = present.map(d => ({ dir: d, sprite: inp.directions[d]!.sprite, flip: inp.directions[d]!.flip }));
  const groupsMap = new Map<string, Dir[]>();
  for (const d of present) { const s = inp.directions[d]!.sprite; if (!s) continue; if (!groupsMap.has(s)) groupsMap.set(s, []); groupsMap.get(s)!.push(d); }
  const spriteGroups: MoveReport['spriteGroups'] = [];
  for (const [sprite, dirs] of groupsMap) {
    if (dirs.length === 1) { spriteGroups.push({ sprite, dirs, ok: true }); continue; }
    const seen = new Map<string, Dir>(); let ok = true, why: string | undefined;
    for (const d of dirs) { const key = inp.directions[d]!.flip ? 'flip' : 'plain'; if (seen.has(key)) { ok = false; why = `${d}와 ${seen.get(key)}가 같은 시트(${sprite})를 같은 쪽(flip ${inp.directions[d]!.flip})으로 쓰고 있어요. 두 방향이 같은 그림으로 보여요`; } seen.set(key, d); }
    if (ok && dirs.length === 2) {
      const [a, b] = dirs, ea = inp.directions[a]!, eb = inp.directions[b]!, va = ea.vector, vb = eb.vector;
      const fa = ea.flip ? b : a, pa = ea.flip ? a : b; // flip을 쓰는 쪽과 안 쓰는 쪽
      const ePlain = inp.directions[pa]!, eFlip = inp.directions[fa]!;
      if (ePlain.flip || !eFlip.flip) { /* 위에서 걸림 */ }
      else if (va && vb) {
        // flip은 좌우만 뒤집어요. 원본 시트가 보는 쪽(faces)에 따라 안 뒤집은 방향의 x 부호가 정해져요
        const plainX = faces === 'right' ? 1 : -1;
        const okPlain = ePlain.vector![0] * plainX > 0, okFlip = eFlip.vector![0] * plainX < 0, sameY = Math.abs(Math.abs(ePlain.vector![1]) - Math.abs(eFlip.vector![1])) < 0.08;
        if (!okPlain) { ok = false; why = `${pa} 방향은 flip이 꺼져 있는데 벡터의 x가 ${ePlain.vector![0]}(시트가 ${faces === 'right' ? '오른쪽' : '왼쪽'}을 봐요)예요. 원본 시트를 보는 방향에 맞게 flip을 켜 주세요`; }
        else if (!okFlip) { ok = false; why = `${fa} 방향은 flip을 켰는데 벡터의 x가 ${eFlip.vector![0]}이에요. 뒤집힌 쪽이 보는 방향이 아니에요`; }
        else if (!sameY) { ok = false; why = `${pa}와 ${fa}의 벡터 세로 성분이 달라요. 뒤집기는 좌우만 바꿔요`; }
      }
      void fa; void va; void vb;
    }
    spriteGroups.push({ sprite, dirs, ok, ...(why ? { why } : {}) });
    if (!ok && why) problems.push(why);
  }
  for (const d of present) { const e = inp.directions[d]!, g = e.vector; if (e.flip && g && g[0] === 0) warnings.push(`${d} 방향은 위아래라 좌우 뒤집기(flip)가 뜻이 없어요. 원본 시트를 그대로 써도 돼요`); }
  // ---- 3) 프레임 크기·발 기준선·기준점 ----
  const scale: MoveReport['scale'] = [], feetMed: number[] = [], feetJitMax: number[] = [], anchorJitMax: number[] = [], frameCounts: number[] = [];
  for (const d of present) {
    const fr = inp.directions[d]!.frames.filter(f => f && (f.h !== undefined || f.w !== undefined)); if (!fr.length) { continue; }
    const hs = fr.map(f => f.h ?? 0), ws = fr.map(f => f.w ?? 0), ohs = fr.map(f => f.oh), ows = fr.map(f => f.ow);
    const haveRef = ohs.every(v => v && v > 0), haveRefW = ows.every(v => v && v > 0);
    const mH = median(hs), mW = median(ws), bys = fr.map(f => f.by).filter((v): v is number => typeof v === 'number'), axs = fr.map(f => f.ax).filter((v): v is number => typeof v === 'number'), oh = haveRef ? median(ohs as number[]) : NaN, ow = haveRefW ? median(ows as number[]) : NaN;
    scale.push({ dir: d, medianH: +mH.toFixed(1), medianW: +mW.toFixed(1), ratioH: haveRef ? +(mH / oh).toFixed(4) : null, frames: fr.length });
    frameCounts.push(fr.length);
    if (haveRef && bys.length) {
      feetMed.push(median(bys) / oh);
      const jit = (Math.max(...bys) - Math.min(...bys)) / oh; feetJitMax.push(jit);
      if (jit > T.feetJitterPct) warnings.push(`${d} 방향 프레임마다 발 기준선(by)이 ${(Math.max(...bys) - Math.min(...bys)).toFixed(1)}px(캔버스의 ${pct(jit)}) 흔들려요. 걸을 때 위아래로 떠 보여요 (임시 기준 ${pct(T.feetJitterPct)})`);
    }
    if (haveRefW && axs.length) { const jit = (Math.max(...axs) - Math.min(...axs)) / ow; anchorJitMax.push(jit); if (jit > T.anchorJitterPct) warnings.push(`${d} 방향 프레임마다 기준점 x(ax)가 ${(Math.max(...axs) - Math.min(...axs)).toFixed(1)}px 움직여요. 발이 좌우로 떨려 보일 수 있어요 (임시 기준 ${pct(T.anchorJitterPct)})`); }
  }
  scale.sort((a, b) => DIRS.indexOf(a.dir) - DIRS.indexOf(b.dir));
  const ratios = scale.map(s => s.ratioH).filter((v): v is number => v !== null);
  const scaleSpread = ratios.length > 1 ? Math.max(...ratios) / Math.min(...ratios) : null;
  if (scaleSpread !== null && scaleSpread - 1 > T.scaleSpread) warnings.push(`방향마다 그림 크기가 ${pct(scaleSpread - 1)} 달라요 (높이 비율 ${Math.min(...ratios).toFixed(3)}~${Math.max(...ratios).toFixed(3)}, 임시 기준 ${pct(T.scaleSpread)}). 방향을 바꿀 때 캐릭터가 커지거나 작아져 보여요`);
  const feetSpreadPct = feetMed.length > 1 ? (Math.max(...feetMed) - Math.min(...feetMed)) : null;
  if (feetSpreadPct !== null && feetSpreadPct > T.feetSpreadPct) warnings.push(`방향마다 발 기준선이 캔버스의 ${pct(feetSpreadPct)} 달라요 (임시 기준 ${pct(T.feetSpreadPct)}). 방향을 바꿀 때 캐릭터가 떠 보이거나 바닥에 파묻혀요`);
  if (new Set(frameCounts).size > 1) warnings.push(`방향마다 프레임 수가 달라요: ${scale.map(s => `${s.dir} ${s.frames}`).join(', ')}. 한 바퀴 길이가 달라져 발이 어긋나요`);
  // ---- 4) 걷는 속도 ↔ 보폭×fps ----
  const speed = inp.speed ?? null, fps = inp.fps ?? null, stride = inp.stride ?? null;
  const animSpeed = fps !== null && stride !== null ? fps * stride : null, ratio = animSpeed && speed !== null ? speed / animSpeed : null;
  const okSpeed = ratio === null ? true : Math.abs(ratio - 1) <= T.speed + 1e-9;
  if (ratio !== null && !okSpeed) warnings.push(`그림은 초당 ${fps}프레임 × 보폭 ${stride}px = ${animSpeed!.toFixed(1)}px로 나아가는데 실제 이동은 ${speed}px/s예요 (${pct(ratio! - 1)} 차이, 임시 기준 ${pct(T.speed)}). 발이 미끄러지거나 뒤로 감겨요. fps를 ${(speed! / stride!).toFixed(2)}로 하거나 보폭을 ${(speed! / fps!).toFixed(2)}px로, 또는 속도를 ${animSpeed!.toFixed(1)}px/s로 맞춰요`);
  if (speed !== null && fps !== null && stride === null) warnings.push('보폭(stride, 프레임 하나에서 발이 나아가는 px)이 없어 그림과 이동 속도를 견주지 못했어요. stride를 적어 주세요');
  if (fps !== null && stride !== null && speed === null) warnings.push('speed(실제 이동 px/s)가 없어 그림과 이동 속도를 견주지 못했어요');
  // ---- 5) 한 바퀴 길이 (걸음 빈도) ----
  const framesN = frameCounts.length ? frameCounts[0] : null;
  const cyclesPerSec = fps !== null && framesN ? fps / framesN : null;
  const okCadence = cyclesPerSec === null ? true : cyclesPerSec >= T.cadenceLo && cyclesPerSec <= T.cadenceHi;
  if (cyclesPerSec !== null && !okCadence) warnings.push(`그림 한 바퀴(${framesN}프레임)가 ${(1 / cyclesPerSec).toFixed(2)}초 걸려요 (초당 ${cyclesPerSec.toFixed(2)}바퀴). 사람 걸음은 보통 초당 1.7~2.0걸음이라 ${cyclesPerSec < T.cadenceLo ? '느리게' : '빠르게'} 보일 수 있어요 (임시 기준 ${T.cadenceLo}~${T.cadenceHi}바퀴/초)`);
  const fail = problems.length > 0, confirm = warnings.length > 0;
  return {
    verdict: fail ? '불합격' : confirm ? '확인 필요' : '합격', present, missing, vectors, flips, spriteGroups, scale, scaleSpread: scaleSpread === null ? null : +(scaleSpread - 1).toFixed(4), feetSpreadPct: feetSpreadPct === null ? null : +feetSpreadPct.toFixed(4), feetJitterPx: feetJitMax.length ? +(Math.max(...feetJitMax) * 100).toFixed(2) : null, anchorJitterPct: anchorJitMax.length ? +Math.max(...anchorJitMax).toFixed(4) : null,
    speed: { speed, fps, stride, animSpeed: animSpeed === null ? null : +animSpeed.toFixed(2), ratio: ratio === null ? null : +ratio.toFixed(3), ok: okSpeed, fixFps: speed !== null && stride ? +(speed / stride).toFixed(2) : null, fixStride: speed !== null && fps ? +(speed / fps).toFixed(2) : null },
    cadence: { frames: framesN, cyclesPerSec: cyclesPerSec === null ? null : +cyclesPerSec.toFixed(2), secondsPerCycle: cyclesPerSec === null ? null : +(1 / cyclesPerSec).toFixed(2), ok: okCadence },
    problems, warnings, thresholds: T,
  };
}

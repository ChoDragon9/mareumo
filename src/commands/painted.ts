// mareumo look 그림.png --kind painted [--subject x0,y0,x1,y1] [--safe x0,y0,x1,y1] [--out 폴더]
// 타일 격자가 없는 일러스트 배경을 잰 값으로 알려요. 판정 못 함으로 멈추지 않아요.
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { diagnosePainted, type PaintedOptions, type PaintedReport } from '../core/painted.ts';
import { paintedPicture } from '../io/painted-picture.ts';
import { writePng, type Image } from '../io/png.ts';
import { InputError } from '../io/scene.ts';
import { list, type Outcome, type Verdict } from '../report.ts';
import { nameAll } from './look.ts';

const parseRect = (v: string | undefined, name: string): [number, number, number, number] | undefined => {
  if (v === undefined) return undefined;
  const p = v.split(',').map(Number);
  if (p.length !== 4 || p.some(x => !Number.isFinite(x) || x < 0 || x > 1) || !(p[0] < p[2]) || !(p[1] < p[3])) throw new InputError([`--${name}은 그림 비율로 0~1 사이 숫자 네 개 "x0,y0,x1,y1"이어야 해요 (지금 "${v}"). 왼쪽 위부터 재요`]);
  return p as [number, number, number, number];
};

export function paintedCommand(images: { file: string; image: Image }[], files: string[], out: string | null, o: { subject?: string; safe?: string }): Outcome {
  const opts: PaintedOptions = { subject: parseRect(o.subject, 'subject'), safe: parseRect(o.safe, 'safe') };
  const named = nameAll(files), results = images.map(({ file, image }) => ({ file, image, r: diagnosePainted(image, opts) }));
  const order: Verdict[] = ['불합격', '확인 필요', '합격'], verdict = order.find(v => results.some(x => x.r.verdict === v))!;
  const text: string[] = [], one = results.length === 1;
  const say = (r: PaintedReport): string[] => [
    `밝기: p02 ${r.luminance.p02}, 가운데 ${r.luminance.p50}, p98 ${r.luminance.p98} (범위 ${r.luminance.range}). 아주 어두운 점 ${(r.luminance.clippedDark * 100).toFixed(1)}%, 하얀 점 ${(r.luminance.clippedBright * 100).toFixed(1)}%. 전체 대비(RMS) ${r.contrast.rms}`,
    `글자 대비: 안전 띠 [${r.contrast.safe.rect.join(', ')}]에 휘도 ${r.contrast.safe.textLuminance} 글자를 올리면 가운데 자리 ${r.contrast.safe.median}:1, 가장 밝은 자리 [${r.contrast.safe.worstAt.join(', ')}] ${r.contrast.safe.worst}:1. 큰 글자(${r.thresholds.largeText}:1) ${r.contrast.safe.largeTextOK ? '됨' : '안 됨'}, 보통 글자(${r.thresholds.normalText}:1) ${r.contrast.safe.normalTextOK ? '됨' : '안 됨'} (WCAG 2.2 1.4.3·1.4.11)`,
    r.horizon.found ? `지평선: 세로 ${r.horizon.percentHeight}% (기울기 흔들림 ${r.horizon.straightness}H, ${r.horizon.edge}). ${r.horizon.thirds ? '1/3·2/3 구도에 가까워요' : r.horizon.center ? '한가운데 가까워요' : '1/3·2/3에서 벗어나 있어요'}` : '지평선: 가로로 뻗은 밝기 변화 줄을 찾지 못했어요',
    `색온도: ${r.temperature.kelvin}K (${r.temperature.label}), 평균 RGB ${r.temperature.rgb.join(', ')}, xy ${r.temperature.x}, ${r.temperature.y} (McCamy 1992 근사, 2856~6504K 밖은 참고값)`,
    `주인공 읽기: ${r.subject.score} ${r.subject.level} — 자리 [${r.subject.rect.join(', ')}], 가장자리 ${r.subject.edge}, 부분 대비 ${r.subject.localContrast}, 미켈슨 ${r.subject.michelson}, 주인공/둘레 대비 ${r.subject.figureGround}:1`,
  ];
  if (one) text.push(`${verdict}: 그림 배경으로 재니 ${results[0].r.warnings.length ? '확인할 곳이 ' + results[0].r.warnings.length + '개 있어요' : '걸리는 곳이 없어요'}`, ...say(results[0].r).map(s => `- ${s}`), ...results[0].r.warnings.map(w => `- 알림: ${w}`));
  else { text.push(`${verdict}: 그림 ${results.length}장 가운데 ${order.map(v => [v, results.filter(x => x.r.verdict === v).length] as const).filter(([, n]) => n).map(([v, n]) => `${v} ${n}장`).join(', ')}이에요.`); results.forEach((x, i) => { text.push('', `${i + 1}. ${basename(x.file)}: ${x.r.verdict}`, ...list(say(x.r), s => `   - ${s}`), ...x.r.warnings.map(w => `   - 알림: ${w}`)); }); }
  text.push('', '알림: 타일 격자 각도는 재지 않았어요(그림 배경). 기본으로 세로 0~12%를 글자 안전 띠, 20~80%×52~92%를 주인공 자리로 봤어요. 다르면 --safe, --subject로 0~1 비율 네 개를 적어 주세요.');
  const filesOut: string[] = [];
  if (out) {
    mkdirSync(out, { recursive: true });
    for (const [i, x] of results.entries()) { const name = join(out, `${named[i]}.painted.png`); writePng(name, paintedPicture(x.image, x.r)); filesOut.push(name); }
    const json = { tool: 'mareumo look', kind: 'painted', verdict, images: results.map((x, i) => ({ number: i + 1, file: x.file, ...x.r })) };
    writeFileSync(join(out, 'painted.json'), JSON.stringify(json, null, 2)); filesOut.push(join(out, 'painted.json')); text.push(`그림: ${filesOut.filter(f => f.endsWith('.png')).map(f => basename(f)).join(', ')} (부분 대비 칸, 지평선, 주인공 자리, 글자 안전 띠를 덮어 그렸어요)`);
  }
  const json = { tool: 'mareumo look', kind: 'painted', verdict, images: results.map((x, i) => ({ number: i + 1, file: x.file, ...x.r })) };
  return { verdict, text, json, files: filesOut };
}

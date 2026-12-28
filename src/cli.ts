import { join } from 'node:path';
import { floorCommand } from './commands/floor.ts';
import { gameCommand } from './commands/game.ts';
import { guideCommand } from './commands/guide.ts';
import { lookCommand, real } from './commands/look.ts';
import { mapCommand } from './commands/map.ts';
import { orderCommand } from './commands/order.ts';
import { pathCommand } from './commands/path.ts';
import { moveCommand } from './commands/move.ts';
import { TooBig } from './core/order-check.ts';
import { InputError } from './io/scene.ts';
import { EXIT, type Outcome } from './report.ts';

const HELP = `mareumo: 탑다운 쿼터뷰 2D 게임의 그림과 지도가 맞는지 재는 툴

쓰는 법
  mareumo order <장면.json | 지도.tmj> [--out 폴더] [--json]
      물체들의 앞뒤 순서를 풀고, 못 푸는 배치와 흔한 정렬이 틀리는 곳을 알려요. Tiled 지도면 순서를 고친 새 지도도 저장해요
  mareumo map <장면.json | 지도.tmj> [--hiders fade|solid] [--out 폴더] [--json]
      시작에서 목표까지 갈 수 있는지, 사람이 끼는 틈과 가려지는 자리가 어디인지 알려요
      --hiders fade는 게임이 주인공을 가리는 물체를 흐리게 그린다는 뜻이에요. 가려지는 자리를 확인 필요로 세지 않아요.
      장면 파일에 "hiders": "fade"로 적어 둬도 돼요
  mareumo look <그림(PNG·WebP)...> [--tile 64x32 | --scene 장면.json] [--view diamond|square] [--kind object|floor|figure] [--fix 폴더] [--save props.json]
      [--sprite 폴더 --footprint 2x3x1.5 [--holes empty|keep]] [--feet 512,930]
      받은 그림이 바닥 격자의 각도에 맞는지 재고, 기준점과 칸 수를 알려요. --fix는 고칠 수 있는 그림을 고쳐 저장하고,
      --save는 잰 값을 장면에서 불러 쓸 수 있게 저장해요
      --sprite는 배경을 빼고, 준 칸 수에 맞게 줄이고, 여백을 자른 게임용 그림을 만들어요
      --kind figure는 사람, 나무, 통처럼 세워 두는 그림이에요. 각도는 재지 않고, 발이 닿은 자리와 키를 맞춰요 (네모 타일 시점에서도 돼요: --view square).
      이때 --footprint는 몸 상자의 가로x세로x키(0.5x0.5x1.25)이고, --feet는 발이 닿은 자리(원본 그림의 픽셀)예요
      --kind painted는 타일 격자가 없는 일러스트 그림 배경을 진단해요(판정 못 함으로 멈추지 않아요): 밝기 범위, 글자 대비(WCAG),
      지평선, 색온도, 주인공 읽기와 덮어 그린 그림. --safe x0,y0,x1,y1(글자 띠), --subject x0,y0,x1,y1(주인공 자리)는 그림 비율 0~1이에요
  mareumo path <길.json> [--out 폴더] [--json]
      그림(px) 위에서 걸을 수 있는 도형 합집합(rect·polygon·circle·capsule·stair)과 막는 원(blockers)을 받아,
      갇힌 섬·좁은 길목·걸리는 모서리를 찾고 장면 그림 위에 반투명 덮개(path.png)를 그려요
  mareumo move <움직임.json> [--out 폴더] [--json]
      여덟 방향 그림(N·NE·E·SE·S·SW·W·NW)의 방향 ↔ 움직임 벡터, 좌우 뒤집기 짝, 크기·발 기준선,
      걷는 속도(px/s)와 그림 프레임(fps×보폭)이 맞는지 재요
  mareumo floor <타일(PNG·WebP)> [--tile 64x32] [--view diamond|square] [--from square [--cover 4] [--mend] [--patch]] [--out 폴더]
      바닥 타일을 깔아 보고 틈과 튀는 이음새를 찾아요. --from square는 네모 무늬로 꼭 맞는 마름모 타일을 만들어요
      --cover 4는 무늬 한 장이 4×4칸을 덮는 큰 타일을 만들어요. --mend는 무늬의 양 끝을 섞어 잇고,
      --patch는 구석의 표시 같은 얼룩을 덮어요. 꽃이나 돌을 일부러 그린 무늬에는 --patch를 붙이지 마세요
  mareumo guide --footprint 2x3x1.5 [--tile 64x32] [--walker 0.5x0.5x1.5] --out 폴더
      그림을 받기 전에 AI에게 함께 줄 밑그림과 요청 문장을 만들어요. --walker는 사람의 크기예요. 키를 막대로 그리고 요청 글에 넣어요
  mareumo game --out 폴더
      게임에 넣을 파일 하나를 꺼내요. 그리는 순서, 충돌, 방향, 가리는 물체, 고르기, 겹쳐 보기가 들어 있어요

모든 명령에 쓰는 것
  --out 폴더   결과 그림(PNG)과 데이터(JSON)를 저장해요
  --json       글 대신 JSON을 화면에 찍어요

종료 코드: 합격 0, 불합격 1, 확인 필요 2, 입력 오류나 판정 못 함 3`;

type Command = (files: string[], out: string | null, opts: Record<string, string>) => Outcome;
const COMMANDS: Record<string, { run: Command; needs: string; options: string[]; /** 값 없이 쓰는 옵션 */ flags?: string[]; many?: boolean }> = {
  order: { run: ([f], o) => orderCommand(f, o), needs: '장면 파일이나 Tiled 지도', options: [] },
  look: { run: lookCommand, needs: '그림 파일', options: ['tile', 'scene', 'kind', 'view', 'fix', 'save', 'sprite', 'footprint', 'holes', 'feet', 'subject', 'safe'], many: true },
  map: { run: ([f], o, v) => mapCommand(f, o, v), needs: '장면 파일', options: ['hiders'] },
  path: { run: ([f], o) => pathCommand(f, o), needs: '길 파일', options: [] },
  move: { run: ([f], o) => moveCommand(f, o), needs: '움직임 파일', options: [] },
  floor: { run: ([f], o, v) => floorCommand(f, o, v), needs: '타일 그림', options: ['tile', 'view', 'from', 'cover'], flags: ['mend', 'patch'] },
  guide: { run: (_, o, v) => guideCommand(o, v), needs: '', options: ['footprint', 'tile', 'walker'] },
  game: { run: (_, o) => gameCommand(o), needs: '', options: [] },
};

/** 명령 이름을 주면 그 명령의 설명과 입력 적는 법만, 아니면 전체를 보여 줘요 */
function helpFor(name?: string): string {
  if (!name || !Object.hasOwn(COMMANDS, name)) return HELP; const [, body] = HELP.split('쓰는 법\n'), block = body.split(/\n(?=  mareumo |\n)/).find(b => b.trimStart().startsWith(`mareumo ${name}`))!, tail = HELP.slice(HELP.indexOf('모든 명령에 쓰는 것'));
  return [block, ...(name === 'order' || name === 'map' ? ['', SCENE_HELP] : []), '', tail].join('\n');
}
const SCENE_HELP = `장면 파일 (위치와 크기의 단위는 픽셀이 아니라 바닥 칸이에요)
  { "tile": [64, 32],
    "map": { "size": [20, 20] }, "walker": { "size": [0.5, 0.5, 1.5] },
    "start": [2.5, 2.5], "targets": [{ "id": "상자", "at": [15.5, 4.5] }],
    "hiders": "fade", "floor": { "file": "풀.png", "cover": 4 },
    "objects": [{ "id": "집", "at": [3, 2, 0],
      "boxes": [{ "from": [0, 0, 0], "size": [2, 3, 1.5] }],
      "sprite": { "file": "집.png", "anchor": [96, 140] } }] }
  map, start, targets는 map 명령에만 필요해요. sprite가 없으면 상자를 색칠해서 그려요

Tiled 지도 (.tmj)
  물체나 타일의 속성에 footprint "2x3x1.5"와 anchor "96,140"을 적어요. 지도 속성 walker는 "0.5x0.5x1.5",
  시작은 이름이 start인 점, 목표는 종류가 target인 점이에요. 게임이 가리는 물체를 흐리게 그리면 지도 속성 hiders에 "fade"를 적어요`;

export function main(argv: string[], print: (s: string) => void = s => console.log(s)): number {
  const files: string[] = [], opts = new Map<string, string>(); let json = false;
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) { print(helpFor(argv[0])); return argv.length ? 0 : 3; }
  const [name, ...rest] = argv, cmd = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  const fail = (problems: string[]) => {
    if (json) print(JSON.stringify({ tool: `mareumo ${name}`, verdict: '입력 오류', problems }, null, 2));
    else print(problems.length === 1 ? `입력 오류: ${problems[0]}` : [`입력 오류: 고칠 곳이 ${problems.length}개 있어요.`, ...problems.map(p => `- ${p}`)].join('\n'));
    return 3;
  };
  json = rest.includes('--json');
  if (!cmd) return fail([`"${name}"(이)라는 명령은 없어요. 쓸 수 있는 명령: ${Object.keys(COMMANDS).join(', ')}`]);
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--json') continue;
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (cmd.flags?.includes(key)) { opts.set(key, ''); continue; }
      if (key !== 'out' && !cmd.options.includes(key)) return fail([`${a}은(는) 모르는 옵션이에요`]);
      if (i + 1 >= rest.length || rest[i + 1].startsWith('--')) return fail([`${a} 뒤에 값이 없어요`]);
      opts.set(key, rest[++i]);
    } else files.push(a);
  }
  if (!cmd.needs && files.length) return fail([`${name} 명령은 파일을 받지 않아요 (지금 ${files.join(', ')})`]);
  if (cmd.needs && (!files.length || (files.length > 1 && !cmd.many))) return fail([files.length ? `${cmd.needs}은(는) 하나만 적어 주세요 (지금 ${files.length}개)` : `${cmd.needs}을(를) 적어 주세요`]);
  try {
    // 결과 파일이 받은 파일과 같은 자리면 아무것도 쓰기 전에 멈춰요
    const target = opts.get('out'), clash = target === undefined ? undefined : files.find(f => ['json', 'png'].some(e => real(f) === real(join(target, `${name}.${e}`)))); if (clash) throw new InputError([`--out 폴더에 저장하면 받은 파일 ${clash}을(를) 덮어써요. 다른 폴더를 적어 주세요`]);
    const r = cmd.run(files, opts.get('out') ?? null, Object.fromEntries(opts));
    if (json) print(JSON.stringify(r.json, null, 2));
    else print([...r.text, ...(r.files.length ? ['', `저장한 파일: ${r.files.join(', ')}`] : [])].join('\n'));
    return EXIT[r.verdict];
  } catch (e) {
    if (e instanceof InputError) return fail(e.problems);
    // 툴이 고장 난 것과 장면이 틀린 것(1)을 비서가 가를 수 있게, 어떤 오류든 3으로 끝내요 (검수 P15)
    if (e instanceof TooBig) return fail([`${e.message}. at과 boxes에 픽셀을 적지 않았는지 봐 주세요. 단위는 칸이에요`]);
    const err = e as NodeJS.ErrnoException;
    if (err.code === 'EEXIST' || err.code === 'ENOTDIR' || err.code === 'EACCES' || err.code === 'EROFS' || err.code === 'ENOSPC') return fail([`결과를 저장하지 못했어요: ${err.path ?? ''} (${{ EEXIST: '같은 이름의 파일이 이미 있어서 폴더를 만들 수 없어요', ENOTDIR: '경로 중간에 파일이 있어요', EACCES: '쓸 권한이 없어요', EROFS: '읽기 전용이에요', ENOSPC: '저장 공간이 없어요' }[err.code]})`]);
    return fail([`mareumo가 고장 났어요. 판정이 아니에요. 쓴 명령과 파일을 알려 주세요: ${err.message}`]);
  }
}

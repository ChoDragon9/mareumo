import { orderCommand } from './commands/order.ts';
import { InputError } from './io/scene.ts';
import { EXIT, type Outcome } from './report.ts';

const HELP = `mareumo: 탑다운 쿼터뷰 2D 게임의 그림과 지도가 맞는지 재는 툴

쓰는 법
  mareumo order <장면.json> [--out 폴더] [--json]
      물체들의 앞뒤 순서를 풀고, 못 푸는 배치와 흔한 정렬이 틀리는 곳을 알려요

모든 명령에 쓰는 것
  --out 폴더   결과 그림(PNG)과 데이터(JSON)를 저장해요
  --json       글 대신 JSON을 화면에 찍어요

종료 코드: 합격 0, 불합격 1, 확인 필요 2, 입력 오류나 판정 못 함 3`;

type Command = (file: string, out: string | null, opts: Map<string, string>) => Outcome;
const COMMANDS: Record<string, { run: Command; needs: string; options: string[] }> = {
  order: { run: (f, o) => orderCommand(f, o), needs: '장면 파일', options: [] },
};

export function main(argv: string[], print: (s: string) => void = s => console.log(s)): number {
  const files: string[] = [], opts = new Map<string, string>(); let json = false;
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) { print(HELP); return argv.length ? 0 : 3; }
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
      if (key !== 'out' && !cmd.options.includes(key)) return fail([`${a}은(는) 모르는 옵션이에요`]);
      if (i + 1 >= rest.length || rest[i + 1].startsWith('--')) return fail([`${a} 뒤에 값이 없어요`]);
      opts.set(key, rest[++i]);
    } else files.push(a);
  }
  if (files.length !== 1) return fail([files.length ? `${cmd.needs}은(는) 하나만 적어 주세요 (지금 ${files.length}개)` : `${cmd.needs}을(를) 적어 주세요`]);
  try {
    const r = cmd.run(files[0], opts.get('out') ?? null, opts);
    if (json) print(JSON.stringify(r.json, null, 2));
    else print([...r.text, ...(r.files.length ? ['', `저장한 파일: ${r.files.join(', ')}`] : [])].join('\n'));
    return EXIT[r.verdict];
  } catch (e) {
    if (e instanceof InputError) return fail(e.problems);
    throw e;
  }
}

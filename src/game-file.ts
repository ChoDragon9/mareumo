// 게임에 넣는 파일 하나를 만들어요. src/core의 코드를 그대로 이어 붙이고 타입만 지워서, 툴과 게임이 같은 코드를 써요.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const PARTS = ['coords', 'occlude', 'order', 'raster', 'move', 'world'];
const PUBLIC = ['World', 'walkDirection', 'facing', 'groundCircle', 'floorSpots', 'toScreen', 'toTile', 'naturalZPx', 'eyeDir'];

export function buildGameFile(): string {
  const quiet = process.emitWarning; process.emitWarning = () => {}; // 타입 지우기 기능이 실험 중이라는 알림을 감춰요
  try {
    const body = PARTS.map(name => {
      const js = stripTypeScriptTypes(readFileSync(new URL(`./core/${name}.ts`, import.meta.url), 'utf8'), { mode: 'strip' });
      const clean = js.replace(/^import [^;]*;$/gm, '').replace(/^export \{[^}]*\} from [^;]*;$/gm, '').replace(/^export /gm, '');
      return `// ---- ${name} ----\n${clean.split('\n').map(l => l.trimEnd()).filter((l, i, a) => l || a[i - 1]).join('\n').trim()}\n`;
    }).join('\n');
    return `// mareumo 게임 모듈. mareumo game 명령이 src/core에서 만든 파일이니 직접 고치지 마세요.\n// 브라우저와 Node에서 바로 import해서 써요. 다른 파일이나 패키지가 필요 없어요.\n\n${body}\nexport { ${PUBLIC.join(', ')} };\n`;
  } finally { process.emitWarning = quiet; }
}

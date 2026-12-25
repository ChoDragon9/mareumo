// mareumo game --out 폴더: 게임에 넣을 파일을 꺼내요
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildGameFile } from '../game-file.ts';
import { InputError } from '../io/scene.ts';
import type { Outcome } from '../report.ts';

export function gameCommand(out: string | null): Outcome {
  if (!out) throw new InputError(['게임 모듈을 넣을 --out 폴더를 적어 주세요']);
  mkdirSync(out, { recursive: true }); const file = join(out, 'mareumo-game.mjs'); writeFileSync(file, buildGameFile());
  return { verdict: '합격', files: [file], json: { tool: 'mareumo game', verdict: '합격', file }, text: ['합격: 게임에 넣을 모듈을 만들었어요.', '', '```js', "import { World, walkDirection, facing } from './mareumo-game.mjs';", "const world = new World({ tile: [64, 32] });", "world.put({ id: 'house', at: [3, 2, 0], boxes: [{ from: [0, 0, 0], size: [2, 3, 1.5] }] });", "world.put({ id: 'hero', at: [1, 1, 0], boxes: [{ from: [0, 0, 0], size: [0.5, 0.5, 1.5] }] });", '// 매 화면마다', 'const [dx, dy] = walkDirection(\'diamond\', keyX, keyY);   // 방향키 → 바닥 방향', "world.walk('hero', dx * speed * dt, dy * speed * dt);     // 벽에 막히고 미끄러져요", 'for (const id of world.order().order) draw(id);           // 뒤에서 앞으로', 'for (const id of world.ids()) show(id);                   // 흐리게 했던 것을 먼저 되돌려요', "for (const { id } of world.hiders('hero').by) fade(id);   // 주인공을 가리는 것", '```'] };
}

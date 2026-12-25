#!/usr/bin/env node
// 타입스크립트를 빌드 없이 돌려요. Node 22.18부터는 바로 되고, 그 아래는 옵션을 붙여 한 번만 다시 시작해요.
// 가장 낮은 버전은 22.13이에요. 게임 모듈을 만들 때 쓰는 module.stripTypeScriptTypes가 22.13과 23.2에 들어왔어요.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RESTARTED = 'MAREUMO_RESTARTED', version = process.versions.node, [major, minor] = version.split('.').map(Number);
const stop = (text) => { console.error(`입력 오류: ${text}`); process.exitCode = 3; };

if (major < 22 || (major === 22 && minor < 13) || (major === 23 && minor < 2)) {
  stop(`Node ${version}에서는 돌지 않아요. Node 22.13 이상으로 올려 주세요. (23은 23.2부터)`);
} else if (process.features.typescript) {
  const { main } = await import('../src/cli.ts');
  process.exitCode = main(process.argv.slice(2));
} else if (process.env[RESTARTED]) {
  // 다시 시작했는데도 안 되면 멈춰요. 여기서 또 시작하면 프로세스가 끝없이 늘어요 (P32)
  stop(`Node ${version}에서 타입스크립트를 켤 수 없어요. Node 22.18 이상으로 올려 주세요.`);
} else {
  const run = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, [RESTARTED]: '1' } });
  process.exitCode = run.status ?? 3;
}

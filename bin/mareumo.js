#!/usr/bin/env node
// 타입스크립트를 빌드 없이 돌려요. Node 22.18부터는 바로 되고, 22.6부터는 옵션을 붙여 다시 시작해요.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [major, minor] = process.versions.node.split('.').map(Number);
if (process.features.typescript) {
  const { main } = await import('../src/cli.ts');
  process.exitCode = main(process.argv.slice(2));
} else if (major > 22 || (major === 22 && minor >= 6)) {
  const self = fileURLToPath(import.meta.url);
  const run = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', self, ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exitCode = run.status ?? 3;
} else {
  console.error(`입력 오류: Node ${process.versions.node}에서는 돌지 않아요. Node 22.6 이상으로 올려 주세요.`);
  process.exitCode = 3;
}

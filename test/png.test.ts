import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { decodePng, encodePng, newImage, PngError, readPng } from '../src/io/png.ts';

const img = newImage(17, 9); for (let i = 0; i < 17 * 9; i++) img.data.set([i * 7 & 255, i * 13 & 255, i * 29 & 255, i % 5 ? 255 : i & 255], i * 4);
test('쓰고 다시 읽으면 같은 그림', () => assert.deepEqual(decodePng(encodePng(img)), img));
test('깨지거나 잘린 파일, 다른 종류의 그림은 까닭을 말해요', () => {
  const b = encodePng(img), broken = Buffer.from(b); broken[60] ^= 255;
  assert.throws(() => decodePng(broken), PngError); assert.throws(() => decodePng(b.subarray(0, b.length - 20)), /잘렸/);
  assert.throws(() => decodePng(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0])), /JPEG/); assert.throws(() => decodePng(Buffer.from('RIFF0000WEBPVP8 ')), PngError); assert.throws(() => decodePng(Buffer.alloc(0)), PngError);
});
// ImageMagick이 있는 컴퓨터에서만: 다른 프로그램이 쓴 여러 형식을 똑같이 읽는지 견줘요
const magick = spawnSync('convert', ['-version']).status === 0;
test('다른 프로그램이 쓴 PNG 형식들 (회색, 색 목록, 16비트, 엇갈려 저장)', { skip: !magick && 'ImageMagick 없음' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'png-'));
  for (const [name, args] of Object.entries({ gray: ['-type', 'Grayscale'], palette: ['-type', 'Palette', '-colors', '9'], deep: ['-depth', '16'], adam7: ['-interlace', 'PNG'], bw: ['-monochrome'], rgb: ['-alpha', 'off', '-define', 'png:color-type=2'] })) {
    const f = join(dir, `${name}.png`); execFileSync('convert', ['-size', '37x23', 'gradient:red-blue', '-swirl', '80', ...args, f]);
    const raw = execFileSync('convert', [f, '-depth', '8', 'rgba:-'], { maxBuffer: 1e8 }), got = readPng(f); assert.equal(got.data.length, raw.length, name);
    let worst = 0; for (let i = 0; i < raw.length; i++) worst = Math.max(worst, Math.abs(raw[i] - got.data[i])); assert.ok(worst <= 1, `${name}: ${worst}`);
  }
});

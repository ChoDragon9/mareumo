import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ImageError, decodeImage, readImage } from '../src/io/image.ts';
import { encodePng, newImage } from '../src/io/png.ts';
import { WebpError, decodeWebp } from '../src/io/webp.ts';

// 시험 그림은 libwebp(cwebp)로 만든 작은 WebP예요. 점마다 값이 libwebp가 푼 것과 같은지 sha256으로 견줘요.
// lossy_alpha: VP8X + ALPH(무손실 압축, 알파 등급 줄임) + VP8 — 반투명한 테두리가 있는 원
const b64 = (s: string): Buffer => Buffer.from(s.replace(/\s+/g, ''), 'base64');
const LOSSY_ALPHA = b64(`UklGRtIBAABXRUJQVlA4WAoAAAAQAAAAPwAALwAAQUxQSMgAAAART6CgjSQ1dCKYHyMigKOv8f8IR7Vtq02SGkABPOcKYAEogAUE
  BZQMNP/ZLfz7bnEa0X8FbtsoGRwzPML5r5KttNvVPEFpMN9uF6MqYeHJyDkaazU7CI3cJR4XdDSDmz1q11WF01SeZVnQhWIhUQX3
  0BZkFL34Itaghmkc7Vx6mH5qRyYeZGUAe1iQ9QWQFGHNAFKHHBCXOm4J6UGuCPkA+Gy+Gb/v/Lnx587fG/re8feWv/f8u6HfHf9u
  6XdP/xv0v8P/W39FHFZQOCDkAAAAsAcAnQEqQAAwAD6ZQJZIKD+iITK22ZvwEwlkBigBAJKDOtjgDpVYH6gl76FSg6Be8ber4D6w
  q72uoTauyHTpOCuvqBSsAAD+/bT1yLv2dnQS7i/mTFkqmWS5QNyTpVP4AcvUa1CmuV3AYqsJ13zyPSOOecOV2xCj36BP//fmu3U8
  bkRLerDarj6IQSdxMoxfOKlAxmQqEdr5gIbBy1MhO4HhceQe4C233//bXa/bakqjFNnVLumWdHLVCgWppAeg1DwZOQeTFe81RcP6
  xKYYYR8u6ZyUSFvaIh/gkYKeBtyBgAAA`);
// lossless: VP8L 한 조각 — 색 목록 변환을 쓰는 4색 무늬, 투명한 점도 있어요
const LOSSLESS = b64(`UklGRmQAAABXRUJQVlA4TFgAAAAvJ0AHEB8gECBTIkRIJCQgZLP8n2CMQICQo0iuNoEAIdGOegHQbrcJNbWtNhxGpKACCakmu4So
  iJSMOewpe0T/rwARd2c47DSTxMMuoZl62EFYIx12X/xF`);
// lossy: "VP8 " 한 조각 — 알파 없는 48×32 기울기 무늬
const LOSSY = b64(`UklGRrgAAABXRUJQVlA4IKwAAADQBQCdASowACAALpFgsFg/p6enn4CQS2AJwAiCrDvi+ufjly9u8fCAA6Nb8OzRUXijU+LNff64
  AP73ljaIVqvzgd39f/7S3A31Ge61TuJyJNSAEe6v7bv26/1e/drlsRqhmwhu2o5LU/D3ErfmHiS8yH3m4zd1JObwkuXNJnJnkvll
  smMZb6Y1Qx7t8kzP7aaQ5MQwR0NKFgCux2ck+KT9SXvzKKAz24ncAAAA`);
const sha = (img: { data: Uint8Array }): string => createHash('sha256').update(img.data).digest('hex');
const pixel = (img: { width: number; data: Uint8Array }, x: number, y: number): number[] => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

test('WebP 손실+알파를 libwebp와 점마다 같게 풀어요', () => {
  const img = decodeWebp(LOSSY_ALPHA);
  assert.deepEqual([img.width, img.height], [64, 48]);
  assert.equal(sha(img), '58702dabfd45bf821f3f17fa2ab9043f5c66edf7bb123ac9f23cfb10656e5c63');
  assert.deepEqual(pixel(img, 0, 0), [0, 0, 0, 0], '바깥은 투명해요');
  assert.deepEqual(pixel(img, 32, 24), [130, 90, 124, 255], '가운데는 불투명해요');
  const alphas = new Set<number>(); for (let i = 0; i < img.width * img.height; i++) alphas.add(img.data[i * 4 + 3]);
  assert.ok(alphas.size > 3 && alphas.has(0) && alphas.has(255), '반투명한 테두리가 있어요');
});

test('WebP 무손실(VP8L)과 알파 없는 손실을 libwebp와 같게 풀어요', () => {
  const a = decodeWebp(LOSSLESS);
  assert.deepEqual([a.width, a.height], [40, 30]); assert.equal(sha(a), 'da58115d7338a32fb083804707c746243927d861fd255cd4e4be4f64df036447');
  assert.deepEqual(pixel(a, 0, 0), [220, 40, 40, 255]); assert.deepEqual(pixel(a, 32, 24), [30, 60, 230, 120]);
  const b = decodeWebp(LOSSY);
  assert.deepEqual([b.width, b.height], [48, 32]); assert.equal(sha(b), 'a701c3cea10c1185c4236eb0fe542c7c4788ac185abb7b87ef356e74b1a45da1');
  for (let i = 3; i < b.data.length; i += 4) if (b.data[i] !== 255) assert.fail('알파 없는 그림은 알파가 255여야 해요');
});

// VP8X 상자와 ALPH 조각을 손으로 만들어 알파의 필터와 압축 안 한 방식을 봐요
const VP8 = LOSSY.subarray(20);
function container(alph: Buffer): Buffer {
  const chunk = (tag: string, body: Buffer): Buffer => { const b = Buffer.alloc(8 + body.length + (body.length & 1)); b.write(tag, 0, 'latin1'); b.writeUInt32LE(body.length, 4); body.copy(b, 8); return b; };
  const vp8x = Buffer.alloc(10); vp8x[0] = 0x10; vp8x.writeUIntLE(47, 4, 3); vp8x.writeUIntLE(31, 7, 3);
  const riff = Buffer.concat([chunk('VP8X', vp8x), chunk('ALPH', alph), chunk('VP8 ', VP8)]), file = Buffer.alloc(12);
  file.write('RIFF', 0, 'latin1'); file.writeUInt32LE(4 + riff.length, 4); file.write('WEBP', 8, 'latin1'); return Buffer.concat([file, riff]);
}
function withAlpha(alpha: (x: number, y: number) => number, filter: number): { file: Buffer; raw: number[] } {
  const W = 48, H = 32, raw: number[] = [], stored: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = alpha(x, y); raw.push(v);
    const left = x ? alpha(x - 1, y) : 0, top = y ? alpha(x, y - 1) : 0, corner = x && y ? alpha(x - 1, y - 1) : 0;
    const predicted = filter === 0 ? 0 : y === 0 ? left : x === 0 ? top : filter === 1 ? left : filter === 2 ? top : Math.max(0, Math.min(255, left + top - corner));
    stored.push((v - predicted) & 255);
  }
  return { file: container(Buffer.from([filter << 2, ...stored])), raw };
}

test('ALPH 조각: 압축 안 한 알파를 필터 없음·가로·세로·기울기 모두 되돌려요', () => {
  const a = (x: number, y: number): number => (x * 5 + y * 3) & 255;
  for (const filter of [0, 1, 2, 3]) {
    const { file, raw } = withAlpha(a, filter), img = decodeWebp(file), got: number[] = [];
    for (let i = 0; i < img.width * img.height; i++) got.push(img.data[i * 4 + 3]);
    assert.deepEqual(got, raw, `filter ${filter}`);
    assert.deepEqual(pixel(img, 32, 24).slice(0, 3), [154, 188, 120], '색은 그대로예요');
  }
});

test('일부러 틀린 예: 잘림, 서명 없음, 알파 짧음, 움직이는 WebP, 다른 형식 파일', () => {
  assert.throws(() => decodeWebp(LOSSY_ALPHA.subarray(0, 300)), /잘렸/);
  assert.throws(() => decodeWebp(LOSSY.subarray(0, 30)), /잘렸/);
  assert.throws(() => decodeWebp(Buffer.from('hello world, not an image')), /WebP 파일이 아니에요/);
  assert.throws(() => decodeWebp(Buffer.from('RIFF0000WEBPVP8 ', 'latin1')), WebpError);
  assert.throws(() => decodeWebp(container(Buffer.concat([Buffer.from([0]), Buffer.alloc(100, 255)]))), /알파 데이터가 그림보다 짧아요/);
  assert.throws(() => decodeWebp(container(Buffer.concat([Buffer.from([2]), Buffer.alloc(48 * 32, 0)]))), /알파는 못 읽어요/);
  const anim = Buffer.alloc(30); anim.write('RIFF', 0, 'latin1'); anim.writeUInt32LE(22, 4); anim.write('WEBP', 8, 'latin1'); anim.write('ANIM', 12, 'latin1'); anim.writeUInt32LE(6, 16); anim.write('VP8X', 20, 'latin1'); anim.writeUInt32LE(10, 24);
  assert.throws(() => decodeWebp(anim), /움직이는 WebP/);
  // 파일을 보고 갈라요: PNG는 PNG로, 아닌 그림은 까닭을 말해요
  const png = newImage(3, 2); assert.deepEqual(decodeImage(encodePng(png)), png);
  assert.throws(() => decodeImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])), (e: any) => e instanceof ImageError && /JPEG/.test(e.message));
  assert.throws(() => decodeImage(Buffer.from('GIF89a......', 'latin1')), (e: any) => e instanceof ImageError && /GIF/.test(e.message));
  assert.throws(() => decodeImage(Buffer.from('RIFF0000WEBPVP8 ', 'latin1')), (e: any) => e instanceof ImageError && /잘렸/.test(e.message), 'WebP인데 깨졌으면 WebP 까닭이 나와야 해요');
});

test('look과 floor는 .webp도 받고 저장할 이름에서 .webp를 떼요', () => {
  const dir = mkdtempSync(join(tmpdir(), 'webp-')), CLI = new URL('../bin/mareumo.js', import.meta.url).pathname;
  writeFileSync(join(dir, 'lossy_alpha.webp'), LOSSY_ALPHA); writeFileSync(join(dir, 'tile.webp'), LOSSLESS);
  assert.deepEqual(readImage(join(dir, 'lossy_alpha.webp')), decodeWebp(LOSSY_ALPHA));
  const run = (...a: string[]) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: dir });
  const r = run('look', 'lossy_alpha.webp', '--kind', 'figure', '--tile', '64x32', '--feet', '32,42', '--sprite', '그림', '--footprint', '0.5x0.5x1.5', '--out', '결과');
  assert.ok([0, 2].includes(r.status!), r.stdout + r.stderr); assert.ok(existsSync(join(dir, '결과/lossy_alpha.look.png')), r.stdout);
  assert.ok(existsSync(join(dir, '그림/lossy_alpha.png')), r.stdout);
  const f = run('floor', 'tile.webp', '--view', 'square', '--tile', '40x40', '--out', '바닥');
  assert.notEqual(f.status, 3, f.stdout + f.stderr); assert.ok(existsSync(join(dir, '바닥/floor.json')) && existsSync(join(dir, '바닥/floor.png')));
  writeFileSync(join(dir, 'broken.webp'), LOSSY.subarray(0, 40)); const b = run('look', 'broken.webp'); assert.equal(b.status, 3); assert.match(b.stdout, /잘렸/);
});

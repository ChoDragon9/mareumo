// WebP 무손실(VP8L) 해독기예요. 손실 WebP의 알파 조각(ALPH)도 이 해독기로 풀어요.
// 규격: WebP Lossless Bitstream Specification. 해독 절차는 termdom(bikeshaving/termdom, MIT, Copyright (c) 2026 Brian Kim)의 imagecodecs.ts를 바탕으로 mareumo에 맞게 옮겼어요 (문서/2026-12-27_WebP_읽기.md).
import { newImage, type Image } from './png.ts';
import { WebpError } from './webp-error.ts';

/** 이보다 큰 그림은 읽지 않아요 (PNG와 같은 한계) */
export const MAX_PIXELS = 2 ** 28;

/** 무손실 스트림은 바이트마다 낮은 자리부터 읽어요 */
export class LosslessBits {
  value = 0; count = 0; at = 0; data: Uint8Array;
  constructor(data: Uint8Array) { this.data = data; }
  /** 읽은 자리가 데이터 끝을 넘었는지 */
  get overrun(): boolean { return this.at - (this.count >> 3) > this.data.length; }
  fill(): void { while (this.count <= 24) { const byte = this.at < this.data.length ? this.data[this.at] : 0; this.at++; this.value = (this.value | (byte << this.count)) >>> 0; this.count += 8; } }
  skip(n: number): void { this.value >>>= n; this.count -= n; }
  read(n: number): number { if (this.count < n) this.fill(); const v = this.value & ((1 << n) - 1); this.skip(n); return v; }
}

/** 두 단계로 보는 꼭 맞는 부호(정규 허프만). 표의 칸 하나는 잎이면 (길이<<16)|기호, 두 번째 단계면 ((16+비트 수)<<16)|자리 */
interface PrefixCode { table: Int32Array; rootBits: number }

function buildPrefixCode(lengths: Uint8Array): PrefixCode {
  const counts = new Int32Array(16); let symbols = 0, last = 0, maxLength = 0;
  for (let s = 0; s < lengths.length; s++) if (lengths[s] > 0) { counts[lengths[s]]++; symbols++; last = s; maxLength = Math.max(maxLength, lengths[s]); }
  if (symbols === 0) throw new WebpError('무손실 데이터의 부호표가 비어 있어요');
  if (symbols === 1) return { table: Int32Array.of(last), rootBits: 0 }; // 기호가 하나면 비트를 읽지 않아요
  let space = 1 << 15; const next = new Int32Array(16);
  for (let length = 1, code = 0; length < 16; length++) { space -= counts[length] << (15 - length); code = (code + counts[length - 1]) << 1; next[length] = code; }
  if (space !== 0) throw new WebpError('무손실 데이터의 부호표가 꼭 맞지 않아요');
  const rootBits = Math.min(8, maxLength), rootSize = 1 << rootBits, reversed = new Int32Array(lengths.length), subBits = new Int32Array(rootSize);
  for (let s = 0; s < lengths.length; s++) {
    const length = lengths[s]; if (!length) continue;
    let code = next[length]++, reverse = 0;
    for (let i = 0; i < length; i++) { reverse = (reverse << 1) | (code & 1); code >>= 1; }
    reversed[s] = reverse; if (length > rootBits) subBits[reverse & (rootSize - 1)] = Math.max(subBits[reverse & (rootSize - 1)], length - rootBits);
  }
  let size = rootSize; for (let low = 0; low < rootSize; low++) if (subBits[low] > 0) size += 1 << subBits[low];
  const table = new Int32Array(size);
  for (let low = 0, offset = rootSize; low < rootSize; low++) if (subBits[low] > 0) { table[low] = ((16 + subBits[low]) << 16) | offset; offset += 1 << subBits[low]; }
  for (let s = 0; s < lengths.length; s++) {
    const length = lengths[s]; if (!length) continue; const reverse = reversed[s];
    if (length <= rootBits) for (let i = reverse; i < rootSize; i += 1 << length) table[i] = (length << 16) | s;
    else {
      const pointer = table[reverse & (rootSize - 1)], offset = pointer & 0xffff, bits = (pointer >>> 16) - 16, step = 1 << (length - rootBits);
      for (let i = reverse >>> rootBits; i < 1 << bits; i += step) table[offset + i] = ((length - rootBits) << 16) | s;
    }
  }
  return { table, rootBits };
}

function readSymbol(bits: LosslessBits, code: PrefixCode): number {
  if (bits.count < 15) bits.fill();
  let entry = code.table[bits.value & ((1 << code.rootBits) - 1)];
  if (entry >>> 16 >= 16) { bits.skip(code.rootBits); const sub = (entry >>> 16) - 16; entry = code.table[(entry & 0xffff) + (bits.value & ((1 << sub) - 1))]; }
  bits.skip(entry >>> 16); return entry & 0xffff;
}

/** 부호 길이를 적는 순서 (규격 4.2.1절) */
const CODE_LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

function readPrefixCode(bits: LosslessBits, alphabetSize: number): PrefixCode {
  const lengths = new Uint8Array(alphabetSize);
  if (bits.read(1)) { // 간단한 부호: 기호 하나나 둘
    const count = bits.read(1) + 1, symbols = [bits.read(bits.read(1) ? 8 : 1)];
    if (count === 2) symbols.push(bits.read(8));
    for (const symbol of symbols) { if (symbol >= alphabetSize) throw new WebpError('무손실 데이터의 기호가 부호표 밖이에요'); lengths[symbol] = 1; }
    return buildPrefixCode(lengths);
  }
  const lengthLengths = new Uint8Array(19), count = bits.read(4) + 4;
  for (let i = 0; i < count; i++) lengthLengths[CODE_LENGTH_ORDER[i]] = bits.read(3);
  const lengthCode = buildPrefixCode(lengthLengths); let limit = alphabetSize;
  if (bits.read(1)) { limit = 2 + bits.read(2 + 2 * bits.read(3)); if (limit > alphabetSize) throw new WebpError('무손실 데이터의 부호 길이가 기호 수를 넘어요'); }
  let previous = 8;
  for (let s = 0; s < alphabetSize && limit-- > 0;) {
    const length = readSymbol(bits, lengthCode);
    if (length < 16) { lengths[s++] = length; if (length > 0) previous = length; continue; }
    const repeat = length === 16 ? 3 + bits.read(2) : length === 17 ? 3 + bits.read(3) : 11 + bits.read(7);
    if (s + repeat > alphabetSize) throw new WebpError('무손실 데이터의 부호 길이가 기호 수를 넘어요');
    lengths.fill(length === 16 ? previous : 0, s, s + repeat); s += repeat;
  }
  return buildPrefixCode(lengths);
}

const subsample = (size: number, bits: number): number => (size + (1 << bits) - 1) >> bits;

/** VP8L 조각을 읽어 RGBA 그림으로 돌려줘요. data는 0x2f 서명부터 시작하는 조각 내용이에요 */
export function decodeVp8lChunk(data: Uint8Array): Image {
  if (data.length < 5 || data[0] !== 0x2f) throw new WebpError('무손실 WebP의 서명이 없어요');
  const bits = new LosslessBits(data.subarray(1)), width = bits.read(14) + 1, height = bits.read(14) + 1;
  bits.read(1); // 알파가 쓰였는지 알려 주는 비트 (해독에는 쓰지 않아요)
  if (bits.read(3) !== 0) throw new WebpError('이 버전의 무손실 WebP는 못 읽어요');
  if (width * height > MAX_PIXELS) throw new WebpError(`그림이 너무 커요 (${width}×${height})`);
  const argb = decodeVp8lImage(bits, width, height), img = newImage(width, height);
  for (let i = 0, to = 0; i < argb.length; i++, to += 4) { const p = argb[i]; img.data[to] = (p >> 16) & 0xff; img.data[to + 1] = (p >> 8) & 0xff; img.data[to + 2] = p & 0xff; img.data[to + 3] = p >>> 24; }
  return img;
}

interface LosslessTransform { type: number; width: number; bits: number; data: Uint32Array | null }

/** 변환을 거꾸로 풀어 ARGB(한 점에 32비트) 그림을 만들어요. 알파 조각은 초록 채널에 값이 들어 있어요 */
export function decodeVp8lImage(bits: LosslessBits, width: number, height: number): Uint32Array {
  const transforms: LosslessTransform[] = []; let codedWidth = width;
  while (bits.read(1)) {
    const type = bits.read(2);
    if (transforms.some(t => t.type === type)) throw new WebpError('무손실 데이터에 같은 변환이 두 번 나와요');
    if (type === 0 || type === 1) {
      const blockBits = bits.read(3) + 2, data = decodeVp8lPixels(bits, subsample(codedWidth, blockBits), subsample(height, blockBits), false);
      transforms.push({ type, width: codedWidth, bits: blockBits, data });
    } else if (type === 2) transforms.push({ type, width: codedWidth, bits: 0, data: null });
    else {
      const colors = bits.read(8) + 1, packBits = colors > 16 ? 0 : colors > 4 ? 1 : colors > 2 ? 2 : 3, palette = decodeVp8lPixels(bits, colors, 1, false);
      const table = new Uint32Array(256); table[0] = palette[0]; // 색 목록 밖의 번호는 투명한 검정이에요
      for (let i = 1; i < colors; i++) table[i] = addPixels(palette[i], table[i - 1]);
      transforms.push({ type, width: codedWidth, bits: packBits, data: table }); codedWidth = subsample(codedWidth, packBits);
    }
  }
  let pixels = decodeVp8lPixels(bits, codedWidth, height, true);
  for (let i = transforms.length - 1; i >= 0; i--) {
    const t = transforms[i];
    if (t.type === 0) inversePredict(pixels, t, height);
    else if (t.type === 1) inverseCrossColor(pixels, t, height);
    else if (t.type === 2) for (let at = 0; at < pixels.length; at++) { const p = pixels[at], g = (p >> 8) & 0xff; pixels[at] = (p & 0xff00ff00) | ((((p >> 16) + g) & 0xff) << 16) | ((p + g) & 0xff); }
    else pixels = expandPalette(pixels, t, height);
  }
  return pixels;
}

/** 가까운 곳을 가리키는 거리 코드 120개 (규격 4.2.2절). 값 하나가 16×dy + 8 − dx예요 */
const NEAR_DISTANCES = new Uint8Array('24 7 23 25 40 6 39 41 22 26 38 42 56 5 55 57 21 27 54 58 37 43 72 4 71 73 20 28 53 59 70 74 36 44 88 69 75 52 60 3 87 89 19 29 86 90 35 45 68 76 85 91 51 61 104 2 103 105 18 30 102 106 34 46 84 92 67 77 101 107 50 62 120 1 119 121 83 93 17 31 100 108 66 78 118 122 33 47 117 123 49 63 99 109 82 94 0 116 124 65 79 16 32 98 110 48 115 125 81 95 64 114 126 97 111 80 113 127 96 112'.split(' ').map(Number));

function readLZ77Value(bits: LosslessBits, prefix: number): number {
  if (prefix < 4) return prefix + 1;
  const extra = (prefix - 2) >> 1;
  return ((2 + (prefix & 1)) << extra) + bits.read(extra) + 1;
}

/** 부호화된 점들: 그대로 적은 색, 뒤쪽 복사(길이·거리), 색 캐시. 묶음 부호는 그림 본체에만 있어요 */
function decodeVp8lPixels(bits: LosslessBits, width: number, height: number, isImage: boolean): Uint32Array {
  let cacheBits = 0;
  if (bits.read(1)) { cacheBits = bits.read(4); if (cacheBits < 1 || cacheBits > 11) throw new WebpError('무손실 데이터의 색 캐시가 11비트를 넘어요'); }
  let groupBits = 0, groupWidth = 0, groupImage: Uint32Array | null = null, groupCount = 1;
  if (isImage && bits.read(1)) {
    groupBits = bits.read(3) + 2; groupWidth = subsample(width, groupBits); groupImage = decodeVp8lPixels(bits, groupWidth, subsample(height, groupBits), false);
    for (let i = 0; i < groupImage.length; i++) { groupImage[i] = (groupImage[i] >> 8) & 0xffff; groupCount = Math.max(groupCount, groupImage[i] + 1); }
  }
  const cacheSize = cacheBits > 0 ? 1 << cacheBits : 0, groups: PrefixCode[][] = [];
  for (let g = 0; g < groupCount; g++) {
    groups.push([readPrefixCode(bits, 256 + 24 + cacheSize), readPrefixCode(bits, 256), readPrefixCode(bits, 256), readPrefixCode(bits, 256), readPrefixCode(bits, 40)]);
    if (bits.overrun) throw new WebpError('파일이 중간에 잘렸어요');
  }
  const total = width * height, pixels = new Uint32Array(total), cache = new Uint32Array(cacheSize), cacheShift = 32 - cacheBits;
  let group = groups[0], x = 0, y = 0;
  for (let at = 0; at < total;) {
    if (groupImage !== null) group = groups[groupImage[(y >> groupBits) * groupWidth + (x >> groupBits)]];
    const start = at, green = readSymbol(bits, group[0]);
    if (green < 256) { const red = readSymbol(bits, group[1]), blue = readSymbol(bits, group[2]), alpha = readSymbol(bits, group[3]); pixels[at++] = (alpha << 24) | (red << 16) | (green << 8) | blue; x++; }
    else if (green < 280) {
      const length = readLZ77Value(bits, green - 256), code = readLZ77Value(bits, readSymbol(bits, group[4])); let distance = code - 120;
      if (code <= 120) { const near = NEAR_DISTANCES[code - 1]; distance = Math.max(1, (near >> 4) * width + 8 - (near & 15)); }
      if (distance > at || at + length > total) throw new WebpError('무손실 데이터가 그림 밖의 점을 가리켜요');
      for (let i = 0; i < length; i++, at++) pixels[at] = pixels[at - distance];
      x += length;
    } else { pixels[at++] = cache[green - 280]; x++; }
    if (cacheSize > 0) for (let i = start; i < at; i++) cache[Math.imul(pixels[i], 0x1e35a7bd) >>> cacheShift] = pixels[i];
    if (x >= width) { y += Math.floor(x / width); x %= width; if (bits.overrun) throw new WebpError('파일이 중간에 잘렸어요'); }
  }
  return pixels;
}

/** 채널마다 256으로 돌려 더해요 */
function addPixels(a: number, b: number): number { return (((a & 0xff00ff00) + (b & 0xff00ff00)) & 0xff00ff00) | (((a & 0x00ff00ff) + (b & 0x00ff00ff)) & 0x00ff00ff); }
const average2 = (a: number, b: number): number => (((a ^ b) & 0xfefefefe) >>> 1) + (a & b);
const clampChannel = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

/** 예측기 14가지 (규격 4.3.1절). 1~13번이 이웃에서 한 점을 예측해요 */
function predictPixel(mode: number, left: number, top: number, topRight: number, topLeft: number): number {
  switch (mode) {
    case 1: return left; case 2: return top; case 3: return topRight; case 4: return topLeft;
    case 5: return average2(average2(left, topRight), top);
    case 6: return average2(left, topLeft);
    case 7: return average2(left, top);
    case 8: return average2(topLeft, top);
    case 9: return average2(top, topRight);
    case 10: return average2(average2(left, topLeft), average2(top, topRight));
    case 11: { let toLeft = 0, toTop = 0; for (let s = 0; s < 32; s += 8) { const corner = (topLeft >>> s) & 0xff; toLeft += Math.abs(((top >>> s) & 0xff) - corner); toTop += Math.abs(((left >>> s) & 0xff) - corner); } return toLeft < toTop ? left : top; }
    case 12: case 13: {
      const a = mode === 12 ? left : average2(left, top); let out = 0;
      for (let s = 0; s < 32; s += 8) { const ca = (a >>> s) & 0xff, v = mode === 12 ? ca + ((top >>> s) & 0xff) - ((topLeft >>> s) & 0xff) : ca + Math.trunc((ca - ((topLeft >>> s) & 0xff)) / 2); out |= clampChannel(v) << s; }
      return out;
    }
    default: return 0xff000000;
  }
}

function inversePredict(pixels: Uint32Array, { width, bits, data }: LosslessTransform, height: number): void {
  const modes = data!, blocksWide = subsample(width, bits);
  pixels[0] = addPixels(pixels[0], 0xff000000);
  for (let x = 1; x < width; x++) pixels[x] = addPixels(pixels[x], pixels[x - 1]);
  for (let y = 1; y < height; y++) {
    const row = y * width, modeRow = (y >> bits) * blocksWide;
    pixels[row] = addPixels(pixels[row], pixels[row - width]);
    for (let x = 1; x < width; x++) {
      const at = row + x, mode = (modes[modeRow + (x >> bits)] >> 8) & 15;
      // 마지막 열의 오른쪽 위 점은 자기 줄의 첫 점이에요
      pixels[at] = addPixels(pixels[at], predictPixel(mode, pixels[at - 1], pixels[at - width], pixels[at - width + 1], pixels[at - width - 1]));
    }
  }
}

function inverseCrossColor(pixels: Uint32Array, { width, bits, data }: LosslessTransform, height: number): void {
  const elements = data!, blocksWide = subsample(width, bits), signed = (v: number) => (v << 24) >> 24;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const element = elements[(y >> bits) * blocksWide + (x >> bits)], at = y * width + x, pixel = pixels[at], green = signed(pixel >> 8);
    let red = (pixel >> 16) & 0xff, blue = pixel & 0xff;
    red = (red + ((signed(element) * green) >> 5)) & 0xff;
    blue = (blue + ((signed(element >> 8) * green) >> 5)) & 0xff;
    blue = (blue + ((signed(element >> 16) * signed(red)) >> 5)) & 0xff;
    pixels[at] = (pixel & 0xff00ff00) | (red << 16) | blue;
  }
}

function expandPalette(packed: Uint32Array, { width, bits, data }: LosslessTransform, height: number): Uint32Array {
  const palette = data!, packedWidth = subsample(width, bits), indexBits = 8 >> bits, mask = (1 << indexBits) - 1, out = new Uint32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const green = (packed[y * packedWidth + (x >> bits)] >> 8) & 0xff, shift = (x & ((1 << bits) - 1)) * indexBits;
    out[y * width + x] = palette[(green >> shift) & mask];
  }
  return out;
}

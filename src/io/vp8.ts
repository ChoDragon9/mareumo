// WebP 손실(VP8) 키프레임 해독기예요 (RFC 6386). libwebp이 푸는 대로 맞췄고, 색차는 libwebp의 "fancy" 보간으로 늘려요.
// 해독 절차는 termdom(bikeshaving/termdom, MIT, Copyright (c) 2026 Brian Kim)의 imagecodecs.ts를 바탕으로 mareumo에 맞게 옮겼어요 (문서/2026-12-27_WebP_읽기.md).
import { newImage, type Image } from './png.ts';
import { MAX_PIXELS } from './vp8l.ts';
import { WebpError } from './webp-error.ts';
import {
  VP8_AC_QUANT, VP8_BANDS, VP8_BMODE_PROBS, VP8_BMODE_TREE, VP8_CATEGORY_PROBS, VP8_COEFF_PROBS, VP8_COEFF_UPDATE_PROBS, VP8_DC_QUANT,
  VP8_SEGMENT_TREE, VP8_UVMODE_PROBS, VP8_UVMODE_TREE, VP8_YMODE_AS_BMODE, VP8_YMODE_PROBS, VP8_YMODE_TREE, VP8_ZIGZAG,
} from './vp8-tables.ts';

const readUint24LE = (d: Uint8Array, at: number): number => d[at] | (d[at + 1] << 8) | (d[at + 2] << 16);

/** RFC 6386 7절의 불 확률 해독기. libwebp처럼 `range`는 1 뺀 값, `bits`는 결정에 쓰는 8비트보다 8 많게 둬요 */
class BoolDecoder {
  value = 0; range = 254; bits = -8; at: number; data: Uint8Array; end: number;
  constructor(data: Uint8Array, start: number, end: number) { this.data = data; this.at = start; this.end = end; }
  load(): void { const { data, at, end } = this; const high = at < end ? data[at] : 0, low = at + 1 < end ? data[at + 1] : 0; this.value = (this.value << 16) | (high << 8) | low; this.at = at + 2; this.bits += 16; }
  read(probability: number): number {
    if (this.bits < 0) this.load();
    const bits = this.bits; let range = this.range; const split = (range * probability) >> 8; let bit = 0;
    if (this.value >>> bits > split) { bit = 1; range -= split; this.value -= (split + 1) << bits; } else range = split + 1;
    const shift = Math.clz32(range) - 24; this.range = (range << shift) - 1; this.bits = bits - shift; return bit;
  }
  literal(bits: number): number { let v = 0; while (bits-- > 0) v = (v << 1) | this.read(128); return v; }
  signed(bits: number): number { const v = this.literal(bits); return this.read(128) ? -v : v; }
  optionalSigned(bits: number): number { return this.read(128) ? this.signed(bits) : 0; }
  /** RFC 6386의 나무 읽기. 나무의 잎이 음수(0은 -0)라 -i가 기호예요 */
  tree(tree: ArrayLike<number>, probabilities: ArrayLike<number>, offset = 0): number { let i = 0; while ((i = tree[i + this.read(probabilities[offset + (i >> 1)])]) > 0); return -i; }
}

function readLargeCoefficient(d: BoolDecoder, probs: Uint8Array, p: number): number {
  if (!d.read(probs[p + 3])) return d.read(probs[p + 4]) ? 3 + d.read(probs[p + 5]) : 2;
  if (!d.read(probs[p + 6])) { if (!d.read(probs[p + 7])) return 5 + d.read(159); return 7 + 2 * d.read(165) + d.read(145); }
  const high = d.read(probs[p + 8]), category = 2 * high + d.read(probs[p + 9 + high]); let value = 0;
  for (const probability of VP8_CATEGORY_PROBS[category]) value = 2 * value + d.read(probability);
  return value + 3 + (8 << category);
}

/** 한 블록의 계수를 libwebp의 GetCoeffs처럼 읽어 양자화를 풀어 담아요. 돌려주는 값은 읽은 자리 다음(마지막+1)이고 first면 읽은 계수가 없어요 */
function readCoefficients(d: BoolDecoder, probs: Uint8Array, type: number, context: number, dc: number, ac: number, first: number, out: Int16Array, at: number): number {
  let n = first, p = ((type * 8 + VP8_BANDS[n]) * 3 + context) * 11;
  while (n < 16) {
    if (!d.read(probs[p])) return n;
    while (!d.read(probs[p + 1])) { if (++n === 16) return 16; p = (type * 8 + VP8_BANDS[n]) * 33; }
    let value = 1, next = 1;
    if (d.read(probs[p + 2])) { value = readLargeCoefficient(d, probs, p); next = 2; }
    if (d.read(128)) value = -value;
    out[at + VP8_ZIGZAG[n]] = value * (n > 0 ? ac : dc);
    n++; p = ((type * 8 + VP8_BANDS[n]) * 3 + next) * 11;
  }
  return 16;
}

const mul1 = (v: number): number => ((v * 20091) >> 16) + v;
const mul2 = (v: number): number => (v * 35468) >> 16;

/** 16×16 Y2 블록의 역 Walsh-Hadamard 변환 (RFC 6386 14.3절) */
function inverseWHT(input: Int16Array, out: Int16Array): void {
  const tmp = new Int32Array(16);
  for (let i = 0; i < 4; i++) {
    const a0 = input[i] + input[12 + i], a1 = input[4 + i] + input[8 + i], a2 = input[4 + i] - input[8 + i], a3 = input[i] - input[12 + i];
    tmp[i] = a0 + a1; tmp[8 + i] = a0 - a1; tmp[4 + i] = a3 + a2; tmp[12 + i] = a3 - a2;
  }
  for (let i = 0; i < 4; i++) {
    const dc = tmp[i * 4] + 3, a0 = dc + tmp[i * 4 + 3], a1 = tmp[i * 4 + 1] + tmp[i * 4 + 2], a2 = tmp[i * 4 + 1] - tmp[i * 4 + 2], a3 = dc - tmp[i * 4 + 3];
    out[i * 64] = (a0 + a1) >> 3; out[i * 64 + 16] = (a3 + a2) >> 3; out[i * 64 + 32] = (a0 - a1) >> 3; out[i * 64 + 48] = (a3 - a2) >> 3;
  }
}

const idctTemp = new Int32Array(16);
const clampChannel = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

/** 4×4 역 DCT 결과를 아래의 예측값에 더해요. DC만 있으면 4×4를 한 값으로 채워요 */
function addInverseDCT(coeffs: Int16Array, at: number, plane: Uint8Array, to: number, stride: number): void {
  let any = false; for (let i = 1; i < 16; i++) if (coeffs[at + i] !== 0) { any = true; break; }
  if (!any) {
    if (coeffs[at] === 0) return;
    const dc = (coeffs[at] + 4) >> 3;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const i = to + y * stride + x; plane[i] = clampChannel(plane[i] + dc); }
    return;
  }
  const tmp = idctTemp;
  for (let i = 0; i < 4; i++) {
    const in0 = coeffs[at + i], in4 = coeffs[at + 4 + i], in8 = coeffs[at + 8 + i], in12 = coeffs[at + 12 + i], a = in0 + in8, b = in0 - in8, c = mul2(in4) - mul1(in12), d = mul1(in4) + mul2(in12);
    tmp[i * 4] = a + d; tmp[i * 4 + 1] = b + c; tmp[i * 4 + 2] = b - c; tmp[i * 4 + 3] = a - d;
  }
  for (let i = 0; i < 4; i++) {
    const dc = tmp[i] + 4, a = dc + tmp[8 + i], b = dc - tmp[8 + i], c = mul2(tmp[4 + i]) - mul1(tmp[12 + i]), d = mul1(tmp[4 + i]) + mul2(tmp[12 + i]), row = to + i * stride;
    plane[row] = clampChannel(plane[row] + ((a + d) >> 3)); plane[row + 1] = clampChannel(plane[row + 1] + ((b + c) >> 3));
    plane[row + 2] = clampChannel(plane[row + 2] + ((b - c) >> 3)); plane[row + 3] = clampChannel(plane[row + 3] + ((a - d) >> 3));
  }
}

/** 16×16 휘도나 8×8 색차 예측: DC, V, H, TM. DC만 빠진 가장자리를 따지고, 나머지는 그림 밖의 127·129를 그대로 읽어요 */
function predictBlock(plane: Uint8Array, at: number, stride: number, size: number, mode: number, hasTop: boolean, hasLeft: boolean): void {
  if (mode === 0) {
    let sum = 0, shift = size === 16 ? 3 : 2;
    if (hasTop) { for (let x = 0; x < size; x++) sum += plane[at - stride + x]; shift++; }
    if (hasLeft) { for (let y = 0; y < size; y++) sum += plane[at + y * stride - 1]; shift++; }
    const value = hasTop || hasLeft ? (sum + (1 << (shift - 1))) >> shift : 128;
    for (let y = 0; y < size; y++) plane.fill(value, at + y * stride, at + y * stride + size);
    return;
  }
  for (let y = 0; y < size; y++) {
    const row = at + y * stride, left = plane[row - 1];
    for (let x = 0; x < size; x++) { const top = plane[at - stride + x]; plane[row + x] = mode === 1 ? top : mode === 2 ? left : clampChannel(left + top - plane[at - stride - 1]); }
  }
}

const subblockEdge = new Int32Array(13);

/** 4×4 조각 예측 (RFC 6386 12.3절). 가장자리는 왼쪽 열(아래에서 위로), 모서리, 위 8점 순서예요 */
function predictSubblock(plane: Uint8Array, at: number, stride: number, mode: number, aboveRight: number): void {
  const e = subblockEdge;
  for (let i = 0; i < 4; i++) { e[3 - i] = plane[at + i * stride - 1]; e[5 + i] = plane[at - stride + i]; e[9 + i] = plane[aboveRight + i]; }
  e[4] = plane[at - stride - 1];
  const avg3 = (i: number): number => (e[i - 1] + 2 * e[i] + e[i + 1] + 2) >> 2, avg2 = (i: number): number => (e[i] + e[i + 1] + 1) >> 1;
  const put = (x: number, y: number, value: number): void => { plane[at + y * stride + x] = value; };
  switch (mode) {
    case 0: {
      let sum = 4; for (let i = 0; i < 4; i++) sum += e[i] + e[5 + i];
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) put(x, y, sum >> 3);
      break;
    }
    case 1: for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) put(x, y, clampChannel(e[3 - y] + e[5 + x] - e[4])); break;
    case 2: for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) put(x, y, avg3(5 + x)); break;
    case 3: for (let y = 0; y < 4; y++) { const value = y === 3 ? (e[1] + 3 * e[0] + 2) >> 2 : avg3(3 - y); for (let x = 0; x < 4; x++) put(x, y, value); } break;
    case 4: for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) put(x, y, x + y === 6 ? (e[11] + 3 * e[12] + 2) >> 2 : avg3(6 + x + y)); break;
    case 5: for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) put(x, y, avg3(4 - y + x)); break;
    case 6:
      put(0, 3, avg3(2)); put(0, 2, avg3(3)); put(1, 3, avg3(4)); put(0, 1, avg3(4)); put(1, 2, avg2(4)); put(0, 0, avg2(4));
      put(2, 3, avg3(5)); put(1, 1, avg3(5)); put(2, 2, avg2(5)); put(1, 0, avg2(5)); put(3, 3, avg3(6)); put(2, 1, avg3(6));
      put(3, 2, avg2(6)); put(2, 0, avg2(6)); put(3, 1, avg3(7)); put(3, 0, avg2(7));
      break;
    case 7:
      put(0, 0, avg2(5)); put(0, 1, avg3(6)); put(0, 2, avg2(6)); put(1, 0, avg2(6)); put(1, 1, avg3(7)); put(0, 3, avg3(7));
      put(1, 2, avg2(7)); put(2, 0, avg2(7)); put(2, 1, avg3(8)); put(1, 3, avg3(8)); put(2, 2, avg2(8)); put(3, 0, avg2(8));
      put(3, 1, avg3(9)); put(2, 3, avg3(9)); put(3, 2, avg3(10)); put(3, 3, avg3(11));
      break;
    case 8:
      put(0, 3, avg2(0)); put(1, 3, avg3(1)); put(0, 2, avg2(1)); put(2, 3, avg2(1)); put(1, 2, avg3(2)); put(3, 3, avg3(2));
      put(2, 2, avg2(2)); put(0, 1, avg2(2)); put(3, 2, avg3(3)); put(1, 1, avg3(3)); put(2, 1, avg2(3)); put(0, 0, avg2(3));
      put(3, 1, avg3(4)); put(1, 0, avg3(4)); put(2, 0, avg3(5)); put(3, 0, avg3(6));
      break;
    default: { // HU: 왼쪽 열을 위에서 아래로
      const l = [e[3], e[2], e[1], e[0]], a2 = (i: number): number => (l[i] + l[i + 1] + 1) >> 1, a3 = (i: number): number => (l[i - 1] + 2 * l[i] + l[i + 1] + 2) >> 2;
      put(0, 0, a2(0)); put(1, 0, a3(1)); put(2, 0, a2(1)); put(0, 1, a2(1)); put(3, 0, a3(2)); put(1, 1, a3(2));
      put(2, 1, a2(2)); put(0, 2, a2(2)); put(3, 1, (l[2] + 3 * l[3] + 2) >> 2); put(1, 2, (l[2] + 3 * l[3] + 2) >> 2);
      for (const [x, y] of [[2, 2], [3, 2], [0, 3], [1, 3], [2, 3], [3, 3]]) put(x, y, l[3]);
    }
  }
}

interface VP8Segment {
  y1: [number, number]; y2: [number, number]; uv: [number, number];
  /** 조각 나눔(B_PRED) 여부에 따른 고리 필터 값 */
  filter: { limit: number; interior: number; hev: number }[];
}

/** VP8 키프레임 하나를 읽어 RGBA 그림(알파는 255)으로 돌려줘요. data는 "VP8 " 조각 내용 전체예요 */
export function decodeVp8(data: Uint8Array): Image {
  if (data.length < 10) throw new WebpError('손실 WebP의 머리가 잘렸어요');
  const frameTag = readUint24LE(data, 0);
  if (frameTag & 1) throw new WebpError('손실 WebP인데 키프레임이 아니에요');
  if (data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) throw new WebpError('손실 WebP의 시작 표시가 없어요');
  const width = (data[6] | (data[7] << 8)) & 0x3fff, height = (data[8] | (data[9] << 8)) & 0x3fff;
  if (!width || !height || width * height > MAX_PIXELS) throw new WebpError(`그림이 너무 커요 (${width}×${height})`);
  const firstEnd = 10 + (frameTag >>> 5);
  if (firstEnd > data.length) throw new WebpError('손실 WebP의 첫 조각이 잘렸어요');
  const d = new BoolDecoder(data, 10, firstEnd);
  d.literal(2); // 색 공간과 픽셀 모드
  const segmentation = d.read(128) === 1;
  let updateMap = false, absolute = false;
  const segmentQuant = [0, 0, 0, 0], segmentLevel = [0, 0, 0, 0], segmentProbs = [255, 255, 255];
  if (segmentation) {
    updateMap = d.read(128) === 1;
    if (d.read(128)) {
      absolute = d.read(128) === 1;
      for (let s = 0; s < 4; s++) segmentQuant[s] = d.optionalSigned(7);
      for (let s = 0; s < 4; s++) segmentLevel[s] = d.optionalSigned(6);
    }
    if (updateMap) for (let s = 0; s < 3; s++) segmentProbs[s] = d.read(128) ? d.literal(8) : 255;
  }
  const simple = d.read(128) === 1, level = d.literal(6), sharpness = d.literal(3);
  const refDelta = [0, 0, 0, 0], modeDelta = [0, 0, 0, 0];
  if (d.read(128) === 1 && d.read(128)) {
    for (let i = 0; i < 4; i++) if (d.read(128)) refDelta[i] = d.signed(6);
    for (let i = 0; i < 4; i++) if (d.read(128)) modeDelta[i] = d.signed(6);
  }
  const filterType = level === 0 ? 0 : simple ? 1 : 2;

  const partitionCount = 1 << d.literal(2), partitions: BoolDecoder[] = [];
  let partitionAt = firstEnd + 3 * (partitionCount - 1);
  if (partitionAt > data.length) throw new WebpError('손실 WebP의 조각 크기가 잘렸어요');
  for (let p = 0; p < partitionCount; p++) {
    const size = p < partitionCount - 1 ? readUint24LE(data, firstEnd + 3 * p) : data.length - partitionAt;
    if (partitionAt + size > data.length) throw new WebpError('손실 WebP의 조각이 잘렸어요');
    partitions.push(new BoolDecoder(data, partitionAt, partitionAt + size)); partitionAt += size;
  }

  const baseQuant = d.literal(7);
  const y1DC = d.optionalSigned(4), y2DC = d.optionalSigned(4), y2AC = d.optionalSigned(4), uvDC = d.optionalSigned(4), uvAC = d.optionalSigned(4);
  const segments: VP8Segment[] = [];
  for (let s = 0; s < 4; s++) {
    const q = segmentation ? segmentQuant[s] + (absolute ? 0 : baseQuant) : baseQuant, index = (delta: number, max = 127): number => Math.max(0, Math.min(max, q + delta)), filter: VP8Segment['filter'] = [];
    for (let subblocks = 0; subblocks < 2; subblocks++) {
      let strength = segmentation ? segmentLevel[s] + (absolute ? 0 : level) : level;
      if (refDelta[0] || modeDelta[0]) strength += refDelta[0] + (subblocks ? modeDelta[0] : 0);
      strength = Math.max(0, Math.min(63, strength));
      let interior = strength;
      if (sharpness > 0) { interior >>= sharpness > 4 ? 2 : 1; interior = Math.min(interior, 9 - sharpness); }
      interior = Math.max(1, interior);
      filter.push({ limit: strength === 0 ? 0 : 2 * strength + interior, interior, hev: strength >= 40 ? 2 : strength >= 15 ? 1 : 0 });
    }
    segments.push({
      y1: [VP8_DC_QUANT[index(y1DC)], VP8_AC_QUANT[index(0)]],
      y2: [VP8_DC_QUANT[index(y2DC)] * 2, Math.max(8, (VP8_AC_QUANT[index(y2AC)] * 101581) >> 16)],
      uv: [VP8_DC_QUANT[index(uvDC, 117)], VP8_AC_QUANT[index(uvAC)]],
      filter,
    });
  }
  d.read(128); // 확률 새로 고침 표시 (키프레임은 늘 새로 만들어요)
  const probs = new Uint8Array(VP8_COEFF_PROBS);
  for (let i = 0; i < probs.length; i++) if (d.read(VP8_COEFF_UPDATE_PROBS[i])) probs[i] = d.literal(8);
  const skipProb = d.read(128) ? d.literal(8) : -1;

  // 가장자리를 덧댄 평면: 위에는 127 한 줄, 왼쪽에는 129 한 열, 오른쪽에는 마지막 매크로블록의 오른쪽 위 4점 자리
  const mbWide = (width + 15) >> 4, mbHigh = (height + 15) >> 4, yStride = mbWide * 16 + 5, uvStride = mbWide * 8 + 1;
  const yPlane = new Uint8Array(yStride * (mbHigh * 16 + 1)), uPlane = new Uint8Array(uvStride * (mbHigh * 8 + 1)), vPlane = new Uint8Array(uvStride * (mbHigh * 8 + 1));
  for (const [plane, stride] of [[yPlane, yStride], [uPlane, uvStride], [vPlane, uvStride]] as const) { plane.fill(129); plane.fill(127, 0, stride); }

  const coeffs = new Int16Array(384), y2Coeffs = new Int16Array(16), subModes = new Uint8Array(16), topModes = new Uint8Array(mbWide * 4), leftModes = new Uint8Array(4);
  // 블록마다 위·왼쪽 이웃에 계수가 있었는지: 휘도 4, 색차 각 2, Y2 하나 (모두 9)
  const topNonZero = new Uint8Array(mbWide * 9), leftNonZero = new Uint8Array(9);
  const filterLimit = new Uint8Array(mbWide * mbHigh), filterInterior = new Uint8Array(mbWide * mbHigh), filterHev = new Uint8Array(mbWide * mbHigh), filterInner = new Uint8Array(mbWide * mbHigh);

  for (let mbY = 0; mbY < mbHigh; mbY++) {
    const tokens = partitions[mbY & (partitionCount - 1)];
    leftModes.fill(0); leftNonZero.fill(0);
    const yRow = (mbY * 16 + 1) * yStride + 1;
    if (mbY > 0) { const above = yRow - yStride + mbWide * 16; yPlane.fill(yPlane[above - 1], above, above + 4); }
    for (let mbX = 0; mbX < mbWide; mbX++) {
      const segment = updateMap ? d.tree(VP8_SEGMENT_TREE, segmentProbs) : 0;
      const skip = skipProb >= 0 ? d.read(skipProb) === 1 : false;
      const yMode = d.tree(VP8_YMODE_TREE, VP8_YMODE_PROBS), subblocks = yMode === 4;
      if (subblocks) {
        for (let y = 0; y < 4; y++) {
          let left = leftModes[y];
          for (let x = 0; x < 4; x++) { const above = topModes[mbX * 4 + x]; left = d.tree(VP8_BMODE_TREE, VP8_BMODE_PROBS, (above * 10 + left) * 9); subModes[y * 4 + x] = left; topModes[mbX * 4 + x] = left; }
          leftModes[y] = left;
        }
      } else { const mode = VP8_YMODE_AS_BMODE[yMode]; topModes.fill(mode, mbX * 4, mbX * 4 + 4); leftModes.fill(mode); }
      const uvMode = d.tree(VP8_UVMODE_TREE, VP8_UVMODE_PROBS);

      const quant = segments[segment], top = mbX * 9; coeffs.fill(0); let nonZero = false;
      if (skip) {
        topNonZero.fill(0, top, top + 8); leftNonZero.fill(0, 0, 8);
        if (!subblocks) { topNonZero[top + 8] = 0; leftNonZero[8] = 0; }
      } else {
        let first = 0, type = 3;
        if (!subblocks) {
          y2Coeffs.fill(0);
          const n = readCoefficients(tokens, probs, 1, topNonZero[top + 8] + leftNonZero[8], quant.y2[0], quant.y2[1], 0, y2Coeffs, 0);
          topNonZero[top + 8] = leftNonZero[8] = n > 0 ? 1 : 0;
          if (n > 1) inverseWHT(y2Coeffs, coeffs);
          else { const dc = (y2Coeffs[0] + 3) >> 3; for (let i = 0; i < 16; i++) coeffs[i * 16] = dc; }
          first = 1; type = 0;
        }
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
          const n = readCoefficients(tokens, probs, type, topNonZero[top + x] + leftNonZero[y], quant.y1[0], quant.y1[1], first, coeffs, (y * 4 + x) * 16);
          topNonZero[top + x] = leftNonZero[y] = n > first ? 1 : 0;
        }
        for (let c = 0; c < 2; c++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
          const t = top + 4 + c * 2 + x, l = 4 + c * 2 + y;
          const n = readCoefficients(tokens, probs, 2, topNonZero[t] + leftNonZero[l], quant.uv[0], quant.uv[1], 0, coeffs, 256 + c * 64 + (y * 2 + x) * 16);
          topNonZero[t] = leftNonZero[l] = n > 0 ? 1 : 0;
        }
        for (let i = 0; i < coeffs.length; i++) if (coeffs[i] !== 0) { nonZero = true; break; }
      }
      if (filterType > 0) {
        const at = mbY * mbWide + mbX, filter = quant.filter[subblocks ? 1 : 0];
        filterLimit[at] = filter.limit; filterInterior[at] = filter.interior; filterHev[at] = filter.hev; filterInner[at] = subblocks || nonZero ? 1 : 0;
      }

      const yAt = yRow + mbX * 16;
      if (subblocks) {
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
          const at = yAt + y * 4 * yStride + x * 4;
          // 오른쪽 열의 첫 조각 아래는 매크로블록의 오른쪽 위 점을 써요
          const aboveRight = x === 3 && y > 0 ? yAt - yStride + 16 : at - yStride + 4;
          predictSubblock(yPlane, at, yStride, subModes[y * 4 + x], aboveRight); addInverseDCT(coeffs, (y * 4 + x) * 16, yPlane, at, yStride);
        }
      } else {
        predictBlock(yPlane, yAt, yStride, 16, yMode, mbY > 0, mbX > 0);
        for (let b = 0; b < 16; b++) addInverseDCT(coeffs, b * 16, yPlane, yAt + (b >> 2) * 4 * yStride + (b & 3) * 4, yStride);
      }
      const uvAt = (mbY * 8 + 1) * uvStride + 1 + mbX * 8;
      for (let c = 0; c < 2; c++) {
        const plane = c === 0 ? uPlane : vPlane;
        predictBlock(plane, uvAt, uvStride, 8, uvMode, mbY > 0, mbX > 0);
        for (let b = 0; b < 4; b++) addInverseDCT(coeffs, 256 + c * 64 + b * 16, plane, uvAt + (b >> 1) * 4 * uvStride + (b & 1) * 4, uvStride);
      }
    }
  }
  if (partitions.some(p => p.at > p.end + 2) || d.at > d.end + 2) throw new WebpError('손실 WebP가 그림 도중에 끝나요');

  if (filterType > 0) for (let mbY = 0; mbY < mbHigh; mbY++) for (let mbX = 0; mbX < mbWide; mbX++) {
    const at = mbY * mbWide + mbX, limit = filterLimit[at]; if (!limit) continue;
    const yAt = (mbY * 16 + 1) * yStride + 1 + mbX * 16, uvAt = (mbY * 8 + 1) * uvStride + 1 + mbX * 8, inner = filterInner[at] === 1;
    if (filterType === 1) filterSimple(yPlane, yAt, yStride, limit, mbX > 0, mbY > 0, inner);
    else {
      const interior = filterInterior[at], hev = filterHev[at];
      filterNormal(yPlane, yAt, yStride, 16, limit, interior, hev, mbX > 0, mbY > 0, inner);
      filterNormal(uPlane, uvAt, uvStride, 8, limit, interior, hev, mbX > 0, mbY > 0, inner);
      filterNormal(vPlane, uvAt, uvStride, 8, limit, interior, hev, mbX > 0, mbY > 0, inner);
    }
  }

  const img = newImage(width, height);
  upsampleYUV(img, yPlane, yStride, uPlane, vPlane, uvStride);
  return img;
}

// ---- 고리 필터 (libwebp 방식. RFC 6386은 다르게 적었어요) ----
const clampSigned = (v: number, low: number, high: number): number => (v < low ? low : v > high ? high : v);
const needsFilter = (p: Uint8Array, at: number, step: number, limit: number): boolean => 4 * Math.abs(p[at - step] - p[at]) + Math.abs(p[at - 2 * step] - p[at + step]) <= limit;

/** 네 점 가운데 두 점을 늘 쓰는 조정값. a1을 돌려줘요 */
function filterCommon(p: Uint8Array, at: number, step: number, useOuter: boolean): number {
  const p1 = p[at - 2 * step], p0 = p[at - step], q0 = p[at], q1 = p[at + step], a = 3 * (q0 - p0) + (useOuter ? clampSigned(p1 - q1, -128, 127) : 0);
  const a1 = clampSigned((a + 4) >> 3, -16, 15), a2 = clampSigned((a + 3) >> 3, -16, 15);
  p[at - step] = clampChannel(p0 + a2); p[at] = clampChannel(q0 - a1); return a1;
}

function filterSimple(p: Uint8Array, at: number, stride: number, limit: number, hasLeft: boolean, hasTop: boolean, inner: boolean): void {
  if (hasLeft) filterSimpleEdge(p, at, 1, stride, limit + 4);
  if (inner) for (let x = 4; x < 16; x += 4) filterSimpleEdge(p, at + x, 1, stride, limit);
  if (hasTop) filterSimpleEdge(p, at, stride, 1, limit + 4);
  if (inner) for (let y = 4; y < 16; y += 4) filterSimpleEdge(p, at + y * stride, stride, 1, limit);
}

/** 가장자리 하나를 따라 16점. step은 가장자리를 가로지르는 방향, along은 따라가는 방향이에요 */
function filterSimpleEdge(p: Uint8Array, start: number, step: number, along: number, limit: number): void {
  for (let i = 0; i < 16; i++) { const at = start + i * along; if (needsFilter(p, at, step, 2 * limit + 1)) filterCommon(p, at, step, true); }
}

function filterNormal(p: Uint8Array, at: number, stride: number, size: number, limit: number, interior: number, hev: number, hasLeft: boolean, hasTop: boolean, inner: boolean): void {
  if (hasLeft) filterNormalEdge(p, at, 1, stride, size, limit + 4, interior, hev, true);
  if (inner) for (let x = 4; x < size; x += 4) filterNormalEdge(p, at + x, 1, stride, size, limit, interior, hev, false);
  if (hasTop) filterNormalEdge(p, at, stride, 1, size, limit + 4, interior, hev, true);
  if (inner) for (let y = 4; y < size; y += 4) filterNormalEdge(p, at + y * stride, stride, 1, size, limit, interior, hev, false);
}

function filterNormalEdge(p: Uint8Array, start: number, step: number, along: number, size: number, limit: number, interior: number, hevThreshold: number, isMacroblock: boolean): void {
  const t = 2 * limit + 1;
  for (let i = 0; i < size; i++) {
    const q = start + i * along, p3 = p[q - 4 * step], p2 = p[q - 3 * step], p1 = p[q - 2 * step], p0 = p[q - step], q0 = p[q], q1 = p[q + step], q2 = p[q + 2 * step], q3 = p[q + 3 * step];
    if (4 * Math.abs(p0 - q0) + Math.abs(p1 - q1) > t || Math.abs(p3 - p2) > interior || Math.abs(p2 - p1) > interior || Math.abs(p1 - p0) > interior || Math.abs(q3 - q2) > interior || Math.abs(q2 - q1) > interior || Math.abs(q1 - q0) > interior) continue;
    if (Math.abs(p1 - p0) > hevThreshold || Math.abs(q1 - q0) > hevThreshold) filterCommon(p, q, step, true);
    else if (isMacroblock) {
      const a = clampSigned(3 * (q0 - p0) + clampSigned(p1 - q1, -128, 127), -128, 127), a1 = (27 * a + 63) >> 7, a2 = (18 * a + 63) >> 7, a3 = (9 * a + 63) >> 7;
      p[q - 3 * step] = clampChannel(p2 + a3); p[q - 2 * step] = clampChannel(p1 + a2); p[q - step] = clampChannel(p0 + a1);
      p[q] = clampChannel(q0 - a1); p[q + step] = clampChannel(q1 - a2); p[q + 2 * step] = clampChannel(q2 - a3);
    } else {
      const a1 = filterCommon(p, q, step, false), a3 = (a1 + 1) >> 1;
      p[q - 2 * step] = clampChannel(p1 + a3); p[q + step] = clampChannel(q1 - a3);
    }
  }
}

// ---- 색 변환 (libwebp의 14비트 고정 소수점 YUV → RGB). 값이 0~255 밖이면 잘라요 (Uint8ClampedArray처럼) ----
function putYUV(out: Uint8Array, to: number, y: number, u: number, v: number): void {
  const luma = (y * 19077) >> 8;
  out[to] = clampChannel((luma + ((v * 26149) >> 8) - 14234) >> 6);
  out[to + 1] = clampChannel((luma - ((u * 6419) >> 8) - ((v * 13320) >> 8) + 8708) >> 6);
  out[to + 2] = clampChannel((luma + ((u * 33050) >> 8) - 17685) >> 6);
  out[to + 3] = 255;
}

/** libwebp의 "fancy" 색차 보간: 색차 한 점이 가까운 네 점에 9:3:3:1로 퍼져요 */
function upsampleYUV(img: Image, yPlane: Uint8Array, yStride: number, uPlane: Uint8Array, vPlane: Uint8Array, uvStride: number): void {
  const { width, height, data } = img, chromaHeight = (height + 1) >> 1, u = new Uint8Array(width), v = new Uint8Array(width);
  for (let y = 0; y < height; y++) {
    // 이 줄에 가장 가까운 색차 줄과 그다음 줄
    const k = (y + 1) >> 1; let near = k, far = k - 1;
    if (y === 0) near = far = 0; else if (y & 1) { near = k - 1; far = Math.min(k, chromaHeight - 1); }
    const nearAt = (near + 1) * uvStride + 1, farAt = (far + 1) * uvStride + 1;
    upsampleRow(uPlane, nearAt, farAt, u); upsampleRow(vPlane, nearAt, farAt, v);
    const yAt = (y + 1) * yStride + 1;
    for (let x = 0, to = y * width * 4; x < width; x++, to += 4) putYUV(data, to, yPlane[yAt + x], u[x], v[x]);
  }
}

function upsampleRow(plane: Uint8Array, nearAt: number, farAt: number, out: Uint8Array): void {
  const width = out.length; out[0] = (3 * plane[nearAt] + plane[farAt] + 2) >> 2;
  for (let c = 1; 2 * c - 1 < width; c++) {
    const tl = plane[nearAt + c - 1], l = plane[farAt + c - 1];
    if (2 * c === width) { out[2 * c - 1] = (3 * tl + l + 2) >> 2; break; }
    const t = plane[nearAt + c], r = plane[farAt + c], average = tl + t + l + r + 8;
    out[2 * c - 1] = (((average + 2 * (t + l)) >> 3) + tl) >> 1;
    if (2 * c < width) out[2 * c] = (((average + 2 * (tl + r)) >> 3) + t) >> 1;
  }
}

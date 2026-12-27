// 그림 파일(PNG, WebP) 읽기. 파일 앞의 서명을 보고 맞는 해독기로 보내요.
import { readFileSync } from 'node:fs';
import { PngError, decodePng, isPng, type Image } from './png.ts';
import { WebpError, decodeWebp, isWebp } from './webp.ts';

/** 그림 파일을 읽지 못했을 때 (형식이 다르거나 파일이 깨졌을 때). message는 사람이 읽는 한국어 까닭이에요 */
export class ImageError extends Error {}

const guessKind = (b: Uint8Array): string => {
  if (b[0] === 0xff && b[1] === 0xd8) return ' (JPEG 그림이에요. JPEG는 투명한 배경을 담지 못하고 압축 손실이 있어서 PNG나 WebP로 받아 주세요)';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return ' (GIF 그림이에요. PNG나 WebP로 받아 주세요)';
  if (b[0] === 0x42 && b[1] === 0x4d) return ' (BMP 그림이에요. PNG나 WebP로 받아 주세요)';
  if (b.length >= 12 && String.fromCharCode(b[4], b[5], b[6], b[7]) === 'ftyp' && /avi[fs]/.test(String.fromCharCode(b[8], b[9], b[10], b[11]))) return ' (AVIF나 HEIF 그림이에요. PNG나 WebP로 받아 주세요)';
  return '';
};

/** 파일 내용을 보고 PNG는 PNG 해독기로, WebP는 WebP 해독기로 보내요 */
export function decodeImage(buf: Buffer): Image {
  try {
    if (isPng(buf)) return decodePng(buf);
    if (isWebp(buf)) return decodeWebp(buf);
  } catch (e) {
    if (e instanceof PngError || e instanceof WebpError) throw new ImageError(e.message);
    throw e;
  }
  throw new ImageError(`PNG나 WebP 그림이 아니에요${guessKind(buf)}`);
}

export const readImage = (file: string): Image => decodeImage(readFileSync(file));

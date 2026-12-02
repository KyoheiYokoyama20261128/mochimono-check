import { base64Bytes, EXTRACT_LIMITS } from '../../../contract/relay';
import type { PreparedImage } from '../../application/info/ImagePreparer';

/** 長辺の上限（design-advice.md 8章 Q-A4） */
export const IMAGE_LONG_SIDE_MAX = 1600;
export const JPEG_QUALITY = 0.8;

/** 長辺を maxSide 以下にする大きさ（拡大はしない） */
export function fitSize(width: number, height: number, maxSide = IMAGE_LONG_SIDE_MAX): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * canvas を JPEG（base64）にする。1.5MB を超えたら品質を下げてやり直す。
 * 透明な部分は白にしておくこと（呼び出し側で白で塗ってから描く）
 */
export function canvasToJpeg(canvas: HTMLCanvasElement): PreparedImage {
  for (const quality of [JPEG_QUALITY, 0.6, 0.45]) {
    const data = canvas.toDataURL('image/jpeg', quality).replace(/^data:image\/jpeg;base64,/u, '');
    if (base64Bytes(data) <= EXTRACT_LIMITS.imageMaxBytes) return { mimeType: 'image/jpeg', data };
  }
  throw new Error('image too large');
}

/** 白で塗った canvas を作る */
export function whiteCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('canvas 2d unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}

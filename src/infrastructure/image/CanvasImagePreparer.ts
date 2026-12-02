import type { ImagePreparer, PreparedImage } from '../../application/info/ImagePreparer';
import { FileReadError } from '../../application/info/importErrors';
import { canvasToJpeg, fitSize, whiteCanvas } from './canvasJpeg';

/**
 * 写真を長辺 1600px・品質 0.8 の JPEG にする（design-advice.md 1.3）。
 * 向きは createImageBitmap の imageOrientation: 'from-image'（EXIF）で直す。ファイル本体は保存しない
 */
export class CanvasImagePreparer implements ImagePreparer {
  async prepare(image: Blob): Promise<PreparedImage> {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(image, { imageOrientation: 'from-image' });
    } catch (e) {
      throw new FileReadError('image', { cause: e });
    }
    try {
      const size = fitSize(bitmap.width, bitmap.height);
      const { canvas, ctx } = whiteCanvas(size.width, size.height);
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      return canvasToJpeg(canvas);
    } catch (e) {
      throw new FileReadError('image', { cause: e });
    } finally {
      bitmap.close();
    }
  }
}

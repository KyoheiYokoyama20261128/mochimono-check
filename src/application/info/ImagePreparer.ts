/** 中継サーバーに送る画像（base64。data: の前置きなし） */
export interface PreparedImage {
  mimeType: 'image/jpeg' | 'image/png';
  data: string;
}

/** 写真の縮小・JPEG 化（実装: CanvasImagePreparer。長辺 1600px・品質 0.8。読めなければ FileReadError） */
export interface ImagePreparer {
  prepare(image: Blob): Promise<PreparedImage>;
}

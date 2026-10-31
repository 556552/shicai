import type { CropRect } from './modules/documentImportCropGeometry'

/** JPEG 没有 alpha；与文档判空使用同一白纸底，PNG/WebP 保留原始透明通道。 */
export function drawCroppedImage(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: CanvasImageSource,
  rect: CropRect,
  width: number,
  height: number,
  mimeType: string,
) {
  if (mimeType === 'image/jpeg') {
    context.fillStyle = 'white'
    context.fillRect(0, 0, width, height)
  }
  context.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, width, height)
}
import { createCanvas, loadImage } from '@napi-rs/canvas'
import jsQR from 'jsqr'

const MAX_QR_SCAN_DIMENSION = 3000
const MAX_QR_SCAN_PIXELS = 6_000_000

export async function scanPosterQrCode(imageBytes: Buffer): Promise<string | null> {
  const image = await loadImage(imageBytes)
  const scale = Math.min(
    2,
    MAX_QR_SCAN_DIMENSION / Math.max(image.width, image.height),
    Math.sqrt(MAX_QR_SCAN_PIXELS / (image.width * image.height)),
  )
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0, width, height)
  const { data } = context.getImageData(0, 0, width, height)
  return jsQR(data, width, height, { inversionAttempts: 'attemptBoth' })?.data ?? null
}

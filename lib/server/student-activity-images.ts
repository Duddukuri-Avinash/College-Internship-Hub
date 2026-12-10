import { createCanvas, loadImage } from '@napi-rs/canvas'

import { ApiError } from './http'
import {
  detectStudentActivityPosterMimeType,
  STUDENT_ACTIVITY_POSTER_HEIGHT,
  STUDENT_ACTIVITY_POSTER_WIDTH,
} from '../student-activities'

const MAX_STUDENT_ACTIVITY_POSTER_PIXELS = 25_000_000

export async function normalizeStudentActivityPoster(data: Buffer) {
  if (!detectStudentActivityPosterMimeType(data)) {
    throw new ApiError('Upload a valid PNG, JPEG, or WebP poster image.', 422)
  }

  let image: Awaited<ReturnType<typeof loadImage>>
  try {
    image = await loadImage(data)
  } catch {
    throw new ApiError('The poster image could not be decoded. Upload a valid image.', 422)
  }

  if (
    !Number.isSafeInteger(image.width)
    || !Number.isSafeInteger(image.height)
    || image.width <= 0
    || image.height <= 0
    || image.width * image.height > MAX_STUDENT_ACTIVITY_POSTER_PIXELS
  ) {
    throw new ApiError('The poster image dimensions are too large.', 413)
  }

  const scale = Math.max(
    STUDENT_ACTIVITY_POSTER_WIDTH / image.width,
    STUDENT_ACTIVITY_POSTER_HEIGHT / image.height,
  )
  const width = Math.ceil(image.width * scale)
  const height = Math.ceil(image.height * scale)
  const canvas = createCanvas(STUDENT_ACTIVITY_POSTER_WIDTH, STUDENT_ACTIVITY_POSTER_HEIGHT)
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, STUDENT_ACTIVITY_POSTER_WIDTH, STUDENT_ACTIVITY_POSTER_HEIGHT)
  context.drawImage(
    image,
    (STUDENT_ACTIVITY_POSTER_WIDTH - width) / 2,
    (STUDENT_ACTIVITY_POSTER_HEIGHT - height) / 2,
    width,
    height,
  )

  return { data: canvas.toBuffer('image/webp', 82), mimeType: 'image/webp' }
}

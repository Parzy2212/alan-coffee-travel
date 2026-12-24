// A phone writes the place and time into every photo, and the website's pictures can be opened by anyone.
// Drawing the picture again keeps only what is seen, and makes a phone photo small enough for a slow connection.
const LONGEST = 1600

export class BadPicture extends Error {}
export const BAD_PICTURE_TH = 'เปิดไฟล์รูปนี้ไม่ได้ ให้เลือกรูปแบบ JPG หรือ PNG แทน'

export async function cleanPicture(file: File): Promise<{ blob: Blob; ext: 'png' | 'jpg' }> {
  let seen: ImageBitmap
  try {
    seen = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new BadPicture(`cannot open ${file.type || 'this file'}`)
  }
  const scale = Math.min(1, LONGEST / Math.max(seen.width, seen.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(seen.width * scale)
  canvas.height = Math.round(seen.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas is not available')
  const png = file.type === 'image/png'
  if (!png) { // jpg has no see-through parts: they would turn black
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(seen, 0, 0, canvas.width, canvas.height)
  seen.close()
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, png ? 'image/png' : 'image/jpeg', 0.8))
  if (!blob) throw new Error('the picture could not be saved again')
  return { blob, ext: png ? 'png' : 'jpg' }
}

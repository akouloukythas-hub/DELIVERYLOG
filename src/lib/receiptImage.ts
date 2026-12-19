const MAX_DIMENSION = 1600
const PRIMARY_JPEG_QUALITY = 0.82
const FALLBACK_JPEG_QUALITY = 0.68
const TARGET_MAX_BYTES = 1_500_000
const MAX_INPUT_FILE_BYTES = 20 * 1024 * 1024

export type PreparedReceiptImage = {
  imageBase64: string
  mimeType: 'image/jpeg'
  previewUrl: string
  byteSize: number
}

export class ReceiptImageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReceiptImageError'
  }
}

function isLikelyImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true
  if (!file.type) {
    return /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)
  }
  return false
}

function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new ReceiptImageError('Αποτυχία επεξεργασίας της εικόνας.'))
          return
        }
        resolve(blob)
      },
      'image/jpeg',
      quality,
    )
  })
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      const base64 = comma >= 0 ? result.slice(comma + 1) : result
      if (!base64) {
        reject(new ReceiptImageError('Αποτυχία ανάγνωσης της εικόνας.'))
        return
      }
      resolve(base64)
    }
    reader.onerror = () => {
      reject(new ReceiptImageError('Αποτυχία ανάγνωσης της εικόνας.'))
    }
    reader.readAsDataURL(blob)
  })
}

function loadImageElement(file: File): Promise<{
  source: HTMLImageElement
  width: number
  height: number
  cleanup: () => void
}> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(url),
      })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(
        new ReceiptImageError(
          'Δεν υποστηρίζεται αυτή η μορφή εικόνας. Δοκίμασε JPEG, PNG ή WebP.',
        ),
      )
    }
    img.src = url
  })
}

async function decodeImage(file: File): Promise<{
  source: CanvasImageSource
  width: number
  height: number
  cleanup: () => void
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      }
    } catch {
      // Fallback to HTMLImageElement if createImageBitmap fails on this browser/format.
    }
  }
  return loadImageElement(file)
}

export async function prepareReceiptImage(
  file: File,
): Promise<PreparedReceiptImage> {
  if (!isLikelyImageFile(file)) {
    throw new ReceiptImageError('Επίλεξε ένα αρχείο εικόνας (JPEG, PNG ή WebP).')
  }
  if (file.size === 0) {
    throw new ReceiptImageError('Το αρχείο εικόνας είναι κενό.')
  }
  if (file.size > MAX_INPUT_FILE_BYTES) {
    throw new ReceiptImageError('Η φωτογραφία είναι πολύ μεγάλη (όριο 20 MB).')
  }

  const decoded = await decodeImage(file)
  try {
    const longest = Math.max(decoded.width, decoded.height)
    const scale = longest > MAX_DIMENSION ? MAX_DIMENSION / longest : 1
    const targetWidth = Math.max(1, Math.round(decoded.width * scale))
    const targetHeight = Math.max(1, Math.round(decoded.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetWidth
    canvas.height = targetHeight

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new ReceiptImageError('Αποτυχία προετοιμασίας της εικόνας.')
    }

    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, targetWidth, targetHeight)
    ctx.drawImage(decoded.source, 0, 0, targetWidth, targetHeight)

    let blob = await canvasToJpegBlob(canvas, PRIMARY_JPEG_QUALITY)
    if (blob.size > TARGET_MAX_BYTES) {
      blob = await canvasToJpegBlob(canvas, FALLBACK_JPEG_QUALITY)
    }
    if (blob.size > 1_900_000) {
      throw new ReceiptImageError(
        'Η φωτογραφία παραμένει πολύ μεγάλη μετά τη συμπίεση. Δοκίμασε πιο κοντινή λήψη.',
      )
    }

    const imageBase64 = await blobToBase64(blob)
    const previewUrl = URL.createObjectURL(blob)

    return {
      imageBase64,
      mimeType: 'image/jpeg',
      previewUrl,
      byteSize: blob.size,
    }
  } finally {
    decoded.cleanup()
  }
}

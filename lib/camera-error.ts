export const CAMERA_ERROR_GENERIC = 'เปิดกล้องไม่สำเร็จ กดลองใหม่ ถ้ายังไม่ได้ให้แจ้งผู้จัดการ'

export function cameraErrorText(e: unknown): string {
  const name = e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'เบราว์เซอร์ยังไม่อนุญาตให้ใช้กล้อง: กดรูปกุญแจซ้ายของช่องที่อยู่เว็บ → กล้อง → อนุญาต แล้วกดลองใหม่'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'ไม่พบกล้องในเครื่องนี้ ให้ใช้แท็บเล็ตหรือมือถือของร้าน'
    case 'NotReadableError':
      return 'กล้องถูกโปรแกรมอื่นใช้อยู่ ปิดโปรแกรมนั้นแล้วกดลองใหม่'
    default:
      return CAMERA_ERROR_GENERIC
  }
}

// The POS does not know when somebody who forgot to clock out left. The next clock-in closes that shift with the leaving
// time equal to the starting time (pos_shift_start): a mark, not a shift of 0 minutes.
export type WorkShift = { clocked_in: string; clocked_out: string | null; total_minutes: number | null }

export const forgotToClockOut = (s: WorkShift) => s.clocked_out !== null && s.clocked_out === s.clocked_in

export function shiftTotals(shifts: WorkShift[]) {
  const done = shifts.filter(s => s.clocked_out && !forgotToClockOut(s))
  return {
    done: done.length,
    minutes: done.reduce((sum, s) => sum + (s.total_minutes ?? 0), 0),
    forgotten: shifts.filter(forgotToClockOut).length,
  }
}

const LONGEST_SHIFT_MS = 24 * 60 * 60 * 1000

// still open after longer than any real shift: somebody went home without clocking out
export const stillOpenTooLong = (clockedIn: string, now = Date.now()) => now - new Date(clockedIn).getTime() > LONGEST_SHIFT_MS

// the value a datetime-local field takes, in the time of this device (as the list shows it)
export function fieldTime(at: Date) {
  return new Date(at.getTime() - at.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

// what is wrong with a leaving time typed for a shift, or null; nextIn = when the same person started the shift after it
export function leavingTimeError(clockedIn: string, typed: string, now = new Date(), nextIn?: string): string | null {
  const out = new Date(typed).getTime(), start = new Date(clockedIn).getTime()
  if (Number.isNaN(out)) return 'ใส่วันและเวลาที่ออก'
  if (out <= start) return 'เวลาออกต้องหลังเวลาเข้า'
  if (out > now.getTime()) return 'เวลาออกยังมาไม่ถึง'
  if (nextIn && out > new Date(nextIn).getTime()) return 'เวลาออกเลยเวลาเข้างานครั้งถัดไป'
  if (out - start > LONGEST_SHIFT_MS) return 'นานเกิน 24 ชั่วโมง ตรวจวันที่อีกครั้ง'
  return null
}

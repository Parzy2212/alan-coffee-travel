// A shift closed because its owner forgot to clock out is not paid as 0 minutes.
// Run: node --test scripts/test-shift-hours.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fieldTime, forgotToClockOut, leavingTimeError, shiftTotals } from '../lib/shift-hours.ts'

const IN = '2026-12-23T11:00:00.123456+00:00'
const normal = { clocked_in: IN, clocked_out: '2026-12-23T16:30:00+00:00', total_minutes: 330 }
const forgotten = { clocked_in: IN, clocked_out: IN, total_minutes: 0 }
const working = { clocked_in: IN, clocked_out: null, total_minutes: null }
const NOW = new Date('2026-12-26T00:00:00Z')

test('only a leaving time equal to the starting time means forgotten', () => {
  assert.equal(forgotToClockOut(forgotten), true)
  assert.equal(forgotToClockOut(normal), false)
  assert.equal(forgotToClockOut(working), false)
  assert.equal(forgotToClockOut({ clocked_in: IN, clocked_out: '2026-12-23T11:00:20+00:00', total_minutes: 0 }), false)
})
test('totals leave it out and say how many', () => {
  assert.deepEqual(shiftTotals([normal, forgotten, working]), { done: 1, minutes: 330, forgotten: 1 })
})
test('a leaving time must be after the start, in the past and within 24 hours', () => {
  assert.equal(leavingTimeError(IN, '2026-12-23T16:30:00Z', NOW), null)
  assert.match(leavingTimeError(IN, '', NOW), /ใส่วัน/)
  assert.match(leavingTimeError(IN, IN, NOW), /หลังเวลาเข้า/)
  assert.match(leavingTimeError(IN, '2026-12-27T01:00:00Z', NOW), /ยังมาไม่ถึง/)
  assert.match(leavingTimeError(IN, '2026-12-24T11:01:00Z', NOW), /24 ชั่วโมง/)
})
test('a leaving time cannot run into the next shift: those hours would be paid twice', () => {
  const next = '2026-12-23T18:00:30Z'
  assert.equal(leavingTimeError(IN, '2026-12-23T18:00:00Z', NOW, next), null)
  assert.match(leavingTimeError(IN, '2026-12-23T18:01:00Z', NOW, next), /เข้างานครั้งถัดไป/)
})
test('the field shows the time of this device', () => {
  assert.equal(new Date(fieldTime(new Date('2026-12-23T11:00:00Z'))).toISOString(), '2026-12-23T11:00:00.000Z')
})

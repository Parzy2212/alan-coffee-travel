// Run: node --test scripts/test-camera-error.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cameraErrorText, CAMERA_ERROR_GENERIC } from '../lib/camera-error.ts'

const dom = (name) => new DOMException('raw browser text', name)

test('permission errors tell staff how to allow the camera', () => {
  for (const name of ['NotAllowedError', 'SecurityError']) {
    const t = cameraErrorText(dom(name))
    assert.match(t, /อนุญาต/)
    assert.match(t, /ลองใหม่/)
  }
})

test('missing camera', () => {
  assert.match(cameraErrorText(dom('NotFoundError')), /ไม่พบกล้อง/)
  const over = new Error('x'); over.name = 'OverconstrainedError'
  assert.match(cameraErrorText(over), /ไม่พบกล้อง/)
})

test('camera busy', () => {
  assert.match(cameraErrorText(dom('NotReadableError')), /โปรแกรมอื่น/)
})

test('anything else gets the generic Thai text, never the raw error', () => {
  const cases = [dom('AbortError'), new TypeError("Cannot read properties of undefined (reading 'getUserMedia')"),
    'NotAllowedError', null, undefined, 42, {}, { name: 123 }]
  for (const e of cases) {
    const t = cameraErrorText(e)
    assert.equal(t, CAMERA_ERROR_GENERIC)
    assert.doesNotMatch(t, /[A-Za-z]/)
  }
})

test('no message ever contains English or the raw browser text', () => {
  for (const name of ['NotAllowedError', 'SecurityError', 'NotFoundError', 'OverconstrainedError', 'NotReadableError']) {
    assert.doesNotMatch(cameraErrorText(dom(name)), /[A-Za-z]/)
  }
})

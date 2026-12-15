'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { getFaceApi } from '@/lib/faceapi'
import { cameraErrorText } from '@/lib/camera-error'

// Blink twice, then compare the face with the registered one. Used by the /staff kiosk and the phone page.
// Runs in the browser, so it can be bypassed by someone who writes their own client; the photo is kept for the owner.

export type FaceStatus = 'idle' | 'loading' | 'live' | 'verifying' | 'pass' | 'fail' | 'no_face' | 'error'
export const REQUIRED_BLINKS = 2
export const MODELS_ERROR_TEXT = 'โหลดระบบตรวจใบหน้าไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกด "โหลดหน้าใหม่"'
const EYES_CLOSED_EAR = 0.25
const MATCH_DISTANCE = 0.5

type Point = { x: number; y: number }
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
// eye openness; pts = the 68 landmarks, start = 36 (left eye) or 42 (right eye)
const eyeEAR = (pts: Point[], start: number) =>
  (dist(pts[start + 1], pts[start + 5]) + dist(pts[start + 2], pts[start + 4])) / (2 * dist(pts[start], pts[start + 3]))

export type FaceError = { kind: 'camera' | 'models' | 'match'; text: string }

export function useFaceCheck(descriptor: number[] | null, onPass: (photo: Blob) => void) {
  const [status, setStatus] = useState<FaceStatus>('idle')
  const [blinks, setBlinks] = useState(0)
  const [faceFound, setFaceFound] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const [distance, setDistance] = useState<number | null>(null)
  const [error, setError] = useState<FaceError | null>(null)

  const run = useRef(0)  // a newer start / leaving the screen makes everything older stop
  const stream = useRef<MediaStream | null>(null)
  const video = useRef<HTMLVideoElement | null>(null)
  const latest = useRef({ descriptor, onPass })
  useEffect(() => { latest.current = { descriptor, onPass } })

  const attach = (node: HTMLVideoElement, s: MediaStream) => {
    node.srcObject = s
    node.onloadedmetadata = () => { node.play().catch(e => console.warn('[face] video play:', e)) }
  }
  const videoRef = useCallback((node: HTMLVideoElement | null) => {
    video.current = node
    if (node && stream.current) attach(node, stream.current)
  }, [])

  const stop = useCallback(() => {
    run.current++
    stream.current?.getTracks().forEach(t => t.stop())
    stream.current = null
  }, [])
  useEffect(() => stop, [stop])

  const start = useCallback(async () => {
    stop()
    const me = run.current
    const current = () => run.current === me
    const fail = (kind: FaceError['kind'], text: string) => { stop(); setError({ kind, text }); setStatus('error') }
    setStatus('loading'); setError(null); setBlinks(0); setFaceFound(false); setPreview(null); setDistance(null)

    let s: MediaStream
    try {
      s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } })
    } catch (e) {
      console.warn('[face] camera failed:', e)
      if (current()) fail('camera', cameraErrorText(e))
      return
    }
    if (!current()) { s.getTracks().forEach(t => t.stop()); return }
    stream.current = s

    let fa: Awaited<ReturnType<typeof getFaceApi>>
    try {
      fa = await getFaceApi()
    } catch (e) {
      console.warn('[face] models failed:', e)
      // the failed load stays cached in getFaceApi: only a page reload recovers, so the screens offer that
      if (current()) fail('models', MODELS_ERROR_TEXT)
      return
    }
    if (!current()) return
    setStatus('live')

    try {
      let count = 0, closed = false
      while (count < REQUIRED_BLINKS) {
        // one detection at a time (a slow phone would pile them up), with a frame in between for the screen
        await new Promise(r => setTimeout(r, 60))
        if (!current()) return
        const v = video.current
        if (!v || v.readyState < 2 || v.videoWidth === 0) continue
        const det = await fa.detectSingleFace(v, new fa.TinyFaceDetectorOptions({ scoreThreshold: 0.5 })).withFaceLandmarks()
        if (!current()) return
        setFaceFound(!!det)
        if (!det) continue
        const pts = det.landmarks.positions
        const ear = (eyeEAR(pts, 36) + eyeEAR(pts, 42)) / 2
        if (ear < EYES_CLOSED_EAR) closed = true
        else if (closed) { closed = false; count++; setBlinks(count) }
      }

      const v = video.current
      if (!v) return
      const photo = document.createElement('canvas')
      photo.width = v.videoWidth; photo.height = v.videoHeight
      photo.getContext('2d')!.drawImage(v, 0, 0)
      s.getTracks().forEach(t => t.stop())
      setPreview(photo.toDataURL('image/jpeg', 0.88)); setStatus('verifying')

      const det = await fa.detectSingleFace(photo, new fa.TinyFaceDetectorOptions()).withFaceLandmarks().withFaceDescriptor()
      if (!current()) return
      if (!det) { setStatus('no_face'); return }
      const d = fa.euclideanDistance(Array.from(det.descriptor), latest.current.descriptor!)
      setDistance(d)
      if (d >= MATCH_DISTANCE) { setStatus('fail'); return }
      const blob = await new Promise<Blob | null>(r => photo.toBlob(r, 'image/jpeg', 0.85))
      if (!current()) return
      if (!blob) throw new Error('the photo could not be made')
      setStatus('pass')
      latest.current.onPass(blob)
    } catch (e) {
      console.error('[face]', e)
      if (current()) fail('match', 'ตรวจใบหน้าไม่สำเร็จ กดลองใหม่')
    }
  }, [stop])

  return { status, blinks, faceFound, preview, distance, error, videoRef, start, stop }
}

/** False only when the browser is sure there is no camera (or cannot use one at all, e.g. no https). */
export async function hasCamera(): Promise<boolean> {
  if (!navigator.mediaDevices?.enumerateDevices) return false
  return (await navigator.mediaDevices.enumerateDevices()).some(d => d.kind === 'videoinput')
}

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { facePercent, getFaceApi, getFaceDetector, onFaceProgress } from '@/lib/faceapi'
import { CAMERA_ERROR_GENERIC, cameraErrorText } from '@/lib/camera-error'

// Blink twice, then compare the face with the registered one. Used by the /staff kiosk and the phone page.
// Runs in the browser, so it can be bypassed by someone who writes their own client; the photo is kept for the owner.

// loading = waiting for the camera, starting = picture on screen but the check is not running yet
export type FaceStatus = 'idle' | 'loading' | 'starting' | 'live' | 'verifying' | 'pass' | 'fail' | 'no_face' | 'error'
export const REQUIRED_BLINKS = 2
export const MODELS_ERROR_TEXT = 'โหลดระบบตรวจใบหน้าไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกด "โหลดหน้าใหม่"'
const EYES_CLOSED_EAR = 0.25
const MATCH_DISTANCE = 0.5
const NO_PICTURE_MS = 10_000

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

  const [percent, setPercent] = useState(0)  // of the models the current status waits for
  const step = status === 'verifying' ? 'recognition' : 'detector'
  useEffect(() => {
    const show = () => setPercent(facePercent(step))
    show()
    return onFaceProgress(show)
  }, [step])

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
    setStatus('starting')

    const load = async (models: typeof getFaceApi) => {
      try {
        return await models()
      } catch (e) {
        console.warn('[face] models failed:', e)
        if (current()) fail('models', MODELS_ERROR_TEXT)
        return null
      }
    }
    const fa = await load(getFaceDetector)
    if (!fa || !current()) return
    // the big model comes down while the person blinks; a failure here is tried again, and shown, when it is needed
    getFaceApi().catch(e => console.warn('[face] background load:', e))

    try {
      let count = 0, closed = false, lastPicture = Date.now()
      while (count < REQUIRED_BLINKS) {
        // one detection at a time (a slow phone would pile them up), with a frame in between for the screen
        await new Promise(r => setTimeout(r, 60))
        if (!current()) return
        const v = video.current
        // below 3 the library waits for an event a video never sends, so the check would hang without a word
        if (!v || v.readyState < 3 || v.videoWidth === 0) {
          if (Date.now() - lastPicture > NO_PICTURE_MS) { fail('camera', CAMERA_ERROR_GENERIC); return }
          continue
        }
        const det = await fa.detectSingleFace(v, new fa.TinyFaceDetectorOptions({ scoreThreshold: 0.5 })).withFaceLandmarks()
        if (!current()) return
        setStatus('live')  // only now: the first detection also starts the graphics code, which takes seconds
        setFaceFound(!!det)
        lastPicture = Date.now()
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
      if (!await load(getFaceApi) || !current()) return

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

  const cameraOn = status === 'starting' || status === 'live'
  const waitText =
    status === 'loading' ? 'กำลังเปิดกล้อง...'
    : status === 'starting' ? (percent < 100 ? `กำลังโหลดระบบตรวจใบหน้า ${percent}%` : 'กำลังเริ่มตรวจใบหน้า...')
    : status === 'verifying' ? (percent < 100 ? `กำลังโหลดระบบเทียบใบหน้า ${percent}%` : 'กำลังตรวจใบหน้า...')
    : null
  return { status, cameraOn, waitText, blinks, faceFound, preview, distance, error, videoRef, start, stop }
}

/** False only when the browser is sure there is no camera (or cannot use one at all, e.g. no https). */
export async function hasCamera(): Promise<boolean> {
  if (!navigator.mediaDevices?.enumerateDevices) return false
  return (await navigator.mediaDevices.enumerateDevices()).some(d => d.kind === 'videoinput')
}

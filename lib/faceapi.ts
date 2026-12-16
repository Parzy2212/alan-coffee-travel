/**
 * Shared face-api.js loader — client-side only (dynamic import, so the library never runs during SSR).
 * Loaded in two steps: the small models that find a face (0.55 MB), then the one that recognises it (6.4 MB),
 * so the camera check can begin while the big one is still on its way.
 * Each step is loaded once per page session; a failed load is forgotten, so the next call tries again.
 */

type FaceApi = typeof import('face-api.js')
type WeightMap = Parameters<FaceApi['nets']['faceRecognitionNet']['loadFromWeightMap']>[0]
type Weight = { name: string; shape: number[]; quantization?: { dtype: string; scale: number; min: number } }

const MODELS = {
  detector: ['tiny_face_detector_model', 'face_landmark_68_model'],
  recognition: ['face_recognition_model'],
} as const
export type FaceStep = keyof typeof MODELS

// a slow download may take as long as it needs; one that delivers nothing for this long is given up
const STALL_MS = 15_000
const CODE_TIMEOUT_MS = 30_000

const progress: Record<FaceStep, { done: number; total: number }> = { detector: { done: 0, total: 0 }, recognition: { done: 0, total: 0 } }
const listeners = new Set<() => void>()
const changed = () => listeners.forEach(l => l())

export function onFaceProgress(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function facePercent(step: FaceStep): number {
  const { done, total } = progress[step]
  return total ? Math.min(100, Math.floor((done / total) * 100)) : 0
}

async function download(url: string, onBytes: (n: number) => void): Promise<Uint8Array> {
  const abort = new AbortController()
  const giveUp = () => abort.abort(new Error(`${url}: no data for ${STALL_MS / 1000} s`))
  let timer = setTimeout(giveUp, STALL_MS)
  try {
    const res = await fetch(url, { signal: abort.signal })
    if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`)
    const reader = res.body.getReader()
    const parts: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      clearTimeout(timer); timer = setTimeout(giveUp, STALL_MS)
      parts.push(value); size += value.length; onBytes(value.length)
    }
    const all = new Uint8Array(size)
    let at = 0
    for (const p of parts) { all.set(p, at); at += p.length }
    return all
  } finally {
    clearTimeout(timer)
  }
}

const count = (w: Weight) => w.shape.reduce((a, b) => a * b, 1)
const byteSize = (w: Weight) => count(w) * (w.quantization ? 1 : 4)

// The library's own decoder calls a function per number (5.6 million): with the browser slowed 6 times, 15 s of frozen screen against 0.2 s here
function decode(fa: FaceApi, weights: Weight[], bytes: Uint8Array): WeightMap {
  const map: WeightMap = {}
  let at = 0
  for (const w of weights) {
    const n = count(w), q = w.quantization
    if (q && q.dtype !== 'uint8') throw new Error(`${w.name}: ${q.dtype} weights are not supported`)
    const raw = bytes.slice(at, at + byteSize(w))
    if (raw.length !== byteSize(w)) throw new Error(`${w.name}: the model file is incomplete`)
    let values: Float32Array
    if (q) {
      values = new Float32Array(n)
      for (let i = 0; i < n; i++) values[i] = raw[i] * q.scale + q.min
    } else values = new Float32Array(raw.buffer)
    map[w.name] = fa.tf.tensor(values, w.shape)
    at += raw.length
  }
  return map
}

async function loadStep(fa: FaceApi, step: FaceStep): Promise<void> {
  // a new object: what is left of a failed attempt must not add to this one's count
  const p = progress[step] = { done: 0, total: 0 }
  changed()
  const manifests = await Promise.all(MODELS[step].map(async name => {
    const json = new TextDecoder().decode(await download(`/models/${name}-weights_manifest.json`, () => {}))
    return (JSON.parse(json) as { weights: Weight[] }[]).flatMap(g => g.weights)
  }))
  p.total = manifests.flat().reduce((sum, w) => sum + byteSize(w), 0)
  const files = await Promise.all(MODELS[step].map(name => download(`/models/${name}.bin`, n => { p.done += n; changed() })))
  const nets = step === 'detector' ? [fa.nets.tinyFaceDetector, fa.nets.faceLandmark68Net] : [fa.nets.faceRecognitionNet]
  nets.forEach((net, i) => net.loadFromWeightMap(decode(fa, manifests[i], files[i])))
}

function loadCode(): Promise<FaceApi> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('face-api.js: the code did not arrive')), CODE_TIMEOUT_MS) })
  return Promise.race([import('face-api.js'), late]).finally(() => clearTimeout(timer))
}

function once(load: () => Promise<FaceApi>): () => Promise<FaceApi> {
  let promise: Promise<FaceApi> | null = null
  return () => {
    if (!promise) {
      const mine = load()
      promise = mine
      mine.catch(() => { if (promise === mine) promise = null })
    }
    return promise
  }
}

/** Enough to find a face and its landmarks. */
export const getFaceDetector = once(async () => {
  const fa = await loadCode()
  await loadStep(fa, 'detector')
  return fa
})

/** Everything, including the model that tells people apart. */
export const getFaceApi = once(async () => {
  const fa = await getFaceDetector()
  await loadStep(fa, 'recognition')
  return fa
})

// Is a point inside Laos? Uses the exact province shapes (public/lao_admin1.geojson); the travel map draws a thinned copy.

type Ring = [number, number][]
export type Provinces = { features: { geometry: { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] } }[] }

function inRing(lat: number, lng: number, ring: Ring): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function insideProvinces(lat: number, lng: number, map: Provinces): boolean {
  return map.features.some(({ geometry: g }) =>
    (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).some(p => inRing(lat, lng, p[0])))
}

let loading: Promise<Provinces> | null = null

export async function isInLaos(lat: number, lng: number): Promise<boolean> {
  // far away: no need to load the 5.7 MB shape file
  if (lat < 13.8 || lat > 22.6 || lng < 100 || lng > 107.8) return false
  loading ??= fetch('/lao_admin1.geojson').then(r => {
    if (!r.ok) throw new Error(`lao_admin1.geojson ${r.status}`)
    return r.json() as Promise<Provinces>
  })
  try {
    return insideProvinces(lat, lng, await loading)
  } catch (e) {
    loading = null // the next check tries again
    throw e
  }
}

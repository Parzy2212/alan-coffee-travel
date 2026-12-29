'use client'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import { tr } from '@/lib/translations'
import { cleanText, track } from '@/lib/track'
import { ROUGH_ROADS } from '@/content/place-guides'
import type { Lang } from '@/contexts/LanguageContext'

type Destination = {
  id: string
  slug: string
  title_en: string
  excerpt_en: string | null
  region: string | null
  transport_price: string | null
  trip: string | null // distance and time from town
  location_lat: number | null
  location_lng: number | null
}

const HOME_PROVINCE = 'Attapeu'
const GAP_FROM = 1000 // metres between the end of the known road and the pin that are worth drawing
const ROUTES = '/place-routes.json' // slug -> the road from town, as [lat, lng] points

// Elements, not an HTML string: names and texts come from the database and must never run as code.
function popupContent(dest: Destination, details: string) {
  const box = document.createElement('div')
  box.className = 'dest-popup'
  const add = (tag: string, className: string, text: string | null) => {
    if (!text) return
    const el = document.createElement(tag)
    el.className = className
    el.textContent = text
    box.append(el)
  }
  add('p', 'dest-popup-title', dest.title_en)
  add('p', 'dest-popup-text', dest.excerpt_en)
  add('p', 'dest-popup-trip', dest.trip)
  add('p', '', dest.transport_price)
  const link = document.createElement('a')
  link.href = `/destinations/${encodeURIComponent(dest.slug)}`
  link.textContent = details
  box.append(link)
  return box
}

export default function DestinationMap({
  destinations,
  lang,
  selected,
  onOpen,
}: {
  destinations: Destination[]
  lang: Lang
  selected: { id: string } | null // a new object for each request, so asking for the same place again moves the map back to it
  onOpen?: (id: string | null) => void // which place's pop-up is open
}) {
  const destinationsRef = useRef(destinations)
  destinationsRef.current = destinations
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen

  const markersByIdRef = useRef<Record<string, any>>({})
  const [mapReady, setMapReady] = useState(false)

  const stringsRef = useRef({ details: tr('map_details', lang) })
  stringsRef.current = { details: tr('map_details', lang) }

  // Redraw markers + re-check which provinces have data whenever the
  // (filtered) destination list changes. This also covers the initial
  // load, where the map's Leaflet/GeoJSON setup finishes before the
  // parent's Supabase fetch resolves.
  useEffect(() => {
    const redrawMarkers = (window as any)._destRedrawMarkers
    if (redrawMarkers) redrawMarkers(destinations)
    const updateProvinces = (window as any)._destUpdateProvinces
    if (updateProvinces) updateProvinces(destinations)
  }, [destinations])

  useEffect(() => {
    if (typeof window === 'undefined') return
    let cancelled = false

    import('leaflet').then(m => m.default).then(async (L: any) => {
      if (cancelled) return

      const map = L.map('dest-map', { zoomControl: true, scrollWheelZoom: true })

      // CARTO's free basemap tiles now require a signed-up API key (their
      // anonymous tier was retired) -- without one every tile just shows an
      // "API KEY REQUIRED" watermark, which at a glance looks like a broken
      // map. Esri's World Light Gray Base is a real no-signup alternative.
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
        attribution: '© Esri, roads © OpenStreetMap contributors',
        maxZoom: 16,
      }).addTo(map)

      const res = await fetch('/lao-provinces.geojson')
      const admin1 = await res.json()
      if (cancelled) return

      const activeStyle = { color: '#0f3b36', weight: 1.5, fillColor: '#0f3b36', fillOpacity: 0.06 }
      const dimStyle = { color: 'rgba(20,32,29,0.25)', weight: 1, fillColor: '#14201d', fillOpacity: 0.02 }

      let homeBounds: any = null

      const provinceLayer = L.geoJSON(admin1, {
        style: () => dimStyle,
        onEachFeature: (feature: any, layer: any) => {
          const name = feature.properties.adm1_name || ''
          layer._provinceName = name
          layer._hasData = false

          if (name === HOME_PROVINCE) homeBounds = layer.getBounds()

          layer.on('mouseover', () => {
            layer.setStyle(layer._hasData ? { fillOpacity: 0.15, weight: 2.5 } : { fillOpacity: 0.08 })
          })
          layer.on('mouseout', () => layer.setStyle(layer._hasData ? activeStyle : dimStyle))
          layer.on('click', () => {
            if (layer._hasData) {
              map.fitBounds(layer.getBounds().pad(0.15))
            } else {
              layer.bindTooltip(
                document.createTextNode(name),
                { sticky: true }
              ).openTooltip(layer.getBounds().getCenter())
              setTimeout(() => layer.closeTooltip(), 2000)
            }
          })
        },
      }).addTo(map)

      map.fitBounds((homeBounds ?? provinceLayer.getBounds()).pad(0.1))

      function updateProvinceStyles(list: Destination[]) {
        const provincesWithData = new Set(
          list.map(d => d.region?.trim().toLowerCase()).filter(Boolean)
        )
        provinceLayer.eachLayer((layer: any) => {
          const hasData = provincesWithData.has((layer._provinceName || '').trim().toLowerCase())
          layer._hasData = hasData
          layer.setStyle(hasData ? activeStyle : dimStyle)
        })
      }
      updateProvinceStyles(destinationsRef.current)

      let markers: any[] = []

      let routes: Record<string, [number, number][]> = {}
      let routeLine: any = null
      let openSlug: string | null = null

      function showRoute(slug: string | null) {
        openSlug = slug
        routeLine?.remove()
        routeLine = null
        const road = slug ? routes[slug] : null
        if (!slug || !road) return
        const style = { color: '#1f5fa8', weight: 5, opacity: 0.85, interactive: false }, unchecked = { ...style, dashArray: '2 9' }
        routeLine = L.layerGroup([L.polyline(road, ROUGH_ROADS.has(slug) ? unchecked : style)]).addTo(map)
        const pin = destinationsRef.current.find(d => d.slug === slug), end = road[road.length - 1]
        if (pin?.location_lat && pin.location_lng && map.distance(end, [pin.location_lat, pin.location_lng]) > GAP_FROM) {
          routeLine.addLayer(L.polyline([end, [pin.location_lat, pin.location_lng]], unchecked))
        }
      }

      function drawMarkers(list: Destination[]) {
        markers.forEach(m => map.removeLayer(m))
        markers = []
        markersByIdRef.current = {}
        list.forEach(dest => {
          if (!dest.location_lat || !dest.location_lng) return
          const pinIcon = L.divIcon({
            className: '',
            html: `<div style="width:100%;height:100%;display:grid;place-items:center;cursor:pointer"><div style="background:#0f3b36;width:18px;height:18px;border-radius:999px;border:2px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.6)"></div></div>`,
            // The dot stays small; the area a finger can hit is 44 px, centred on the place.
            iconSize: [44, 44],
            iconAnchor: [22, 22],
          })
          const markerLabel = dest.region ? `${dest.title_en} — ${dest.region}` : dest.title_en
          const marker = L.marker([dest.location_lat, dest.location_lng], { icon: pinIcon, alt: markerLabel })
            .addTo(map)
            .bindPopup(
              popupContent(dest, stringsRef.current.details),
              { className: 'custom-popup', maxWidth: 280 }
            )
          marker.on('popupopen', () => {
            showRoute(dest.slug)
            onOpenRef.current?.(dest.id)
            track('pin', { t: cleanText(dest.slug) || undefined })
          })
          marker.on('popupclose', () => {
            showRoute(null)
            onOpenRef.current?.(null)
          })
          const markerEl = marker.getElement()
          if (markerEl) {
            markerEl.setAttribute('aria-label', markerLabel)
            markerEl.setAttribute('title', markerLabel)
          }
          markers.push(marker)
          markersByIdRef.current[dest.id] = { marker, dest }
        })
      }

      let openWhenThere = () => {}
      function flyToMarker(id: string) {
        const entry = markersByIdRef.current[id]
        if (!entry) return
        const { marker, dest } = entry
        map.off('moveend', openWhenThere)
        const road = routes[dest.slug]
        // the whole road when we have it; room above for the pop-up
        if (road) map.flyToBounds(L.latLngBounds(road).extend(marker.getLatLng()), { paddingTopLeft: [30, 230], paddingBottomRight: [30, 30], maxZoom: 14, duration: 0.6 })
        else map.flyTo([dest.location_lat, dest.location_lng], Math.max(map.getZoom(), 11), { duration: 0.6 })
        // The pop-up opens when the map has stopped: opened on the way, it is not moved in from the edge.
        // Asked for after the flight has begun, because beginning it ends an earlier move.
        openWhenThere = () => marker.openPopup()
        map.once('moveend', openWhenThere)
      }

      drawMarkers(destinationsRef.current)
      ;(window as any)._destRedrawMarkers = drawMarkers
      ;(window as any)._destUpdateProvinces = updateProvinceStyles
      ;(window as any)._destFlyToMarker = flyToMarker
      ;(window as any)._destMap = map
      if (!cancelled) setMapReady(true)

      // The roads are an extra and come last: without them, or while they are slow, the map still works.
      try {
        const answer = await fetch(ROUTES)
        if (!answer.ok) throw new Error(`HTTP ${answer.status}`)
        routes = await answer.json()
        if (!cancelled) showRoute(openSlug)
      } catch (error) {
        console.error('DestinationMap: no roads on the map', error)
      }
    })

    return () => {
      cancelled = true
      const map = (window as any)._destMap
      if (map) {
        map.remove()
        ;(window as any)._destMap = null
        ;(window as any)._destRedrawMarkers = null
        ;(window as any)._destUpdateProvinces = null
        ;(window as any)._destFlyToMarker = null
      }
    }
  }, [])

  // Also runs when mapReady changes: Leaflet loads asynchronously, and a request made before that must still be honoured.
  useEffect(() => {
    if (selected) (window as any)._destFlyToMarker?.(selected.id)
  }, [selected, mapReady])

  return (
    <>
      <style>{`
        .custom-popup .leaflet-popup-content-wrapper { background:transparent !important; border:none !important; box-shadow:none !important; padding:0 !important; }
        .leaflet-container .leaflet-control-zoom a { width:44px; height:44px; line-height:44px; font-size:24px; }
        .custom-popup .leaflet-popup-content { margin:0 !important; }
        .custom-popup .leaflet-popup-tip-container { display:none !important; }
        .dest-popup { background:#fff; color:#14201d; border-radius:10px; padding:16px; min-width:220px; box-shadow:0 4px 20px rgba(20,32,29,.25); font-family:var(--font-site); font-size:14px; line-height:1.5; }
        .leaflet-container .dest-popup p { margin:0 0 8px; }
        .leaflet-container .dest-popup .dest-popup-title { margin-right:20px; font-size:17px; font-weight:500; }
        .dest-popup-text { color:#465650; }
        .dest-popup-trip { color:#1f5fa8; font-weight:500; }
        .leaflet-container .dest-popup a { display:flex; align-items:center; justify-content:center; min-height:44px; background:#0f3b36; color:#fff; border-radius:10px; font-size:15px; font-weight:500; text-decoration:none; }
        .leaflet-popup-close-button { color:#465650 !important; top:8px !important; right:8px !important; }
      `}</style>
      <div id="dest-map" style={{ height: '100%', width: '100%', minHeight: '360px' }} />
    </>
  )
}

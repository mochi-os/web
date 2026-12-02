// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Map display component using Leaflet

import { t } from '@lingui/core/macro'
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { DivIcon, Map as LeafletMap } from 'leaflet'
import 'leaflet/dist/leaflet.css'

/** A raster tile source: a URL template with {z}/{x}/{y}, and the credit it requires. */
export interface MapTiles {
  url: string
  attribution: string
}

// OpenStreetMap's own tiles, so a server that has configured nothing still
// renders a map and credits its source. Operators point this at a provider
// of their own through the map tile system settings.
export const MAP_TILES_DEFAULT: MapTiles = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '© OpenStreetMap contributors',
}

const MapTilesContext = createContext<MapTiles>(MAP_TILES_DEFAULT)

/** Supplies every MapView below it with the server's tile source. */
export function MapTilesProvider({
  tiles,
  children,
}: {
  tiles?: MapTiles | null
  children: ReactNode
}) {
  return (
    <MapTilesContext.Provider value={tiles?.url ? tiles : MAP_TILES_DEFAULT}>
      {children}
    </MapTilesContext.Provider>
  )
}

export function useMapTiles(): MapTiles {
  return useContext(MapTilesContext)
}

// Leaflet assigns the attribution with innerHTML; the credit is shown as text.
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Blue marker icon as inline SVG (origin/checkin)
const blueMarkerSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 36" width="24" height="36">
  <path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 24 12 24s12-15 12-24c0-6.6-5.4-12-12-12z" fill="#3b82f6"/>
  <circle cx="12" cy="12" r="5" fill="white"/>
</svg>`

// Green marker icon as inline SVG (destination)
const greenMarkerSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 36" width="24" height="36">
  <path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 24 12 24s12-15 12-24c0-6.6-5.4-12-12-12z" fill="#22c55e"/>
  <circle cx="12" cy="12" r="5" fill="white"/>
</svg>`

type Leaflet = typeof import('leaflet')

// Leaflet loads with the first map built, not with every page that could show
// one: it is the largest package in the library. A failed load is forgotten so
// the next map asks again.
let leaflet: Promise<Leaflet> | null = null
function loadLeaflet(): Promise<Leaflet> {
  leaflet ??= import('leaflet').then(
    (module) => module.default,
    (error: unknown) => {
      leaflet = null
      throw error
    }
  )
  return leaflet
}

// The marker icons, made once Leaflet is there to make them
let markerIcons: { blue: DivIcon; green: DivIcon } | null = null
function markers(L: Leaflet): { blue: DivIcon; green: DivIcon } {
  markerIcons ??= {
    blue: L.divIcon({
      html: blueMarkerSvg,
      className: '',
      iconSize: [24, 36],
      iconAnchor: [12, 36],
      popupAnchor: [0, -36],
    }),
    green: L.divIcon({
      html: greenMarkerSvg,
      className: '',
      iconSize: [24, 36],
      iconAnchor: [12, 36],
      popupAnchor: [0, -36],
    }),
  }
  return markerIcons
}

// Calculate curved arc points between two coordinates
// Uses great circle for long distances, quadratic bezier for short distances
// Returns { points, destLon } where destLon is the unwrapped destination longitude
// (may be outside -180 to 180 range when crossing date line)
function greatCircleArc(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  numPoints = 300
): { points: [number, number][]; destLon: number } {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const toDeg = (rad: number) => (rad * 180) / Math.PI

  const φ1 = toRad(lat1)
  const λ1 = toRad(lon1)
  const φ2 = toRad(lat2)
  const λ2 = toRad(lon2)

  // Calculate angular distance (in radians, Earth's surface)
  const d =
    2 *
    Math.asin(
      Math.sqrt(
        Math.sin((φ2 - φ1) / 2) ** 2 +
          Math.cos(φ1) * Math.cos(φ2) * Math.sin((λ2 - λ1) / 2) ** 2
      )
    )

  // If points are very close, just return straight line
  if (d < 0.0001) {
    return {
      points: [
        [lat1, lon1],
        [lat2, lon2],
      ],
      destLon: lon2,
    }
  }

  // For short distances (< ~500km), use a gentle quadratic bezier curve
  // This gives a visible arc even for nearby points
  const distanceKm = d * 6371 // Earth's radius in km
  if (distanceKm < 500) {
    // Calculate midpoint
    const midLat = (lat1 + lat2) / 2
    const midLon = (lon1 + lon2) / 2

    // Calculate offset magnitude (15% of the distance in degrees)
    const dx = lon2 - lon1
    const dy = lat2 - lat1
    const offsetMagnitude = Math.sqrt(dx * dx + dy * dy) * 0.15

    // Curve toward the pole to mimic great circle behavior:
    // - Northern hemisphere: curve north (positive lat offset)
    // - Southern hemisphere: curve south (negative lat offset)
    const poleDirection = midLat >= 0 ? 1 : -1
    const ctrlLat = midLat + offsetMagnitude * poleDirection
    const ctrlLon = midLon

    // Generate quadratic bezier curve
    const points: [number, number][] = []
    for (let i = 0; i <= numPoints; i++) {
      const t = i / numPoints
      const lat =
        (1 - t) * (1 - t) * lat1 + 2 * (1 - t) * t * ctrlLat + t * t * lat2
      const lon =
        (1 - t) * (1 - t) * lon1 + 2 * (1 - t) * t * ctrlLon + t * t * lon2
      points.push([lat, lon])
    }
    return { points, destLon: lon2 }
  }

  // For long distances, use great circle arc
  const points: [number, number][] = []
  let prevLon = lon1
  let finalLon = lon2
  for (let i = 0; i <= numPoints; i++) {
    const f = i / numPoints
    const A = Math.sin((1 - f) * d) / Math.sin(d)
    const B = Math.sin(f * d) / Math.sin(d)
    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2)
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2)
    const z = A * Math.sin(φ1) + B * Math.sin(φ2)
    const lat = toDeg(Math.atan2(z, Math.sqrt(x * x + y * y)))
    let lon = toDeg(Math.atan2(y, x))

    // Unwrap longitude to handle date line crossing
    // If longitude jumps by more than 180°, adjust it to continue smoothly
    while (lon - prevLon > 180) lon -= 360
    while (lon - prevLon < -180) lon += 360
    prevLon = lon

    // Track the final unwrapped longitude for marker/bounds placement
    if (i === numPoints) finalLon = lon

    points.push([lat, lon])
  }
  return { points, destLon: finalLon }
}

// Get smart zoom level based on place category
function getSmartZoom(category?: string): number {
  switch (category) {
    // Large areas - zoom out
    case 'place': // cities, towns, villages
    case 'boundary':
      return 11
    // Natural features - medium zoom
    case 'natural':
    case 'leisure': // parks, etc.
    case 'landuse':
      return 13
    // Specific venues - zoom in
    case 'amenity': // restaurants, cafes, etc.
    case 'shop':
    case 'tourism': // hotels, attractions
    case 'building':
      return 16
    // Default for unknown
    default:
      return 14
  }
}

export interface MapViewProps {
  lat: number
  lon: number
  name?: string
  zoom?: number
  /** Place category for smart zoom (place, amenity, natural, etc.) */
  category?: string
  /** Origin point for two-point display (e.g., current location for travelling) */
  origin?: { lat: number; lon: number; name?: string }
  /** Show user's current location as origin (uses geolocation API) */
  showCurrentLocation?: boolean
  /** Aspect ratio as "width/height", e.g. "2/1" for 2:1. Defaults to "2/1" */
  aspectRatio?: string
  interactive?: boolean
  /** Build the map only once its box nears the screen. The box stands empty
   *  at its own size until then, so a list does not build a map, and fetch
   *  its tiles, for every item below the fold, and scrolling does not jump
   *  when one is built. */
  lazy?: boolean
  className?: string
}

// How far outside the scroll container's box a lazy map starts building, so
// its tiles have arrived by the time it scrolls into view.
const LAZY_MARGIN = '300px'

// The element a lazy map scrolls in, for its observer's root. Inside the
// shell's sandboxed iframe the browser ignores rootMargin against the
// viewport (see LoadMoreTrigger), so a map observed against it would only
// be built once already on screen. An ancestor set to scroll that does not
// overflow holds all it contains in view, so it is passed over for one that
// does; none means the viewport.
function scrollContainer(element: HTMLElement): HTMLElement | null {
  for (
    let parent = element.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    const { overflowY } = getComputedStyle(parent)
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      parent.scrollHeight > parent.clientHeight
    ) {
      return parent
    }
  }
  return null
}

// Leaflet assigns string popup content with innerHTML. Place names come from
// remote peers' posts and from OpenStreetMap, so hand it an element whose text
// is set as text and never parsed as markup.
function textPopup(text: string): HTMLElement {
  const element = document.createElement('span')
  element.textContent = text
  return element
}

export function MapView({
  lat,
  lon,
  name,
  zoom,
  category,
  origin,
  showCurrentLocation = false,
  aspectRatio = '2/1',
  interactive = false,
  lazy = false,
  className = '',
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const tiles = useMapTiles()
  const [near, setNear] = useState(!lazy)

  useEffect(() => {
    const container = containerRef.current
    if (near || !container) return
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect()
          setNear(true)
        }
      },
      { root: scrollContainer(container), rootMargin: LAZY_MARGIN }
    )
    observer.observe(container)
    return () => observer.disconnect()
  }, [near])
  const [currentLocation, setCurrentLocation] = useState<{
    lat: number
    lon: number
  } | null>(null)

  // Get current location if requested
  useEffect(() => {
    if (showCurrentLocation && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setCurrentLocation({
            lat: position.coords.latitude,
            lon: position.coords.longitude,
          })
        },
        () => {
          // Geolocation failed or denied - silently ignore
        },
        { timeout: 5000, maximumAge: 60000 }
      )
    }
  }, [showCurrentLocation])

  // Determine the origin point (explicit origin or current location)
  // Use primitive values for stable dependencies
  const originLat =
    origin?.lat ?? (showCurrentLocation ? currentLocation?.lat : undefined)
  const originLon =
    origin?.lon ?? (showCurrentLocation ? currentLocation?.lon : undefined)
  const originName =
    origin?.name ??
    (showCurrentLocation && currentLocation ? t`Current location` : undefined)
  const hasOrigin = originLat != null && originLon != null

  // Calculate effective zoom
  const effectiveZoom = zoom ?? getSmartZoom(category)

  useEffect(() => {
    if (!near || !containerRef.current || mapRef.current) return

    let built: LeafletMap | null = null
    let cancelled = false
    loadLeaflet().then(
      (L) => {
        const container = containerRef.current
        if (cancelled || !container || mapRef.current) return
        const icons = markers(L)

        // Create map
        const map = L.map(container, {
          zoomControl: interactive,
          dragging: interactive,
          touchZoom: interactive,
          scrollWheelZoom: interactive,
          doubleClickZoom: interactive,
          boxZoom: interactive,
          keyboard: interactive,
          attributionControl: false,
        })

        // Add custom attribution control without Leaflet prefix
        L.control.attribution({ prefix: false }).addTo(map)

        L.tileLayer(tiles.url, {
          attribution: escapeHtml(tiles.attribution),
          maxZoom: 19,
        }).addTo(map)

        // Style the attribution to be more subtle
        const attrib = map
          .getContainer()
          .querySelector('.leaflet-control-attribution')
        if (attrib instanceof HTMLElement) {
          attrib.style.fontSize = '9px'
          attrib.style.opacity = '0.6'
          attrib.style.padding = '0 4px'
        }

        if (hasOrigin && originLat != null && originLon != null) {
          // Two-point display: show origin, destination, and line
          // Calculate arc first to get unwrapped destination longitude (for date line crossing)
          const { points: arcPoints, destLon } = greatCircleArc(
            originLat,
            originLon,
            lat,
            lon
          )

          // Add origin marker
          const originMarker = L.marker([originLat, originLon], {
            icon: icons.blue,
            interactive,
          }).addTo(map)
          if (originName && interactive) {
            originMarker.bindPopup(textPopup(originName))
          }

          // Add destination marker at unwrapped longitude (consistent with arc)
          const destMarker = L.marker([lat, destLon], {
            icon: icons.green,
            interactive,
          }).addTo(map)
          if (name && interactive) {
            destMarker.bindPopup(textPopup(name))
          }

          // Draw great circle arc
          L.polyline(arcPoints, {
            color: '#3b82f6',
            weight: 2,
            opacity: 0.7,
            smoothFactor: 0,
          }).addTo(map)

          // Fit map to show both points (using unwrapped destination)
          const bounds = L.latLngBounds([
            [originLat, originLon],
            [lat, destLon],
          ])
          map.fitBounds(bounds, { padding: [30, 30] })
        } else {
          // Single point display
          const destMarker = L.marker([lat, lon], {
            icon: icons.blue,
            interactive,
          }).addTo(map)
          if (name && interactive) {
            destMarker.bindPopup(textPopup(name))
          }
          map.setView([lat, lon], effectiveZoom)
        }

        built = map
        mapRef.current = map
      },
      () => {
        // Leaflet did not load: the box stays empty, as a map whose tiles
        // fail does, and the next map asks for Leaflet again.
      }
    )

    return () => {
      cancelled = true
      if (built) {
        built.remove()
        if (mapRef.current === built) mapRef.current = null
      }
    }
  }, [
    near,
    lat,
    lon,
    effectiveZoom,
    name,
    interactive,
    hasOrigin,
    originLat,
    originLon,
    originName,
    tiles.url,
    tiles.attribution,
  ])

  // Update map when position changes (single point mode only)
  useEffect(() => {
    if (mapRef.current && !hasOrigin) {
      mapRef.current.setView([lat, lon], effectiveZoom)
    }
  }, [lat, lon, effectiveZoom, hasOrigin])

  return (
    <div
      ref={containerRef}
      className={`isolate rounded-[8px] overflow-hidden ${className}`}
      style={{ aspectRatio, maxHeight: 150 }}
    />
  )
}

/**
 * Web Mercator (EPSG:3857, "slippy map") tile math.
 * Conventions:
 *  - World pixel (x, y) at zoom z: x grows EAST, y grows SOUTH.
 *  - Pixel i covers [i, i + 1); elevation sample sits at i + 0.5.
 */

export const ZOOM = 12;
export const TILE_SIZE = 256;
/** Ground metres per pixel at the equator, zoom 0, 256 px tiles. */
export const METERS_PER_PIXEL_Z0 = 156543.03392;
/** Web Mercator latitude limit. */
export const MAX_MERCATOR_LAT = 85.0511287798066;

export interface LatLon {
  lat: number;
  lon: number;
}

export interface WorldPixel {
  x: number;
  y: number;
}

export interface TilePixel {
  tileX: number;
  tileY: number;
  /** Fractional pixel inside the tile, 0 <= px < 256 (east). */
  px: number;
  /** Fractional pixel inside the tile, 0 <= py < 256 (south). */
  py: number;
}

const DEG2RAD = Math.PI / 180;

export function worldSizePx(z: number = ZOOM): number {
  return TILE_SIZE * 2 ** z;
}

/** Latitude-corrected ground meters per pixel at zoom z (defaults to z=12 -> 4096). */
export function metersPerPixel(latDeg: number, z: number = ZOOM): number {
  const latRad = latDeg * DEG2RAD;
  const zoomScale = 2 ** z;
  return (METERS_PER_PIXEL_Z0 * Math.cos(latRad)) / zoomScale;
}

export function latLonToWorldPixel(lat: number, lon: number, z: number = ZOOM): WorldPixel {
  const size = worldSizePx(z);
  const clamped = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const s = Math.sin(clamped * DEG2RAD);
  const x = ((lon + 180) / 360) * size;
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size;
  return { x, y };
}

export function worldPixelToLatLon(x: number, y: number, z: number = ZOOM): LatLon {
  const size = worldSizePx(z);
  const lon = (x / size) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / size;
  const lat = Math.atan(Math.sinh(n)) / DEG2RAD;
  return { lat, lon };
}

export function latLonToTile(lat: number, lon: number, z: number = ZOOM): { x: number; y: number } {
  const w = latLonToWorldPixel(lat, lon, z);
  const max = 2 ** z - 1;
  return {
    x: Math.min(max, Math.max(0, Math.floor(w.x / TILE_SIZE))),
    y: Math.min(max, Math.max(0, Math.floor(w.y / TILE_SIZE))),
  };
}

export function latLonToTilePixel(lat: number, lon: number, z: number = ZOOM): TilePixel {
  const w = latLonToWorldPixel(lat, lon, z);
  const tileX = Math.floor(w.x / TILE_SIZE);
  const tileY = Math.floor(w.y / TILE_SIZE);
  return {
    tileX,
    tileY,
    px: w.x - tileX * TILE_SIZE,
    py: w.y - tileY * TILE_SIZE,
  };
}

export function tilePixelToLatLon(
  tileX: number,
  tileY: number,
  px: number,
  py: number,
  z: number = ZOOM,
): LatLon {
  const wx = tileX * TILE_SIZE + px;
  const wy = tileY * TILE_SIZE + py;
  return worldPixelToLatLon(wx, wy, z);
}

/** Haversine distance in meters between two WGS84 points. */
export function haversineMeters(a: LatLon, b: LatLon): number {
  const R = 6_371_000;
  const dLat = (b.lat - a.lat) * DEG2RAD;
  const dLon = (b.lon - a.lon) * DEG2RAD;
  const lat1 = a.lat * DEG2RAD;
  const lat2 = b.lat * DEG2RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

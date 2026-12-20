import { PNG } from 'pngjs';
import {
  type LatLon,
  TILE_SIZE,
  ZOOM,
  latLonToWorldPixel,
  metersPerPixel,
  worldSizePx,
} from './tileMath.js';

export const TERRARIUM_BASE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';

export interface DemGrid {
  zoom: number;
  minTileX: number;
  minTileY: number;
  widthPx: number;
  heightPx: number;
  data: Float32Array;
}

export interface FetchDemOptions {
  zoom?: number;
  bufferMeters?: number;
  concurrency?: number;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export function decodeTerrariumPng(buffer: Buffer | Uint8Array): Float32Array {
  const png = PNG.sync.read(Buffer.from(buffer));
  if (png.width !== TILE_SIZE || png.height !== TILE_SIZE) {
    throw new Error(
      `Unexpected Terrarium PNG dimensions ${png.width}x${png.height}; expected ${TILE_SIZE}x${TILE_SIZE}`,
    );
  }
  const out = new Float32Array(TILE_SIZE * TILE_SIZE);
  const src = png.data;

  // CRITICAL: pngjs RGBA stride is 4 bytes per pixel.
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const idx = (y * TILE_SIZE + x) * 4;
      const r = src[idx]!;
      const g = src[idx + 1]!;
      const b = src[idx + 2]!;
      const elev = r * 256 + g + b / 256 - 32768;
      out[y * TILE_SIZE + x] = Number.isFinite(elev) ? elev : Number.NaN;
    }
  }
  return out;
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.floor(concurrency));
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function runner(): Promise<void> {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await worker(items[i]!, i);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, runner);
  await Promise.all(workers);
  return results;
}

async function fetchTileWithRetry(
  url: string,
  fetchImpl: typeof fetch,
  attempts = 3,
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
      if (res.ok) return res;
      // Only retry transient 429 / 5xx responses
      if (res.status !== 429 && res.status < 500) {
        throw new Error(`HTTP ${res.status}`);
      }
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
      if (err instanceof Error && /^HTTP 4(?!29)/.test(err.message)) {
        throw err;
      }
    }
    if (attempt < attempts) {
      await new Promise((resolve) => setTimeout(resolve, 150 * 2 ** (attempt - 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function fetchCorridorDemGrid(
  points: LatLon[],
  opts: FetchDemOptions = {},
): Promise<DemGrid> {
  if (points.length === 0) {
    throw new Error('fetchCorridorDemGrid requires at least one coordinate.');
  }

  const zoom = opts.zoom ?? ZOOM;
  const bufferMeters = opts.bufferMeters ?? 5000;
  const concurrency = opts.concurrency ?? 8;
  const baseUrl = opts.baseUrl ?? TERRARIUM_BASE_URL;
  const fetchImpl = opts.fetchImpl ?? fetch;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }

  const maxAbsLat = Math.max(Math.abs(minLat), Math.abs(maxLat));
  const mpp = metersPerPixel(maxAbsLat, zoom);
  const padPx = Math.ceil(bufferMeters / mpp);

  const nw = latLonToWorldPixel(maxLat, minLon, zoom);
  const se = latLonToWorldPixel(minLat, maxLon, zoom);

  const maxTile = 2 ** zoom - 1;
  const minTileX = Math.max(0, Math.floor((nw.x - padPx) / TILE_SIZE));
  const maxTileX = Math.min(maxTile, Math.floor((se.x + padPx) / TILE_SIZE));
  const minTileY = Math.max(0, Math.floor((nw.y - padPx) / TILE_SIZE));
  const maxTileY = Math.min(maxTile, Math.floor((se.y + padPx) / TILE_SIZE));

  const tileCoords: Array<{ tx: number; ty: number }> = [];
  for (let ty = minTileY; ty <= maxTileY; ty++) {
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      tileCoords.push({ tx, ty });
    }
  }

  const tiles = await mapWithConcurrency(tileCoords, concurrency, async ({ tx, ty }) => {
    const url = `${baseUrl}/${zoom}/${tx}/${ty}.png`;
    let res: Response;
    try {
      res = await fetchTileWithRetry(url, fetchImpl, 3);
    } catch (err) {
      throw new Error(
        `Failed Terrarium tile ${zoom}/${tx}/${ty}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { tx, ty, pixels: decodeTerrariumPng(buf) };
  });

  const gridTilesX = maxTileX - minTileX + 1;
  const gridTilesY = maxTileY - minTileY + 1;
  const widthPx = gridTilesX * TILE_SIZE;
  const heightPx = gridTilesY * TILE_SIZE;
  const data = new Float32Array(widthPx * heightPx);

  for (const { tx, ty, pixels } of tiles) {
    const ox = (tx - minTileX) * TILE_SIZE;
    const oy = (ty - minTileY) * TILE_SIZE;
    for (let py = 0; py < TILE_SIZE; py++) {
      const srcOffset = py * TILE_SIZE;
      const dstOffset = (oy + py) * widthPx + ox;
      data.set(pixels.subarray(srcOffset, srcOffset + TILE_SIZE), dstOffset);
    }
  }

  return { zoom, minTileX, minTileY, widthPx, heightPx, data };
}

/** Sample grid at continuous world-pixel coordinates using bilinear interpolation. */
export function sampleWorldPixelBilinear(grid: DemGrid, wx: number, wy: number): number {
  const originX = grid.minTileX * TILE_SIZE;
  const originY = grid.minTileY * TILE_SIZE;

  // Elevation samples sit at pixel centres (i + 0.5).
  const gx = wx - originX - 0.5;
  const gy = wy - originY - 0.5;

  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;

  const read = (ix: number, iy: number): number => {
    if (ix < 0 || iy < 0 || ix >= grid.widthPx || iy >= grid.heightPx) {
      return Number.NaN;
    }
    return grid.data[iy * grid.widthPx + ix]!;
  };

  const v00 = read(x0, y0);
  const v10 = read(x0 + 1, y0);
  const v01 = read(x0, y0 + 1);
  const v11 = read(x0 + 1, y0 + 1);

  if (
    Number.isNaN(v00) ||
    Number.isNaN(v10) ||
    Number.isNaN(v01) ||
    Number.isNaN(v11)
  ) {
    return Number.NaN;
  }

  const top = v00 + (v10 - v00) * fx;
  const bottom = v01 + (v11 - v01) * fx;
  return top + (bottom - top) * fy;
}

export function sampleLatLonBilinear(grid: DemGrid, lat: number, lon: number): number {
  const w = latLonToWorldPixel(lat, lon, grid.zoom);
  return sampleWorldPixelBilinear(grid, w.x, w.y);
}

export function worldSizeCheck(zoom: number): number {
  return worldSizePx(zoom);
}

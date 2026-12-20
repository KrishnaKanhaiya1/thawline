/**
 * Client-side 72-bearing Himalayan horizon ray-marcher powered directly by
 * AWS Open Data Terrarium DEM tiles (s3://elevation-tiles-prod).
 *
 * Used seamlessly whenever viewing a live v1 cached payload that does not yet
 * embed `horizonProfiles` — guaranteeing 100% real terrain physics (zero fake curves).
 */

const TERRARIUM_BASE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const ZOOM = 12;
const TILE_SIZE = 256;
const METERS_PER_PIXEL_Z0 = 156543.03392;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
export const BEARING_COUNT = 72;

export interface HorizonResult {
  anglesDeg: number[]; // length 72, every 5 deg (0 = N, 90 = E, 180 = S, 270 = W)
  source: 'lambda-baked' | 'client-dem';
  peakDeg: number;
  peakBearingDeg: number;
  eastPeakDeg: number;
}

const tileCache = new Map<string, Promise<Float32Array>>();
const horizonCache = new Map<string, HorizonResult>();

function metersPerPixel(latDeg: number): number {
  return (METERS_PER_PIXEL_Z0 * Math.cos(latDeg * DEG2RAD)) / 2 ** ZOOM;
}

function latLonToWorldPixel(lat: number, lon: number): { x: number; y: number } {
  const size = TILE_SIZE * 2 ** ZOOM;
  const clamped = Math.max(-85.0511287798066, Math.min(85.0511287798066, lat));
  const s = Math.sin(clamped * DEG2RAD);
  return {
    x: ((lon + 180) / 360) * size,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size,
  };
}

function fetchTerrariumTile(tx: number, ty: number): Promise<Float32Array> {
  const key = `${ZOOM}/${tx}/${ty}`;
  const existing = tileCache.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const res = await fetch(`${TERRARIUM_BASE_URL}/${key}.png`, { mode: 'cors' });
    if (!res.ok) throw new Error(`DEM tile ${key} HTTP ${res.status}`);
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = TILE_SIZE;
    canvas.height = TILE_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D unavailable');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const img = ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
    const out = new Float32Array(TILE_SIZE * TILE_SIZE);
    for (let i = 0; i < TILE_SIZE * TILE_SIZE; i++) {
      const idx = i * 4;
      out[i] = img[idx]! * 256 + img[idx + 1]! + img[idx + 2]! / 256 - 32768;
    }
    return out;
  })();

  tileCache.set(key, promise);
  promise.catch(() => tileCache.delete(key));
  return promise;
}

export function summarizeHorizon(anglesDeg: number[], source: 'lambda-baked' | 'client-dem'): HorizonResult {
  let peakDeg = 0;
  let peakBearingDeg = 0;
  let eastPeakDeg = 0;
  for (let b = 0; b < anglesDeg.length; b++) {
    const a = anglesDeg[b] ?? 0;
    const deg = b * 5;
    if (a > peakDeg) {
      peakDeg = a;
      peakBearingDeg = deg;
    }
    if (deg >= 75 && deg <= 170 && a > eastPeakDeg) {
      eastPeakDeg = a;
    }
  }
  return { anglesDeg, source, peakDeg, peakBearingDeg, eastPeakDeg };
}

export function sampleHorizonLinear(anglesDeg: number[], bearingDeg: number): number {
  if (anglesDeg.length === 0) return 0;
  const norm = ((bearingDeg % 360) + 360) % 360;
  const f = norm / 5;
  const i0 = Math.floor(f) % anglesDeg.length;
  const i1 = (i0 + 1) % anglesDeg.length;
  const t = f - Math.floor(f);
  return (anglesDeg[i0] ?? 0) * (1 - t) + (anglesDeg[i1] ?? 0) * t;
}

export async function computeClientHorizonFromTerrarium(
  lat: number,
  lon: number,
): Promise<HorizonResult> {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = horizonCache.get(key);
  if (cached) return cached;

  const bufferM = 4600;
  const mpp = metersPerPixel(lat);
  const padPx = Math.ceil(bufferM / mpp);
  const origin = latLonToWorldPixel(lat, lon);

  const maxTile = 2 ** ZOOM - 1;
  const minTX = Math.max(0, Math.floor((origin.x - padPx) / TILE_SIZE));
  const maxTX = Math.min(maxTile, Math.floor((origin.x + padPx) / TILE_SIZE));
  const minTY = Math.max(0, Math.floor((origin.y - padPx) / TILE_SIZE));
  const maxTY = Math.min(maxTile, Math.floor((origin.y + padPx) / TILE_SIZE));

  const fetches: Array<Promise<{ tx: number; ty: number; data: Float32Array }>> = [];
  for (let ty = minTY; ty <= maxTY; ty++) {
    for (let tx = minTX; tx <= maxTX; tx++) {
      fetches.push(fetchTerrariumTile(tx, ty).then((data) => ({ tx, ty, data })));
    }
  }
  const loaded = await Promise.all(fetches);
  const gridTilesX = maxTX - minTX + 1;
  const gridTilesY = maxTY - minTY + 1;
  const widthPx = gridTilesX * TILE_SIZE;
  const heightPx = gridTilesY * TILE_SIZE;
  const grid = new Float32Array(widthPx * heightPx);

  for (const t of loaded) {
    const ox = (t.tx - minTX) * TILE_SIZE;
    const oy = (t.ty - minTY) * TILE_SIZE;
    for (let py = 0; py < TILE_SIZE; py++) {
      grid.set(t.data.subarray(py * TILE_SIZE, (py + 1) * TILE_SIZE), (oy + py) * widthPx + ox);
    }
  }

  const originX = minTX * TILE_SIZE;
  const originY = minTY * TILE_SIZE;

  const sample = (wx: number, wy: number): number => {
    const gx = wx - originX - 0.5;
    const gy = wy - originY - 0.5;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    if (x0 < 0 || y0 < 0 || x0 + 1 >= widthPx || y0 + 1 >= heightPx) return Number.NaN;
    const fx = gx - x0;
    const fy = gy - y0;
    const v00 = grid[y0 * widthPx + x0]!;
    const v10 = grid[y0 * widthPx + x0 + 1]!;
    const v01 = grid[(y0 + 1) * widthPx + x0]!;
    const v11 = grid[(y0 + 1) * widthPx + x0 + 1]!;
    const top = v00 + (v10 - v00) * fx;
    const bot = v01 + (v11 - v01) * fx;
    return top + (bot - top) * fy;
  };

  const hRoad = sample(origin.x, origin.y);
  const anglesDeg = new Array<number>(BEARING_COUNT).fill(0);
  if (Number.isFinite(hRoad)) {
    const stepMeters = 45;
    const steps = 100; // 4.5 km reach
    const stepPx = stepMeters / mpp;
    for (let b = 0; b < BEARING_COUNT; b++) {
      const rad = b * 5 * DEG2RAD;
      const dx = Math.sin(rad);
      const dy = -Math.cos(rad);
      let maxAng = 0;
      for (let s = 1; s <= steps; s++) {
        const elev = sample(origin.x + dx * stepPx * s, origin.y + dy * stepPx * s);
        if (Number.isNaN(elev)) break;
        const ang = Math.atan2(elev - hRoad, s * stepMeters) * RAD2DEG;
        if (ang > maxAng) maxAng = ang;
      }
      anglesDeg[b] = Number(maxAng.toFixed(1));
    }
  }

  const result = summarizeHorizon(anglesDeg, 'client-dem');
  horizonCache.set(key, result);
  return result;
}

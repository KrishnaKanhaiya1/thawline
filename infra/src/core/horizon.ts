import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { type DemGrid, sampleWorldPixelBilinear } from './demGrid.js';
import { type LatLon, latLonToWorldPixel, metersPerPixel } from './tileMath.js';

export const BEARING_COUNT = 72; // every 5°: 0° = North, 90° = East
export const DEFAULT_STEPS = 150;
export const DEFAULT_STEP_METERS = 32; // ~4.8 km at 150 steps

export interface HorizonOptions {
  steps?: number;
  stepMeters?: number;
  workerCount?: number;
}

export interface PointHorizon {
  index: number;
  lat: number;
  lon: number;
  elevationM: number;
  /** Length 72; index b corresponds to bearing b * 5 deg (0..355). */
  horizonDeg: Float32Array;
}

interface WorkerPayload {
  grid: DemGrid;
  points: LatLon[];
  startIdx: number;
  endIdx: number;
  steps: number;
  stepMeters: number;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export function computeHorizonChunk(payload: WorkerPayload): Float32Array {
  const { grid, points, startIdx, endIdx, steps, stepMeters } = payload;
  if (steps < 1 || stepMeters <= 0) {
    throw new Error(`Invalid ray-march params: steps=${steps}, stepMeters=${stepMeters}`);
  }
  const count = endIdx - startIdx;
  const out = new Float32Array(count * BEARING_COUNT);

  // Precompute bearing unit vectors in Web Mercator world-pixel space.
  // CRITICAL SIGN TRAP: Web Mercator y grows SOUTHWARD -> dy = -cos(bearing).
  const dxTab = new Float64Array(BEARING_COUNT);
  const dyTab = new Float64Array(BEARING_COUNT);
  for (let b = 0; b < BEARING_COUNT; b++) {
    const rad = b * 5 * DEG2RAD;
    dxTab[b] = Math.sin(rad);
    dyTab[b] = -Math.cos(rad);
  }

  for (let i = 0; i < count; i++) {
    const pt = points[startIdx + i]!;
    const origin = latLonToWorldPixel(pt.lat, pt.lon, grid.zoom);
    const hRoad = sampleWorldPixelBilinear(grid, origin.x, origin.y);
    const mpp = metersPerPixel(pt.lat, grid.zoom);
    const stepPx = stepMeters / mpp;

    const baseOut = i * BEARING_COUNT;

    if (Number.isNaN(hRoad)) {
      out.fill(0, baseOut, baseOut + BEARING_COUNT);
      continue;
    }

    for (let b = 0; b < BEARING_COUNT; b++) {
      let maxAngleDeg = 0;
      const dx = dxTab[b]!;
      const dy = dyTab[b]!;

      for (let s = 1; s <= steps; s++) {
        const distM = s * stepMeters;
        const wx = origin.x + dx * stepPx * s;
        const wy = origin.y + dy * stepPx * s;
        const hSample = sampleWorldPixelBilinear(grid, wx, wy);
        if (Number.isNaN(hSample)) break;

        const angleDeg = Math.atan2(hSample - hRoad, distM) * RAD2DEG;
        if (angleDeg > maxAngleDeg) maxAngleDeg = angleDeg;
      }

      out[baseOut + b] = maxAngleDeg;
    }
  }

  return out;
}

if (!isMainThread && parentPort) {
  const result = computeHorizonChunk(workerData as WorkerPayload);
  const transfer = result.buffer instanceof ArrayBuffer ? [result.buffer] : [];
  parentPort.postMessage(result, transfer);
}

function runWorkerChunk(payload: WorkerPayload): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const workerEntry =
      typeof __filename === 'string' && __filename.endsWith('.js')
        ? __filename
        : null;
    if (!workerEntry) {
      resolve(computeHorizonChunk(payload));
      return;
    }
    const worker = new Worker(workerEntry, {
      workerData: payload,
    });
    worker.once('message', (buf: Float32Array) => resolve(buf));
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`Horizon worker exited with code ${code}`));
    });
  });
}

export async function computeHorizonsParallel(
  grid: DemGrid,
  points: LatLon[],
  opts: HorizonOptions = {},
): Promise<PointHorizon[]> {
  const steps = opts.steps ?? DEFAULT_STEPS;
  const stepMeters = opts.stepMeters ?? DEFAULT_STEP_METERS;
  const maxWorkers = Math.max(1, opts.workerCount ?? os.availableParallelism());
  const workerCount = Math.min(maxWorkers, Math.max(1, Math.ceil(points.length / 32)));

  const chunks: Array<{ startIdx: number; endIdx: number }> = [];
  const chunkSize = Math.ceil(points.length / workerCount);
  for (let start = 0; start < points.length; start += chunkSize) {
    chunks.push({ startIdx: start, endIdx: Math.min(points.length, start + chunkSize) });
  }

  const chunkArrays =
    workerCount === 1
      ? chunks.map(({ startIdx, endIdx }) =>
          computeHorizonChunk({ grid, points, startIdx, endIdx, steps, stepMeters }),
        )
      : await Promise.all(
          chunks.map(({ startIdx, endIdx }) =>
            runWorkerChunk({ grid, points, startIdx, endIdx, steps, stepMeters }),
          ),
        );

  const results: PointHorizon[] = new Array(points.length);
  for (let c = 0; c < chunks.length; c++) {
    const { startIdx, endIdx } = chunks[c]!;
    const arr = chunkArrays[c]!;
    for (let i = startIdx; i < endIdx; i++) {
      const pt = points[i]!;
      const w = latLonToWorldPixel(pt.lat, pt.lon, grid.zoom);
      const elevationM = sampleWorldPixelBilinear(grid, w.x, w.y);
      const offset = (i - startIdx) * BEARING_COUNT;
      const horizonDeg = arr.slice(offset, offset + BEARING_COUNT);
      results[i] = { index: i, lat: pt.lat, lon: pt.lon, elevationM, horizonDeg };
    }
  }

  return results;
}

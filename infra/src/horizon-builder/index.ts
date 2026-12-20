import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { fetchCorridorDemGrid, computeHorizonsParallel, TILE_SIZE } from '../core/index.js';
import {
  CORRIDORS,
  isValidCorridorId,
  densifyWaypoints,
  type StoredHorizonFile,
} from '../shared/corridors.js';

const s3 = new S3Client({});
const BUCKET = process.env.ARTIFACTS_BUCKET!;

export const handler = async (corridorId: string) => {
  const startedAt = Date.now();
  if (!isValidCorridorId(corridorId)) {
    throw new Error(`Unknown corridorId: ${corridorId}`);
  }
  const cfg = CORRIDORS[corridorId]!;
  const points = densifyWaypoints(cfg.waypoints, 12);

  // Pull Terrarium tiles directly from us-east-1 S3 (data locality = $0 transfer)
  const grid = await fetchCorridorDemGrid(points, {
    baseUrl: 'https://elevation-tiles-prod.s3.us-east-1.amazonaws.com/terrarium',
    concurrency: 8,
  });
  const tileCount = (grid.widthPx / TILE_SIZE) * (grid.heightPx / TILE_SIZE);

  // workerCount: 1 keeps ray-marching single-threaded and esbuild-safe
  const horizons = await computeHorizonsParallel(grid, points, { workerCount: 1 });

  const file: StoredHorizonFile = {
    corridorId: cfg.id,
    name: cfg.name,
    speedKmh: cfg.speedKmh,
    builtAt: new Date().toISOString(),
    points: horizons.map((h) => ({
      index: h.index,
      lat: h.lat,
      lon: h.lon,
      elevationM: Math.round(h.elevationM),
      horizonDeg: Array.from(h.horizonDeg, (v) => Number(v.toFixed(2))),
    })),
  };

  const key = `horizons/${corridorId}.json`;
  const body = JSON.stringify(file);
  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: body,
      ContentType: 'application/json',
    }),
  );

  const durationMs = Date.now() - startedAt;
  console.log(
    JSON.stringify({
      level: 'INFO',
      service: 'horizon-builder',
      corridorId,
      tileCount,
      pointCount: horizons.length,
      bytes: Buffer.byteLength(body),
      durationMs,
      s3Key: key,
    }),
  );

  return {
    corridorId,
    tileCount,
    pointCount: horizons.length,
    durationMs,
    s3Key: key,
    status: 'SUCCEEDED',
  };
};

import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { fetchOvernightWeather, recommendDeparture, todayIstIso } from '../core/index.js';
import {
  CORRIDORS,
  hydrateHorizons,
  buildPublicPayload,
  type StoredHorizonFile,
} from '../shared/corridors.js';

const s3 = new S3Client({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const BUCKET = process.env.ARTIFACTS_BUCKET!;
const TABLE = process.env.CACHE_TABLE!;

export const handler = async () => {
  const startedAt = Date.now();
  const dateIso = todayIstIso();
  const results = [];

  for (const corridorId of Object.keys(CORRIDORS)) {
    const corridorStart = Date.now();
    try {
      const obj = await s3.send(
        new GetObjectCommand({ Bucket: BUCKET, Key: `horizons/${corridorId}.json` }),
      );
      const stored = JSON.parse(await obj.Body!.transformToString()) as StoredHorizonFile;
      const horizons = hydrateHorizons(stored);
      const mid = horizons[Math.floor(horizons.length / 2)]!;

      const weather = await fetchOvernightWeather({ lat: mid.lat, lon: mid.lon }, dateIso);
      const rec = recommendDeparture(horizons, dateIso, weather, stored.speedKmh);
      const payload = buildPublicPayload(stored, rec, horizons);
      const body = JSON.stringify(payload);

      // 1. Write compact JSON to S3 /public/ for CloudFront
      const publicKey = `public/${corridorId}/${dateIso}.json`;
      await s3.send(
        new PutObjectCommand({
          Bucket: BUCKET,
          Key: publicKey,
          Body: body,
          ContentType: 'application/json',
          CacheControl: 'public, max-age=3600, s-maxage=86400',
        }),
      );

      // 2. Write to DynamoDB cache with 48h TTL
      await ddb.send(
        new PutCommand({
          TableName: TABLE,
          Item: {
            corridorId,
            date: dateIso,
            payload: body,
            recommendedDeparture: payload.recommendation.leaveAt,
            ttl: Math.floor(Date.now() / 1000) + 48 * 3600,
          },
        }),
      );

      const bytes = Buffer.byteLength(body);
      const durationMs = Date.now() - corridorStart;
      console.log(
        JSON.stringify({
          level: 'INFO',
          service: 'daily-bake',
          corridorId,
          dateIso,
          pointCount: horizons.length,
          bytes,
          durationMs,
          publicKey,
        }),
      );
      results.push({ corridorId, dateIso, pointCount: horizons.length, bytes, durationMs, publicKey, status: 'OK' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        JSON.stringify({
          level: 'ERROR',
          service: 'daily-bake',
          corridorId,
          dateIso,
          error: message,
        }),
      );
      results.push({ corridorId, dateIso, status: 'FAILED', error: message });
    }
  }

  return {
    status: results.every((r) => r.status === 'OK') ? 'BAKED' : 'PARTIAL_FAILURE',
    dateIso,
    durationMs: Date.now() - startedAt,
    results,
  };
};

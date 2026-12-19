import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { fetchOvernightWeather, recommendDeparture } from '../core/index.js';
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

function todayIstIso(): string {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

export const handler = async () => {
  const dateIso = todayIstIso();
  const results = [];

  for (const corridorId of Object.keys(CORRIDORS)) {
    const obj = await s3.send(
      new GetObjectCommand({ Bucket: BUCKET, Key: `horizons/${corridorId}.json` }),
    );
    const stored = JSON.parse(await obj.Body!.transformToString()) as StoredHorizonFile;
    const horizons = hydrateHorizons(stored);
    const mid = horizons[Math.floor(horizons.length / 2)]!;

    const weather = await fetchOvernightWeather({ lat: mid.lat, lon: mid.lon }, dateIso);
    const rec = recommendDeparture(horizons, dateIso, weather, stored.speedKmh);
    const payload = buildPublicPayload(stored, rec);
    const body = JSON.stringify(payload);

    // 1. Write compact <50 KB JSON to S3 /public/ for CloudFront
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

    results.push({ corridorId, dateIso, bytes: Buffer.byteLength(body), publicKey });
  }

  return { status: 'BAKED', dateIso, results };
};

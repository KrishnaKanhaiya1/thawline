import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import {
  fetchOvernightWeather,
  recommendDeparture,
  isValidIsoDate,
  todayIstIso,
} from '../core/index.js';
import {
  CORRIDORS,
  isValidCorridorId,
  hydrateHorizons,
  buildPublicPayload,
  type StoredHorizonFile,
} from '../shared/corridors.js';

const s3 = new S3Client({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const BUCKET = process.env.ARTIFACTS_BUCKET!;
const TABLE = process.env.CACHE_TABLE!;

const EXPOSED_HEADERS = [
  'x-thawline-cache',
  'x-thawline-source',
  'x-thawline-compute-ms',
  'x-thawline-corridor-points',
].join(', ');

function jsonResponse(
  statusCode: number,
  body: string,
  extraHeaders: Record<string, string> = {},
): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Expose-Headers': EXPOSED_HEADERS,
      ...extraHeaders,
    },
    body,
  };
}

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  const startedAt = Date.now();
  const corridorId = event.pathParameters?.id?.trim();
  const dateIso = event.queryStringParameters?.date?.trim() ?? todayIstIso();

  if (!corridorId || !isValidCorridorId(corridorId)) {
    return jsonResponse(
      400,
      JSON.stringify({
        error: 'Invalid or missing corridorId',
        allowedCorridors: Object.keys(CORRIDORS),
      }),
    );
  }

  if (!isValidIsoDate(dateIso)) {
    return jsonResponse(
      400,
      JSON.stringify({
        error: 'Invalid date parameter; expected YYYY-MM-DD',
      }),
    );
  }

  try {
    // 1. Check DynamoDB cache
    const cached = await ddb.send(
      new GetCommand({ TableName: TABLE, Key: { corridorId, date: dateIso } }),
    );
    if (cached.Item?.payload) {
      const payloadStr = cached.Item.payload as string;
      const computeMs = Date.now() - startedAt;
      let pointCount = 0;
      try {
        const parsed = JSON.parse(payloadStr) as { points?: unknown[] };
        pointCount = Array.isArray(parsed.points) ? parsed.points.length : 0;
      } catch {
        pointCount = 0;
      }
      console.log(
        JSON.stringify({
          level: 'INFO',
          service: 'date-query',
          corridorId,
          dateIso,
          cache: 'HIT',
          pointCount,
          durationMs: computeMs,
        }),
      );
      return jsonResponse(200, payloadStr, {
        'X-ThawLine-Cache': 'HIT',
        'X-ThawLine-Source': 'dynamodb-cache',
        'X-ThawLine-Compute-Ms': String(computeMs),
        'X-ThawLine-Corridor-Points': String(pointCount),
      });
    }

    // 2. Cache miss -> load static S3 horizon + Open-Meteo
    let obj;
    try {
      obj = await s3.send(
        new GetObjectCommand({ Bucket: BUCKET, Key: `horizons/${corridorId}.json` }),
      );
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NoSuchKey') {
        return jsonResponse(
          404,
          JSON.stringify({ error: `Horizon profile not built for corridor ${corridorId}` }),
        );
      }
      throw err;
    }

    const stored = JSON.parse(await obj.Body!.transformToString()) as StoredHorizonFile;
    const horizons = hydrateHorizons(stored);
    const mid = horizons[Math.floor(horizons.length / 2)]!;

    let weather;
    try {
      weather = await fetchOvernightWeather({ lat: mid.lat, lon: mid.lon }, dateIso);
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'ERROR',
          service: 'date-query',
          stage: 'open-meteo',
          corridorId,
          dateIso,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
      return jsonResponse(
        502,
        JSON.stringify({ error: 'Upstream weather provider unavailable' }),
      );
    }

    const rec = recommendDeparture(horizons, dateIso, weather, stored.speedKmh);
    const body = JSON.stringify(buildPublicPayload(stored, rec, horizons));

    // 3. Write back to DynamoDB with 24h TTL
    await ddb.send(
      new PutCommand({
        TableName: TABLE,
        Item: {
          corridorId,
          date: dateIso,
          payload: body,
          recommendedDeparture: rec.recommendedDeparture,
          ttl: Math.floor(Date.now() / 1000) + 24 * 3600,
        },
      }),
    );

    const computeMs = Date.now() - startedAt;
    console.log(
      JSON.stringify({
        level: 'INFO',
        service: 'date-query',
        corridorId,
        dateIso,
        cache: 'MISS',
        pointCount: horizons.length,
        bytes: Buffer.byteLength(body),
        durationMs: computeMs,
      }),
    );

    return jsonResponse(200, body, {
      'X-ThawLine-Cache': 'MISS',
      'X-ThawLine-Source': 's3-horizon-compute',
      'X-ThawLine-Compute-Ms': String(computeMs),
      'X-ThawLine-Corridor-Points': String(horizons.length),
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'ERROR',
        service: 'date-query',
        corridorId,
        dateIso,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return jsonResponse(500, JSON.stringify({ error: 'Internal server error' }));
  }
};


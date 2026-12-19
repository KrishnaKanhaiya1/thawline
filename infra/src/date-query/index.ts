import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { fetchOvernightWeather, recommendDeparture } from '../core/index.js';
import {
  hydrateHorizons,
  buildPublicPayload,
  type StoredHorizonFile,
} from '../shared/corridors.js';

const s3 = new S3Client({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const BUCKET = process.env.ARTIFACTS_BUCKET!;
const TABLE = process.env.CACHE_TABLE!;

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  const corridorId = event.pathParameters?.id;
  const dateIso = event.queryStringParameters?.date ?? new Date().toISOString().slice(0, 10);

  if (!corridorId) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Missing corridorId' }) };
  }

  // 1. Check DynamoDB cache
  const cached = await ddb.send(
    new GetCommand({ TableName: TABLE, Key: { corridorId, date: dateIso } }),
  );
  if (cached.Item?.payload) {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', 'X-ThawLine-Cache': 'HIT' },
      body: cached.Item.payload as string,
    };
  }

  // 2. Cache miss -> load static S3 horizon + Open-Meteo
  const obj = await s3.send(
    new GetObjectCommand({ Bucket: BUCKET, Key: `horizons/${corridorId}.json` }),
  );
  const stored = JSON.parse(await obj.Body!.transformToString()) as StoredHorizonFile;
  const horizons = hydrateHorizons(stored);
  const mid = horizons[Math.floor(horizons.length / 2)]!;

  const weather = await fetchOvernightWeather({ lat: mid.lat, lon: mid.lon }, dateIso);
  const rec = recommendDeparture(horizons, dateIso, weather, stored.speedKmh);
  const body = JSON.stringify(buildPublicPayload(stored, rec));

  // 3. Write back to DynamoDB with 24h TTL
  await ddb.send(
    new PutCommand({
      TableName: TABLE,
      Item: {
        corridorId,
        date: dateIso,
        payload: body,
        recommendedDeparture: rec.recommendedDeparture ?? '07:00',
        ttl: Math.floor(Date.now() / 1000) + 24 * 3600,
      },
    }),
  );

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json', 'X-ThawLine-Cache': 'MISS' },
    body,
  };
};


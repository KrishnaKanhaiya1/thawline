import { CorridorPayloadSchema, type CorridorFetchResult, type FetchTelemetry } from './schema';
import type { CorridorId } from './corridors';
import { todayIstIso } from './format';

export const CLOUDFRONT_BASE =
  process.env.NEXT_PUBLIC_CF_BASE ?? 'https://d2e5tt0othotyn.cloudfront.net';

export const API_GATEWAY_BASE =
  process.env.NEXT_PUBLIC_API_BASE ??
  'https://phf9hhe20c.execute-api.us-east-1.amazonaws.com/prod';

export const DEFAULT_SOLSTICE_DATE = '2026-12-21';

function readHeader(headers: Headers, name: string): string | null {
  const v = headers.get(name);
  return v && v.trim().length > 0 ? v.trim() : null;
}

async function fetchAndValidate(
  url: string,
  sourceKind: 'cloudfront' | 'apigw',
  usedFallbackToApiGw: boolean,
): Promise<CorridorFetchResult> {
  const t0 = performance.now();
  const res = await fetch(url, {
    method: 'GET',
    mode: 'cors',
    cache: sourceKind === 'cloudfront' ? 'default' : 'no-store',
  });
  const text = await res.text();
  const latencyMs = Math.max(1, Math.round(performance.now() - t0));
  const byteSize = new TextEncoder().encode(text).byteLength;

  if (!res.ok) {
    throw new Error(`${sourceKind === 'cloudfront' ? 'CloudFront' : 'API Gateway'} returned HTTP ${res.status}`);
  }

  const raw = JSON.parse(text);
  const parsed = CorridorPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Payload schema validation failed: ${parsed.error.issues[0]?.message ?? 'unknown'}`);
  }

  const xCache = readHeader(res.headers, 'x-cache');
  const cfPop = readHeader(res.headers, 'x-amz-cf-pop');
  const cfId = readHeader(res.headers, 'x-amz-cf-id');
  const thawlineCache = readHeader(res.headers, 'x-thawline-cache');
  const thawlineSource = readHeader(res.headers, 'x-thawline-source');
  const thawlineComputeMs = readHeader(res.headers, 'x-thawline-compute-ms');
  const corsExposePresent = Boolean(
    xCache || cfPop || thawlineCache || thawlineSource || readHeader(res.headers, 'access-control-expose-headers'),
  );

  const telemetry: FetchTelemetry = {
    url,
    sourceKind,
    sourceLabel: sourceKind === 'cloudfront' ? 'AWS CloudFront Edge' : 'API Gateway + DynamoDB',
    status: res.status,
    latencyMs,
    byteSize,
    schemaValid: true,
    xCache,
    cfPop,
    cfId,
    thawlineCache,
    thawlineSource,
    thawlineComputeMs,
    contentEncoding: readHeader(res.headers, 'content-encoding'),
    cacheControl: readHeader(res.headers, 'cache-control'),
    corsExposePresent,
    fetchedAtIso: new Date().toISOString(),
    usedFallbackToApiGw,
  };

  return { payload: parsed.data, telemetry };
}

/**
 * Loads today's IST pre-baked JSON from CloudFront edge cache; custom dates
 * route straight to API Gateway + DynamoDB cache-aside. If today's CloudFront
 * object is missing (e.g. just after midnight IST before 04:00 AM bake),
 * transparently falls back to API Gateway on-demand computation.
 */
export async function fetchCorridorData(
  corridorId: CorridorId,
  dateIso: string,
): Promise<CorridorFetchResult> {
  const isToday = dateIso === todayIstIso();
  const cfUrl = `${CLOUDFRONT_BASE}/public/${corridorId}/${dateIso}.json`;
  const apiUrl = `${API_GATEWAY_BASE}/corridor/${corridorId}?date=${dateIso}`;

  if (isToday) {
    try {
      return await fetchAndValidate(cfUrl, 'cloudfront', false);
    } catch {
      return await fetchAndValidate(apiUrl, 'apigw', true);
    }
  }

  return await fetchAndValidate(apiUrl, 'apigw', false);
}

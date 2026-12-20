import {
  CorridorPayloadSchema,
  type CorridorFetchResult,
  type FetchTelemetry,
} from './schema';
import type { CorridorId } from './corridors';
import { todayIstIso } from './format';

export const CLOUDFRONT_BASE =
  process.env.NEXT_PUBLIC_CF_BASE ?? 'https://d2e5tt0othotyn.cloudfront.net';

export const API_GATEWAY_BASE =
  process.env.NEXT_PUBLIC_API_BASE ??
  'https://phf9hhe20c.execute-api.us-east-1.amazonaws.com/prod';

export const DEFAULT_SOLSTICE_DATE = '2026-12-21';

const CACHE_PREFIX = 'thawline_cache_v2:';
const memoryCache = new Map<string, CorridorFetchResult>();

function cacheKey(corridorId: CorridorId, dateIso: string): string {
  return `${CACHE_PREFIX}${corridorId}:${dateIso}`;
}

export function readCachedCorridor(
  corridorId: CorridorId,
  dateIso: string,
): CorridorFetchResult | null {
  const key = cacheKey(corridorId, dateIso);
  const mem = memoryCache.get(key);
  if (mem) return mem;

  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsedJson = JSON.parse(raw) as CorridorFetchResult;
    const valid = CorridorPayloadSchema.safeParse(parsedJson?.payload);
    if (!valid.success) {
      window.localStorage.removeItem(key);
      return null;
    }
    const hydrated: CorridorFetchResult = {
      payload: valid.data,
      telemetry: {
        ...parsedJson.telemetry,
        servedFromOfflineCache: false,
      },
    };
    memoryCache.set(key, hydrated);
    return hydrated;
  } catch {
    return null;
  }
}

function writeCachedCorridor(
  corridorId: CorridorId,
  dateIso: string,
  result: CorridorFetchResult,
): void {
  const key = cacheKey(corridorId, dateIso);
  memoryCache.set(key, result);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(result));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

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
    throw new Error(
      `${sourceKind === 'cloudfront' ? 'CloudFront' : 'API Gateway'} returned HTTP ${res.status}`,
    );
  }

  const raw = JSON.parse(text);
  const parsed = CorridorPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Schema check failed: ${parsed.error.issues[0]?.message ?? 'invalid payload'}`,
    );
  }

  const xCache = readHeader(res.headers, 'x-cache');
  const cfPop = readHeader(res.headers, 'x-amz-cf-pop');
  const cfId = readHeader(res.headers, 'x-amz-cf-id');
  const thawlineCache = readHeader(res.headers, 'x-thawline-cache');
  const thawlineSource = readHeader(res.headers, 'x-thawline-source');
  const thawlineComputeMs = readHeader(res.headers, 'x-thawline-compute-ms');
  const corsExposePresent = Boolean(
    xCache ||
      cfPop ||
      thawlineCache ||
      thawlineSource ||
      readHeader(res.headers, 'access-control-expose-headers'),
  );

  const telemetry: FetchTelemetry = {
    url,
    sourceKind,
    sourceLabel:
      sourceKind === 'cloudfront' ? 'CloudFront Edge' : 'API Gateway + DynamoDB',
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
    servedFromOfflineCache: false,
  };

  return { payload: parsed.data, telemetry };
}

/**
 * Fetches live corridor data with instant cache-first offline support.
 * - Prefers CloudFront for today's IST date; falls back seamlessly to API Gateway.
 * - If offline / unreachable, serves cached localStorage copy marked `servedFromOfflineCache: true`.
 */
export async function fetchCorridorData(
  corridorId: CorridorId,
  dateIso: string,
  options?: { preferCache?: boolean },
): Promise<CorridorFetchResult> {
  const cached = readCachedCorridor(corridorId, dateIso);
  if (options?.preferCache && cached) {
    return cached;
  }

  const isToday = dateIso === todayIstIso();
  const cfUrl = `${CLOUDFRONT_BASE}/public/${corridorId}/${dateIso}.json`;
  const apiUrl = `${API_GATEWAY_BASE}/corridor/${corridorId}?date=${dateIso}`;

  try {
    let result: CorridorFetchResult;
    if (isToday) {
      try {
        result = await fetchAndValidate(cfUrl, 'cloudfront', false);
      } catch {
        result = await fetchAndValidate(apiUrl, 'apigw', true);
      }
    } else {
      result = await fetchAndValidate(apiUrl, 'apigw', false);
    }
    writeCachedCorridor(corridorId, dateIso, result);
    return result;
  } catch (err) {
    if (cached) {
      return {
        payload: cached.payload,
        telemetry: {
          ...cached.telemetry,
          servedFromOfflineCache: true,
        },
      };
    }
    throw err;
  }
}

export function prefetchCorridor(corridorId: CorridorId, dateIso: string): void {
  if (readCachedCorridor(corridorId, dateIso)) return;
  void fetchCorridorData(corridorId, dateIso).catch(() => {
    // Silent background prefetch
  });
}

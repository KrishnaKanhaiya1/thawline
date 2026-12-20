import { z } from 'zod';

export const CorridorPointSchema = z.object({
  index: z.number().int().nonnegative(),
  lat: z.number().finite(),
  lon: z.number().finite(),
  km: z.number().finite().nonnegative(),
  elevationM: z.number().finite(),
  firstSun: z.string().nullable(),
  lastSun: z.string().nullable(),
  freezeRisk: z.boolean(),
  sunlitMask: z.string().regex(/^[01]+$/),
  // Additive v2 fields (optional for backward compatibility with live v1 cached JSONs)
  neverClears: z.boolean().optional(),
  morningShadeHours: z.number().finite().optional(),
  maxRidgeDeg: z.number().finite().optional(),
});

export const CorridorPayloadSchema = z.object({
  corridorId: z.string().min(1),
  name: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  generatedAt: z.string(),
  weather: z.object({
    overnightMinTempC: z.number().finite(),
    dewPointMinC: z.number().finite().optional(),
    precipMm: z.number().finite(),
    frostRisk: z.enum(['HIGH', 'LOW']),
  }),
  recommendation: z.object({
    leaveAt: z.string().nullable(),
    speedKmh: z.number().finite().positive(),
    controllingPointIndex: z.number().int().nonnegative().nullable(),
    alwaysShadedCount: z.number().int().nonnegative().optional(),
  }),
  timeSlots: z.array(z.string().regex(/^\d{2}:\d{2}$/)).min(2),
  points: z.array(CorridorPointSchema).min(2),
  horizonProfiles: z.record(z.string(), z.array(z.number().finite())).optional(),
});

export type CorridorPoint = z.infer<typeof CorridorPointSchema>;
export type CorridorPayload = z.infer<typeof CorridorPayloadSchema>;

export interface FetchTelemetry {
  url: string;
  sourceKind: 'cloudfront' | 'apigw';
  sourceLabel: string;
  status: number;
  latencyMs: number;
  byteSize: number;
  schemaValid: boolean;
  xCache: string | null;
  cfPop: string | null;
  cfId: string | null;
  thawlineCache: string | null;
  thawlineSource: string | null;
  thawlineComputeMs: string | null;
  contentEncoding: string | null;
  cacheControl: string | null;
  corsExposePresent: boolean;
  fetchedAtIso: string;
  usedFallbackToApiGw: boolean;
}

export interface CorridorFetchResult {
  payload: CorridorPayload;
  telemetry: FetchTelemetry;
}

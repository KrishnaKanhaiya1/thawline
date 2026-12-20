import { type PointHorizon } from './horizon.js';
import { type SolarSchedule, computeSolarSchedule, formatMinutesAsIst } from './solar.js';
import { type LatLon, haversineMeters } from './tileMath.js';

export interface OvernightWeather {
  minTempC: number;
  minDewPointC?: number | null;
  maxPrecipMm: number;
  freezeRiskActive: boolean;
}

export interface CorridorPointReport {
  index: number;
  lat: number;
  lon: number;
  km: number;
  elevationM: number;
  schedule: SolarSchedule;
  freezeRisk: boolean;
  neverClears: boolean;
  maxRidgeDeg: number;
}

export interface DepartureRecommendation {
  dateIso: string;
  speedKmh: number;
  weather: OvernightWeather;
  recommendedDepartureMin: number | null;
  recommendedDeparture: string | null;
  controllingPointIndex: number | null;
  alwaysShadedCount: number;
  points: CorridorPointReport[];
}

export async function fetchOvernightWeather(
  center: LatLon,
  dateIso: string,
  fetchImpl: typeof fetch = fetch,
): Promise<OvernightWeather> {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${center.lat.toFixed(4)}&longitude=${center.lon.toFixed(4)}` +
    `&hourly=temperature_2m,dew_point_2m,precipitation` +
    `&timezone=Asia%2FKolkata&start_date=${dateIso}&end_date=${dateIso}`;

  const res = await fetchImpl(url, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) {
    throw new Error(`Open-Meteo request failed: HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    hourly?: {
      time?: string[];
      temperature_2m?: Array<number | null>;
      dew_point_2m?: Array<number | null>;
      precipitation?: Array<number | null>;
    };
  };

  const times = json.hourly?.time ?? [];
  const temps = json.hourly?.temperature_2m ?? [];
  const dewPoints = json.hourly?.dew_point_2m ?? [];
  const precips = json.hourly?.precipitation ?? [];

  let minTempC = Infinity;
  let minDewPointC = Infinity;
  let maxPrecipMm = 0;

  for (let i = 0; i < times.length; i++) {
    const hour = Number(times[i]?.slice(11, 13) ?? -1);
    // Overnight window: 20:00..07:00 IST
    if (hour >= 20 || hour <= 7) {
      const temp = temps[i];
      const dew = dewPoints[i];
      const precip = precips[i] ?? 0;
      if (typeof temp === 'number' && Number.isFinite(temp) && temp < minTempC) {
        minTempC = temp;
      }
      if (typeof dew === 'number' && Number.isFinite(dew) && dew < minDewPointC) {
        minDewPointC = dew;
      }
      if (typeof precip === 'number' && Number.isFinite(precip) && precip > maxPrecipMm) {
        maxPrecipMm = precip;
      }
    }
  }

  if (!Number.isFinite(minTempC)) {
    const validTemps = temps.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    minTempC = validTemps.length ? Math.min(...validTemps) : 0;
  }

  const resolvedDewPoint = Number.isFinite(minDewPointC) ? minDewPointC : null;
  const freezeRiskActive =
    minTempC <= 1.0 || (minTempC <= 2.5 && maxPrecipMm > 0.2);

  return { minTempC, minDewPointC: resolvedDewPoint, maxPrecipMm, freezeRiskActive };
}

/** Deterministic safe departure minute for a bend at km clearing at clearMin. */
export function departureMinuteForBend(km: number, clearMin: number, speedKmh: number): number {
  const safeSpeed = Math.max(5, speedKmh);
  return Math.round(clearMin - (km / safeSpeed) * 60);
}

export function recommendDeparture(
  horizons: PointHorizon[],
  dateIso: string,
  weather: OvernightWeather,
  speedKmh = 35,
): DepartureRecommendation {
  const safeSpeed = Math.max(5, speedKmh);
  let cumulativeM = 0;
  let maxDepartureMin: number | null = null;
  let controllingPointIndex: number | null = null;
  let alwaysShadedCount = 0;

  const points: CorridorPointReport[] = horizons.map((h, i) => {
    if (i > 0) {
      cumulativeM += haversineMeters(
        { lat: horizons[i - 1]!.lat, lon: horizons[i - 1]!.lon },
        { lat: h.lat, lon: h.lon },
      );
    }
    const km = cumulativeM / 1000;
    const schedule = computeSolarSchedule(h, dateIso);
    const neverClears = schedule.firstSunMin === null;
    if (neverClears) alwaysShadedCount++;

    // Permanent winter ravine shade on a freezing day IS a freeze risk.
    const freezeRisk = weather.freezeRiskActive;

    let maxRidgeDeg = 0;
    for (let b = 0; b < h.horizonDeg.length; b++) {
      const ang = h.horizonDeg[b]!;
      if (Number.isFinite(ang) && ang > maxRidgeDeg) maxRidgeDeg = ang;
    }

    if (freezeRisk && schedule.firstSunMin !== null) {
      const candidateDepMin = departureMinuteForBend(km, schedule.firstSunMin, safeSpeed);
      if (maxDepartureMin === null || candidateDepMin > maxDepartureMin) {
        maxDepartureMin = candidateDepMin;
        controllingPointIndex = i;
      }
    } else if (freezeRisk && neverClears && controllingPointIndex === null) {
      controllingPointIndex = i;
    }

    return {
      index: i,
      lat: h.lat,
      lon: h.lon,
      km,
      elevationM: h.elevationM,
      schedule,
      freezeRisk,
      neverClears,
      maxRidgeDeg,
    };
  });

  return {
    dateIso,
    speedKmh: safeSpeed,
    weather,
    recommendedDepartureMin: maxDepartureMin,
    recommendedDeparture: formatMinutesAsIst(maxDepartureMin),
    controllingPointIndex,
    alwaysShadedCount,
    points,
  };
}

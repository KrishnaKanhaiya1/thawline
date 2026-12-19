import { type PointHorizon } from './horizon.js';
import { type SolarSchedule, computeSolarSchedule, formatMinutesAsIst } from './solar.js';
import { type LatLon, haversineMeters } from './tileMath.js';

export interface OvernightWeather {
  minTempC: number;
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
}

export interface DepartureRecommendation {
  dateIso: string;
  speedKmh: number;
  weather: OvernightWeather;
  recommendedDepartureMin: number | null;
  recommendedDeparture: string | null;
  controllingPointIndex: number | null;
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

  const res = await fetchImpl(url);
  if (!res.ok) {
    throw new Error(`Open-Meteo request failed: HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    hourly?: {
      time?: string[];
      temperature_2m?: number[];
      precipitation?: number[];
    };
  };

  const times = json.hourly?.time ?? [];
  const temps = json.hourly?.temperature_2m ?? [];
  const precips = json.hourly?.precipitation ?? [];

  let minTempC = Infinity;
  let maxPrecipMm = 0;

  for (let i = 0; i < times.length; i++) {
    const hour = Number(times[i]?.slice(11, 13) ?? -1);
    // Overnight window: 20:00..07:00 IST
    if (hour >= 20 || hour <= 7) {
      const temp = temps[i];
      const precip = precips[i] ?? 0;
      if (typeof temp === 'number' && temp < minTempC) minTempC = temp;
      if (typeof precip === 'number' && precip > maxPrecipMm) maxPrecipMm = precip;
    }
  }

  if (!Number.isFinite(minTempC)) {
    minTempC = temps.length ? Math.min(...temps) : 0;
  }

  const freezeRiskActive =
    minTempC <= 1.0 || (minTempC <= 2.5 && maxPrecipMm > 0.2);

  return { minTempC, maxPrecipMm, freezeRiskActive };
}

export function recommendDeparture(
  horizons: PointHorizon[],
  dateIso: string,
  weather: OvernightWeather,
  speedKmh = 35,
): DepartureRecommendation {
  let cumulativeM = 0;
  let maxDepartureMin: number | null = null;
  let controllingPointIndex: number | null = null;

  const points: CorridorPointReport[] = horizons.map((h, i) => {
    if (i > 0) {
      cumulativeM += haversineMeters(
        { lat: horizons[i - 1]!.lat, lon: horizons[i - 1]!.lon },
        { lat: h.lat, lon: h.lon },
      );
    }
    const km = cumulativeM / 1000;
    const schedule = computeSolarSchedule(h, dateIso);
    const freezeRisk = weather.freezeRiskActive && schedule.firstSunMin !== null;

    if (freezeRisk && schedule.firstSunMin !== null) {
      const travelMin = (km / speedKmh) * 60;
      const candidateDepMin = Math.round(schedule.firstSunMin - travelMin);
      if (maxDepartureMin === null || candidateDepMin > maxDepartureMin) {
        maxDepartureMin = candidateDepMin;
        controllingPointIndex = i;
      }
    }

    return {
      index: i,
      lat: h.lat,
      lon: h.lon,
      km,
      elevationM: h.elevationM,
      schedule,
      freezeRisk,
    };
  });

  return {
    dateIso,
    speedKmh,
    weather,
    recommendedDepartureMin: maxDepartureMin,
    recommendedDeparture: formatMinutesAsIst(maxDepartureMin),
    controllingPointIndex,
    points,
  };
}

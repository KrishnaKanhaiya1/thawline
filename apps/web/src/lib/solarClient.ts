import SunCalc from 'suncalc';
import type { CorridorPayload, CorridorPoint } from './schema';
import { formatMinutes12h, formatMinutesAsIst, parseTimeToMinutes } from './format';

const RAD2DEG = 180 / Math.PI;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function sunCalcAzimuthToCompassDeg(azimuthRad: number): number {
  return (((azimuthRad * RAD2DEG) + 180) % 360 + 360) % 360;
}

export function istDateFromMinutes(dateIso: string, minutesFromMidnight: number): Date {
  const [y, m, d] = dateIso.split('-').map(Number);
  const wholeMin = Math.round(minutesFromMidnight);
  const hh = Math.floor(wholeMin / 60);
  const mm = wholeMin % 60;
  const utcMs = Date.UTC(y!, m! - 1, d!, hh, mm, 0, 0) - IST_OFFSET_MS;
  return new Date(utcMs);
}

export interface SunPosition {
  altitudeDeg: number;
  bearingDeg: number;
}

export function getSunPositionIst(
  dateIso: string,
  minutesFromMidnight: number,
  lat: number,
  lon: number,
): SunPosition {
  const dt = istDateFromMinutes(dateIso, minutesFromMidnight);
  const pos = SunCalc.getPosition(dt, lat, lon);
  return {
    altitudeDeg: pos.altitude * RAD2DEG,
    bearingDeg: sunCalcAzimuthToCompassDeg(pos.azimuth),
  };
}

export function getSunriseIstMinutes(dateIso: string, lat: number, lon: number): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  const noonUtc = new Date(Date.UTC(y!, m! - 1, d!, 6, 30, 0));
  const times = SunCalc.getTimes(noonUtc, lat, lon);
  if (!times.sunrise || Number.isNaN(times.sunrise.getTime())) return 7 * 60 + 15;
  const ist = new Date(times.sunrise.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

export interface SpeedOptimizationResult {
  recommendedDepartureMin: number | null;
  recommendedDeparture24: string | null;
  recommendedDeparture12: string | null;
  controllingPointIndex: number | null;
  lastBendClearsMin: number | null;
  lastBendClears24: string | null;
  lastBendClears12: string | null;
  alwaysShadedCount: number;
}

export function computeDepartureForSpeed(
  payload: CorridorPayload,
  speedKmh: number,
): SpeedOptimizationResult {
  const safeSpeed = Math.max(5, speedKmh);
  let maxDepartureMin: number | null = null;
  let controllingPointIndex: number | null = null;
  let lastBendClearsMin: number | null = null;
  let alwaysShadedCount = 0;

  for (const pt of payload.points) {
    if (pt.firstSun === null) {
      alwaysShadedCount++;
      if (pt.freezeRisk && controllingPointIndex === null) {
        controllingPointIndex = pt.index;
      }
      continue;
    }
    const firstSunMin = parseTimeToMinutes(pt.firstSun);
    if (lastBendClearsMin === null || firstSunMin > lastBendClearsMin) {
      lastBendClearsMin = firstSunMin;
    }
    if (!pt.freezeRisk) continue;

    const travelMin = (pt.km / safeSpeed) * 60;
    const candidateMin = Math.round(firstSunMin - travelMin);
    if (maxDepartureMin === null || candidateMin > maxDepartureMin) {
      maxDepartureMin = candidateMin;
      controllingPointIndex = pt.index;
    }
  }

  if (controllingPointIndex === null && payload.recommendation.controllingPointIndex !== null) {
    controllingPointIndex = payload.recommendation.controllingPointIndex;
  }

  return {
    recommendedDepartureMin: maxDepartureMin,
    recommendedDeparture24: maxDepartureMin !== null ? formatMinutesAsIst(maxDepartureMin) : null,
    recommendedDeparture12: maxDepartureMin !== null ? formatMinutes12h(maxDepartureMin) : null,
    controllingPointIndex,
    lastBendClearsMin,
    lastBendClears24: lastBendClearsMin !== null ? formatMinutesAsIst(lastBendClearsMin) : null,
    lastBendClears12: lastBendClearsMin !== null ? formatMinutes12h(lastBendClearsMin) : null,
    alwaysShadedCount,
  };
}

export function getSlotIndexForMinutes(timeSlots: string[], minutes: number): number {
  if (timeSlots.length === 0) return 0;
  const startMin = parseTimeToMinutes(timeSlots[0]!);
  const stepMin =
    timeSlots.length > 1
      ? Math.max(1, parseTimeToMinutes(timeSlots[1]!) - startMin)
      : 10;
  const rawIdx = Math.round((minutes - startMin) / stepMin);
  return Math.max(0, Math.min(timeSlots.length - 1, rawIdx));
}

export function isPointSunlitAtMinutes(
  point: CorridorPoint,
  timeSlots: string[],
  minutes: number,
): boolean {
  const idx = getSlotIndexForMinutes(timeSlots, minutes);
  return point.sunlitMask[idx] === '1';
}

export function computePointMorningShadeHours(
  point: CorridorPoint,
  timeSlots: string[],
): number {
  if (typeof point.morningShadeHours === 'number') return point.morningShadeHours;
  const startMin = parseTimeToMinutes(timeSlots[0] ?? '06:00');
  const endMin = parseTimeToMinutes(timeSlots[timeSlots.length - 1] ?? '16:30');
  if (!point.firstSun) return (endMin - startMin) / 60;
  return Math.max(0, (parseTimeToMinutes(point.firstSun) - startMin) / 60);
}

/**
 * Simulates a real drive starting at `departMin` and counts how many road points
 * are still in shade (or icy shade when freeze risk is active) as the car arrives.
 */
export function simulateShadedBendsForDeparture(
  payload: CorridorPayload,
  departMin: number,
  speedKmh: number,
): { icyCount: number; shadedCount: number } {
  const safeSpeed = Math.max(5, speedKmh);
  let icyCount = 0;
  let shadedCount = 0;

  for (const pt of payload.points) {
    const arriveMin = departMin + (pt.km / safeSpeed) * 60;
    const slot = getSlotIndexForMinutes(payload.timeSlots, arriveMin);
    if (pt.sunlitMask[slot] !== '1') {
      shadedCount++;
      if (pt.freezeRisk) icyCount++;
    }
  }
  return { icyCount, shadedCount };
}

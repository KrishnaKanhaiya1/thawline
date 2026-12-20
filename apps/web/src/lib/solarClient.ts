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

/**
 * Single pure slot-index resolver shared across GeoJSON route coloring,
 * dock shade counters, and drive simulations (Math.floor prevents premature flips).
 */
export function getSlotIndexForMinutes(timeSlots: string[], minutes: number): number {
  if (timeSlots.length === 0) return 0;
  const startMin = parseTimeToMinutes(timeSlots[0]!);
  const stepMin =
    timeSlots.length > 1 ? Math.max(1, parseTimeToMinutes(timeSlots[1]!) - startMin) : 10;
  const rawIdx = Math.floor((minutes - startMin + 0.0001) / stepMin);
  return Math.max(0, Math.min(timeSlots.length - 1, rawIdx));
}

export function isPointSunlitAtSlot(point: CorridorPoint, slotIndex: number): boolean {
  return point.sunlitMask[slotIndex] === '1';
}

export function isPointSunlitAtMinutes(
  point: CorridorPoint,
  timeSlots: string[],
  minutes: number,
): boolean {
  return isPointSunlitAtSlot(point, getSlotIndexForMinutes(timeSlots, minutes));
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

export interface EncounterSummary {
  icyCount: number;
  clearableIcyCount: number;
  permanentShadeIcyCount: number;
  shadedCount: number;
  firstIntercept: {
    km: number;
    arriveMin: number;
    clearsAt: string | null;
    pointIndex: number;
  } | null;
}

/**
 * Single source-of-truth drive encounter simulator shared by:
 * - HeroDirective Before/After comparison strip
 * - PhoneCardModal summary
 * - Test Drive simulator
 * Guarantee: departing at `recommendedDepartureMin` yields `clearableIcyCount === 0`!
 */
export function simulateDepartureEncounter(
  payload: CorridorPayload,
  departMin: number,
  speedKmh: number,
): EncounterSummary {
  const safeSpeed = Math.max(5, speedKmh);
  let icyCount = 0;
  let clearableIcyCount = 0;
  let permanentShadeIcyCount = 0;
  let shadedCount = 0;
  let firstIntercept: EncounterSummary['firstIntercept'] = null;

  for (const pt of payload.points) {
    const arriveMin = departMin + (pt.km / safeSpeed) * 60;
    const isPermanent = pt.firstSun === null;
    const firstSunMin = pt.firstSun ? parseTimeToMinutes(pt.firstSun) : Infinity;

    // A bend is shaded upon arrival if it never gets sun OR we arrive strictly before firstSunMin.
    const slot = getSlotIndexForMinutes(payload.timeSlots, arriveMin);
    const sunlit = !isPermanent && (arriveMin >= firstSunMin || isPointSunlitAtSlot(pt, slot));

    if (!sunlit) {
      shadedCount++;
      if (pt.freezeRisk) {
        icyCount++;
        if (isPermanent) {
          permanentShadeIcyCount++;
        } else {
          clearableIcyCount++;
        }
        if (!firstIntercept) {
          firstIntercept = {
            km: pt.km,
            arriveMin: Math.round(arriveMin),
            clearsAt: pt.firstSun,
            pointIndex: pt.index,
          };
        }
      }
    }
  }

  return { icyCount, clearableIcyCount, permanentShadeIcyCount, shadedCount, firstIntercept };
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

/**
 * Uses Math.ceil across every clearable freeze-risk point so departing at
 * `recommendedDepartureMin` guarantees arriving >= firstSunMin at EVERY clearable bend
 * (including KM 0) across all 3 corridors and all 4 speeds.
 */
export function computeDepartureForSpeed(
  payload: CorridorPayload,
  speedKmh: number,
): SpeedOptimizationResult {
  const safeSpeed = Math.max(5, speedKmh);
  let maxDepartureMin: number | null = null;
  let controllingPointIndex: number | null = null;
  let lastBendClearsMin: number | null = null;
  let latestClearingIndex: number | null = null;
  let alwaysShadedCount = 0;

  for (const pt of payload.points) {
    if (pt.firstSun === null) {
      alwaysShadedCount++;
      continue;
    }
    const firstSunMin = parseTimeToMinutes(pt.firstSun);
    if (lastBendClearsMin === null || firstSunMin > lastBendClearsMin) {
      lastBendClearsMin = firstSunMin;
      latestClearingIndex = pt.index;
    }
    if (!pt.freezeRisk) continue;

    const travelMin = (pt.km / safeSpeed) * 60;
    const candidateMin = Math.ceil(firstSunMin - travelMin);
    if (maxDepartureMin === null || candidateMin > maxDepartureMin) {
      maxDepartureMin = candidateMin;
      controllingPointIndex = pt.index;
    }
  }

  // Guard loop: guarantee departing at recommendedDepartureMin leaves 0 clearable icy hits
  // across ALL 3 corridors and ALL 4 speeds (handles float/rounding edge cases strictly).
  if (maxDepartureMin !== null) {
    while (
      maxDepartureMin < 12 * 60 &&
      simulateDepartureEncounter(payload, maxDepartureMin, safeSpeed).clearableIcyCount > 0
    ) {
      maxDepartureMin += 1;
    }
  }

  // On warm non-freeze days (no controllingPointIndex), pick the latest-clearing shaded bend
  // instead of falling back to the final polyline endpoint!
  if (controllingPointIndex === null) {
    controllingPointIndex =
      payload.recommendation.controllingPointIndex ?? latestClearingIndex;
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

/** Smart morning split clock when switching corridors so bends glow Ice-Blue -> Solar-Gold */
export function computeSmartOpeningMinutes(payload: CorridorPayload, speedKmh: number): number {
  const opt = computeDepartureForSpeed(payload, speedKmh);
  if (payload.weather.frostRisk === 'LOW' || opt.recommendedDepartureMin === null) {
    return 8 * 60 + 30;
  }
  return Math.max(420, Math.min(540, opt.recommendedDepartureMin - 45));
}

export function countShadedAtSlot(payload: CorridorPayload, slotIndex: number): {
  inShadeCount: number;
  clearableShadedCount: number;
} {
  let inShadeCount = 0;
  let clearableShadedCount = 0;
  for (const pt of payload.points) {
    if (!isPointSunlitAtSlot(pt, slotIndex)) {
      inShadeCount++;
      if (pt.firstSun !== null) clearableShadedCount++;
    }
  }
  return { inShadeCount, clearableShadedCount };
}

import * as SunCalc from 'suncalc';
import { BEARING_COUNT, type PointHorizon } from './horizon.js';

const RAD2DEG = 180 / Math.PI;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Strictly validate YYYY-MM-DD format and real Gregorian calendar date. */
export function isValidIsoDate(dateIso: string): boolean {
  if (!ISO_DATE_RE.test(dateIso)) return false;
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const probe = new Date(Date.UTC(y, m - 1, d));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() === m - 1 &&
    probe.getUTCDate() === d
  );
}

/** Current IST (UTC+05:30) calendar date in YYYY-MM-DD. */
export function todayIstIso(nowMs: number = Date.now()): string {
  return new Date(nowMs + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Converts SunCalc azimuth (radians clockwise from SOUTH) to
 * compass bearing (degrees clockwise from NORTH, [0, 360)).
 */
export function sunCalcAzimuthToCompassDeg(azimuthRad: number): number {
  return (((azimuthRad * RAD2DEG) + 180) % 360 + 360) % 360;
}

/** Build a UTC Date corresponding to IST (UTC+05:30) wall time on YYYY-MM-DD. */
export function istDate(dateIso: string, hh: number, mm: number): Date {
  if (!isValidIsoDate(dateIso)) throw new Error(`Invalid ISO date: ${dateIso}`);
  const [y, m, d] = dateIso.split('-').map(Number);
  const utcMs = Date.UTC(y!, m! - 1, d!, hh, mm, 0, 0) - IST_OFFSET_MS;
  return new Date(utcMs);
}

export function formatMinutesAsIst(minutesFromMidnight: number | null): string | null {
  if (minutesFromMidnight === null) return null;
  const h = Math.floor(minutesFromMidnight / 60);
  const m = minutesFromMidnight % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface SolarSchedule {
  timesMinutes: number[]; // e.g. 360..990 step 10
  sunlitMask: Uint8Array;
  firstSunMin: number | null;
  lastSunMin: number | null;
  firstSun: string | null;
  lastSun: string | null;
  morningShadeHours: number;
}

export function computeSolarSchedule(
  point: PointHorizon,
  dateIso: string,
  startMin = 6 * 60,
  endMin = 16 * 60 + 30,
  stepMin = 10,
): SolarSchedule {
  const timesMinutes: number[] = [];
  for (let t = startMin; t <= endMin; t += stepMin) {
    timesMinutes.push(t);
  }

  const sunlitMask = new Uint8Array(timesMinutes.length);
  let firstSunMin: number | null = null;
  let lastSunMin: number | null = null;

  for (let i = 0; i < timesMinutes.length; i++) {
    const t = timesMinutes[i]!;
    const dt = istDate(dateIso, Math.floor(t / 60), t % 60);
    const pos = SunCalc.getPosition(dt, point.lat, point.lon);
    const altDeg = pos.altitude * RAD2DEG;
    if (altDeg <= 0) continue;

    const bearingDeg = sunCalcAzimuthToCompassDeg(pos.azimuth);
    const bin = Math.round(bearingDeg / 5) % BEARING_COUNT;
    const horizonAngle = point.horizonDeg[bin] ?? 0;

    if (altDeg > horizonAngle) {
      sunlitMask[i] = 1;
      if (firstSunMin === null) firstSunMin = t;
      lastSunMin = t;
    }
  }

  const morningShadeHours =
    firstSunMin === null
      ? (endMin - startMin) / 60
      : Math.max(0, (firstSunMin - startMin) / 60);

  return {
    timesMinutes,
    sunlitMask,
    firstSunMin,
    lastSunMin,
    firstSun: formatMinutesAsIst(firstSunMin),
    lastSun: formatMinutesAsIst(lastSunMin),
    morningShadeHours,
  };
}

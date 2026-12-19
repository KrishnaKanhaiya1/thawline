import {
  type LatLon,
  type PointHorizon,
  type DepartureRecommendation,
  formatMinutesAsIst,
} from '../core/index.js';

export interface CorridorConfig {
  id: string;
  name: string;
  speedKmh: number;
  waypoints: LatLon[];
}

export const CORRIDORS: Record<string, CorridorConfig> = {
  'manali-atal-tunnel': {
    id: 'manali-atal-tunnel',
    name: 'Manali – Atal Tunnel (South Portal)',
    speedKmh: 35,
    waypoints: [
      { lat: 32.2432, lon: 77.1887 }, // Manali Mall Rd
      { lat: 32.2625, lon: 77.1835 }, // Bahang
      { lat: 32.2830, lon: 77.1752 }, // Palchan
      { lat: 32.3015, lon: 77.1630 }, // Solang Valley approach
      { lat: 32.3164, lon: 77.1562 }, // Dhundi Hairpins
      { lat: 32.3642, lon: 77.1330 }, // Atal Tunnel South Portal
    ],
  },
  'kufri-narkanda': {
    id: 'kufri-narkanda',
    name: 'Kufri – Narkanda (NH-5)',
    speedKmh: 30,
    waypoints: [
      { lat: 31.0979, lon: 77.2678 }, // Kufri
      { lat: 31.1125, lon: 77.3110 }, // Fagu
      { lat: 31.1214, lon: 77.3568 }, // Theog
      { lat: 31.1845, lon: 77.4190 }, // Matiana
      { lat: 31.2578, lon: 77.4601 }, // Narkanda
    ],
  },
  'tangmarg-gulmarg': {
    id: 'tangmarg-gulmarg',
    name: 'Tangmarg – Gulmarg',
    speedKmh: 25,
    waypoints: [
      { lat: 34.0583, lon: 74.4265 }, // Tangmarg
      { lat: 34.0510, lon: 74.4050 }, // Drung bend
      { lat: 34.0485, lon: 74.3910 }, // Pine forest hairpins
      { lat: 34.0484, lon: 74.3805 }, // Gulmarg Bowl
    ],
  },
};

/** Interpolate waypoints into ~60 evenly spaced road sample points */
export function densifyWaypoints(waypoints: LatLon[], stepsPerLeg = 12): LatLon[] {
  const pts: LatLon[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i]!;
    const b = waypoints[i + 1]!;
    for (let s = 0; s < stepsPerLeg; s++) {
      const t = s / stepsPerLeg;
      pts.push({
        lat: a.lat + (b.lat - a.lat) * t,
        lon: a.lon + (b.lon - a.lon) * t,
      });
    }
  }
  pts.push(waypoints[waypoints.length - 1]!);
  return pts;
}

export interface StoredHorizonFile {
  corridorId: string;
  name: string;
  speedKmh: number;
  builtAt: string;
  points: Array<{
    index: number;
    lat: number;
    lon: number;
    elevationM: number;
    horizonDeg: number[];
  }>;
}

export function hydrateHorizons(file: StoredHorizonFile): PointHorizon[] {
  return file.points.map((p) => ({
    index: p.index,
    lat: p.lat,
    lon: p.lon,
    elevationM: p.elevationM,
    horizonDeg: new Float32Array(p.horizonDeg),
  }));
}

/** Compact <50 KB payload for CloudFront & API Gateway */
export function buildPublicPayload(
  corridor: StoredHorizonFile,
  rec: DepartureRecommendation,
) {
  const firstPt = rec.points[0];
  const timeSlots = (firstPt?.schedule.timesMinutes ?? []).map(
    (m) => formatMinutesAsIst(m) ?? '00:00',
  );

  return {
    corridorId: corridor.corridorId,
    name: corridor.name,
    date: rec.dateIso,
    generatedAt: new Date().toISOString(),
    weather: {
      overnightMinTempC: Number(rec.weather.minTempC.toFixed(1)),
      precipMm: Number(rec.weather.maxPrecipMm.toFixed(2)),
      frostRisk: rec.weather.freezeRiskActive ? 'HIGH' : 'LOW',
    },
    recommendation: {
      leaveAt: rec.recommendedDeparture ?? '07:00',
      speedKmh: rec.speedKmh,
      controllingPointIndex: rec.controllingPointIndex,
    },
    timeSlots,
    points: rec.points.map((p) => ({
      index: p.index,
      lat: Number(p.lat.toFixed(5)),
      lon: Number(p.lon.toFixed(5)),
      km: Number(p.km.toFixed(2)),
      elevationM: Math.round(p.elevationM),
      firstSun: p.schedule.firstSun,
      lastSun: p.schedule.lastSun,
      freezeRisk: p.freezeRisk,
      sunlitMask: Array.from(p.schedule.sunlitMask).join(''),
    })),
  };
}

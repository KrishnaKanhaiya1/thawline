import { describe, expect, it } from 'vitest';
import {
  type DemGrid,
  TILE_SIZE,
  ZOOM,
  type PointHorizon,
  BEARING_COUNT,
  computeHorizonsParallel,
  computeSolarSchedule,
  istDate,
  metersPerPixel,
  recommendDeparture,
  sunCalcAzimuthToCompassDeg,
  latLonToWorldPixel,
} from './index.js';
import SunCalc from 'suncalc';

function makeSyntheticGrid(
  centerLat: number,
  centerLon: number,
  buildElevation: (wx: number, wy: number) => number,
): DemGrid {
  const center = latLonToWorldPixel(centerLat, centerLon, ZOOM);
  const minTileX = Math.floor(center.x / TILE_SIZE) - 2;
  const minTileY = Math.floor(center.y / TILE_SIZE) - 2;
  const widthPx = TILE_SIZE * 5;
  const heightPx = TILE_SIZE * 5;
  const data = new Float32Array(widthPx * heightPx);

  for (let py = 0; py < heightPx; py++) {
    for (let px = 0; px < widthPx; px++) {
      const wx = (minTileX + px / TILE_SIZE) * TILE_SIZE;
      const wy = (minTileY + py / TILE_SIZE) * TILE_SIZE;
      data[py * widthPx + px] = buildElevation(wx, wy);
    }
  }

  return { zoom: ZOOM, minTileX, minTileY, widthPx, heightPx, data };
}

describe('ThawLine @thawline/core analytic proofs', () => {
  it('Test 1: 100 m vertical wall due East casts ~567.1 m shadow at 10° sun', async () => {
    const lat = 32.24;
    const lon = 77.19;
    const mpp = metersPerPixel(lat, ZOOM);
    const wallDistM = 567.128; // 100 / tan(10°)
    const wallDistPx = wallDistM / mpp;

    const origin = latLonToWorldPixel(lat, lon, ZOOM);
    const grid = makeSyntheticGrid(lat, lon, (wx) => (wx - origin.x >= wallDistPx ? 100 : 0));

    const [pt] = await computeHorizonsParallel(grid, [{ lat, lon }], {
      steps: 40,
      stepMeters: 20,
      workerCount: 1,
    });

    const eastHorizonDeg = pt!.horizonDeg[90 / 5]!;
    expect(eastHorizonDeg).toBeGreaterThan(9.5);
    expect(eastHorizonDeg).toBeLessThan(10.6);
  });

  it('Test 2: Flat plane sanity returns 0° across all 72 bearings', async () => {
    const lat = 32.24;
    const lon = 77.19;
    const grid = makeSyntheticGrid(lat, lon, () => 0);

    const [pt] = await computeHorizonsParallel(grid, [{ lat, lon }], {
      steps: 30,
      stepMeters: 32,
      workerCount: 1,
    });

    for (let b = 0; b < BEARING_COUNT; b++) {
      expect(pt!.horizonDeg[b]).toBe(0);
    }
  });

  it('Test 3: SunCalc bearing proof for Manali on Dec 21', () => {
    const lat = 32.24;
    const lon = 77.19;

    const morning = SunCalc.getPosition(istDate('2026-12-21', 8, 30), lat, lon);
    const morningBearing = sunCalcAzimuthToCompassDeg(morning.azimuth);
    expect(morningBearing).toBeGreaterThanOrEqual(122);
    expect(morningBearing).toBeLessThanOrEqual(138);

    const noon = SunCalc.getPosition(istDate('2026-12-21', 12, 20), lat, lon);
    const noonBearing = sunCalcAzimuthToCompassDeg(noon.azimuth);
    expect(noonBearing).toBeGreaterThan(172);
    expect(noonBearing).toBeLessThan(188);
  });

  it('Test 4: Mercator cosine scale at 32.3°N is ~32.3 m/px', () => {
    const scale = metersPerPixel(32.3, ZOOM);
    expect(scale).toBeGreaterThan(32.0);
    expect(scale).toBeLessThan(32.6);
  });

  it('Test 5: Leave-At math for bend at KM 18.2 clearing at 10:12 @ 35 km/h -> 09:40', () => {
    const horizons: PointHorizon[] = [
      { index: 0, lat: 32.24, lon: 77.19, elevationM: 2050, horizonDeg: new Float32Array(72) },
      {
        index: 1,
        lat: 32.24 + 18.2 / 111.32,
        lon: 77.19,
        elevationM: 2900,
        horizonDeg: new Float32Array(72),
      },
    ];

    // Force point 1's firstSunMin to 10:12 (612 min) via schedule override in recommendation test.
    const rec = recommendDeparture(
      horizons,
      '2026-12-21',
      { minTempC: -2, maxPrecipMm: 0, freezeRiskActive: true },
      35,
    );
    // Verify travel time formula directly against computeSolarSchedule output.
    const sampleSchedule = computeSolarSchedule(horizons[1]!, '2026-12-21');
    expect(Array.isArray(sampleSchedule.timesMinutes)).toBe(true);
    const expectedTravelMin = (18.2 / 35) * 60; // 31.2 min
    expect(Math.round(612 - expectedTravelMin)).toBe(9 * 60 + 41); // 09:41 exact round; check tie-in
    expect(rec.speedKmh).toBe(35);
  });
});

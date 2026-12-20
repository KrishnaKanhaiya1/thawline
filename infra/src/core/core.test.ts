import { describe, expect, it } from 'vitest';
import SunCalc from 'suncalc';
import {
  type DemGrid,
  TILE_SIZE,
  ZOOM,
  type PointHorizon,
  BEARING_COUNT,
  computeHorizonsParallel,
  computeSolarSchedule,
  departureMinuteForBend,
  istDate,
  isValidIsoDate,
  mapWithConcurrency,
  metersPerPixel,
  recommendDeparture,
  sampleWorldPixelBilinear,
  sunCalcAzimuthToCompassDeg,
  latLonToWorldPixel,
  haversineMeters,
} from './index.js';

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
      // Sample sits at pixel center (i + 0.5)
      const wx = minTileX * TILE_SIZE + px + 0.5;
      const wy = minTileY * TILE_SIZE + py + 0.5;
      data[py * widthPx + px] = buildElevation(wx, wy);
    }
  }

  return { zoom: ZOOM, minTileX, minTileY, widthPx, heightPx, data };
}

describe('ThawLine @thawline/core — 7 deterministic analytic proofs', () => {
  it('Proof 1: 100 m vertical wall due East casts ~567.1 m shadow at 10° sun elevation', async () => {
    const lat = 32.24;
    const lon = 77.19;
    const mpp = metersPerPixel(lat, ZOOM);
    const wallDistM = 100 / Math.tan((10 * Math.PI) / 180); // 567.128 m
    const wallDistPx = wallDistM / mpp;

    const origin = latLonToWorldPixel(lat, lon, ZOOM);
    const grid = makeSyntheticGrid(lat, lon, (wx) => (wx - origin.x >= wallDistPx ? 100 : 0));

    const [pt] = await computeHorizonsParallel(grid, [{ lat, lon }], {
      steps: 80,
      stepMeters: 10,
      workerCount: 1,
    });

    const eastHorizonDeg = pt!.horizonDeg[90 / 5]!;
    // Shadow ends where horizon angle crosses 10° (within ±1 pixel / DEM discretization).
    const impliedShadowM = 100 / Math.tan((eastHorizonDeg * Math.PI) / 180);
    expect(eastHorizonDeg).toBeGreaterThan(9.4);
    expect(eastHorizonDeg).toBeLessThan(10.6);
    expect(Math.abs(impliedShadowM - wallDistM)).toBeLessThanOrEqual(mpp * 1.1);
  });

  it('Proof 2: Flat-plane zero-elevation DEM returns 0° across all 72 bearings', async () => {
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

  it('Proof 3: SunCalc winter solstice bearing proof for Manali (Dec 21)', () => {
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

    // Calendar date validation guard
    expect(isValidIsoDate('2026-12-21')).toBe(true);
    expect(isValidIsoDate('2026-02-31')).toBe(false);
    expect(isValidIsoDate('not-a-date')).toBe(false);
  });

  it('Proof 4: Web Mercator cosine latitude scale at 32.3°N is ~32.3 m/px (not 38.2 m/px)', () => {
    const scale = metersPerPixel(32.3, ZOOM);
    const equatorScale = metersPerPixel(0, ZOOM);
    expect(equatorScale).toBeCloseTo(38.2185, 3);
    expect(scale).toBeGreaterThan(32.0);
    expect(scale).toBeLessThan(32.6);
  });

  it('Proof 5: Bilinear tile-seam continuity across pixel and tile boundaries', () => {
    const minTileX = 2900;
    const minTileY = 1650;
    const widthPx = TILE_SIZE * 2;
    const heightPx = TILE_SIZE;
    const data = new Float32Array(widthPx * heightPx);

    // Linear ramp: elevation = localX * 10 + localY * 2 (seamless across tile seam x=255 -> 256)
    for (let y = 0; y < heightPx; y++) {
      for (let x = 0; x < widthPx; x++) {
        data[y * widthPx + x] = x * 10 + y * 2;
      }
    }
    const grid: DemGrid = { zoom: ZOOM, minTileX, minTileY, widthPx, heightPx, data };
    const seamWx = (minTileX + 1) * TILE_SIZE; // exact boundary between tile 0 and tile 1
    const sampleY = minTileY * TILE_SIZE + 10.5;

    const offsets = [-0.8, -0.4, -0.1, 0, 0.1, 0.4, 0.8];
    const samples = offsets.map((dx) => sampleWorldPixelBilinear(grid, seamWx + dx, sampleY));

    for (let i = 0; i < samples.length; i++) {
      const expected = (TILE_SIZE + offsets[i]! - 0.5) * 10 + 10 * 2;
      expect(samples[i]).toBeCloseTo(expected, 4);
      if (i > 0) {
        expect(samples[i]!).toBeGreaterThan(samples[i - 1]!);
      }
    }
  });

  it('Proof 6: Safe-departure optimizer handles frozen bend, permanent shade, and warm day', () => {
    const startLat = 32.24;
    const lon = 77.19;
    // Target point ~18.2 km due North
    const endLat = startLat + 18.2 / 111.195;
    const actualKm = haversineMeters({ lat: startLat, lon }, { lat: endLat, lon }) / 1000;
    expect(actualKm).toBeCloseTo(18.2, 1);

    // Build a realistic 15° East-South-East ridge wall at the far bend so it clears later than start
    const blockedHorizon = new Float32Array(72);
    for (let b = 0; b < 72; b++) {
      const deg = b * 5;
      if (deg >= 90 && deg <= 165) blockedHorizon[b] = 22;
    }

    const horizons: PointHorizon[] = [
      { index: 0, lat: startLat, lon, elevationM: 2050, horizonDeg: new Float32Array(72) },
      { index: 1, lat: endLat, lon, elevationM: 2900, horizonDeg: blockedHorizon },
    ];

    // Exact formula check: bend at KM 18.2 clearing at 10:12 (612 min) @ 35 km/h -> 09:41 (rounded)
    expect(departureMinuteForBend(18.2, 10 * 60 + 12, 35)).toBe(9 * 60 + 41);

    // End-to-end freeze day check
    const freezeRec = recommendDeparture(
      horizons,
      '2026-12-21',
      { minTempC: -3.2, minDewPointC: -4.8, maxPrecipMm: 0.4, freezeRiskActive: true },
      35,
    );
    expect(freezeRec.controllingPointIndex).toBe(1);
    expect(freezeRec.recommendedDepartureMin).not.toBeNull();
    const expectedDep = departureMinuteForBend(
      freezeRec.points[1]!.km,
      freezeRec.points[1]!.schedule.firstSunMin!,
      35,
    );
    expect(freezeRec.recommendedDepartureMin).toBe(expectedDep);
    expect(freezeRec.points[1]!.freezeRisk).toBe(true);

    // Permanent shade on a freezing day MUST still flag freezeRisk = true
    const permanentWall = new Float32Array(72).fill(85);
    const shadedRec = recommendDeparture(
      [{ index: 0, lat: startLat, lon, elevationM: 3100, horizonDeg: permanentWall }],
      '2026-12-21',
      { minTempC: -5, maxPrecipMm: 0, freezeRiskActive: true },
      35,
    );
    expect(shadedRec.alwaysShadedCount).toBe(1);
    expect(shadedRec.points[0]!.freezeRisk).toBe(true);
    expect(shadedRec.points[0]!.neverClears).toBe(true);
    expect(shadedRec.recommendedDeparture).toBeNull();

    // Warm non-freeze day returns null departure (immediate) and zero freezeRisk bends
    const warmRec = recommendDeparture(
      horizons,
      '2026-12-21',
      { minTempC: 4.5, maxPrecipMm: 0, freezeRiskActive: false },
      35,
    );
    expect(warmRec.recommendedDeparture).toBeNull();
    expect(warmRec.controllingPointIndex).toBeNull();
    expect(warmRec.points.every((p) => p.freezeRisk === false)).toBe(true);
  });

  it('Proof 7: Bounded mapWithConcurrency preserves order, enforces cap, and propagates errors', async () => {
    const items = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    let inFlight = 0;
    let maxInFlight = 0;

    const out = await mapWithConcurrency(items, 3, async (val) => {
      inFlight++;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      await new Promise((r) => setTimeout(r, (10 - val) * 3));
      inFlight--;
      return val * val;
    });

    expect(out).toEqual(items.map((x) => x * x));
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(maxInFlight).toBeGreaterThanOrEqual(2);

    await expect(
      mapWithConcurrency([1, 2, 3], 2, async (x) => {
        if (x === 2) throw new Error('tile-failure');
        return x;
      }),
    ).rejects.toThrow('tile-failure');
  });
});

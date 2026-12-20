'use client';

import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import type { CorridorMeta } from '@/lib/corridors';
import type { CorridorPayload, CorridorPoint } from '@/lib/schema';
import {
  buildCoalescedRouteGeoJson,
  buildIcyOnlyGeoJson,
  buildPointFeatureCollection,
  getCorridorBounds,
  type InterpolatedVehicle,
} from '@/lib/routeGeometry';
import { getSunPositionIst, isPointSunlitAtMinutes } from '@/lib/solarClient';
import { formatHhmm12h } from '@/lib/format';

export type CameraPreset = 'valley' | 'orbit' | '2d';

interface MountainMapProps {
  meta: CorridorMeta;
  payload: CorridorPayload | null;
  slotIndex: number;
  currentMinutes: number;
  dateIso: string;
  bottleneckPoint: CorridorPoint | null;
  selectedPointIndex: number | null;
  onSelectPoint: (index: number) => void;
  cameraPreset: { preset: CameraPreset; seq: number };
  flyTarget: { lat: number; lon: number; seq: number } | null;
  driveVehicle: InterpolatedVehicle | null;
  driveIsIcy: boolean;
}

const ESRI_SATELLITE_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const TERRARIUM_DEM_TILES =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

function responsivePadding() {
  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
    return { top: 240, right: 36, bottom: 165, left: 36 };
  }
  return { top: 96, right: 320, bottom: 148, left: 380 };
}

function mixHex(a: [number, number, number], b: [number, number, number], t: number): string {
  const c = Math.max(0, Math.min(1, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * c);
  const g = Math.round(a[1] + (b[1] - a[1]) * c);
  const bl = Math.round(a[2] + (b[2] - a[2]) * c);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

export function MountainMap({
  meta,
  payload,
  slotIndex,
  currentMinutes,
  dateIso,
  bottleneckPoint,
  selectedPointIndex,
  onSelectPoint,
  cameraPreset,
  flyTarget,
  driveVehicle,
  driveIsIcy,
}: MountainMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const bottleneckMarkerRef = useRef<Marker | null>(null);
  const bottleneckLabelMarkerRef = useRef<Marker | null>(null);
  const selectedMarkerRef = useRef<Marker | null>(null);
  const vehicleMarkerRef = useRef<Marker | null>(null);
  const landmarkMarkersRef = useRef<Marker[]>([]);
  const orbitRafRef = useRef<number | null>(null);
  const lastFitCorridorRef = useRef<string | null>(null);
  const onSelectPointRef = useRef(onSelectPoint);
  const dashPhaseRef = useRef(0);

  onSelectPointRef.current = onSelectPoint;

  // Severe freeze styling deepens the Ice-Blue glow when overnight <= -3.0C (e.g. Gulmarg)
  const severeFreeze = (payload?.weather.overnightMinTempC ?? 0) <= -3.0;

  // Compute sunrise CSS atmospheric wash so 06:30 -> 11:30 AM feels unmistakably alive
  const washLat = payload?.points[0]?.lat ?? meta.fallbackBounds[0][1];
  const washLon = payload?.points[0]?.lon ?? meta.fallbackBounds[0][0];
  const sunNow = getSunPositionIst(dateIso, currentMinutes, washLat, washLon);
  const daylightT = Math.max(0, Math.min(1, (sunNow.altitudeDeg + 4) / 28));
  const twilightAlpha = Math.max(0, (1 - daylightT * 1.45) * 0.32);
  const goldenAlpha = Math.max(0, Math.sin(Math.min(1, Math.max(0, (sunNow.altitudeDeg + 1) / 24)) * Math.PI) * 0.16);

  // Initialize MapLibre GL 3D terrain engine once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      attributionControl: { compact: true },
      canvasContextAttributes: { antialias: true },
      maxPitch: 60,
      minZoom: 9.2,
      maxZoom: 13.4,
      bounds: meta.fallbackBounds,
      fitBoundsOptions: {
        padding: responsivePadding(),
        pitch: meta.pitch,
        bearing: meta.bearing,
        maxZoom: 12.6,
      },
      style: {
        version: 8,
        sources: {
          satellite: {
            type: 'raster',
            tiles: [ESRI_SATELLITE_TILES],
            tileSize: 256,
            maxzoom: 17,
            attribution: 'Esri World Imagery · AWS Open Data Terrarium',
          },
          terrarium: {
            type: 'raster-dem',
            tiles: [TERRARIUM_DEM_TILES],
            tileSize: 256,
            maxzoom: 14,
            encoding: 'terrarium',
          },
          route: {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          },
          routeIcy: {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          },
          corridorPoints: {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          },
        },
        layers: [
          {
            id: 'background',
            type: 'background',
            paint: { 'background-color': '#132238' },
          },
          {
            id: 'satellite-base',
            type: 'raster',
            source: 'satellite',
            paint: {
              // Rich natural Himalayan satellite color — no washed-out dark mud
              'raster-saturation': -0.06,
              'raster-contrast': 0.08,
              'raster-brightness-min': 0.05,
              'raster-brightness-max': 0.9,
              'raster-fade-duration': 200,
            },
          },
          {
            id: 'terrain-hillshade',
            type: 'hillshade',
            source: 'terrarium',
            paint: {
              'hillshade-exaggeration': 0.3,
              'hillshade-highlight-color': 'rgba(255, 244, 218, 0.22)',
              'hillshade-shadow-color': 'rgba(12, 26, 52, 0.55)',
              'hillshade-accent-color': 'rgba(19, 34, 56, 0.22)',
              'hillshade-illumination-direction': 125,
            },
          },
          // Layer 1: Dark alpine casing for crisp separation over snow
          {
            id: 'corridor-casing',
            type: 'line',
            source: 'route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': 'rgba(8, 15, 28, 0.86)',
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 8, 14, 14],
              'line-opacity': 0.92,
            },
          },
          // Layer 2: Wide luminous underglow (Color-blind safe Ice-Blue / Slate / Solar-Gold)
          {
            id: 'corridor-glow',
            type: 'line',
            source: 'route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': [
                'match',
                ['get', 'state'],
                'ICY_SHADE',
                '#0EA5E9',
                'WARM_SHADE',
                '#64748B',
                'SUNLIT',
                '#F59E0B',
                '#94A3B8',
              ],
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 15, 14, 28],
              'line-blur': 11,
              'line-opacity': 0.48,
            },
          },
          // Layer 3: Razor-sharp semantic core line
          {
            id: 'corridor-core',
            type: 'line',
            source: 'route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': [
                'match',
                ['get', 'state'],
                'ICY_SHADE',
                '#38D4FF',
                'WARM_SHADE',
                '#94A3B8',
                'SUNLIT',
                '#FFB020',
                '#94A3B8',
              ],
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4, 14, 6],
              'line-opacity': 0.98,
            },
          },
          // Layer 4: Subtle frost shimmer exclusively on ICY_SHADE stretches
          {
            id: 'corridor-icy-shimmer',
            type: 'line',
            source: 'routeIcy',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': '#E0F7FF',
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.6, 14, 2.4],
              'line-opacity': 0.55,
              'line-dasharray': [1.4, 2.8],
            },
          },
          // Generous invisible click target dots for Bend Inspector
          {
            id: 'corridor-hit-points',
            type: 'circle',
            source: 'corridorPoints',
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 11, 14, 16],
              'circle-color': '#FFFFFF',
              'circle-opacity': 0,
            },
          },
        ],
      },
    });

    map.on('load', () => {
      mapRef.current = map;
      map.setTerrain({ source: 'terrarium', exaggeration: 1.28 });

      try {
        map.setSky({
          'sky-color': '#132238',
          'sky-horizon-blend': 0.5,
          'horizon-color': '#2B466B',
          'horizon-fog-blend': 0.65,
          'fog-color': '#162842',
          'fog-ground-blend': 0.25,
          'atmosphere-blend': 0.58,
        });
      } catch {
        // Ignore on drivers without sky shader support
      }

      map.on('mouseenter', 'corridor-hit-points', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'corridor-hit-points', () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('click', 'corridor-hit-points', (ev) => {
        const idx = ev.features?.[0]?.properties?.index;
        if (typeof idx === 'number') {
          onSelectPointRef.current(idx);
        }
      });

      setMapReady(true);
    });

    // Subtle shimmer pulse on icy shaded stretches
    let pulseRaf = 0;
    let lastPulse = 0;
    const animateIcy = (ts: number) => {
      if (mapRef.current && ts - lastPulse > 140) {
        lastPulse = ts;
        dashPhaseRef.current = (dashPhaseRef.current + 0.14) % 1;
        const opacity = 0.28 + Math.sin(dashPhaseRef.current * Math.PI * 2) * 0.28;
        try {
          if (map.getLayer('corridor-icy-shimmer')) {
            map.setPaintProperty('corridor-icy-shimmer', 'line-opacity', opacity);
          }
        } catch {
          // ignore during teardown
        }
      }
      pulseRaf = requestAnimationFrame(animateIcy);
    };
    pulseRaf = requestAnimationFrame(animateIcy);

    return () => {
      cancelAnimationFrame(pulseRaf);
      if (orbitRafRef.current !== null) cancelAnimationFrame(orbitRafRef.current);
      setMapReady(false);
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update 4-layer volumetric road geometry + severe-freeze glow halo
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !payload) return;

    const routeSrc = map.getSource('route') as GeoJSONSource | undefined;
    const icySrc = map.getSource('routeIcy') as GeoJSONSource | undefined;
    const ptsSrc = map.getSource('corridorPoints') as GeoJSONSource | undefined;

    if (routeSrc) {
      routeSrc.setData(buildCoalescedRouteGeoJson(payload.points, slotIndex));
    }
    if (icySrc) {
      icySrc.setData(buildIcyOnlyGeoJson(payload.points, slotIndex));
    }
    if (ptsSrc) {
      ptsSrc.setData(buildPointFeatureCollection(payload.points));
    }

    // Deepen halo for extreme cold (<= -3C like Gulmarg -6.0C)
    try {
      if (map.getLayer('corridor-glow')) {
        map.setPaintProperty('corridor-glow', 'line-color', [
          'match',
          ['get', 'state'],
          'ICY_SHADE',
          severeFreeze ? '#0284C7' : '#0EA5E9',
          'WARM_SHADE',
          '#64748B',
          'SUNLIT',
          '#F59E0B',
          '#94A3B8',
        ]);
        map.setPaintProperty('corridor-glow', 'line-opacity', severeFreeze ? 0.66 : 0.48);
        map.setPaintProperty('corridor-glow', 'line-width', [
          'interpolate',
          ['linear'],
          ['zoom'],
          10,
          severeFreeze ? 20 : 15,
          14,
          severeFreeze ? 34 : 28,
        ]);
      }
    } catch {
      // safe no-op
    }
  }, [mapReady, payload, slotIndex, severeFreeze]);

  // Fit bounds cleanly whenever corridor changes (eliminates Gulmarg black wedge!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (lastFitCorridorRef.current === meta.id) return;
    lastFitCorridorRef.current = meta.id;

    if (orbitRafRef.current !== null) {
      cancelAnimationFrame(orbitRafRef.current);
      orbitRafRef.current = null;
    }

    const bounds =
      payload && payload.corridorId === meta.id
        ? getCorridorBounds(payload.points, meta.fallbackBounds)
        : meta.fallbackBounds;

    map.fitBounds(bounds, {
      padding: responsivePadding(),
      pitch: meta.pitch,
      bearing: meta.bearing,
      maxZoom: 12.6,
      duration: 950,
      essential: true,
    });
  }, [mapReady, meta, payload]);

  // Dynamic sunrise lighting & alpine slate-blue sky transition
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const polar = Math.max(12, Math.min(86, 90 - Math.max(-4, sunNow.altitudeDeg)));
    const dawnToGold = Math.max(0, Math.min(1, (sunNow.altitudeDeg + 2) / 14));
    const goldToMorning = Math.max(0, Math.min(1, (sunNow.altitudeDeg - 10) / 18));

    // #7FA6D6 dawn -> #FFD59E golden sunrise -> #FFFFFF bright alpine morning
    const lightHex =
      sunNow.altitudeDeg < 10
        ? mixHex([127, 166, 214], [255, 213, 158], dawnToGold)
        : mixHex([255, 213, 158], [255, 255, 255], goldToMorning);
    const intensity = 0.28 + daylightT * 0.42;

    const skyColor = mixHex([19, 34, 56], [37, 65, 102], daylightT);
    const horizonColor =
      sunNow.altitudeDeg < 12
        ? mixHex([40, 62, 96], [116, 102, 112], dawnToGold * 0.7)
        : mixHex([116, 102, 112], [96, 134, 178], goldToMorning);

    try {
      map.setLight({
        anchor: 'map',
        position: [1.35, sunNow.bearingDeg, polar],
        color: lightHex,
        intensity,
      });
      if (map.getLayer('terrain-hillshade')) {
        map.setPaintProperty('terrain-hillshade', 'hillshade-illumination-direction', sunNow.bearingDeg);
        map.setPaintProperty('terrain-hillshade', 'hillshade-exaggeration', 0.24 + daylightT * 0.1);
      }
      if (map.getLayer('background')) {
        map.setPaintProperty('background', 'background-color', skyColor);
      }
      map.setSky({
        'sky-color': skyColor,
        'sky-horizon-blend': 0.52,
        'horizon-color': horizonColor,
        'horizon-fog-blend': 0.62,
        'fog-color': skyColor,
        'fog-ground-blend': 0.25,
        'atmosphere-blend': 0.52 + daylightT * 0.18,
      });
    } catch {
      // safe no-op
    }
  }, [mapReady, sunNow.altitudeDeg, sunNow.bearingDeg, daylightT]);

  // Smooth bend focus when user clicks a bend inside the inspector
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !flyTarget) return;
    if (orbitRafRef.current !== null) {
      cancelAnimationFrame(orbitRafRef.current);
      orbitRafRef.current = null;
    }
    const rad = (meta.bearing * Math.PI) / 180;
    const offsetCenter: [number, number] = [
      flyTarget.lon - Math.sin(rad) * 0.008,
      flyTarget.lat - Math.cos(rad) * 0.008,
    ];
    map.easeTo({
      center: offsetCenter,
      zoom: 12.6,
      pitch: 48,
      bearing: meta.bearing,
      duration: 950,
      essential: true,
    });
  }, [mapReady, flyTarget, meta.bearing]);

  // 3 clean camera presets: Valley (fitBounds), Orbit, 2D
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || cameraPreset.seq === 0) return;

    if (orbitRafRef.current !== null) {
      cancelAnimationFrame(orbitRafRef.current);
      orbitRafRef.current = null;
    }

    const bounds =
      payload && payload.corridorId === meta.id
        ? getCorridorBounds(payload.points, meta.fallbackBounds)
        : meta.fallbackBounds;

    if (cameraPreset.preset === 'valley') {
      map.fitBounds(bounds, {
        padding: responsivePadding(),
        pitch: meta.pitch,
        bearing: meta.bearing,
        maxZoom: 12.6,
        duration: 950,
        essential: true,
      });
    } else if (cameraPreset.preset === '2d') {
      map.fitBounds(bounds, {
        padding: responsivePadding(),
        pitch: 0,
        bearing: 0,
        maxZoom: 12.6,
        duration: 900,
        essential: true,
      });
    } else if (cameraPreset.preset === 'orbit') {
      const target = bottleneckPoint
        ? ([bottleneckPoint.lon, bottleneckPoint.lat] as [number, number])
        : ([(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2] as [number, number]);
      map.easeTo({
        center: target,
        zoom: 12.2,
        pitch: 50,
        duration: 850,
        essential: true,
      });
      const startTime = performance.now();
      const startBearing = map.getBearing();
      const step = (now: number) => {
        const elapsed = (now - startTime) / 1000;
        if (elapsed > 24 || !mapRef.current) {
          orbitRafRef.current = null;
          return;
        }
        map.rotateTo((startBearing + elapsed * 10) % 360, { duration: 0 });
        orbitRafRef.current = requestAnimationFrame(step);
      };
      orbitRafRef.current = requestAnimationFrame(step);
    }
  }, [mapReady, cameraPreset, meta, payload, bottleneckPoint]);

  // Bottleneck marker + 2-3 verified town pins (NO raw title tooltips!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    bottleneckMarkerRef.current?.remove();
    bottleneckLabelMarkerRef.current?.remove();
    landmarkMarkersRef.current.forEach((m) => m.remove());
    landmarkMarkersRef.current = [];

    if (!payload || payload.corridorId !== meta.id) return;

    const isWarmDay = payload.weather.frostRisk === 'LOW';

    if (bottleneckPoint) {
      const sunlitNow = isPointSunlitAtMinutes(bottleneckPoint, payload.timeSlots, currentMinutes);
      const stateClass = sunlitNow
        ? ' sunlit'
        : isWarmDay
          ? ' warm'
          : severeFreeze
            ? ' severe'
            : '';

      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', `Inspect last icy bend at kilometer ${bottleneckPoint.km.toFixed(1)}`);
      el.className = `tl-bottleneck${stateClass}`;
      el.innerHTML =
        '<span class="tl-bottleneck-ring"></span><span class="tl-bottleneck-ring delay"></span><span class="tl-bottleneck-core"></span>';
      el.addEventListener('click', () => onSelectPointRef.current(bottleneckPoint.index));
      bottleneckMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([bottleneckPoint.lon, bottleneckPoint.lat])
        .addTo(map);

      const labelEl = document.createElement('div');
      labelEl.className = 'tl-pin';
      const clearText = bottleneckPoint.firstSun
        ? `clears ${formatHhmm12h(bottleneckPoint.firstSun)}`
        : 'shaded all day';
      labelEl.innerHTML = `
        <div class="tl-pin-label bottleneck${stateClass}">
          Last bend · <span class="tl-pin-num">${bottleneckPoint.km.toFixed(1)} km</span> · ${clearText}
        </div>
        <div class="tl-pin-stem bottleneck${stateClass}"></div>
      `;
      labelEl.addEventListener('click', () => onSelectPointRef.current(bottleneckPoint.index));
      bottleneckLabelMarkerRef.current = new maplibregl.Marker({
        element: labelEl,
        anchor: 'bottom',
        offset: [0, -10],
      })
        .setLngLat([bottleneckPoint.lon, bottleneckPoint.lat])
        .addTo(map);
    }

    for (const lm of meta.landmarks) {
      const closest = payload.points.reduce((best, p) =>
        Math.abs(p.km - lm.km) < Math.abs(best.km - lm.km) ? p : best,
      );
      if (bottleneckPoint && Math.abs(closest.km - bottleneckPoint.km) < 1.1) continue;

      const pin = document.createElement('div');
      pin.className = 'tl-pin';
      pin.innerHTML = `
        <div class="tl-pin-label">
          ${lm.label} <span class="tl-pin-num">${Math.round(closest.elevationM).toLocaleString()} m</span>
        </div>
        <div class="tl-pin-stem"></div>
      `;
      const marker = new maplibregl.Marker({
        element: pin,
        anchor: 'bottom',
        offset: [0, -4],
      })
        .setLngLat([closest.lon, closest.lat])
        .addTo(map);
      landmarkMarkersRef.current.push(marker);
    }
  }, [mapReady, payload, bottleneckPoint, meta, currentMinutes, severeFreeze]);

  // Active selected bend pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    selectedMarkerRef.current?.remove();
    selectedMarkerRef.current = null;
    if (selectedPointIndex === null || !payload) return;
    const pt = payload.points.find((p) => p.index === selectedPointIndex);
    if (!pt) return;
    const el = document.createElement('div');
    el.className = 'tl-selected-pin';
    selectedMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat([pt.lon, pt.lat])
      .addTo(map);
  }, [mapReady, selectedPointIndex, payload]);

  // Vivid white/gold beacon vehicle puck for Test Drive
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (!driveVehicle) {
      vehicleMarkerRef.current?.remove();
      vehicleMarkerRef.current = null;
      return;
    }

    if (!vehicleMarkerRef.current) {
      const el = document.createElement('div');
      el.className = `tl-vehicle${driveIsIcy ? ' icy' : ''}`;
      el.innerHTML = '<span class="tl-vehicle-glow"></span><span class="tl-vehicle-puck"></span>';
      vehicleMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([driveVehicle.lon, driveVehicle.lat])
        .addTo(map);
    } else {
      vehicleMarkerRef.current.setLngLat([driveVehicle.lon, driveVehicle.lat]);
      vehicleMarkerRef.current.getElement().className = `tl-vehicle${driveIsIcy ? ' icy' : ''}`;
    }
  }, [mapReady, driveVehicle, driveIsIcy]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#132238]">
      <div
        ref={containerRef}
        className="z-0 h-full w-full"
        aria-label="3D Himalayan mountain road map"
      />
      {/* Dynamic sunrise atmospheric wash: twilight cool blue melting into golden rim glow */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-10 transition-colors duration-300"
        style={{
          background: `radial-gradient(ellipse 80% 70% at 88% 72%, rgba(255, 198, 120, ${goldenAlpha.toFixed(3)}) 0%, rgba(255, 198, 120, 0) 65%), linear-gradient(180deg, rgba(14, 30, 64, ${twilightAlpha.toFixed(3)}) 0%, rgba(14, 30, 64, ${(twilightAlpha * 0.45).toFixed(3)}) 100%)`,
        }}
      />
    </div>
  );
}

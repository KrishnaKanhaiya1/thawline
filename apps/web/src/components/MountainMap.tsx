'use client';

import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import type { CorridorMeta } from '@/lib/corridors';
import type { CorridorPayload, CorridorPoint } from '@/lib/schema';
import {
  buildCoalescedRouteGeoJson,
  buildFreezeOnlyGeoJson,
  buildPointFeatureCollection,
  type InterpolatedVehicle,
} from '@/lib/routeGeometry';
import { getSunPositionIst } from '@/lib/solarClient';

export type CameraPreset = 'valley' | 'orbit' | 'bottleneck' | 'ridge2d';

interface MountainMapProps {
  meta: CorridorMeta;
  payload: CorridorPayload | null;
  slotIndex: number;
  currentMinutes: number;
  dateIso: string;
  bottleneckPoint: CorridorPoint | null;
  selectedPointIndex: number | null;
  onSelectPoint: (index: number) => void;
  approachTrigger: number;
  cameraPreset: { preset: CameraPreset; seq: number };
  flyTarget: { lat: number; lon: number; seq: number } | null;
  driveVehicle: InterpolatedVehicle | null;
  driveIntercepted: boolean;
  revealProgressKm?: number;
}

const ESRI_SATELLITE_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const TERRARIUM_DEM_TILES =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

const clampZoom = (z: number) => Math.max(11.2, Math.min(13.0, z));
const clampPitch = (p: number) => Math.max(46, Math.min(56, p));

/**
 * Shift camera center slightly back down-valley from a target point so steep
 * Himalayan ridges never clip into the WebGL near plane on bend close-ups.
 */
function downValleyCenter(
  lat: number,
  lon: number,
  bearingDeg: number,
  offsetDeg = 0.008,
): [number, number] {
  const rad = (bearingDeg * Math.PI) / 180;
  // Opposite to camera look direction (bearing) moves eye back down-valley
  return [lon - Math.sin(rad) * offsetDeg, lat - Math.cos(rad) * offsetDeg];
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
  approachTrigger,
  cameraPreset,
  flyTarget,
  driveVehicle,
  driveIntercepted,
  revealProgressKm,
}: MountainMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const mapReadyRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  const bottleneckMarkerRef = useRef<Marker | null>(null);
  const bottleneckLabelMarkerRef = useRef<Marker | null>(null);
  const selectedMarkerRef = useRef<Marker | null>(null);
  const vehicleMarkerRef = useRef<Marker | null>(null);
  const landmarkMarkersRef = useRef<Marker[]>([]);
  const orbitRafRef = useRef<number | null>(null);
  const onSelectPointRef = useRef(onSelectPoint);
  const dashPhaseRef = useRef(0);
  const [veilActive, setVeilActive] = useState(false);

  onSelectPointRef.current = onSelectPoint;

  // Initialize MapLibre GL 3D terrain engine once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      attributionControl: { compact: true },
      canvasContextAttributes: { antialias: true },
      maxPitch: 60,
      minZoom: 9.5,
      maxZoom: 13.2,
      center: meta.highCamera.center,
      zoom: clampZoom(meta.highCamera.zoom),
      pitch: clampPitch(meta.highCamera.pitch),
      bearing: meta.highCamera.bearing,
      style: {
        version: 8,
        sources: {
          satellite: {
            type: 'raster',
            tiles: [ESRI_SATELLITE_TILES],
            tileSize: 256,
            maxzoom: 17,
            attribution: 'Esri World Imagery · AWS Open Data Terrarium DEM',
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
          routeFreeze: {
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
            paint: { 'background-color': '#05080E' },
          },
          {
            id: 'satellite-base',
            type: 'raster',
            source: 'satellite',
            paint: {
              // Crisp obsidian alpine grade without pale washout or cracked artifacts
              'raster-saturation': -0.45,
              'raster-contrast': 0.14,
              'raster-brightness-min': 0.04,
              'raster-brightness-max': 0.66,
              'raster-fade-duration': 200,
            },
          },
          // Ultra-soft topographic hillshade — avoids cracked-leather ridges in 2D/3D
          {
            id: 'terrain-hillshade',
            type: 'hillshade',
            source: 'terrarium',
            paint: {
              'hillshade-exaggeration': 0.22,
              'hillshade-shadow-color': 'rgba(2, 5, 11, 0.62)',
              'hillshade-highlight-color': 'rgba(185, 205, 225, 0.10)',
              'hillshade-accent-color': 'rgba(8, 14, 24, 0.28)',
              'hillshade-illumination-direction': 125,
            },
          },
          // Layer 1: Dark obsidian casing for crisp separation against snow
          {
            id: 'corridor-casing',
            type: 'line',
            source: 'route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': 'rgba(5, 7, 11, 0.88)',
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 7, 14, 13],
              'line-opacity': 0.9,
            },
          },
          // Layer 2: Wide luminous underglow
          {
            id: 'corridor-glow',
            type: 'line',
            source: 'route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': [
                'match',
                ['get', 'state'],
                'FREEZE_RISK',
                '#C52C20',
                'SHADED_COOL',
                '#F8A94F',
                'SUNLIT',
                '#22E58B',
                '#8A96A3',
              ],
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 12, 14, 24],
              'line-blur': 10,
              'line-opacity': 0.42,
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
                'FREEZE_RISK',
                '#EE5B2C',
                'SHADED_COOL',
                '#F8A94F',
                'SUNLIT',
                '#22E58B',
                '#8A96A3',
              ],
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3.2, 14, 5.2],
              'line-opacity': 0.98,
            },
          },
          // Layer 4: Subtle animated hazard dashed pulse exclusively on FREEZE_RISK spans
          {
            id: 'corridor-freeze-dash',
            type: 'line',
            source: 'routeFreeze',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': '#FFD6C4',
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 14, 2.2],
              'line-opacity': 0.65,
              'line-dasharray': [1.2, 2.8],
            },
          },
          // Invisible generous click target dots for Click-Any-Hairpin inspector
          {
            id: 'corridor-hit-points',
            type: 'circle',
            source: 'corridorPoints',
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 10, 14, 15],
              'circle-color': '#38E8FF',
              'circle-opacity': 0.0,
              'circle-stroke-width': 0,
            },
          },
        ],
      },
    });

    map.on('load', () => {
      mapRef.current = map;
      mapReadyRef.current = true;
      setMapReady(true);

      map.setTerrain({ source: 'terrarium', exaggeration: 1.22 });

      // Atmospheric obsidian-to-alpine sky haze
      try {
        map.setSky({
          'sky-color': '#09111E',
          'sky-horizon-blend': 0.45,
          'horizon-color': '#182436',
          'horizon-fog-blend': 0.72,
          'fog-color': '#090E16',
          'fog-ground-blend': 0.25,
          'atmosphere-blend': 0.55,
        });
      } catch {
        // Fallback silently on drivers without sky shader support
      }

      map.on('mouseenter', 'corridor-hit-points', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'corridor-hit-points', () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('click', 'corridor-hit-points', (ev) => {
        const feat = ev.features?.[0];
        const idx = feat?.properties?.index;
        if (typeof idx === 'number') {
          onSelectPointRef.current(idx);
        }
      });

      // Opening mist-to-canyon valley approach (clamped safe zoom & pitch)
      map.flyTo({
        center: meta.valleyCamera.center,
        zoom: clampZoom(meta.valleyCamera.zoom),
        pitch: clampPitch(meta.valleyCamera.pitch),
        bearing: meta.valleyCamera.bearing,
        curve: 1.15,
        duration: 2100,
        easing: (t) => 1 - Math.pow(1 - t, 3),
        essential: true,
      });
    });

    // Subtle warning dash drift for FREEZE_RISK stretches
    let pulseRaf = 0;
    let lastPulse = 0;
    const animateFreezeOverlay = (ts: number) => {
      if (mapReadyRef.current && ts - lastPulse > 140) {
        lastPulse = ts;
        dashPhaseRef.current = (dashPhaseRef.current + 0.14) % 1;
        const opacity = 0.35 + Math.sin(dashPhaseRef.current * Math.PI * 2) * 0.3;
        try {
          if (map.getLayer('corridor-freeze-dash')) {
            map.setPaintProperty('corridor-freeze-dash', 'line-opacity', opacity);
          }
        } catch {
          // ignore during teardown
        }
      }
      pulseRaf = requestAnimationFrame(animateFreezeOverlay);
    };
    pulseRaf = requestAnimationFrame(animateFreezeOverlay);

    return () => {
      cancelAnimationFrame(pulseRaf);
      if (orbitRafRef.current !== null) cancelAnimationFrame(orbitRafRef.current);
      mapReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update 4-layer volumetric road geometry + clickable point features
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !payload) return;

    const routeSrc = map.getSource('route') as GeoJSONSource | undefined;
    const freezeSrc = map.getSource('routeFreeze') as GeoJSONSource | undefined;
    const ptsSrc = map.getSource('corridorPoints') as GeoJSONSource | undefined;

    if (routeSrc) {
      routeSrc.setData(buildCoalescedRouteGeoJson(payload.points, slotIndex, revealProgressKm));
    }
    if (freezeSrc) {
      freezeSrc.setData(buildFreezeOnlyGeoJson(payload.points, slotIndex));
    }
    if (ptsSrc) {
      ptsSrc.setData(buildPointFeatureCollection(payload.points));
    }
  }, [mapReady, payload, slotIndex, revealProgressKm]);

  // Real-time sun-synced 3D mountain lighting
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const midLat = meta.valleyCamera.center[1];
    const midLon = meta.valleyCamera.center[0];
    const sun = getSunPositionIst(dateIso, currentMinutes, midLat, midLon);
    const polar = Math.max(6, Math.min(88, 90 - Math.max(-5, sun.altitudeDeg)));
    const dawnFactor = Math.max(0, Math.min(1, (sun.altitudeDeg - 2) / 22));

    // Smoothly interpolate warm dawn (#FFD9B3, 0.25) -> crisp alpine daylight (#E6F0FF, 0.55)
    const r = Math.round(255 + (230 - 255) * dawnFactor);
    const g = Math.round(217 + (240 - 217) * dawnFactor);
    const b = Math.round(179 + (255 - 179) * dawnFactor);
    const hex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
    const intensity = 0.25 + dawnFactor * 0.30;

    try {
      map.setLight({
        anchor: 'map',
        position: [1.35, sun.bearingDeg, polar],
        color: hex,
        intensity,
      });
      if (map.getLayer('terrain-hillshade')) {
        map.setPaintProperty('terrain-hillshade', 'hillshade-illumination-direction', sun.bearingDeg);
        // Keep hillshade subtle across all hours to avoid cracked-leather ridge creases
        map.setPaintProperty(
          'terrain-hillshade',
          'hillshade-exaggeration',
          sun.altitudeDeg <= 0 ? 0.16 : 0.20 + dawnFactor * 0.05,
        );
      }
      // Subtle atmospheric warming with sunrise
      const skyTop = dawnFactor < 0.35 ? '#0C111E' : '#0E1C30';
      const horizonCol = dawnFactor < 0.35 ? '#261D22' : '#24354B';
      map.setSky({
        'sky-color': skyTop,
        'sky-horizon-blend': 0.48,
        'horizon-color': horizonCol,
        'horizon-fog-blend': 0.72,
        'fog-color': '#090F19',
        'fog-ground-blend': 0.24,
        'atmosphere-blend': 0.55 + dawnFactor * 0.2,
      });
    } catch {
      // safe no-op
    }
  }, [mapReady, dateIso, currentMinutes, meta]);

  // Replay opening approach choreography with subtle 220ms dark veil on corridor switch
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (orbitRafRef.current !== null) {
      cancelAnimationFrame(orbitRafRef.current);
      orbitRafRef.current = null;
    }

    setVeilActive(true);
    const jumpTimer = setTimeout(() => {
      map.jumpTo({
        center: meta.highCamera.center,
        zoom: clampZoom(meta.highCamera.zoom),
        pitch: clampPitch(meta.highCamera.pitch),
        bearing: meta.highCamera.bearing,
      });
      map.flyTo({
        center: meta.valleyCamera.center,
        zoom: clampZoom(meta.valleyCamera.zoom),
        pitch: clampPitch(meta.valleyCamera.pitch),
        bearing: meta.valleyCamera.bearing,
        curve: 1.15,
        duration: 1850,
        easing: (t) => 1 - Math.pow(1 - t, 3),
        essential: true,
      });
    }, 90);
    const veilTimer = setTimeout(() => setVeilActive(false), 260);

    return () => {
      clearTimeout(jumpTimer);
      clearTimeout(veilTimer);
    };
  }, [mapReady, meta, approachTrigger]);

  // Smooth valley-aligned easeTo for clicked hairpins (zero near-plane ridge clipping)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !flyTarget) return;
    if (orbitRafRef.current !== null) {
      cancelAnimationFrame(orbitRafRef.current);
      orbitRafRef.current = null;
    }
    const targetBearing = meta.valleyCamera.bearing + 10;
    const safeCenter = downValleyCenter(flyTarget.lat, flyTarget.lon, targetBearing, 0.0085);
    map.easeTo({
      center: safeCenter,
      zoom: clampZoom(12.85),
      pitch: clampPitch(52),
      bearing: targetBearing,
      duration: 1100,
      easing: (t) => 1 - Math.pow(1 - t, 3),
      essential: true,
    });
  }, [mapReady, flyTarget, meta]);

  // 4 Cinematic Camera Presets (all strictly clamped to prevent black clipping & blurry macro DEM)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || cameraPreset.seq === 0) return;

    if (orbitRafRef.current !== null) {
      cancelAnimationFrame(orbitRafRef.current);
      orbitRafRef.current = null;
    }

    if (cameraPreset.preset === 'valley') {
      map.easeTo({
        center: meta.valleyCamera.center,
        zoom: clampZoom(meta.valleyCamera.zoom),
        pitch: clampPitch(meta.valleyCamera.pitch),
        bearing: meta.valleyCamera.bearing,
        duration: 1100,
        essential: true,
      });
    } else if (cameraPreset.preset === 'bottleneck' && bottleneckPoint) {
      const targetBearing = meta.valleyCamera.bearing + 10;
      const safeCenter = downValleyCenter(
        bottleneckPoint.lat,
        bottleneckPoint.lon,
        targetBearing,
        0.014,
      );
      map.easeTo({
        center: safeCenter,
        zoom: clampZoom(12.25),
        pitch: clampPitch(50),
        bearing: targetBearing,
        duration: 1100,
        easing: (t) => 1 - Math.pow(1 - t, 3),
        essential: true,
      });
    } else if (cameraPreset.preset === 'ridge2d') {
      map.easeTo({
        center: meta.valleyCamera.center,
        zoom: clampZoom(meta.valleyCamera.zoom),
        pitch: 0,
        bearing: 0,
        duration: 1000,
        essential: true,
      });
    } else if (cameraPreset.preset === 'orbit') {
      const target = bottleneckPoint
        ? downValleyCenter(bottleneckPoint.lat, bottleneckPoint.lon, meta.valleyCamera.bearing, 0.006)
        : meta.valleyCamera.center;
      map.easeTo({
        center: target,
        zoom: clampZoom(meta.valleyCamera.zoom + 0.4),
        pitch: clampPitch(52),
        duration: 900,
        essential: true,
      });
      const startTime = performance.now();
      const startBearing = map.getBearing();
      const step = (now: number) => {
        const elapsed = (now - startTime) / 1000;
        if (elapsed > 22 || !mapReadyRef.current) {
          orbitRafRef.current = null;
          return;
        }
        map.rotateTo((startBearing + elapsed * 12) % 360, { duration: 0 });
        orbitRafRef.current = requestAnimationFrame(step);
      };
      orbitRafRef.current = requestAnimationFrame(step);
    }
  }, [mapReady, cameraPreset, meta, bottleneckPoint]);

  // Bottleneck Crimson Radar Beacon + Floating Hairline Elevation Pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    bottleneckMarkerRef.current?.remove();
    bottleneckLabelMarkerRef.current?.remove();
    landmarkMarkersRef.current.forEach((m) => m.remove());
    landmarkMarkersRef.current = [];

    if (!payload) return;

    const isClear = payload.weather.frostRisk === 'LOW';

    if (bottleneckPoint) {
      const el = document.createElement('div');
      el.className = `thawline-beacon${isClear ? ' clear' : ''}`;
      el.innerHTML =
        '<span class="thawline-beacon-ring"></span><span class="thawline-beacon-ring delay"></span><span class="thawline-beacon-core"></span>';
      el.title = `Bottleneck bend KM ${bottleneckPoint.km.toFixed(1)}`;
      el.addEventListener('click', () => onSelectPointRef.current(bottleneckPoint.index));
      bottleneckMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([bottleneckPoint.lon, bottleneckPoint.lat])
        .addTo(map);

      const labelEl = document.createElement('div');
      labelEl.className = 'thawline-callout bottleneck-callout';
      const clearText = bottleneckPoint.firstSun
        ? `CLEARS ${bottleneckPoint.firstSun}`
        : 'SHADED ALL DAY';
      labelEl.innerHTML = `
        <div class="thawline-callout-label bottleneck${isClear ? ' clear' : ''}">
          KM ${bottleneckPoint.km.toFixed(1)} · ${Math.round(bottleneckPoint.elevationM).toLocaleString()}m · ${clearText}
        </div>
        <div class="thawline-callout-stem bottleneck${isClear ? ' clear' : ''}"></div>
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

    // Minimal hairline landmark callouts (2–3 max so the 3D terrain stays pure)
    for (const lm of meta.landmarks) {
      const closest = payload.points.reduce((best, p) =>
        Math.abs(p.km - lm.km) < Math.abs(best.km - lm.km) ? p : best,
      );
      if (bottleneckPoint && Math.abs(closest.km - bottleneckPoint.km) < 1.2) continue;

      const pin = document.createElement('div');
      pin.className = 'thawline-callout landmark';
      pin.innerHTML = `
        <div class="thawline-callout-label">
          ${lm.label.toUpperCase()} · ${Math.round(closest.elevationM).toLocaleString()}m
        </div>
        <div class="thawline-callout-stem"></div>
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
  }, [mapReady, payload, bottleneckPoint, meta]);

  // Active selected hairpin cyan marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    selectedMarkerRef.current?.remove();
    selectedMarkerRef.current = null;
    if (selectedPointIndex === null || !payload) return;

    const pt = payload.points.find((p) => p.index === selectedPointIndex);
    if (!pt) return;

    const el = document.createElement('div');
    el.className = 'thawline-selected-pin';
    selectedMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat([pt.lon, pt.lat])
      .addTo(map);
  }, [mapReady, selectedPointIndex, payload]);

  // Illuminated Drive Simulator vehicle marker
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
      el.className = `thawline-vehicle${driveIntercepted ? ' intercept' : ''}`;
      el.innerHTML =
        '<span class="thawline-vehicle-glow"></span><span class="thawline-vehicle-arrow"></span>';
      vehicleMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([driveVehicle.lon, driveVehicle.lat])
        .addTo(map);
    } else {
      vehicleMarkerRef.current.setLngLat([driveVehicle.lon, driveVehicle.lat]);
      const el = vehicleMarkerRef.current.getElement();
      el.className = `thawline-vehicle${driveIntercepted ? ' intercept' : ''}`;
    }
  }, [mapReady, driveVehicle, driveIntercepted]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#05080E]">
      <div ref={containerRef} className="z-10 h-full w-full" aria-label="3D Himalayan terrain map" />
      {/* Subtle 220ms dark veil on corridor switches so unrendered tiles never flash */}
      <div
        aria-hidden
        className={`pointer-events-none fixed inset-0 z-20 bg-[#05080E] transition-opacity duration-200 ${
          veilActive ? 'opacity-65' : 'opacity-0'
        }`}
      />
      {/* Soft edge vignettes keeping 75%+ terrain untouched while anchoring frameless typography */}
      <div className="vignette-top-left pointer-events-none fixed left-0 top-0 z-20 h-[48vh] w-[56vw]" />
      <div className="vignette-bottom pointer-events-none fixed bottom-0 left-0 right-0 z-20 h-[28vh]" />
    </div>
  );
}

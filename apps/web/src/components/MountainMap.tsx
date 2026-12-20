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
import { getSunPositionIst, isPointSunlitAtSlot } from '@/lib/solarClient';
import { formatHhmm12h, formatMinutes12h } from '@/lib/format';

export type CameraPreset = 'valley' | 'orbit' | '2d';

interface HoverTooltip {
  x: number;
  y: number;
  point: CorridorPoint;
  sunlitNow: boolean;
}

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
  isSwitchingCorridor: boolean;
  onSwitchingSettled: () => void;
  onMapReadyChange?: (ready: boolean) => void;
}

const ESRI_SATELLITE_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const TERRARIUM_DEM_TILES =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

function responsivePadding(is2d = false) {
  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
    return { top: 240, right: 36, bottom: 168, left: 36 };
  }
  if (is2d) {
    return { top: 125, right: 330, bottom: 175, left: 390 };
  }
  return { top: 96, right: 320, bottom: 162, left: 380 };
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
  isSwitchingCorridor,
  onSwitchingSettled,
  onMapReadyChange,
}: MountainMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const [switchCurtain, setSwitchCurtain] = useState<{ visible: boolean; label: string }>({
    visible: false,
    label: '',
  });
  const [hoverTip, setHoverTip] = useState<HoverTooltip | null>(null);

  const bottleneckMarkerRef = useRef<Marker | null>(null);
  const bottleneckLabelMarkerRef = useRef<Marker | null>(null);
  const selectedMarkerRef = useRef<Marker | null>(null);
  const vehicleMarkerRef = useRef<Marker | null>(null);
  const landmarkMarkersRef = useRef<Marker[]>([]);
  const orbitRafRef = useRef<number | null>(null);
  const hillshadeRafRef = useRef<number | null>(null);
  const curtainTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFitCorridorRef = useRef<string | null>(null);
  const onSelectPointRef = useRef(onSelectPoint);
  const onMapReadyRef = useRef(onMapReadyChange);
  const onSwitchingSettledRef = useRef(onSwitchingSettled);
  const isSwitchingRef = useRef(isSwitchingCorridor);
  const payloadRef = useRef(payload);
  const slotRef = useRef(slotIndex);
  const dashPhaseRef = useRef(0);

  onSelectPointRef.current = onSelectPoint;
  onMapReadyRef.current = onMapReadyChange;
  onSwitchingSettledRef.current = onSwitchingSettled;
  isSwitchingRef.current = isSwitchingCorridor;
  payloadRef.current = payload;
  slotRef.current = slotIndex;

  const severeFreeze = (payload?.weather.overnightMinTempC ?? 0) <= -3.0;

  // Dynamic sunrise lighting angles
  const washLat = payload?.points[0]?.lat ?? meta.fallbackBounds[0][1];
  const washLon = payload?.points[0]?.lon ?? meta.fallbackBounds[0][0];
  const sunNow = getSunPositionIst(dateIso, currentMinutes, washLat, washLon);
  const daylightT = Math.max(0, Math.min(1, (sunNow.altitudeDeg + 4) / 28));
  const twilightAlpha = Math.max(0, (1 - daylightT * 1.45) * 0.28);
  const goldenAlpha = Math.max(
    0,
    Math.sin(Math.min(1, Math.max(0, (sunNow.altitudeDeg + 1) / 24)) * Math.PI) * 0.14,
  );

  // Initialize MapLibre GL 3D terrain engine once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      attributionControl: { compact: true },
      canvasContextAttributes: { antialias: true },
      maxTileCacheSize: 512,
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
            paint: { 'background-color': '#090D14' },
          },
          {
            id: 'satellite-base',
            type: 'raster',
            source: 'satellite',
            paint: {
              // Tone-mapped alpine imagery so snow never blows out at 1080p YouTube compression
              'raster-saturation': -0.14,
              'raster-contrast': 0.14,
              'raster-brightness-min': 0.04,
              'raster-brightness-max': 0.8,
              'raster-fade-duration': 200,
            },
          },
          // REAL sun-driven dynamic hillshade anchored to compass azimuth
          {
            id: 'terrain-hillshade',
            type: 'hillshade',
            source: 'terrarium',
            paint: {
              'hillshade-illumination-anchor': 'map',
              'hillshade-illumination-direction': 125,
              'hillshade-exaggeration': 0.44,
              'hillshade-highlight-color': 'rgba(255, 224, 178, 0.28)',
              'hillshade-shadow-color': 'rgba(8, 16, 32, 0.72)',
              'hillshade-accent-color': 'rgba(12, 22, 40, 0.30)',
            },
          },
          // Layer 1: Bolder dark obsidian casing for 720p/1080p readability
          {
            id: 'corridor-casing',
            type: 'line',
            source: 'route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': 'rgba(6, 10, 18, 0.90)',
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 8, 14, 12],
              'line-opacity': 0.94,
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
                'ICY_SHADE',
                '#0EA5E9',
                'WARM_SHADE',
                '#64748B',
                'SUNLIT',
                '#F59E0B',
                '#94A3B8',
              ],
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 16, 14, 28],
              'line-blur': 11,
              'line-opacity': 0.5,
            },
          },
          // Layer 3: Bolder crisp core line (4.5–6px)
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
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4.5, 14, 6],
              'line-opacity': 0.99,
            },
          },
          // Layer 3b: Dedicated Ice-Blue overlay so round Solar-Gold line caps NEVER occlude icy stretches
          {
            id: 'corridor-core-icy',
            type: 'line',
            source: 'routeIcy',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': '#38D4FF',
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4.5, 14, 6],
              'line-opacity': 0.99,
            },
          },
          // Layer 4: Frost shimmer overlay exclusively on ICY_SHADE stretches
          {
            id: 'corridor-icy-shimmer',
            type: 'line',
            source: 'routeIcy',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': '#E0F7FF',
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.8, 14, 2.6],
              'line-opacity': 0.52,
              'line-dasharray': [1.4, 2.8],
            },
          },
          // Generous click/hover target dots for Bend Inspector & Hover Tooltip
          {
            id: 'corridor-hit-points',
            type: 'circle',
            source: 'corridorPoints',
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 12, 14, 17],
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
          'sky-color': '#090D14',
          'sky-horizon-blend': 0.42,
          'horizon-color': '#1F314D',
          'horizon-fog-blend': 0.65,
          'fog-color': '#0E1624',
          'fog-ground-blend': 0.22,
          'atmosphere-blend': 0.5,
        });
      } catch {
        // Ignore on drivers without sky shader support
      }

      map.on('mousemove', 'corridor-hit-points', (ev) => {
        if (isSwitchingRef.current) {
          setHoverTip(null);
          return;
        }
        map.getCanvas().style.cursor = 'pointer';
        const idx = ev.features?.[0]?.properties?.index;
        const p = payloadRef.current;
        if (typeof idx === 'number' && p) {
          const pt = p.points.find((item) => item.index === idx);
          if (pt) {
            setHoverTip({
              x: ev.point.x,
              y: ev.point.y,
              point: pt,
              sunlitNow: isPointSunlitAtSlot(pt, slotRef.current),
            });
          }
        }
      });
      map.on('mouseleave', 'corridor-hit-points', () => {
        map.getCanvas().style.cursor = '';
        setHoverTip(null);
      });
      map.on('click', 'corridor-hit-points', (ev) => {
        const idx = ev.features?.[0]?.properties?.index;
        if (typeof idx === 'number') {
          onSelectPointRef.current(idx);
        }
      });

      setMapReady(true);
      onMapReadyRef.current?.(true);
    });

    // Subtle shimmer pulse on icy shaded stretches
    let pulseRaf = 0;
    let lastPulse = 0;
    const animateIcy = (ts: number) => {
      if (mapRef.current && ts - lastPulse > 140) {
        lastPulse = ts;
        dashPhaseRef.current = (dashPhaseRef.current + 0.14) % 1;
        const opacity = 0.28 + Math.sin(dashPhaseRef.current * Math.PI * 2) * 0.26;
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
      if (hillshadeRafRef.current !== null) cancelAnimationFrame(hillshadeRafRef.current);
      setMapReady(false);
      onMapReadyRef.current?.(false);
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
        map.setPaintProperty('corridor-glow', 'line-opacity', severeFreeze ? 0.68 : 0.5);
        map.setPaintProperty('corridor-glow', 'line-width', [
          'interpolate',
          ['linear'],
          ['zoom'],
          10,
          severeFreeze ? 20 : 16,
          14,
          severeFreeze ? 34 : 28,
        ]);
      }
    } catch {
      // safe no-op
    }
  }, [mapReady, payload, slotIndex, severeFreeze]);

  // Clear any active hover tooltip immediately when switching corridors
  useEffect(() => {
    if (isSwitchingCorridor) setHoverTip(null);
  }, [isSwitchingCorridor, meta.id]);

  // Clean Corridor Switch Curtain gated by `map.isStyleLoaded() && map.areTilesLoaded()` on `idle` (hard 1500ms ceiling)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (lastFitCorridorRef.current === meta.id) return;
    const isFirstFit = lastFitCorridorRef.current === null;
    lastFitCorridorRef.current = meta.id;

    if (orbitRafRef.current !== null) {
      cancelAnimationFrame(orbitRafRef.current);
      orbitRafRef.current = null;
    }
    if (curtainTimerRef.current !== null) {
      clearTimeout(curtainTimerRef.current);
      curtainTimerRef.current = null;
    }

    const currentPayload = payloadRef.current;
    const bounds =
      currentPayload && currentPayload.corridorId === meta.id
        ? getCorridorBounds(currentPayload.points, meta.fallbackBounds)
        : meta.fallbackBounds;

    if (isFirstFit) {
      map.fitBounds(bounds, {
        padding: responsivePadding(),
        pitch: meta.pitch,
        bearing: meta.bearing,
        maxZoom: 12.6,
        duration: 0,
      });
      onSwitchingSettledRef.current();
      return;
    }

    setSwitchCurtain({ visible: true, label: `Loading ${meta.routeLabel}…` });
    let closed = false;
    const closeCurtain = () => {
      if (closed) return;
      closed = true;
      if (curtainTimerRef.current !== null) {
        clearTimeout(curtainTimerRef.current);
        curtainTimerRef.current = null;
      }
      map.off('idle', onIdleCheck);
      setSwitchCurtain((prev) => ({ ...prev, visible: false }));
      onSwitchingSettledRef.current();
    };

    const onIdleCheck = () => {
      if (map.isStyleLoaded() && map.areTilesLoaded()) {
        closeCurtain();
      }
    };

    curtainTimerRef.current = setTimeout(closeCurtain, 1500);
    map.on('idle', onIdleCheck);

    map.fitBounds(bounds, {
      padding: responsivePadding(),
      pitch: meta.pitch,
      bearing: meta.bearing,
      maxZoom: 12.6,
      duration: 380,
      essential: true,
    });
  }, [mapReady, meta]);

  // REAL Sun-Driven Dynamic Hillshade Sweep (rAF-throttled for locked 60fps)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (hillshadeRafRef.current !== null) cancelAnimationFrame(hillshadeRafRef.current);
    hillshadeRafRef.current = requestAnimationFrame(() => {
      hillshadeRafRef.current = null;
      const polar = Math.max(12, Math.min(86, 90 - Math.max(-4, sunNow.altitudeDeg)));
      // Smooth grazing sunrise exaggeration: 0.48 (< 15 deg) -> 0.26 (> 28 deg)
      const middayT = Math.max(0, Math.min(1, (sunNow.altitudeDeg - 12) / 18));
      const exag = 0.48 - middayT * 0.22;

      // Warm dawn gold (2-18 deg) -> crisp alpine white near noon
      const goldToWhite = Math.max(0, Math.min(1, (sunNow.altitudeDeg - 14) / 16));
      const hr = Math.round(255 + (235 - 255) * goldToWhite);
      const hg = Math.round(224 + (244 - 224) * goldToWhite);
      const hb = Math.round(178 + (255 - 178) * goldToWhite);
      const ha = (0.28 - goldToWhite * 0.12).toFixed(2);
      const highlightRgba = `rgba(${hr}, ${hg}, ${hb}, ${ha})`;

      const lightHex = mixHex([255, 224, 178], [235, 244, 255], goldToWhite);
      const bgHex = mixHex([9, 13, 20], [16, 24, 38], daylightT);

      try {
        map.setLight({
          anchor: 'map',
          position: [1.35, sunNow.bearingDeg, polar],
          color: lightHex,
          intensity: 0.26 + daylightT * 0.34,
        });
        if (map.getLayer('terrain-hillshade')) {
          map.setPaintProperty('terrain-hillshade', 'hillshade-illumination-anchor', 'map');
          map.setPaintProperty('terrain-hillshade', 'hillshade-illumination-direction', sunNow.bearingDeg);
          map.setPaintProperty('terrain-hillshade', 'hillshade-exaggeration', exag);
          map.setPaintProperty('terrain-hillshade', 'hillshade-highlight-color', highlightRgba);
          map.setPaintProperty('terrain-hillshade', 'hillshade-shadow-color', 'rgba(8, 16, 32, 0.72)');
        }
        if (map.getLayer('background')) {
          map.setPaintProperty('background', 'background-color', bgHex);
        }
        map.setSky({
          'sky-color': bgHex,
          'sky-horizon-blend': 0.42,
          'horizon-color': mixHex([26, 40, 62], [52, 76, 108], daylightT),
          'horizon-fog-blend': 0.65,
          'fog-color': bgHex,
          'fog-ground-blend': 0.22,
          'atmosphere-blend': 0.48 + daylightT * 0.16,
        });
      } catch {
        // safe no-op
      }
    });
  }, [mapReady, sunNow.altitudeDeg, sunNow.bearingDeg, daylightT]);

  // Smooth bend focus from Inspector / Hero link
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
      duration: 900,
      essential: true,
    });
  }, [mapReady, flyTarget, meta.bearing]);

  // 3 camera presets: Valley, Orbit, 2D (2D capped at maxZoom: 11.7!)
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
        padding: responsivePadding(false),
        pitch: meta.pitch,
        bearing: meta.bearing,
        maxZoom: 12.6,
        duration: 850,
        essential: true,
      });
    } else if (cameraPreset.preset === '2d') {
      map.fitBounds(bounds, {
        padding: responsivePadding(true),
        pitch: 0,
        bearing: 0,
        maxZoom: 11.1,
        duration: 700,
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
        duration: 800,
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

  // Bottleneck marker + verified town pins (including BOTH Tangmarg & Gulmarg!)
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
      const sunlitNow = isPointSunlitAtSlot(bottleneckPoint, slotIndex);
      const stateClass = sunlitNow
        ? ' sunlit'
        : isWarmDay
          ? ' warm'
          : severeFreeze
            ? ' severe'
            : '';

      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', `Inspect last icy bend at ${bottleneckPoint.km.toFixed(1)} kilometers`);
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
      const pinPrefix = isWarmDay ? 'Last shaded bend' : 'Last bend';
      labelEl.innerHTML = `
        <div class="tl-pin-label bottleneck${stateClass}">
          ${pinPrefix} · <span class="tl-pin-num">${bottleneckPoint.km.toFixed(1)} km</span> · ${clearText}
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
      if (bottleneckPoint && Math.abs(closest.km - bottleneckPoint.km) < 1.0) continue;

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
  }, [mapReady, payload, bottleneckPoint, meta, slotIndex, severeFreeze]);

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

  // Bold glowing Test Drive beacon puck + attached live KM · Time badge
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (!driveVehicle) {
      vehicleMarkerRef.current?.remove();
      vehicleMarkerRef.current = null;
      return;
    }

    const badgeText = `KM ${driveVehicle.km.toFixed(1)} · ${formatMinutes12h(currentMinutes)}`;
    if (!vehicleMarkerRef.current) {
      const el = document.createElement('div');
      el.className = `tl-vehicle${driveIsIcy ? ' icy' : ''}`;
      el.innerHTML = `<span class="tl-vehicle-badge">${badgeText}</span><span class="tl-vehicle-ring"></span><span class="tl-vehicle-glow"></span><span class="tl-vehicle-puck"></span>`;
      vehicleMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([driveVehicle.lon, driveVehicle.lat])
        .addTo(map);
    } else {
      vehicleMarkerRef.current.setLngLat([driveVehicle.lon, driveVehicle.lat]);
      const el = vehicleMarkerRef.current.getElement();
      el.className = `tl-vehicle${driveIsIcy ? ' icy' : ''}`;
      const badge = el.querySelector('.tl-vehicle-badge');
      if (badge) badge.textContent = badgeText;
    }
  }, [mapReady, driveVehicle, driveIsIcy, currentMinutes]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#090D14]">
      <div
        ref={containerRef}
        className="z-0 h-full w-full"
        aria-label="3D Himalayan mountain road map"
      />

      {/* Subtle sunrise atmospheric wash */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-10 transition-colors duration-300"
        style={{
          background: `radial-gradient(ellipse 80% 70% at 88% 72%, rgba(255, 198, 120, ${goldenAlpha.toFixed(3)}) 0%, rgba(255, 198, 120, 0) 65%), linear-gradient(180deg, rgba(9, 13, 20, ${twilightAlpha.toFixed(3)}) 0%, rgba(9, 13, 20, ${(twilightAlpha * 0.4).toFixed(3)}) 100%)`,
        }}
      />

      {/* Clean frosted obsidian corridor-switch curtain (z-20: map only, HUD stays sharp above!) */}
      <div
        aria-hidden
        className={`pointer-events-none fixed inset-0 z-20 flex items-center justify-center bg-[#070B12]/78 backdrop-blur-md transition-opacity duration-[250ms] ${
          switchCurtain.visible || isSwitchingCorridor ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="alpine-pill rounded-full px-4 py-2 text-[13px] font-medium text-slate-100">
          {switchCurtain.label || `Loading ${meta.routeLabel}…`}
        </div>
      </div>

      {/* Sleek custom hover tooltip over highway bends (suppressed during corridor switch!) */}
      {hoverTip && !driveVehicle && !isSwitchingCorridor && !switchCurtain.visible && (
        <div
          className="alpine-glass pointer-events-none fixed z-30 flex flex-col gap-0.5 rounded-xl px-3 py-2 text-[12px] shadow-xl"
          style={{
            left: Math.min(
              typeof window !== 'undefined' ? window.innerWidth - 260 : hoverTip.x + 14,
              hoverTip.x + 14,
            ),
            top: Math.max(16, hoverTip.y - 54),
          }}
        >
          <div className="tabular font-mono font-semibold text-white">
            KM {hoverTip.point.km.toFixed(1)} · {Math.round(hoverTip.point.elevationM).toLocaleString()} m
          </div>
          <div className="flex items-center gap-1.5 text-slate-200">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: hoverTip.sunlitNow
                  ? '#FFB020'
                  : hoverTip.point.freezeRisk
                    ? '#38D4FF'
                    : '#94A3B8',
              }}
            />
            <span>
              {hoverTip.sunlitNow && hoverTip.point.firstSun
                ? `Direct sunlight since ${formatHhmm12h(hoverTip.point.firstSun)}`
                : hoverTip.point.firstSun
                  ? `Blocked by ${(hoverTip.point.maxRidgeDeg ?? 22).toFixed(1)}° ridge until ${formatHhmm12h(hoverTip.point.firstSun)} ± 8m`
                  : 'Shaded all day by steep ridge'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

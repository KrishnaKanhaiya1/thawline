'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, ArrowRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { CORRIDOR_LIST, CORRIDOR_META_MAP, type CorridorId } from '@/lib/corridors';
import { fetchCorridorData, prefetchCorridor, readCachedCorridor } from '@/lib/api';
import type { CorridorFetchResult, CorridorPoint } from '@/lib/schema';
import {
  computeDepartureForSpeed,
  computeSmartOpeningMinutes,
  countShadedAtSlot,
  getSlotIndexForMinutes,
  getSunriseIstMinutes,
  isPointSunlitAtSlot,
} from '@/lib/solarClient';
import {
  computeClientHorizonFromTerrarium,
  summarizeHorizon,
  type HorizonResult,
} from '@/lib/clientHorizon';
import { interpolateCorridorAtKm, type InterpolatedVehicle } from '@/lib/routeGeometry';
import { formatHhmm12h, formatMinutes12h, parseTimeToMinutes, todayIstIso } from '@/lib/format';
import { MountainMap, type CameraPreset } from './MountainMap';
import { HeroDirective } from './HeroDirective';
import { RidgeShadowCard } from './RidgeShadowCard';
import { TimelineDock } from './TimelineDock';
import { HairpinInspector } from './HairpinInspector';
import { AwsProofModal } from './AwsProofModal';
import { PhoneCardModal } from './PhoneCardModal';
import { AlpineIntroOverlay } from './AlpineIntroOverlay';

interface DriveIntercept {
  km: number;
  arriveMin: number;
  clearsAt: string | null;
}

interface DriveSession {
  active: boolean;
  departMin: number;
  intercept: DriveIntercept | null;
  completedClean: boolean;
  vehicle: InterpolatedVehicle | null;
  currentlyIcy: boolean;
}

const INITIAL_DRIVE: DriveSession = {
  active: false,
  departMin: 8 * 60 + 30,
  intercept: null,
  completedClean: false,
  vehicle: null,
  currentlyIcy: false,
};

const EARLY_DEMO_MIN = 6 * 60 + 40;

function isCorridorId(val: string | null): val is CorridorId {
  return val === 'manali-atal-tunnel' || val === 'kufri-narkanda' || val === 'tangmarg-gulmarg';
}

export function ThawLineApp() {
  const [corridorId, setCorridorId] = useState<CorridorId>('manali-atal-tunnel');
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIstIso());
  const [speedKmh, setSpeedKmh] = useState<number>(35);

  const [activeCorridor, setActiveCorridor] = useState<CorridorFetchResult | null>(null);
  const [fetchingDate, setFetchingDate] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [introKey, setIntroKey] = useState<number>(0);
  const [showIntro, setShowIntro] = useState<boolean>(true);
  const [mapReady, setMapReady] = useState<boolean>(false);

  const [currentMinutes, setCurrentMinutes] = useState<number>(8 * 60 + 30);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(null);
  const [proofOpen, setProofOpen] = useState<boolean>(false);
  const [phoneCardOpen, setPhoneCardOpen] = useState<boolean>(false);

  const [cameraPreset, setCameraPreset] = useState<{ preset: CameraPreset; seq: number }>({
    preset: 'valley',
    seq: 0,
  });
  const [flyTarget, setFlyTarget] = useState<{ lat: number; lon: number; seq: number } | null>(null);

  const [horizon, setHorizon] = useState<HorizonResult | null>(null);
  const [horizonLoading, setHorizonLoading] = useState<boolean>(false);
  const [drive, setDrive] = useState<DriveSession>(INITIAL_DRIVE);

  const playRafRef = useRef<number | null>(null);
  const driveRafRef = useRef<number | null>(null);
  const reqTokenRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Hydrate URL share params (?corridor=...&date=...&speed=...) once on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const c = params.get('corridor');
    const d = params.get('date');
    const s = Number(params.get('speed'));
    if (isCorridorId(c)) setCorridorId(c);
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) setSelectedDate(d);
    if ([20, 25, 35, 45].includes(s)) setSpeedKmh(s);
  }, []);

  const stopLoops = useCallback(() => {
    if (playRafRef.current !== null) {
      cancelAnimationFrame(playRafRef.current);
      playRafRef.current = null;
    }
    if (driveRafRef.current !== null) {
      cancelAnimationFrame(driveRafRef.current);
      driveRafRef.current = null;
    }
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const handleIntroDone = useCallback(() => setShowIntro(false), []);

  // Only reset speed to corridor default when user switches to a different date? No, keep exact date!
  const loadCorridor = useCallback(
    async (id: CorridorId, dateIso: string) => {
      stopLoops();
      setIsPlaying(false);
      setDrive(INITIAL_DRIVE);
      setSelectedPointIndex(null);
      setError(null);

      const token = ++reqTokenRef.current;
      const cached = readCachedCorridor(id, dateIso);
      if (cached) {
        setActiveCorridor(cached);
        const spd = Math.round(cached.payload.recommendation.speedKmh);
        setSpeedKmh(spd);
        // Smart morning shadow split so every corridor opens dramatically Ice-Blue -> Solar-Gold
        setCurrentMinutes(computeSmartOpeningMinutes(cached.payload, spd));
        setFetchingDate(false);
      } else {
        setFetchingDate(true);
      }

      try {
        const fresh = await fetchCorridorData(id, dateIso);
        if (reqTokenRef.current !== token) return;
        setActiveCorridor(fresh);
        if (!cached) {
          const spd = Math.round(fresh.payload.recommendation.speedKmh);
          setSpeedKmh(spd);
          setCurrentMinutes(computeSmartOpeningMinutes(fresh.payload, spd));
        }
      } catch (e) {
        if (reqTokenRef.current !== token) return;
        if (!cached) {
          setError(e instanceof Error ? e.message : 'Unable to reach live AWS data.');
        }
      } finally {
        if (reqTokenRef.current === token) {
          setFetchingDate(false);
        }
      }
    },
    [stopLoops],
  );

  // Load active corridor + silently prefetch the other 2 corridors immediately
  useEffect(() => {
    void loadCorridor(corridorId, selectedDate);
    for (const c of CORRIDOR_LIST) {
      if (c.id !== corridorId) {
        prefetchCorridor(c.id, selectedDate);
      }
    }
  }, [corridorId, selectedDate, loadCorridor]);

  // Auto-dismiss transient error toast after 3.5s
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 3500);
    return () => clearTimeout(t);
  }, [error]);

  const meta = CORRIDOR_META_MAP[corridorId];
  const payload = activeCorridor?.payload.corridorId === corridorId ? activeCorridor.payload : null;
  const telemetry =
    activeCorridor?.payload.corridorId === corridorId ? activeCorridor.telemetry : null;

  const optimization = useMemo(
    () => (payload ? computeDepartureForSpeed(payload, speedKmh) : null),
    [payload, speedKmh],
  );

  const bottleneckPoint: CorridorPoint | null = useMemo(() => {
    if (!payload) return null;
    const idx = optimization?.controllingPointIndex ?? payload.recommendation.controllingPointIndex;
    if (idx !== null && idx !== undefined) {
      return payload.points.find((p) => p.index === idx) ?? null;
    }
    // Fallback: latest-clearing shaded bend (never the final polyline index!)
    let latest: CorridorPoint | null = null;
    let latestMin = -1;
    for (const p of payload.points) {
      if (!p.firstSun) continue;
      const m = parseTimeToMinutes(p.firstSun);
      if (m > latestMin) {
        latestMin = m;
        latest = p;
      }
    }
    return latest ?? payload.points[0] ?? null;
  }, [payload, optimization]);

  const selectedPoint: CorridorPoint | null = useMemo(() => {
    if (!payload || selectedPointIndex === null) return null;
    return payload.points.find((p) => p.index === selectedPointIndex) ?? null;
  }, [payload, selectedPointIndex]);

  const pipPoint = selectedPoint ?? bottleneckPoint;
  const isPipBottleneck = Boolean(
    pipPoint && bottleneckPoint && pipPoint.index === bottleneckPoint.index,
  );

  useEffect(() => {
    if (!payload || !pipPoint) {
      setHorizon(null);
      return;
    }
    const baked = payload.horizonProfiles?.[String(pipPoint.index)];
    if (baked && baked.length === 72) {
      setHorizon(summarizeHorizon(baked, 'lambda-baked'));
      setHorizonLoading(false);
      return;
    }
    let cancelled = false;
    setHorizonLoading(true);
    computeClientHorizonFromTerrarium(pipPoint.lat, pipPoint.lon)
      .then((res) => {
        if (!cancelled) setHorizon(res);
      })
      .catch(() => {
        if (!cancelled) setHorizon(null);
      })
      .finally(() => {
        if (!cancelled) setHorizonLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [payload, pipPoint]);

  const slotIndex = useMemo(
    () => (payload ? getSlotIndexForMinutes(payload.timeSlots, currentMinutes) : 0),
    [payload, currentMinutes],
  );

  const currentClearableShadedCount = useMemo(
    () => (payload ? countShadedAtSlot(payload, slotIndex).clearableShadedCount : 0),
    [payload, slotIndex],
  );

  const sunriseMin = useMemo(() => {
    const lat = payload?.points[0]?.lat ?? meta.fallbackBounds[0][1];
    const lon = payload?.points[0]?.lon ?? meta.fallbackBounds[0][0];
    return getSunriseIstMinutes(selectedDate, lat, lon);
  }, [payload, meta, selectedDate]);

  // Play Sunrise sweep: 06:30 -> 11:30 AM in ~9s
  useEffect(() => {
    if (!isPlaying) {
      if (playRafRef.current !== null) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = null;
      }
      return;
    }
    const startM = 6 * 60 + 30;
    const endM = 11 * 60 + 30;
    const fromM = currentMinutes >= endM - 2 || currentMinutes < startM ? startM : currentMinutes;
    const durationMs = ((endM - fromM) / (endM - startM)) * 9000;
    const t0 = performance.now();

    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / Math.max(400, durationMs));
      setCurrentMinutes(Math.round(fromM + (endM - fromM) * p));
      if (p < 1) {
        playRafRef.current = requestAnimationFrame(step);
      } else {
        setIsPlaying(false);
        playRafRef.current = null;
      }
    };
    playRafRef.current = requestAnimationFrame(step);
    return () => {
      if (playRafRef.current !== null) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);

  const launchDrive = useCallback(
    (departMin: number) => {
      if (!payload) return;
      stopLoops();
      setIsPlaying(false);
      setSelectedPointIndex(null);

      const totalKm = payload.points[payload.points.length - 1]?.km ?? 10;
      const totalDriveSimMin = (totalKm / Math.max(5, speedKmh)) * 60;
      const animDurationMs = 7400;
      const startTs = performance.now();

      const firstSlotMin = parseTimeToMinutes(payload.timeSlots[0] ?? '06:00');
      const lastSlotMin = parseTimeToMinutes(
        payload.timeSlots[payload.timeSlots.length - 1] ?? '16:30',
      );
      let firstIntercept: DriveIntercept | null = null;

      setCurrentMinutes(Math.max(firstSlotMin, Math.min(lastSlotMin, departMin)));
      setDrive({
        active: true,
        departMin,
        intercept: null,
        completedClean: false,
        vehicle: interpolateCorridorAtKm(payload.points, 0),
        currentlyIcy: false,
      });

      const tick = (now: number) => {
        const elapsedMs = now - startTs;
        const frac = Math.min(1, elapsedMs / animDurationMs);
        const elapsedMin = frac * totalDriveSimMin;
        const km = frac * totalKm;
        const clockMin = Math.max(firstSlotMin, Math.min(lastSlotMin, departMin + elapsedMin));
        const veh = interpolateCorridorAtKm(payload.points, km);
        const slot = getSlotIndexForMinutes(payload.timeSlots, clockMin);
        const nearPt = payload.points[Math.min(payload.points.length - 1, veh.pointIndex)];
        const isPermanent = nearPt?.firstSun === null;
        const firstSunMin = nearPt?.firstSun ? parseTimeToMinutes(nearPt.firstSun) : Infinity;
        const sunlitHere =
          Boolean(nearPt) &&
          !isPermanent &&
          (clockMin >= firstSunMin || isPointSunlitAtSlot(nearPt!, slot));
        const isIcyHere = Boolean(nearPt && nearPt.freezeRisk && !sunlitHere);

        if (!firstIntercept && isIcyHere && nearPt) {
          firstIntercept = {
            km: nearPt.km,
            arriveMin: Math.round(departMin + elapsedMin),
            clearsAt: nearPt.firstSun,
          };
        }

        const showIntercept =
          firstIntercept && (elapsedMs >= 420 || km >= 0.45 || frac >= 1) ? firstIntercept : null;

        setCurrentMinutes(Math.round(clockMin));
        setDrive({
          active: frac < 1,
          departMin,
          intercept: showIntercept,
          completedClean: frac >= 1 && firstIntercept === null,
          vehicle: veh,
          currentlyIcy: isIcyHere,
        });

        if (frac < 1) {
          driveRafRef.current = requestAnimationFrame(tick);
        } else {
          driveRafRef.current = null;
        }
      };

      driveRafRef.current = requestAnimationFrame(tick);
    },
    [payload, speedKmh, stopLoops],
  );

  const handleToggleDrive = useCallback(() => {
    if (drive.active) {
      stopLoops();
      setDrive(INITIAL_DRIVE);
    } else {
      launchDrive(currentMinutes);
    }
  }, [drive.active, stopLoops, launchDrive, currentMinutes]);

  const handleScrubMinutes = useCallback(
    (m: number) => {
      if (isPlaying) setIsPlaying(false);
      if (drive.active) {
        stopLoops();
        setDrive(INITIAL_DRIVE);
      }
      setCurrentMinutes(m);
    },
    [isPlaying, drive.active, stopLoops],
  );

  const handleInspectBottleneck = useCallback(() => {
    if (!bottleneckPoint) return;
    setSelectedPointIndex(bottleneckPoint.index);
    setFlyTarget((prev) => ({
      lat: bottleneckPoint.lat,
      lon: bottleneckPoint.lon,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, [bottleneckPoint]);

  const handleFlyToPoint = useCallback((pt: CorridorPoint) => {
    setFlyTarget((prev) => ({ lat: pt.lat, lon: pt.lon, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (showIntro) return;
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (ev.code === 'Space') {
        ev.preventDefault();
        if (drive.active) {
          stopLoops();
          setDrive(INITIAL_DRIVE);
        }
        setIsPlaying((p) => !p);
      } else if (ev.key === 'Escape') {
        setSelectedPointIndex(null);
        setProofOpen(false);
        setPhoneCardOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showIntro, drive.active, stopLoops]);

  const leaveMin = optimization?.recommendedDepartureMin ?? null;
  const leave12 = optimization?.recommendedDeparture12 ?? null;

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#090D14]">
      {/* Live preloading 3D map underneath intro */}
      <MountainMap
        meta={meta}
        payload={payload}
        slotIndex={slotIndex}
        currentMinutes={currentMinutes}
        dateIso={selectedDate}
        bottleneckPoint={bottleneckPoint}
        selectedPointIndex={selectedPointIndex}
        onSelectPoint={(idx) => setSelectedPointIndex(idx)}
        cameraPreset={cameraPreset}
        flyTarget={flyTarget}
        driveVehicle={drive.vehicle}
        driveIsIcy={drive.currentlyIcy}
        onMapReadyChange={setMapReady}
      />

      {/* Surface 1: Top-Left Decision Card */}
      <HeroDirective
        corridorId={corridorId}
        meta={meta}
        onSelectCorridor={(id) => {
          setCorridorId(id);
          setCameraPreset({ preset: 'valley', seq: 0 });
        }}
        selectedDate={selectedDate}
        onSelectDate={setSelectedDate}
        speedKmh={speedKmh}
        onSelectSpeed={(sp) => {
          stopLoops();
          setDrive(INITIAL_DRIVE);
          setSpeedKmh(sp);
        }}
        payload={payload}
        telemetry={telemetry}
        optimization={optimization}
        bottleneckPoint={bottleneckPoint}
        currentMinutes={currentMinutes}
        currentClearableShadedCount={currentClearableShadedCount}
        fetchingDate={fetchingDate}
        onOpenPhoneCard={() => setPhoneCardOpen(true)}
        onOpenProof={() => setProofOpen(true)}
        onInspectBottleneck={handleInspectBottleneck}
        onReplayIntro={() => {
          setIntroKey((k) => k + 1);
          setShowIntro(true);
        }}
      />

      {/* Surface 2: Right Rail (Ridge Shadow Check + Bend Inspector cleanly >= 16px above dock) */}
      <div className="pointer-events-none fixed bottom-[178px] right-4 top-4 z-30 hidden w-[288px] flex-col gap-2.5 sm:right-6 sm:top-5 sm:flex">
        <RidgeShadowCard
          point={pipPoint}
          dateIso={selectedDate}
          currentMinutes={currentMinutes}
          horizon={horizon}
          horizonLoading={horizonLoading}
          isBottleneck={isPipBottleneck}
          compact={Boolean(selectedPoint)}
        />
        <HairpinInspector
          point={selectedPoint}
          payload={payload}
          currentMinutes={currentMinutes}
          isBottleneck={Boolean(
            selectedPoint && bottleneckPoint && selectedPoint.index === bottleneckPoint.index,
          )}
          horizon={horizon}
          onClose={() => setSelectedPointIndex(null)}
          onFlyHere={handleFlyToPoint}
        />
      </div>

      {/* Mobile Bend Inspector */}
      <div className="sm:hidden">
        <HairpinInspector
          point={selectedPoint}
          payload={payload}
          currentMinutes={currentMinutes}
          isBottleneck={Boolean(
            selectedPoint && bottleneckPoint && selectedPoint.index === bottleneckPoint.index,
          )}
          horizon={horizon}
          onClose={() => setSelectedPointIndex(null)}
          onFlyHere={handleFlyToPoint}
        />
      </div>

      {/* Test Drive Banner (anchored cleanly above dock) */}
      <div className="pointer-events-none fixed bottom-[238px] left-0 right-0 z-30 flex justify-center px-3 sm:bottom-[170px]">
        <AnimatePresence>
          {(drive.intercept || drive.completedClean) && (
            <motion.div
              key="test-drive-banner"
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className={`alpine-glass pointer-events-auto flex max-w-[min(780px,calc(100vw-24px))] flex-wrap items-center justify-center gap-3 rounded-2xl border px-4 py-2.5 text-[13px] sm:rounded-full ${
                drive.intercept && drive.intercept.clearsAt !== null
                  ? 'border-ice/55'
                  : 'border-sun/55'
              }`}
            >
              {drive.intercept ? (
                drive.intercept.clearsAt === null ? (
                  <>
                    <span className="inline-flex items-center gap-2 font-medium text-amber-100">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-sun" />
                      <span>
                        All clearable bends sunlit ·{' '}
                        {(optimization?.alwaysShadedCount ?? 1) === 1
                          ? '1 canyon bend stays shaded all day'
                          : `${optimization?.alwaysShadedCount ?? 1} canyon bends stay shaded all day`}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => launchDrive(EARLY_DEMO_MIN)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1 text-[12px] font-semibold text-slate-950 transition hover:bg-amber-100"
                    >
                      Compare 06:40 AM early drive
                    </button>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#E0F7FF]">
                      <AlertCircle className="h-4 w-4 shrink-0 text-ice" />
                      Hits icy shade at{' '}
                      <span className="tabular font-mono font-semibold text-white">
                        KM {drive.intercept.km.toFixed(1)}
                      </span>{' '}
                      (
                      <span className="tabular font-mono">
                        {formatMinutes12h(drive.intercept.arriveMin)}
                      </span>
                      {` · clears ${formatHhmm12h(drive.intercept.clearsAt)} ± 8 min`})
                    </span>
                    {leaveMin !== null && leave12 && (
                      <button
                        type="button"
                        onClick={() => launchDrive(leaveMin)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1 text-[12px] font-semibold text-slate-950 transition hover:bg-amber-100"
                      >
                        Test {leave12} Departure
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                )
              ) : (
                <>
                  <span className="inline-flex items-center gap-2 font-medium text-amber-100">
                    <CheckCircle2 className="h-4 w-4 text-sun" />
                    <span>
                      {(optimization?.alwaysShadedCount ?? 0) > 0
                        ? `All clearable bends sunlit · ${
                            optimization?.alwaysShadedCount === 1
                              ? '1 canyon bend stays shaded all day'
                              : `${optimization?.alwaysShadedCount} canyon bends stay shaded all day`
                          }`
                        : '0 icy bends hit · Sunlit passage confirmed'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => launchDrive(EARLY_DEMO_MIN)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1 text-[12px] font-semibold text-slate-950 transition hover:bg-amber-100"
                  >
                    Compare 06:40 AM early drive
                  </button>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Transient error toast (auto-dismisses in 3.5s) */}
      {error && !payload && (
        <div className="alpine-glass fixed left-1/2 top-6 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-ice/45 px-4 py-3 text-[13px] text-white">
          <AlertCircle className="h-4 w-4 text-ice" />
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadCorridor(corridorId, selectedDate)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-[12px] font-semibold text-slate-950"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Surface 3: Bottom Playback & Test-Drive Dock */}
      <TimelineDock
        payload={payload}
        slotIndex={slotIndex}
        currentMinutes={currentMinutes}
        onScrubMinutes={handleScrubMinutes}
        isPlaying={isPlaying}
        onTogglePlay={() => {
          if (drive.active) {
            stopLoops();
            setDrive(INITIAL_DRIVE);
          }
          setIsPlaying((p) => !p);
        }}
        isDriving={drive.active}
        onToggleDrive={handleToggleDrive}
        sunriseMin={sunriseMin}
        optimization={optimization}
        onSelectCamera={(preset) => setCameraPreset((prev) => ({ preset, seq: prev.seq + 1 }))}
        activeCamera={cameraPreset.preset}
      />

      {/* Modals */}
      <AwsProofModal
        open={proofOpen}
        onClose={() => setProofOpen(false)}
        telemetry={telemetry}
        payload={payload}
        bottleneckPoint={bottleneckPoint}
        currentMinutes={currentMinutes}
        selectedDate={selectedDate}
      />
      <PhoneCardModal
        open={phoneCardOpen}
        onClose={() => setPhoneCardOpen(false)}
        meta={meta}
        payload={payload}
        optimization={optimization}
        bottleneckPoint={bottleneckPoint}
        selectedDate={selectedDate}
        speedKmh={speedKmh}
      />

      {/* Flagship single-run monotonic Alpine Boot Intro Overlay */}
      {showIntro && (
        <AlpineIntroOverlay
          key={introKey}
          dataReady={Boolean(payload || error)}
          mapReady={mapReady}
          onDone={handleIntroDone}
        />
      )}
    </main>
  );
}

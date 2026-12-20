'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, ArrowRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { CORRIDOR_META_MAP, type CorridorId } from '@/lib/corridors';
import { fetchCorridorData } from '@/lib/api';
import type { CorridorPayload, CorridorPoint, FetchTelemetry } from '@/lib/schema';
import {
  computeDepartureForSpeed,
  getSlotIndexForMinutes,
  getSunriseIstMinutes,
} from '@/lib/solarClient';
import {
  computeClientHorizonFromTerrarium,
  summarizeHorizon,
  type HorizonResult,
} from '@/lib/clientHorizon';
import { interpolateCorridorAtKm, type InterpolatedVehicle } from '@/lib/routeGeometry';
import { formatMinutesAsIst, parseTimeToMinutes, todayIstIso } from '@/lib/format';
import { MountainMap, type CameraPreset } from './MountainMap';
import { HeroDirective } from './HeroDirective';
import { HorizonSkylinePip } from './HorizonSkylinePip';
import { TimelineDock } from './TimelineDock';
import { HairpinInspector } from './HairpinInspector';
import { AwsProofModal } from './AwsProofModal';

interface DriveIntercept {
  km: number;
  arriveMin: number;
  clearsAt: string | null;
  pointIndex: number;
}

interface DriveSession {
  active: boolean;
  departMin: number;
  elapsedSimMin: number;
  intercept: DriveIntercept | null;
  completedClean: boolean;
  vehicle: InterpolatedVehicle | null;
}

const INITIAL_DRIVE: DriveSession = {
  active: false,
  departMin: 7 * 60,
  elapsedSimMin: 0,
  intercept: null,
  completedClean: false,
  vehicle: null,
};

export function ThawLineApp() {
  const [corridorId, setCorridorId] = useState<CorridorId>('manali-atal-tunnel');
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIstIso());
  const [speedKmh, setSpeedKmh] = useState<number>(35);

  const [payload, setPayload] = useState<CorridorPayload | null>(null);
  const [telemetry, setTelemetry] = useState<FetchTelemetry | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Opening demo moment: 08:30 IST splits the valley vividly between sunlit emerald and shaded crimson
  const [currentMinutes, setCurrentMinutes] = useState<number>(8 * 60 + 30);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(null);
  const [proofOpen, setProofOpen] = useState<boolean>(false);

  const [approachTrigger, setApproachTrigger] = useState<number>(0);
  const [cameraPreset, setCameraPreset] = useState<{ preset: CameraPreset; seq: number }>({
    preset: 'valley',
    seq: 0,
  });
  const [flyTarget, setFlyTarget] = useState<{ lat: number; lon: number; seq: number } | null>(null);

  const [horizon, setHorizon] = useState<HorizonResult | null>(null);
  const [horizonLoading, setHorizonLoading] = useState<boolean>(false);
  const [drive, setDrive] = useState<DriveSession>(INITIAL_DRIVE);
  const [revealProgressKm, setRevealProgressKm] = useState<number | undefined>(undefined);

  const playRafRef = useRef<number | null>(null);
  const driveRafRef = useRef<number | null>(null);
  const revealRafRef = useRef<number | null>(null);

  const meta = CORRIDOR_META_MAP[corridorId];

  // Fetch corridor data from live CloudFront (today IST) or API Gateway (custom dates)
  const loadCorridor = useCallback(async (id: CorridorId, dateIso: string) => {
    if (driveRafRef.current !== null) {
      cancelAnimationFrame(driveRafRef.current);
      driveRafRef.current = null;
    }
    if (playRafRef.current !== null) {
      cancelAnimationFrame(playRafRef.current);
      playRafRef.current = null;
    }
    setLoading(true);
    setError(null);
    setDrive(INITIAL_DRIVE);
    setIsPlaying(false);
    setSelectedPointIndex(null);
    try {
      const res = await fetchCorridorData(id, dateIso);
      setPayload(res.payload);
      setTelemetry(res.telemetry);
      setSpeedKmh(Math.round(res.payload.recommendation.speedKmh));
      // Reset slider to vivid mid-sunrise shadow split when switching corridor/date
      setCurrentMinutes(8 * 60 + 30);

      // Smooth route draw-in choreography on load
      const totalKm = res.payload.points[res.payload.points.length - 1]?.km ?? 15;
      if (revealRafRef.current !== null) cancelAnimationFrame(revealRafRef.current);
      const t0 = performance.now();
      const durationMs = 1550;
      const tick = (now: number) => {
        const p = Math.min(1, (now - t0) / durationMs);
        const eased = 1 - Math.pow(1 - p, 3);
        setRevealProgressKm(p < 1 ? totalKm * eased : undefined);
        if (p < 1) {
          revealRafRef.current = requestAnimationFrame(tick);
        } else {
          revealRafRef.current = null;
        }
      };
      revealRafRef.current = requestAnimationFrame(tick);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load live AWS corridor data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCorridor(corridorId, selectedDate);
    return () => {
      if (revealRafRef.current !== null) cancelAnimationFrame(revealRafRef.current);
    };
  }, [corridorId, selectedDate, loadCorridor]);

  // Client-side instant speed recalculation (zero API roundtrip)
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
    return payload.points[payload.points.length - 1] ?? null;
  }, [payload, optimization]);

  const selectedPoint: CorridorPoint | null = useMemo(() => {
    if (!payload || selectedPointIndex === null) return null;
    return payload.points.find((p) => p.index === selectedPointIndex) ?? null;
  }, [payload, selectedPointIndex]);

  const pipPoint = selectedPoint ?? bottleneckPoint;
  const isPipBottleneck =
    Boolean(pipPoint && bottleneckPoint && pipPoint.index === bottleneckPoint.index);

  // Load real 72-bearing horizon skyline (Lambda payload first, else live AWS Terrarium DEM client ray-march)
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

  const sunriseMin = useMemo(() => {
    const lat = meta.valleyCamera.center[1];
    const lon = meta.valleyCamera.center[0];
    return getSunriseIstMinutes(selectedDate, lat, lon);
  }, [meta, selectedDate]);

  // Sunrise Sweep playback loop (06:15 -> 11:30 IST in ~9s, 60fps smooth)
  useEffect(() => {
    if (!isPlaying) {
      if (playRafRef.current !== null) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = null;
      }
      return;
    }
    const startM = 6 * 60 + 15;
    const endM = 11 * 60 + 30;
    const fromM = currentMinutes >= endM - 2 || currentMinutes < startM ? startM : currentMinutes;
    const totalDurationMs = ((endM - fromM) / (endM - startM)) * 9000;
    const t0 = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - t0) / Math.max(400, totalDurationMs));
      const m = fromM + (endM - fromM) * progress;
      setCurrentMinutes(Math.round(m));
      if (progress < 1) {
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

  // Launch Drive Simulator at any departure minute
  const launchDrive = useCallback(
    (departMin: number) => {
      if (!payload) return;
      if (driveRafRef.current !== null) cancelAnimationFrame(driveRafRef.current);
      setIsPlaying(false);
      setSelectedPointIndex(null);

      const totalKm = payload.points[payload.points.length - 1]?.km ?? 10;
      const totalDriveSimMin = (totalKm / Math.max(5, speedKmh)) * 60;
      const animDurationMs = 7800;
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
        elapsedSimMin: 0,
        intercept: null,
        completedClean: false,
        vehicle: interpolateCorridorAtKm(payload.points, 0),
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

        if (
          !firstIntercept &&
          nearPt &&
          nearPt.freezeRisk &&
          nearPt.sunlitMask[slot] !== '1'
        ) {
          firstIntercept = {
            km: nearPt.km,
            arriveMin: Math.round(departMin + elapsedMin),
            clearsAt: nearPt.firstSun,
            pointIndex: nearPt.index,
          };
        }

        // Let the glowing puck visibly roll into the corridor before displaying the intercept alert
        const showIntercept = firstIntercept && (elapsedMs >= 450 || km >= 0.45 || frac >= 1)
          ? firstIntercept
          : null;

        setCurrentMinutes(Math.round(clockMin));
        setDrive({
          active: frac < 1,
          departMin,
          elapsedSimMin: elapsedMin,
          intercept: showIntercept,
          completedClean: frac >= 1 && firstIntercept === null,
          vehicle: veh,
        });

        if (frac < 1) {
          driveRafRef.current = requestAnimationFrame(tick);
        } else {
          driveRafRef.current = null;
        }
      };

      driveRafRef.current = requestAnimationFrame(tick);
    },
    [payload, speedKmh],
  );

  const stopDrive = useCallback(() => {
    if (driveRafRef.current !== null) {
      cancelAnimationFrame(driveRafRef.current);
      driveRafRef.current = null;
    }
    setDrive(INITIAL_DRIVE);
  }, []);

  const handleToggleDrive = useCallback(() => {
    if (drive.active) {
      stopDrive();
    } else {
      launchDrive(currentMinutes);
    }
  }, [drive.active, stopDrive, launchDrive, currentMinutes]);

  const handleScrubMinutes = useCallback(
    (m: number) => {
      if (isPlaying) setIsPlaying(false);
      if (drive.active) stopDrive();
      setCurrentMinutes(m);
    },
    [isPlaying, drive.active, stopDrive],
  );

  const handleSelectCamera = useCallback((preset: CameraPreset) => {
    setCameraPreset((prev) => ({ preset, seq: prev.seq + 1 }));
  }, []);

  const handleInspectBottleneck = useCallback(() => {
    if (!bottleneckPoint) return;
    setSelectedPointIndex(bottleneckPoint.index);
    setCameraPreset((prev) => ({ preset: 'bottleneck', seq: prev.seq + 1 }));
  }, [bottleneckPoint]);

  const handleFlyToPoint = useCallback((pt: CorridorPoint) => {
    setFlyTarget((prev) => ({ lat: pt.lat, lon: pt.lon, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  // Keyboard shortcuts: Space = Play/Pause sunrise sweep, Escape = close drawers
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (ev.code === 'Space') {
        ev.preventDefault();
        if (drive.active) stopDrive();
        setIsPlaying((p) => !p);
      } else if (ev.key === 'Escape') {
        setSelectedPointIndex(null);
        setProofOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drive.active, stopDrive]);

  const recommendedDepMin = optimization?.recommendedDepartureMin ?? null;

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-obsidian">
      {/* 100% Full-Bleed 3D Himalayan Terrain Map */}
      <MountainMap
        meta={meta}
        payload={payload}
        slotIndex={slotIndex}
        currentMinutes={currentMinutes}
        dateIso={selectedDate}
        bottleneckPoint={bottleneckPoint}
        selectedPointIndex={selectedPointIndex}
        onSelectPoint={(idx) => setSelectedPointIndex(idx)}
        approachTrigger={approachTrigger}
        cameraPreset={cameraPreset}
        flyTarget={flyTarget}
        driveVehicle={drive.vehicle}
        driveIntercepted={Boolean(drive.intercept)}
        revealProgressKm={revealProgressKm}
      />

      {/* Top-Left Frameless Editorial Hero + Controls */}
      <HeroDirective
        corridorId={corridorId}
        onSelectCorridor={(id) => {
          setCorridorId(id);
          setCameraPreset({ preset: 'valley', seq: 0 });
        }}
        selectedDate={selectedDate}
        onSelectDate={setSelectedDate}
        speedKmh={speedKmh}
        onSelectSpeed={(s) => {
          if (drive.active) stopDrive();
          setSpeedKmh(s);
        }}
        payload={payload}
        telemetry={telemetry}
        optimization={optimization}
        loading={loading}
        onReplayApproach={() => setApproachTrigger((n) => n + 1)}
        onOpenProof={() => setProofOpen(true)}
        onInspectBottleneck={handleInspectBottleneck}
      />

      {/* Right Rail Flex Column: keeps HorizonSkylinePip + HairpinInspector strictly unclipped above TimelineDock */}
      <div className="pointer-events-none fixed bottom-[144px] right-4 top-4 z-30 hidden w-[320px] flex-col gap-2.5 sm:right-6 sm:top-5 sm:flex">
        <HorizonSkylinePip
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
          horizon={isPipBottleneck || selectedPoint ? horizon : null}
          onClose={() => setSelectedPointIndex(null)}
          onFlyHere={handleFlyToPoint}
          onInspectBottleneck={handleInspectBottleneck}
        />
      </div>

      {/* Mobile-only HairpinInspector drawer (below sm) */}
      <div className="sm:hidden">
        <HairpinInspector
          point={selectedPoint}
          payload={payload}
          currentMinutes={currentMinutes}
          isBottleneck={Boolean(
            selectedPoint && bottleneckPoint && selectedPoint.index === bottleneckPoint.index,
          )}
          horizon={isPipBottleneck || selectedPoint ? horizon : null}
          onClose={() => setSelectedPointIndex(null)}
          onFlyHere={handleFlyToPoint}
          onInspectBottleneck={handleInspectBottleneck}
        />
      </div>

      {/* Live Drive Simulator Intercept / Passage Banner (Flex-centered wrapper avoids Framer transform clash!) */}
      <div className="pointer-events-none fixed bottom-[144px] left-0 right-0 z-30 flex justify-center px-3 sm:bottom-[142px]">
        <AnimatePresence>
          {(drive.intercept || drive.completedClean) && (
            <motion.div
              key="drive-banner"
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.97 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className={`glass-obsidian pointer-events-auto flex max-w-[min(780px,calc(100vw-1.5rem))] flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-2xl border px-4 py-2 font-mono text-[10px] sm:rounded-full ${
                drive.intercept
                  ? 'border-freeze/55 shadow-[0_0_32px_rgba(238,91,44,0.28)]'
                  : 'border-sunlit/50 shadow-[0_0_32px_rgba(34,229,139,0.24)]'
              }`}
            >
              {drive.intercept ? (
                <>
                  <span className="inline-flex items-center gap-1.5 font-medium uppercase tracking-[0.08em] text-[#FFB49A]">
                    <AlertCircle className="h-3.5 w-3.5 text-freeze" />
                    Freeze Zone Intercept · KM {drive.intercept.km.toFixed(2)}
                  </span>
                  <span className="tabular text-bone/85">
                    Arrives {formatMinutesAsIst(drive.intercept.arriveMin)}
                    {drive.intercept.clearsAt
                      ? ` (shaded until ${drive.intercept.clearsAt})`
                      : ' (shaded all day)'}
                  </span>
                  {recommendedDepMin !== null && (
                    <button
                      type="button"
                      onClick={() => launchDrive(recommendedDepMin)}
                      className="inline-flex items-center gap-1 rounded-full border border-sunlit/45 bg-sunlit/15 px-2.5 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.06em] text-sunlit transition hover:bg-sunlit/25"
                    >
                      Re-run at {formatMinutesAsIst(recommendedDepMin)} IST
                      <ArrowRight className="h-2.5 w-2.5" />
                    </button>
                  )}
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5 font-medium uppercase tracking-[0.08em] text-sunlit">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    100% Sunlit Passage Confirmed
                  </span>
                  <span className="tabular text-bone/85">
                    Departed {formatMinutesAsIst(drive.departMin)} IST · {speedKmh} km/h
                  </span>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Honest Error Banner (if network / AWS fails) */}
      {error && (
        <div className="glass-obsidian fixed left-1/2 top-24 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-freeze/50 px-4 py-2.5 text-xs text-bone">
          <AlertCircle className="h-4 w-4 text-freeze" />
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadCorridor(corridorId, selectedDate)}
            className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2 py-1 font-mono text-[10px] hover:bg-white/20"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}

      {/* Subtle Loading Micro-Indicator when switching corridors/dates */}
      {loading && payload && (
        <div className="glass-pill fixed right-4 bottom-28 z-20 flex items-center gap-2 rounded-full px-3 py-1 font-mono text-[9px] uppercase tracking-[0.12em] text-ice sm:bottom-24 sm:right-6">
          <RefreshCw className="h-2.5 w-2.5 animate-spin" />
          Fetching AWS Data…
        </div>
      )}

      {/* Bottom Floating Kinetic Timeline Scrubber Dock */}
      <TimelineDock
        payload={payload}
        slotIndex={slotIndex}
        currentMinutes={currentMinutes}
        onScrubMinutes={handleScrubMinutes}
        isPlaying={isPlaying}
        onTogglePlay={() => {
          if (drive.active) stopDrive();
          setIsPlaying((p) => !p);
        }}
        isDriving={drive.active}
        onToggleDrive={handleToggleDrive}
        sunriseMin={sunriseMin}
        optimization={optimization}
        onSelectCamera={handleSelectCamera}
        activeCamera={cameraPreset.preset}
      />

      {/* AWS Cloud Proof & Scientific Scope Modal */}
      <AwsProofModal open={proofOpen} onClose={() => setProofOpen(false)} telemetry={telemetry} />
    </main>
  );
}

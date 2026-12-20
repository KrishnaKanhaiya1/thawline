'use client';

import { useEffect, useRef, useState } from 'react';
import { Car, Pause, Play, Square } from 'lucide-react';
import type { CorridorPayload } from '@/lib/schema';
import {
  countShadedAtSlot,
  type SpeedOptimizationResult,
} from '@/lib/solarClient';
import { formatMinutes12h, parseTimeToMinutes } from '@/lib/format';
import type { CameraPreset } from './MountainMap';

interface TimelineDockProps {
  payload: CorridorPayload | null;
  slotIndex: number;
  currentMinutes: number;
  onScrubMinutes: (minutes: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  isDriving: boolean;
  onToggleDrive: () => void;
  sunriseMin: number;
  optimization: SpeedOptimizationResult | null;
  onSelectCamera: (preset: CameraPreset) => void;
  activeCamera: CameraPreset;
}

const CHART_W = 500;
const CHART_H = 42;

export function TimelineDock({
  payload,
  slotIndex,
  currentMinutes,
  onScrubMinutes,
  isPlaying,
  onTogglePlay,
  isDriving,
  onToggleDrive,
  sunriseMin,
  optimization,
  onSelectCamera,
  activeCamera,
}: TimelineDockProps) {
  const startMin = 6 * 60 + 30; // 06:30 AM
  const endMin = 16 * 60 + 30; // 04:30 PM
  const spanMin = endMin - startMin;

  const minToPct = (m: number) => Math.max(0, Math.min(100, ((m - startMin) / spanMin) * 100));
  const minToX = (m: number) =>
    ((Math.max(startMin, Math.min(endMin, m)) - startMin) / spanMin) * CHART_W;

  let shadeAreaD = '';
  let shadeLineD = '';
  const isFreezeDay = payload?.weather.frostRisk === 'HIGH';
  const rawCount = payload ? countShadedAtSlot(payload, slotIndex).inShadeCount : 0;

  // Snap immediately on corridor switch (never lag stale count from previous corridor!)
  const [displayCount, setDisplayCount] = useState(rawCount);
  const prevCorridorRef = useRef<string | null>(null);
  useEffect(() => {
    const id = payload?.corridorId ?? null;
    if (prevCorridorRef.current !== id) {
      prevCorridorRef.current = id;
      setDisplayCount(rawCount);
      return;
    }
    setDisplayCount(rawCount);
  }, [rawCount, payload?.corridorId]);

  if (payload && payload.points.length > 1) {
    const pts: string[] = [];
    const totalKm = Math.max(0.01, payload.points[payload.points.length - 1]?.km ?? 1);
    for (let s = 0; s < payload.timeSlots.length; s++) {
      const m = parseTimeToMinutes(payload.timeSlots[s]!);
      if (m < startMin || m > endMin) continue;
      // Distance-weighted (km) shaded ratio so clustered hairpin vertices don't skew profile
      let shadedKm = 0;
      for (let i = 1; i < payload.points.length; i++) {
        const a = payload.points[i - 1]!;
        const b = payload.points[i]!;
        const segKm = Math.max(0, b.km - a.km);
        const aLit = a.sunlitMask[s] === '1';
        const bLit = b.sunlitMask[s] === '1';
        if (!aLit && !bLit) shadedKm += segKm;
        else if (!aLit || !bLit) shadedKm += segKm * 0.5;
      }
      pts.push(`${minToX(m).toFixed(1)},${(CHART_H - 4 - (shadedKm / totalKm) * (CHART_H - 10)).toFixed(1)}`);
    }
    if (pts.length > 1) {
      shadeLineD = `M ${pts.join(' L ')}`;
      shadeAreaD = `M 0,${CHART_H - 4} L ${pts.join(' L ')} L ${CHART_W},${CHART_H - 4} Z`;
    }
  }

  const leaveMin = optimization?.recommendedDepartureMin ?? null;
  const currentPct = minToPct(currentMinutes);
  const pillPct = Math.max(12, Math.min(88, currentPct));
  const currentTime12 = formatMinutes12h(currentMinutes);
  const allSunlit = rawCount === 0 && (payload?.points.length ?? 0) > 0;

  // ± 8 min golden uncertainty band flanking Leave marker
  const bandLeftPct = leaveMin !== null ? minToPct(leaveMin - 8) : 0;
  const bandWidthPct =
    leaveMin !== null ? Math.max(0.8, minToPct(leaveMin + 8) - bandLeftPct) : 0;

  const cameraButtons: Array<{ id: CameraPreset; label: string }> = [
    { id: 'valley', label: 'Valley' },
    { id: 'orbit', label: 'Orbit' },
    { id: '2d', label: '2D' },
  ];

  return (
    <footer
      aria-label="Sunrise playback and test drive controls"
      className="pointer-events-none fixed bottom-4 left-0 right-0 z-30 flex justify-center px-4 sm:bottom-5"
    >
      <div className="alpine-glass pointer-events-auto flex w-full max-w-[850px] flex-col gap-2 rounded-2xl px-4 py-3 sm:px-5 sm:py-3">
        {/* Top bar: compact color-blind legend + key horizon ticks */}
        <div className="hidden items-center justify-between text-[12px] text-slate-200 sm:flex">
          <div className="flex items-center gap-3.5">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-ice shadow-[0_0_8px_rgba(56,212,255,0.75)]" />
              Icy shade
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-slateShade" />
              Warm shade
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sun shadow-[0_0_8px_rgba(255,176,32,0.75)]" />
              Sunlit
            </span>
          </div>

          <div className="flex items-center gap-3 text-slate-300">
            <span>Sunrise {formatMinutes12h(sunriseMin)}</span>
            {isFreezeDay && leaveMin !== null && (
              <span className="tabular font-medium text-sun">
                Leave {formatMinutes12h(leaveMin)} ± 8m
              </span>
            )}
          </div>
        </div>

        {/* Main control row */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-4">
          {/* Left: Play Sunrise + Stationary Test Drive Pill */}
          <div className="flex items-center gap-2.5 sm:shrink-0">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause sunrise sweep' : 'Play sunrise sweep'}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full border transition ${
                isPlaying
                  ? 'border-sun bg-sun text-slate-950 shadow-[0_0_20px_rgba(255,176,32,0.5)]'
                  : 'border-white/20 bg-white text-slate-950 hover:bg-amber-100'
              }`}
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={onToggleDrive}
              className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[13px] font-medium transition ${
                isDriving
                  ? 'border-ice/70 bg-ice/20 text-white shadow-[0_0_20px_rgba(56,212,255,0.3)]'
                  : 'border-white/20 bg-white/[0.08] text-white hover:bg-white/[0.16]'
              }`}
            >
              {isDriving ? (
                <Square className="h-3.5 w-3.5 text-ice" />
              ) : (
                <Car className="h-4 w-4 text-ice" />
              )}
              <span>{isDriving ? 'Stop Drive' : 'Test Drive'}</span>
            </button>

            {/* Mobile live time */}
            <span className="tabular ml-auto font-display text-[15px] font-semibold text-white sm:hidden">
              {currentTime12}
            </span>
          </div>

          {/* Center scrubber with luminous orb thumb + tracking time pill + ±8m band */}
          <div className="flex flex-1 flex-col gap-1">
            {/* Tracking time pill positioned cleanly above the moving thumb */}
            <div className="relative hidden h-[22px] w-full sm:block">
              <span
                className="tabular pointer-events-none absolute top-0 -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-2.5 py-0.5 font-display text-[12px] font-semibold leading-tight text-slate-950 shadow-sm transition-[left] duration-75"
                style={{ left: `${pillPct}%` }}
              >
                {currentTime12} IST
              </span>
            </div>

            <div className="relative h-[42px] w-full rounded-lg border border-white/15 bg-[#081322]/90">
              <svg
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                preserveAspectRatio="none"
                className="pointer-events-none block h-full w-full overflow-hidden rounded-lg"
                aria-hidden
              >
                <defs>
                  <linearGradient id="alpineShadeGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop
                      offset="0%"
                      stopColor={isFreezeDay ? '#38D4FF' : '#94A3B8'}
                      stopOpacity="0.6"
                    />
                    <stop
                      offset="45%"
                      stopColor={isFreezeDay ? '#0EA5E9' : '#64748B'}
                      stopOpacity="0.45"
                    />
                    <stop offset="100%" stopColor="#FFB020" stopOpacity="0.28" />
                  </linearGradient>
                </defs>

                {shadeAreaD && <path d={shadeAreaD} fill="url(#alpineShadeGrad)" />}
                {shadeLineD && (
                  <path
                    d={shadeLineD}
                    fill="none"
                    stroke={isFreezeDay ? '#38D4FF' : '#CBD5E1'}
                    strokeWidth="2"
                  />
                )}

                <line
                  x1={0}
                  y1={CHART_H - 4}
                  x2={CHART_W}
                  y2={CHART_H - 4}
                  stroke="#FFB020"
                  strokeOpacity="0.5"
                  strokeWidth="1.5"
                />
              </svg>

              {/* Subtle golden ± 8 min uncertainty band flanking Leave marker */}
              {isFreezeDay && leaveMin !== null && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute bottom-0 top-0 bg-sun/20"
                  style={{ left: `${bandLeftPct}%`, width: `${bandWidthPct}%` }}
                />
              )}

              {/* Sunrise & Leave hairline ticks */}
              <div
                className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-white/40"
                style={{ left: `${minToPct(sunriseMin)}%` }}
              />
              {isFreezeDay && leaveMin !== null && (
                <div
                  className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-sun"
                  style={{ left: `${minToPct(leaveMin)}%` }}
                />
              )}

              {/* Progress wash */}
              <div
                className="pointer-events-none absolute bottom-0 left-0 top-0 rounded-l-lg bg-white/[0.06]"
                style={{ width: `${currentPct}%` }}
              />

              {/* Real luminous scrub thumb (14px crisp white-gold orb + ring halo) */}
              <div
                aria-hidden
                className="pointer-events-none absolute bottom-0 top-0 -translate-x-1/2"
                style={{ left: `${currentPct}%` }}
              >
                <div className="h-full w-[2px] bg-white/75" />
                <div className="absolute left-1/2 top-1/2 h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sun bg-white shadow-[0_0_14px_rgba(255,176,32,0.85),0_0_0_4px_rgba(255,255,255,0.22)]" />
              </div>

              {/* Accessible invisible native range overlay */}
              <input
                type="range"
                aria-label="Choose time of day in IST"
                min={startMin}
                max={endMin}
                step={1}
                value={Math.max(startMin, Math.min(endMin, currentMinutes))}
                onChange={(e) => onScrubMinutes(Number(e.target.value))}
                className="absolute inset-0 z-10 h-full w-full cursor-ew-resize opacity-0"
              />
            </div>

            <div className="flex items-center justify-between text-[12px] text-slate-300">
              <span className="tabular font-mono">6:30 AM</span>
              <span className="hidden sm:inline">Shaded road profile</span>
              <span className="tabular font-mono">4:30 PM</span>
            </div>
          </div>

          {/* Right: Shade Counter + 3 Camera Pills */}
          <div className="flex items-center justify-between gap-3 sm:shrink-0 sm:flex-col sm:items-end sm:gap-1.5">
            <div className="flex items-baseline gap-1.5 text-[13px] text-slate-200">
              <span
                className={`tabular font-mono text-[15px] font-semibold ${
                  allSunlit ? 'text-sun' : isFreezeDay ? 'text-ice' : 'text-slate-100'
                }`}
              >
                {displayCount} / {payload?.points.length ?? 0}
              </span>
              <span>{allSunlit ? 'all sunlit' : 'in shade'}</span>
            </div>

            <div
              role="group"
              aria-label="Map camera view"
              className="flex items-center rounded-xl border border-white/15 bg-black/25 p-0.5"
            >
              {cameraButtons.map((btn) => {
                const active = activeCamera === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => onSelectCamera(btn.id)}
                    className={`rounded-lg px-2.5 py-1 text-[12px] font-medium transition ${
                      active ? 'bg-white text-slate-950' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}

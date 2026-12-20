'use client';

import { Car, Pause, Play, Square } from 'lucide-react';
import type { CorridorPayload } from '@/lib/schema';
import type { SpeedOptimizationResult } from '@/lib/solarClient';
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
const CHART_H = 44;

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
  const minToX = (m: number) => ((Math.max(startMin, Math.min(endMin, m)) - startMin) / spanMin) * CHART_W;

  let shadeAreaD = '';
  let shadeLineD = '';
  let inShadeCount = 0;
  const isFreezeDay = payload?.weather.frostRisk === 'HIGH';

  if (payload && payload.points.length > 1) {
    const pts: string[] = [];
    const total = payload.points.length;
    for (let s = 0; s < payload.timeSlots.length; s++) {
      const m = parseTimeToMinutes(payload.timeSlots[s]!);
      if (m < startMin || m > endMin) continue;
      let shaded = 0;
      for (const p of payload.points) {
        if (p.sunlitMask[s] !== '1') shaded++;
      }
      const x = minToX(m);
      const y = CHART_H - 4 - (shaded / total) * (CHART_H - 10);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    if (pts.length > 1) {
      shadeLineD = `M ${pts.join(' L ')}`;
      shadeAreaD = `M 0,${CHART_H - 4} L ${pts.join(' L ')} L ${CHART_W},${CHART_H - 4} Z`;
    }
    for (const p of payload.points) {
      if (p.sunlitMask[slotIndex] !== '1') inShadeCount++;
    }
  }

  const leaveMin = optimization?.recommendedDepartureMin ?? null;
  const currentPct = minToPct(currentMinutes);
  const currentTime12 = formatMinutes12h(currentMinutes);
  const allSunlit = inShadeCount === 0 && (payload?.points.length ?? 0) > 0;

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
      <div className="alpine-glass pointer-events-auto flex w-full max-w-[820px] flex-col gap-3 rounded-2xl px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5 sm:py-3.5">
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

          {/* Mobile current time */}
          <span className="tabular ml-auto font-display text-[15px] font-semibold text-white sm:hidden">
            {currentTime12}
          </span>
        </div>

        {/* Center Timeline: Ice-Blue -> Solar-Gold Area Bar */}
        <div className="flex flex-1 flex-col gap-1.5">
          {/* Top label row: non-overlapping Sunrise / Current Time / Leave */}
          <div className="relative hidden h-[22px] w-full sm:block">
            <span
              className="pointer-events-none absolute top-0.5 inline-flex -translate-x-1/2 items-center text-[12px] font-medium text-slate-300"
              style={{ left: `${Math.max(8, Math.min(30, minToPct(sunriseMin)))}%` }}
            >
              Sunrise
            </span>
            <span className="tabular pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 rounded-full bg-white/10 px-2.5 py-0.5 font-display text-[14px] font-semibold leading-none text-white">
              {currentTime12} IST
            </span>
            {isFreezeDay && leaveMin !== null && (
              <span
                className="tabular pointer-events-none absolute right-0 top-0.5 inline-flex whitespace-nowrap text-[12px] font-medium text-sun"
              >
                Leave {formatMinutes12h(leaveMin).replace(' AM', '').replace(' PM', '')}
              </span>
            )}
          </div>

          <div className="relative h-[40px] w-full overflow-hidden rounded-lg border border-white/15 bg-[#081322]/90">
            <svg
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              preserveAspectRatio="none"
              className="pointer-events-none block h-full w-full"
              aria-hidden
            >
              <defs>
                <linearGradient id="alpineShadeGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor={isFreezeDay ? '#38D4FF' : '#94A3B8'} stopOpacity="0.6" />
                  <stop offset="45%" stopColor={isFreezeDay ? '#0EA5E9' : '#64748B'} stopOpacity="0.45" />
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

            {/* Hairline vertical ticks */}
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
              className="pointer-events-none absolute bottom-0 left-0 top-0 bg-white/[0.06]"
              style={{ width: `${currentPct}%` }}
            />

            <input
              type="range"
              aria-label="Choose time of day in IST"
              min={startMin}
              max={endMin}
              step={1}
              value={Math.max(startMin, Math.min(endMin, currentMinutes))}
              onChange={(e) => onScrubMinutes(Number(e.target.value))}
              className="alpine-range relative z-10"
            />
          </div>

          <div className="flex items-center justify-between text-[12px] text-slate-300">
            <span className="tabular font-mono">6:30 AM</span>
            <span className="hidden sm:inline">Shaded road profile</span>
            <span className="tabular font-mono">4:30 PM</span>
          </div>
        </div>

        {/* Right: Shade Counter + 3 Camera Pills */}
        <div className="flex items-center justify-between gap-3 sm:shrink-0 sm:flex-col sm:items-end sm:gap-2">
          <div className="flex items-baseline gap-1.5 text-[13px] text-slate-200">
            <span
              className={`tabular font-mono text-[15px] font-semibold ${
                allSunlit ? 'text-sun' : isFreezeDay ? 'text-ice' : 'text-slate-100'
              }`}
            >
              {inShadeCount} / {payload?.points.length ?? 0}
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
    </footer>
  );
}

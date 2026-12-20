'use client';

import { Car, Compass, Mountain, Orbit, Pause, Play, Square, Layers } from 'lucide-react';
import type { CorridorPayload } from '@/lib/schema';
import type { SpeedOptimizationResult } from '@/lib/solarClient';
import { formatMinutesAsIst, parseTimeToMinutes } from '@/lib/format';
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

const CHART_W = 540;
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
  const startMin = parseTimeToMinutes(payload?.timeSlots[0] ?? '06:00');
  const endMin = parseTimeToMinutes(
    payload?.timeSlots[payload.timeSlots.length - 1] ?? '16:30',
  );
  const spanMin = Math.max(1, endMin - startMin);

  const minToPct = (m: number) => Math.max(0, Math.min(100, ((m - startMin) / spanMin) * 100));
  const minToX = (m: number) => ((m - startMin) / spanMin) * CHART_W;

  // Build luminous multi-layer SVG area profile: % of corridor in freeze-risk shadow across the day
  let freezeAreaD = '';
  let freezeLineD = '';
  let elevLineD = '';
  let shadedFreezeCount = 0;

  if (payload && payload.points.length > 1 && payload.timeSlots.length > 1) {
    const freezePts: string[] = [];
    const totalPts = payload.points.length;
    for (let s = 0; s < payload.timeSlots.length; s++) {
      const m = parseTimeToMinutes(payload.timeSlots[s]!);
      let frozen = 0;
      for (const p of payload.points) {
        if (p.sunlitMask[s] !== '1' && p.freezeRisk) frozen++;
      }
      const ratio = frozen / totalPts;
      const x = minToX(m);
      const y = CHART_H - 6 - ratio * (CHART_H - 14);
      freezePts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    freezeLineD = `M ${freezePts.join(' L ')}`;
    freezeAreaD = `M 0,${CHART_H - 6} L ${freezePts.join(' L ')} L ${CHART_W},${CHART_H - 6} Z`;

    // Corridor elevation contour drawn subtly beneath the freeze shadow curve
    let minE = Infinity;
    let maxE = -Infinity;
    for (const p of payload.points) {
      if (p.elevationM < minE) minE = p.elevationM;
      if (p.elevationM > maxE) maxE = p.elevationM;
    }
    const eSpan = Math.max(10, maxE - minE);
    const ePts = payload.points.map((p, idx) => {
      const x = (idx / (payload.points.length - 1)) * CHART_W;
      const y = CHART_H - 6 - ((p.elevationM - minE) / eSpan) * (CHART_H - 20);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    elevLineD = `M ${ePts.join(' L ')}`;

    for (const p of payload.points) {
      if (p.sunlitMask[slotIndex] !== '1') shadedFreezeCount++;
    }
  }

  const currentPct = minToPct(currentMinutes);
  const depMin = optimization?.recommendedDepartureMin ?? null;
  const clearMin = optimization?.lastBendClearsMin ?? null;
  const currentTimeStr = formatMinutesAsIst(currentMinutes);

  const cameraButtons: Array<{ id: CameraPreset; label: string; icon: typeof Compass }> = [
    { id: 'valley', label: 'Valley', icon: Mountain },
    { id: 'orbit', label: 'Orbit', icon: Orbit },
    { id: 'bottleneck', label: 'Bend', icon: Compass },
    { id: 'ridge2d', label: '2D', icon: Layers },
  ];

  return (
    <div className="pointer-events-none fixed bottom-4 left-0 right-0 z-30 flex justify-center px-3 sm:bottom-5 sm:px-6">
      <div className="glass-obsidian pointer-events-auto flex w-full max-w-[940px] flex-col gap-2 rounded-2xl px-3 py-2.5 sm:flex-row sm:items-center sm:gap-4 sm:px-4 sm:py-2.5">
        {/* Left: Sunrise Sweep Play + Drive Sim */}
        <div className="flex items-center gap-2 sm:shrink-0">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause sunrise sweep' : 'Play sunrise sweep'}
            title="Play sunrise sweep (Space)"
            className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition ${
              isPlaying
                ? 'border-ice/60 bg-ice/20 text-bone shadow-[0_0_18px_rgba(56,232,255,0.3)]'
                : 'border-white/15 bg-white/[0.06] text-bone hover:border-ice/40 hover:bg-ice/10'
            }`}
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onToggleDrive}
            title={`Simulate drive departing ${currentTimeStr} IST`}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 font-mono text-[10px] uppercase tracking-[0.08em] transition ${
              isDriving
                ? 'border-freeze/60 bg-freeze/20 text-[#FFD6C4] shadow-[0_0_18px_rgba(238,91,44,0.28)]'
                : 'border-white/12 bg-white/[0.05] text-bone/90 hover:border-ice/40 hover:text-bone'
            }`}
          >
            {isDriving ? <Square className="h-3 w-3" /> : <Car className="h-3.5 w-3.5 text-ice" />}
            <span>{isDriving ? 'Stop' : `Drive ${currentTimeStr}`}</span>
          </button>

          {/* Compact mobile clock readout */}
          <div className="ml-auto flex items-baseline gap-1 sm:hidden">
            <span className="tabular font-display text-lg font-medium text-bone">
              {currentTimeStr}
            </span>
            <span className="font-mono text-[9px] text-telemetry">IST</span>
          </div>
        </div>

        {/* Center: Dedicated 3-Band Non-Overlapping Timeline Scrubber */}
        <div className="relative flex-1 pt-1 sm:pt-0">
          {/* Upper dedicated label track (RISE + DEP HH:MM — >= 10px clear gap above SVG curve) */}
          <div className="relative mb-1.5 h-[14px] w-full font-mono text-[8px] uppercase tracking-[0.08em]">
            <span
              className="pointer-events-none absolute top-0 -translate-x-1/2 whitespace-nowrap text-shaded/95"
              style={{ left: `${Math.max(4, Math.min(92, minToPct(sunriseMin)))}%` }}
            >
              Rise
            </span>
            {depMin !== null && payload?.weather.frostRisk === 'HIGH' && (
              <span
                className="pointer-events-none absolute top-0 -translate-x-1/2 whitespace-nowrap font-medium text-sunlit"
                style={{ left: `${Math.max(14, Math.min(86, minToPct(depMin)))}%` }}
              >
                Dep {formatMinutesAsIst(depMin)}
              </span>
            )}
            <span className="tabular pointer-events-none absolute right-0 top-0 hidden text-ice/95 sm:inline">
              {currentTimeStr} IST
            </span>
          </div>

          <div className="relative h-[44px] w-full overflow-hidden rounded-lg border border-white/[0.08] bg-[#04060A]/88">
            <svg
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              preserveAspectRatio="none"
              className="pointer-events-none block h-full w-full"
              aria-hidden
            >
              <defs>
                <linearGradient id="freezeDockFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#EE5B2C" stopOpacity="0.48" />
                  <stop offset="100%" stopColor="#C52C20" stopOpacity="0.06" />
                </linearGradient>
              </defs>

              {/* Corridor terrain elevation contour */}
              {elevLineD && (
                <path
                  d={elevLineD}
                  fill="none"
                  stroke="rgba(138,150,163,0.32)"
                  strokeWidth="1.2"
                  strokeDasharray="2 2"
                />
              )}

              {/* Freeze-risk shadow percentage curve */}
              {freezeAreaD && <path d={freezeAreaD} fill="url(#freezeDockFill)" />}
              {freezeLineD && (
                <path
                  d={freezeLineD}
                  fill="none"
                  stroke="rgba(238,91,44,0.9)"
                  strokeWidth="1.4"
                />
              )}

              {/* Subtle lit baseline */}
              <line
                x1={0}
                y1={CHART_H - 6}
                x2={CHART_W}
                y2={CHART_H - 6}
                stroke="rgba(34,229,139,0.3)"
                strokeWidth="1"
              />
            </svg>

            {/* Pure hairline vertical markers (zero text colliding with curves) */}
            <div
              className="pointer-events-none absolute bottom-0 top-0 w-px bg-shaded/65"
              style={{ left: `${minToPct(sunriseMin)}%` }}
              title={`Sunrise ${formatMinutesAsIst(sunriseMin)}`}
            />

            {depMin !== null && payload?.weather.frostRisk === 'HIGH' && (
              <div
                className="pointer-events-none absolute bottom-0 top-0 w-px bg-sunlit/85"
                style={{ left: `${minToPct(depMin)}%` }}
                title={`Recommended Departure ${formatMinutesAsIst(depMin)}`}
              />
            )}

            {clearMin !== null && payload?.weather.frostRisk === 'HIGH' && (
              <div
                className="pointer-events-none absolute bottom-0 top-0 w-px bg-white/45"
                style={{ left: `${minToPct(clearMin)}%` }}
                title={`Last Bend Clears ${formatMinutesAsIst(clearMin)}`}
              />
            )}

            {/* Illuminated progress wash left of playhead */}
            <div
              className="pointer-events-none absolute bottom-0 left-0 top-0 border-r border-ice/45 bg-ice/[0.05]"
              style={{ width: `${currentPct}%` }}
            />

            {/* Native accessible hairline range slider */}
            <input
              type="range"
              aria-label="Time of day in IST"
              min={startMin}
              max={endMin}
              step={1}
              value={currentMinutes}
              onChange={(e) => onScrubMinutes(Number(e.target.value))}
              className="timeline-range relative z-10"
            />
          </div>

          {/* Lower dedicated label track (06:00, CLEAR, 16:30 — completely clear of SVG baseline) */}
          <div className="relative mt-1.5 h-[13px] w-full font-mono text-[8px] uppercase tracking-[0.06em] text-telemetry">
            <span className="tabular pointer-events-none absolute left-0 top-0">06:00</span>
            {clearMin !== null && payload?.weather.frostRisk === 'HIGH' && (
              <span
                className="tabular pointer-events-none absolute top-0 -translate-x-1/2 whitespace-nowrap text-bone/85"
                style={{ left: `${Math.max(16, Math.min(84, minToPct(clearMin)))}%` }}
              >
                Clear {formatMinutesAsIst(clearMin)}
              </span>
            )}
            <span className="tabular pointer-events-none absolute right-0 top-0">16:30</span>
          </div>
        </div>

        {/* Right: Shaded counter + 4 Cinematic Camera Presets */}
        <div className="flex items-center justify-between gap-3 sm:shrink-0 sm:justify-end">
          <div className="flex flex-col items-start sm:items-end">
            <span className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-telemetry">
              In Shade
            </span>
            <div className="flex items-baseline gap-1">
              <span
                className={`tabular font-display text-xl font-medium leading-none ${
                  shadedFreezeCount > 0 && payload?.weather.frostRisk === 'HIGH'
                    ? 'text-freeze'
                    : 'text-sunlit'
                }`}
              >
                {shadedFreezeCount}
              </span>
              <span className="tabular font-mono text-[9.5px] text-telemetry">
                /{payload?.points.length ?? 0}
              </span>
            </div>
          </div>

          <div
            className="flex items-center gap-0.5 rounded-full border border-white/[0.08] bg-white/[0.03] p-0.5"
            role="group"
            aria-label="3D camera presets"
          >
            {cameraButtons.map((btn) => {
              const Icon = btn.icon;
              const active = activeCamera === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => onSelectCamera(btn.id)}
                  title={`${btn.label} camera`}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-1 font-mono text-[9px] uppercase tracking-[0.06em] transition ${
                    active
                      ? 'bg-white/12 text-bone shadow-[inset_0_0_0_1px_rgba(255,255,255,0.2)]'
                      : 'text-telemetry hover:text-bone'
                  }`}
                >
                  <Icon className="h-2.5 w-2.5" />
                  <span className="hidden md:inline">{btn.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

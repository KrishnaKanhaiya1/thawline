'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { CloudSnow, Compass, Mountain, Sun, Target, X } from 'lucide-react';
import type { CorridorPayload, CorridorPoint } from '@/lib/schema';
import type { HorizonResult } from '@/lib/clientHorizon';
import { computePointMorningShadeHours, isPointSunlitAtMinutes } from '@/lib/solarClient';

interface HairpinInspectorProps {
  point: CorridorPoint | null;
  payload: CorridorPayload | null;
  currentMinutes: number;
  isBottleneck: boolean;
  horizon: HorizonResult | null;
  onClose: () => void;
  onFlyHere: (point: CorridorPoint) => void;
  onInspectBottleneck: () => void;
}

export function HairpinInspector({
  point,
  payload,
  currentMinutes,
  isBottleneck,
  horizon,
  onClose,
  onFlyHere,
  onInspectBottleneck,
}: HairpinInspectorProps) {
  return (
    <AnimatePresence>
      {point && payload && (
        <motion.aside
          key="inspector"
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 24 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          aria-label="Hairpin bend telemetry inspector"
          className="glass-obsidian thin-scroll pointer-events-auto fixed bottom-[188px] right-4 z-30 max-h-[54vh] w-[min(320px,calc(100vw-2rem))] overflow-y-auto rounded-2xl p-3 sm:static sm:min-h-0 sm:max-h-none sm:w-full sm:flex-1 sm:p-3"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-ice shadow-[0_0_8px_#38E8FF]" />
                <span className="font-mono text-[8.5px] uppercase tracking-[0.15em] text-ice">
                  {isBottleneck ? 'Critical Bottleneck Bend' : `Sample Point #${point.index}`}
                </span>
              </div>
              <h2 className="mt-0.5 font-display text-lg font-medium tracking-tight text-bone">
                KM {point.km.toFixed(2)}{' '}
                <span className="tabular text-xs font-normal text-telemetry">
                  · {Math.round(point.elevationM).toLocaleString()} m
                </span>
              </h2>
              <p className="tabular font-mono text-[9px] text-telemetry">
                {point.lat.toFixed(5)}°N, {point.lon.toFixed(5)}°E
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="rounded-full border border-white/10 bg-white/[0.04] p-1 text-telemetry transition hover:border-white/25 hover:text-bone"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Current state badge */}
          {(() => {
            const sunlitNow = isPointSunlitAtMinutes(point, payload.timeSlots, currentMinutes);
            const stateLabel = sunlitNow
              ? 'Direct Sunlight'
              : point.freezeRisk
                ? 'Shaded · Freeze Risk'
                : 'Shaded · Above Freeze';
            return (
              <div
                className={`mt-2 flex items-center gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.1em] ${
                  sunlitNow
                    ? 'border-sunlit/35 bg-sunlit/10 text-sunlit'
                    : point.freezeRisk
                      ? 'border-freeze/45 bg-freeze/12 text-[#FFB49A]'
                      : 'border-shaded/40 bg-shaded/10 text-shaded'
                }`}
              >
                {sunlitNow ? (
                  <Sun className="h-3 w-3 shrink-0" />
                ) : (
                  <CloudSnow className="h-3 w-3 shrink-0" />
                )}
                <span>{stateLabel}</span>
              </div>
            );
          })()}

          {/* Solar Metrics Grid */}
          <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono">
            <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
              <div className="text-[8px] uppercase tracking-[0.1em] text-telemetry">
                First Direct Sun
              </div>
              <div className="tabular mt-0.5 text-xs font-medium text-bone">
                {point.firstSun ?? 'Never'}
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
              <div className="text-[8px] uppercase tracking-[0.1em] text-telemetry">
                Last Direct Sun
              </div>
              <div className="tabular mt-0.5 text-xs font-medium text-bone">
                {point.lastSun ?? '—'}
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
              <div className="text-[8px] uppercase tracking-[0.1em] text-telemetry">
                Morning Shade
              </div>
              <div className="tabular mt-0.5 text-xs font-medium text-bone">
                {computePointMorningShadeHours(point, payload.timeSlots).toFixed(1)} h
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
              <div className="text-[8px] uppercase tracking-[0.1em] text-telemetry">
                Max Blocking Ridge
              </div>
              <div className="tabular mt-0.5 text-xs font-medium text-bone">
                {typeof point.maxRidgeDeg === 'number'
                  ? `${point.maxRidgeDeg.toFixed(1)}°`
                  : horizon
                    ? `${horizon.eastPeakDeg.toFixed(1)}°`
                    : '—'}
              </div>
            </div>
          </div>

          {/* Per-bend Daylight Strip (06:00 -> 16:30) */}
          <div className="mt-2">
            <div className="mb-1 flex items-center justify-between font-mono text-[8px] uppercase tracking-[0.1em] text-telemetry">
              <span>Bend Daylight Window</span>
              <span className="tabular">06:00 — 16:30</span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-sm border border-white/10">
              {point.sunlitMask.split('').map((bit, i) => (
                <div
                  key={i}
                  className="h-full flex-1"
                  style={{
                    backgroundColor:
                      bit === '1'
                        ? '#22E58B'
                        : point.freezeRisk
                          ? '#EE5B2C'
                          : '#F8A94F',
                    opacity: bit === '1' ? 0.85 : 0.72,
                  }}
                />
              ))}
            </div>
          </div>

          {/* Deterministic Weather Rule Breakdown */}
          <div className="mt-2 rounded-lg border border-white/[0.07] bg-white/[0.025] p-2">
            <div className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-[0.1em] text-telemetry">
              <Mountain className="h-2.5 w-2.5 text-ice" />
              Overnight Freeze Rule (Open-Meteo)
            </div>
            <div className="mt-1 grid grid-cols-3 gap-1 font-mono text-[9.5px]">
              <div>
                <div className="text-[7.5px] text-telemetry">Min T</div>
                <div className="tabular text-bone">
                  {payload.weather.overnightMinTempC.toFixed(1)}°C
                </div>
              </div>
              <div>
                <div className="text-[7.5px] text-telemetry">Dew Pt</div>
                <div className="tabular text-bone">
                  {typeof payload.weather.dewPointMinC === 'number'
                    ? `${payload.weather.dewPointMinC.toFixed(1)}°C`
                    : 'n/a'}
                </div>
              </div>
              <div>
                <div className="text-[7.5px] text-telemetry">Precip</div>
                <div className="tabular text-bone">{payload.weather.precipMm.toFixed(1)} mm</div>
              </div>
            </div>
            <p className="mt-1 text-[9.5px] leading-snug text-telemetry">
              <span className="text-bone">HIGH</span> when min ≤ 1.0°C, or ≤ 2.5°C with &gt; 0.2 mm
              precip ({payload.weather.frostRisk}).
            </p>
          </div>

          {/* Action buttons */}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => onFlyHere(point)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-ice/40 bg-ice/12 px-2.5 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-bone transition hover:bg-ice/20"
            >
              <Compass className="h-3 w-3 text-ice" />
              Fly Here
            </button>
            {!isBottleneck && (
              <button
                type="button"
                onClick={onInspectBottleneck}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-freeze/35 bg-freeze/10 px-2.5 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#FFB49A] transition hover:bg-freeze/18"
              >
                <Target className="h-3 w-3" />
                Bottleneck
              </button>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

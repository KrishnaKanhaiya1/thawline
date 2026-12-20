'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Compass, Snowflake, Sun, X } from 'lucide-react';
import type { CorridorPayload, CorridorPoint } from '@/lib/schema';
import type { HorizonResult } from '@/lib/clientHorizon';
import { computePointMorningShadeHours, isPointSunlitAtMinutes } from '@/lib/solarClient';
import { formatHhmm12h } from '@/lib/format';

interface HairpinInspectorProps {
  point: CorridorPoint | null;
  payload: CorridorPayload | null;
  currentMinutes: number;
  isBottleneck: boolean;
  horizon: HorizonResult | null;
  onClose: () => void;
  onFlyHere: (point: CorridorPoint) => void;
}

export function HairpinInspector({
  point,
  payload,
  currentMinutes,
  isBottleneck,
  horizon,
  onClose,
  onFlyHere,
}: HairpinInspectorProps) {
  return (
    <AnimatePresence>
      {point && payload && (
        <motion.aside
          key="bend-inspector"
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 20 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          aria-label="Selected bend details"
          className="alpine-glass thin-scroll pointer-events-auto fixed bottom-[238px] right-4 z-30 max-h-[50vh] w-[min(288px,calc(100vw-32px))] overflow-y-auto rounded-2xl p-3 sm:static sm:min-h-0 sm:max-h-none sm:w-full sm:flex-1 sm:p-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-ice">
                {isBottleneck ? 'Last icy bend' : `Road bend #${point.index}`}
              </div>
              <h2 className="tabular font-display text-[19px] font-semibold leading-tight text-white">
                {point.km.toFixed(1)} km · {Math.round(point.elevationM).toLocaleString()} m
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close bend details"
              className="rounded-lg border border-white/15 bg-white/[0.06] p-1 text-slate-300 transition hover:bg-white/[0.14] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {(() => {
            const sunlitNow = isPointSunlitAtMinutes(point, payload.timeSlots, currentMinutes);
            return (
              <div
                className={`mt-2 flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[12px] font-medium ${
                  sunlitNow
                    ? 'border-sun/45 bg-sun/15 text-amber-100'
                    : point.freezeRisk
                      ? 'border-ice/45 bg-ice/15 text-[#E0F7FF]'
                      : 'border-slate-400/35 bg-slate-400/15 text-slate-100'
                }`}
              >
                {sunlitNow ? (
                  <Sun className="h-3.5 w-3.5 shrink-0 text-sun" />
                ) : (
                  <Snowflake className="h-3.5 w-3.5 shrink-0 text-ice" />
                )}
                <span>
                  {sunlitNow
                    ? 'Direct sun right now'
                    : point.freezeRisk
                      ? 'Icy shade right now'
                      : 'Cool shade (above freezing)'}
                </span>
              </div>
            );
          })()}

          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <div className="rounded-lg bg-white/[0.06] px-2.5 py-1">
              <div className="text-[12px] text-slate-300">First sun</div>
              <div className="tabular font-mono text-[13px] font-semibold text-white">
                {point.firstSun ? formatHhmm12h(point.firstSun) : 'Shaded'}
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.06] px-2.5 py-1">
              <div className="text-[12px] text-slate-300">Morning shade</div>
              <div className="tabular font-mono text-[13px] font-semibold text-white">
                {computePointMorningShadeHours(point, payload.timeSlots).toFixed(1)} h
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.06] px-2.5 py-1">
              <div className="text-[12px] text-slate-300">Last sun</div>
              <div className="tabular font-mono text-[13px] font-semibold text-white">
                {point.lastSun ? formatHhmm12h(point.lastSun) : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.06] px-2.5 py-1">
              <div className="text-[12px] text-slate-300">Ridge angle</div>
              <div className="tabular font-mono text-[13px] font-semibold text-white">
                {typeof point.maxRidgeDeg === 'number'
                  ? `${point.maxRidgeDeg.toFixed(1)}°`
                  : horizon
                    ? `${horizon.eastPeakDeg.toFixed(1)}°`
                    : '—'}
              </div>
            </div>
          </div>

          <div className="mt-2">
            <div className="mb-1 flex items-center justify-between text-[12px] text-slate-300">
              <span>Sunlight through day</span>
              <span className="tabular font-mono">6:30–4:30</span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-md border border-white/15">
              {point.sunlitMask.split('').map((bit, i) => (
                <div
                  key={i}
                  className="h-full flex-1"
                  style={{
                    backgroundColor:
                      bit === '1'
                        ? '#FFB020'
                        : point.freezeRisk
                          ? '#38D4FF'
                          : '#94A3B8',
                    opacity: bit === '1' ? 0.92 : 0.78,
                  }}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onFlyHere(point)}
            className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-950 transition hover:bg-slate-100"
          >
            <Compass className="h-4 w-4" />
            Center map on bend
          </button>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

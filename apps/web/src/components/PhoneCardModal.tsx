'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, MountainSnow, Snowflake, Sun, WifiOff, X } from 'lucide-react';
import type { CorridorMeta } from '@/lib/corridors';
import type { CorridorPayload, CorridorPoint } from '@/lib/schema';
import {
  simulateShadedBendsForDeparture,
  type SpeedOptimizationResult,
} from '@/lib/solarClient';
import { formatShortDate } from '@/lib/format';

interface PhoneCardModalProps {
  open: boolean;
  onClose: () => void;
  meta: CorridorMeta;
  payload: CorridorPayload | null;
  optimization: SpeedOptimizationResult | null;
  bottleneckPoint: CorridorPoint | null;
  selectedDate: string;
  speedKmh: number;
}

export function PhoneCardModal({
  open,
  onClose,
  meta,
  payload,
  optimization,
  bottleneckPoint,
  selectedDate,
  speedKmh,
}: PhoneCardModalProps) {
  const [copied, setCopied] = useState(false);

  const isFreezeDay = payload?.weather.frostRisk === 'HIGH';
  const minTempC = payload?.weather.overnightMinTempC ?? null;
  const severeFreeze = minTempC !== null && minTempC <= -3.0;
  const leave12 = optimization?.recommendedDeparture12 ?? null;
  const leaveMin = optimization?.recommendedDepartureMin ?? null;

  const earlySim = payload
    ? simulateShadedBendsForDeparture(payload, 6 * 60 + 40, speedKmh)
    : null;
  const lateSim = payload
    ? simulateShadedBendsForDeparture(
        payload,
        isFreezeDay && leaveMin !== null ? leaveMin : 10 * 60,
        speedKmh,
      )
    : null;

  const handleCopyShare = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('corridor', meta.id);
    url.searchParams.set('date', selectedDate);
    url.searchParams.set('speed', String(speedKmh));
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback safely
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="phone-card-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#060C16]/75 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="phone-card-title"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[390px] rounded-[34px] border-[6px] border-slate-800 bg-[#0B121E] p-5 shadow-[0_32px_90px_rgba(0,0,0,0.65)]"
          >
            {/* Phone top bar */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white">
                <MountainSnow className="h-5 w-5 text-sun" />
                <span className="font-display text-[16px] font-semibold">ThawLine</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close phone card"
                className="rounded-full border border-white/15 bg-white/[0.06] p-1.5 text-slate-300 transition hover:bg-white/[0.15] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-sun/40 bg-sun/15 px-3 py-1 text-[12px] font-medium text-amber-100">
              <WifiOff className="h-3.5 w-3.5 text-sun" />
              Offline cached · Works with no signal
            </div>

            <h2
              id="phone-card-title"
              className="mt-4 font-display text-[22px] font-semibold text-white"
            >
              {meta.routeLabel}
            </h2>
            <p className="text-[13px] text-slate-300">
              {formatShortDate(selectedDate)} · {speedKmh} km/h hill speed
            </p>

            {/* Big departure callout */}
            <div className="mt-4 rounded-2xl border border-white/12 bg-white/[0.06] p-4">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-slate-300">
                {isFreezeDay ? (
                  <Snowflake className="h-4 w-4 text-ice" />
                ) : (
                  <Sun className="h-4 w-4 text-sun" />
                )}
                <span>
                  {severeFreeze
                    ? `Severe freeze (${minTempC?.toFixed(1)}°C)`
                    : isFreezeDay
                      ? `Freeze risk (${minTempC?.toFixed(1)}°C overnight)`
                      : `Low freeze risk (${minTempC?.toFixed(1)}°C overnight)`}
                </span>
              </div>
              <div className="tabular mt-2 font-display text-[40px] font-semibold leading-none text-white">
                {isFreezeDay && leave12 ? `Leave ${leave12}` : 'Clear all day'}
              </div>
              {isFreezeDay && bottleneckPoint && optimization?.lastBendClears12 && (
                <p className="mt-2 text-[13px] text-slate-200">
                  Last icy bend at{' '}
                  <span className="font-mono text-white">KM {bottleneckPoint.km.toFixed(1)}</span>{' '}
                  clears around{' '}
                  <span className="font-mono text-white">
                    {optimization.lastBendClears12} ± 8 min
                  </span>
                  .
                </p>
              )}
            </div>

            {/* Before / After summary */}
            {earlySim && lateSim && (
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-ice/35 bg-ice/10 p-3">
                  <div className="text-[12px] text-slate-200">Leave 06:40 AM</div>
                  <div className="tabular mt-0.5 font-mono text-[15px] font-semibold text-ice">
                    {isFreezeDay
                      ? `${earlySim.icyCount} icy`
                      : `${earlySim.shadedCount} shaded`}
                  </div>
                </div>
                <div className="rounded-xl border border-sun/35 bg-sun/10 p-3">
                  <div className="text-[12px] text-slate-200">
                    {isFreezeDay && leave12 ? `Leave ${leave12}` : 'Leave 10:00 AM'}
                  </div>
                  <div className="tabular mt-0.5 font-mono text-[15px] font-semibold text-sun">
                    {isFreezeDay
                      ? lateSim.icyCount > 0 && (optimization?.alwaysShadedCount ?? 0) > 0
                        ? `${lateSim.icyCount} stays shaded`
                        : `${lateSim.icyCount} icy`
                      : `${lateSim.shadedCount} shaded`}
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleCopyShare}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-[14px] font-semibold text-slate-950 transition hover:bg-slate-100"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Share link copied' : 'Copy Share Link'}
            </button>
            <p className="mt-2.5 text-center text-[12px] text-slate-400">
              Saved on this device for patchy Himalayan networks.
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

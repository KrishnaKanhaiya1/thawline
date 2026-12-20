'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Loader2,
  MountainSnow,
  Play,
  ShieldCheck,
  Smartphone,
  Snowflake,
  Sun,
  WifiOff,
} from 'lucide-react';
import { CORRIDOR_LIST, type CorridorId, type CorridorMeta } from '@/lib/corridors';
import type { CorridorPayload, CorridorPoint, FetchTelemetry } from '@/lib/schema';
import {
  simulateDepartureEncounter,
  type SpeedOptimizationResult,
} from '@/lib/solarClient';
import { DEFAULT_SOLSTICE_DATE } from '@/lib/api';
import { formatMinutes12h, formatShortDate, todayIstIso } from '@/lib/format';

interface HeroDirectiveProps {
  corridorId: CorridorId;
  meta: CorridorMeta;
  onSelectCorridor: (id: CorridorId) => void;
  selectedDate: string;
  onSelectDate: (dateIso: string) => void;
  speedKmh: number;
  onSelectSpeed: (speed: number) => void;
  payload: CorridorPayload | null;
  telemetry: FetchTelemetry | null;
  optimization: SpeedOptimizationResult | null;
  bottleneckPoint: CorridorPoint | null;
  currentMinutes: number;
  currentClearableShadedCount: number;
  fetchingDate: boolean;
  onOpenPhoneCard: () => void;
  onOpenProof: () => void;
  onInspectBottleneck: () => void;
  onReplayIntro: () => void;
}

const SPEED_OPTIONS = [20, 25, 35, 45];
const EARLY_DEPART_MIN = 6 * 60 + 40; // 06:40 AM comparison baseline
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function HeroDirective({
  corridorId,
  meta,
  onSelectCorridor,
  selectedDate,
  onSelectDate,
  speedKmh,
  onSelectSpeed,
  payload,
  telemetry,
  optimization,
  bottleneckPoint,
  currentMinutes,
  currentClearableShadedCount,
  fetchingDate,
  onOpenPhoneCard,
  onOpenProof,
  onInspectBottleneck,
  onReplayIntro,
}: HeroDirectiveProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [settingsOpen]);

  const todayIso = todayIstIso();
  const isToday = selectedDate === todayIso;
  const isSolstice = selectedDate === DEFAULT_SOLSTICE_DATE;

  const isFreezeDay = payload?.weather.frostRisk === 'HIGH';
  const minTempC = payload?.weather.overnightMinTempC ?? null;
  const isSevereFreeze = minTempC !== null && minTempC <= -3.0;
  const totalKm = payload ? payload.points[payload.points.length - 1]?.km ?? 0 : 0;

  const leaveMin = optimization?.recommendedDepartureMin ?? null;
  const leave12 = optimization?.recommendedDeparture12 ?? null;
  const clears12 = optimization?.lastBendClears12 ?? null;

  // Strict contradiction-free status pill logic
  const isIceRiskNow =
    Boolean(isFreezeDay && leaveMin !== null && (currentMinutes < leaveMin || currentClearableShadedCount > 0));

  // Single source-of-truth Before / After comparison
  const earlySim = payload
    ? simulateDepartureEncounter(payload, EARLY_DEPART_MIN, speedKmh)
    : null;
  const lateSim = payload
    ? simulateDepartureEncounter(
        payload,
        isFreezeDay && leaveMin !== null ? leaveMin : 10 * 60,
        speedKmh,
      )
    : null;

  const arrivalAtBottleneck =
    bottleneckPoint && leaveMin !== null
      ? formatMinutes12h(leaveMin + (bottleneckPoint.km / Math.max(5, speedKmh)) * 60)
      : clears12;

  return (
    <section
      aria-label="Departure recommendation"
      className="alpine-glass pointer-events-auto fixed left-4 top-4 z-30 flex w-[min(356px,calc(100vw-32px))] flex-col gap-3 rounded-2xl p-4 sm:left-6 sm:top-5 sm:p-5"
    >
      {/* Header Row: Brand + 6-word subtitle + unified segmented utility pill */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sun/15 text-sun ring-1 ring-sun/30">
              <MountainSnow className="h-4 w-4" />
            </div>
            <span className="font-display text-[18px] font-semibold leading-none tracking-tight text-white">
              ThawLine
            </span>
          </div>
          <p className="mt-1.5 text-[12.5px] leading-tight text-slate-300">
            Himalayan winter road shade &amp; freeze map
          </p>
        </div>

        {/* Unified sleek segmented utility pill */}
        <div className="inline-flex shrink-0 items-center overflow-hidden rounded-lg border border-white/15 bg-white/[0.06]">
          <button
            type="button"
            onClick={onOpenPhoneCard}
            aria-label="Open driver phone card"
            className="inline-flex items-center gap-1 border-r border-white/12 px-2 py-1.5 text-[12px] font-medium text-slate-100 transition hover:bg-white/[0.12]"
          >
            <Smartphone className="h-3.5 w-3.5 text-ice" />
            <span className="hidden sm:inline">Phone</span>
          </button>
          <button
            type="button"
            onClick={onOpenProof}
            aria-label="Open proof and AWS architecture"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-[12px] font-medium text-slate-100 transition hover:bg-white/[0.12]"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-sun" />
            <span className="hidden sm:inline">Proof</span>
          </button>
        </div>
      </div>

      {/* Corridor Segmented Switcher */}
      <div className="flex flex-col gap-1.5">
        <div
          role="tablist"
          aria-label="Choose mountain corridor"
          className="grid grid-cols-3 rounded-xl border border-white/10 bg-black/25 p-1"
        >
          {CORRIDOR_LIST.map((c) => {
            const active = c.id === corridorId;
            return (
              <button
                key={c.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onSelectCorridor(c.id)}
                className={`rounded-lg py-1.5 text-[13px] font-medium transition ${
                  active
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                {c.tabLabel}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-300">
          <span className="font-medium text-slate-100">{meta.routeLabel}</span>
          {payload && (
            <>
              <span className="text-slate-500">·</span>
              <span className="tabular font-mono">{totalKm.toFixed(1)} km</span>
              <span className="text-slate-500">·</span>
              <span className="tabular font-mono">Low {minTempC?.toFixed(1)}°C</span>
            </>
          )}
          {isSevereFreeze && !isIceRiskNow && (
            <span className="inline-flex items-center gap-1 rounded-full border border-ice/50 bg-ice/15 px-2 py-0.5 text-[12px] font-medium text-[#DFF7FF]">
              <Snowflake className="h-3 w-3 text-ice" />
              Severe freeze
            </span>
          )}
          {telemetry?.servedFromOfflineCache && (
            <span className="inline-flex items-center gap-1 rounded-full border border-sun/40 bg-sun/15 px-2 py-0.5 text-[12px] font-medium text-amber-100">
              <WifiOff className="h-3 w-3" />
              Offline cached
            </span>
          )}
        </div>
      </div>

      {/* Hero Departure Directive */}
      <div className="flex flex-col gap-1.5 border-t border-white/10 pt-3">
        <div className="flex items-center justify-between gap-2">
          {!isFreezeDay || leaveMin === null ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-400/35 bg-slate-400/15 px-2.5 py-0.5 text-[12px] font-medium text-slate-100">
              <Sun className="h-3.5 w-3.5 text-sun" />
              {isFreezeDay ? 'Permanent shade caution' : 'No freeze risk today'}
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium ${
                isIceRiskNow
                  ? 'border-ice/45 bg-ice/15 text-[#E0F7FF]'
                  : 'border-sun/45 bg-sun/15 text-amber-100'
              }`}
            >
              {isIceRiskNow ? (
                <Snowflake className="h-3.5 w-3.5 text-ice" />
              ) : (
                <Sun className="h-3.5 w-3.5 text-sun" />
              )}
              {isIceRiskNow
                ? isSevereFreeze
                  ? 'Severe freeze · Ice risk now'
                  : 'Ice risk right now'
                : 'Sunlit window open'}
            </span>
          )}
          {fetchingDate && (
            <span className="inline-flex items-center gap-1 text-[12px] text-slate-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-ice" />
              Updating
            </span>
          )}
        </div>

        <h1 className="tabular font-display text-[38px] font-semibold leading-[1.04] tracking-tight text-white sm:text-[42px]">
          {!payload
            ? 'Loading…'
            : isFreezeDay && leave12
              ? `Leave ${leave12}`
              : isFreezeDay
                ? 'Stay cautious'
                : 'Clear all day'}
        </h1>

        {payload && (
          <p className="text-[13.5px] leading-snug text-slate-200">
            {isFreezeDay && leave12 && bottleneckPoint ? (
              <>
                Last icy bend (
                <button
                  type="button"
                  onClick={onInspectBottleneck}
                  className="font-mono text-[13px] font-medium text-ice underline decoration-ice/40 underline-offset-2 transition hover:text-white"
                >
                  KM {bottleneckPoint.km.toFixed(1)}
                </button>
                ) clears{' '}
                <span className="tabular font-mono text-[13px] font-medium text-white">
                  {clears12} ± 8 min
                </span>{' '}
                — you arrive at{' '}
                <span className="tabular font-mono text-[13px] font-medium text-white">
                  {arrivalAtBottleneck}
                </span>{' '}
                at{' '}
                <span className="tabular font-mono text-[13px] font-medium text-white">
                  {speedKmh} km/h
                </span>
                .
              </>
            ) : isFreezeDay ? (
              <>Deep canyon bends stay shaded all day while lows sit below freezing.</>
            ) : (
              <>
                Overnight low is{' '}
                <span className="tabular font-mono text-[13px] font-medium text-white">
                  {minTempC?.toFixed(1)}°C
                </span>{' '}
                — mountain bends are shaded early, with low freeze risk.
              </>
            )}
          </p>
        )}
      </div>

      {/* Dynamic Before / After Strip (Single Source-of-Truth Guarantee) */}
      {payload && earlySim && lateSim && (
        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-white/10 bg-white/[0.06] p-3">
          <div className="flex flex-col gap-0.5 border-r border-white/10 pr-2">
            <span className="text-[12px] font-medium text-slate-300">Leave 06:40 AM</span>
            <span
              className={`tabular font-mono text-[15px] font-semibold ${
                isFreezeDay ? 'text-ice' : 'text-slate-100'
              }`}
            >
              {isFreezeDay
                ? plural(earlySim.icyCount, 'icy bend')
                : plural(earlySim.shadedCount, 'shaded bend')}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 pl-1">
            <span className="text-[12px] font-medium text-slate-300">
              {isFreezeDay && leave12 ? `Leave ${leave12}` : 'Leave 10:00 AM'}
            </span>
            <span className="tabular font-mono text-[15px] font-semibold text-sun">
              {isFreezeDay
                ? lateSim.clearableIcyCount === 0 && lateSim.permanentShadeIcyCount > 0
                  ? `${lateSim.permanentShadeIcyCount} stays shaded`
                  : plural(lateSim.icyCount, 'icy bend')
                : plural(lateSim.shadedCount, 'shaded bend')}
            </span>
          </div>
        </div>
      )}

      {/* Compact Settings Footer Row (opens right on desktop >= 1024px — zero dock overlap!) */}
      <div className="relative flex items-center justify-between gap-2" ref={popoverRef}>
        <span className="tabular text-[12px] text-slate-300">
          {formatShortDate(selectedDate)} · <span className="font-mono">{speedKmh} km/h</span>
        </span>

        <button
          type="button"
          onClick={() => setSettingsOpen((o) => !o)}
          aria-expanded={settingsOpen}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[12px] font-medium text-slate-100 transition hover:bg-white/[0.12]"
        >
          Settings
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${settingsOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {settingsOpen && (
          <div className="alpine-glass absolute bottom-full right-0 z-40 mb-2 w-[276px] rounded-xl p-3.5 lg:bottom-0 lg:left-full lg:right-auto lg:mb-0 lg:ml-3">
            <div className="flex flex-col gap-3">
              <div>
                <div className="mb-1.5 text-[12px] font-semibold text-white">Date</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectDate(todayIso)}
                    className={`rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition ${
                      isToday
                        ? 'bg-white text-slate-950'
                        : 'border border-white/15 bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                    }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectDate(DEFAULT_SOLSTICE_DATE)}
                    className={`rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition ${
                      isSolstice
                        ? 'bg-white text-slate-950'
                        : 'border border-white/15 bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                    }`}
                  >
                    Dec 21 Solstice
                  </button>
                </div>
                <input
                  type="date"
                  aria-label="Choose custom date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) onSelectDate(e.target.value);
                  }}
                  className="mt-2 w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 font-mono text-[12px] text-white focus:border-ice focus:outline-none"
                />
              </div>

              <div className="border-t border-white/10 pt-2.5">
                <div className="mb-1.5 text-[12px] font-semibold text-white">
                  Driving speed (km/h)
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {SPEED_OPTIONS.map((sp) => {
                    const active = sp === speedKmh;
                    return (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => onSelectSpeed(sp)}
                        className={`tabular rounded-lg py-1.5 font-mono text-[12px] font-medium transition ${
                          active
                            ? 'bg-ice text-slate-950'
                            : 'border border-white/15 bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                        }`}
                      >
                        {sp}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-white/10 pt-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    onReplayIntro();
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-slate-100 transition hover:bg-white/[0.12]"
                >
                  <Play className="h-3.5 w-3.5 text-sun" />
                  Replay intro
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

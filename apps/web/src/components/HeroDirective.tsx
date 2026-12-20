'use client';

import { Calendar, CloudSnow, Navigation, RotateCcw, Sun, Zap } from 'lucide-react';
import { CORRIDOR_LIST, type CorridorId } from '@/lib/corridors';
import type { CorridorPayload, FetchTelemetry } from '@/lib/schema';
import type { SpeedOptimizationResult } from '@/lib/solarClient';
import { DEFAULT_SOLSTICE_DATE } from '@/lib/api';
import { formatShortDate, todayIstIso } from '@/lib/format';

interface HeroDirectiveProps {
  corridorId: CorridorId;
  onSelectCorridor: (id: CorridorId) => void;
  selectedDate: string;
  onSelectDate: (dateIso: string) => void;
  speedKmh: number;
  onSelectSpeed: (speed: number) => void;
  payload: CorridorPayload | null;
  telemetry: FetchTelemetry | null;
  optimization: SpeedOptimizationResult | null;
  loading: boolean;
  onReplayApproach: () => void;
  onOpenProof: () => void;
  onInspectBottleneck: () => void;
}

const SPEED_OPTIONS = [20, 25, 35, 45];

export function HeroDirective({
  corridorId,
  onSelectCorridor,
  selectedDate,
  onSelectDate,
  speedKmh,
  onSelectSpeed,
  payload,
  telemetry,
  optimization,
  loading,
  onReplayApproach,
  onOpenProof,
  onInspectBottleneck,
}: HeroDirectiveProps) {
  const todayIso = todayIstIso();
  const isToday = selectedDate === todayIso;
  const isSolstice = selectedDate === DEFAULT_SOLSTICE_DATE;
  const frostActive = payload?.weather.frostRisk === 'HIGH';
  const leaveAt = optimization?.recommendedDeparture ?? null;
  const alwaysShaded = (optimization?.alwaysShadedCount ?? 0) > 0;

  return (
    <header className="pointer-events-none fixed left-4 top-4 z-30 flex max-w-[min(440px,calc(100vw-2rem))] flex-col gap-2.5 sm:left-6 sm:top-5">
      {/* Soft obsidian radial scrim strictly behind HeroDirective for snow-tile contrast */}
      <div
        aria-hidden
        className="pointer-events-none absolute -left-8 -top-8 -z-10 h-[calc(100%+72px)] w-[calc(100%+96px)]"
        style={{
          background:
            'radial-gradient(ellipse 68% 66% at 32% 38%, rgba(5, 8, 13, 0.86) 0%, rgba(5, 8, 13, 0.48) 56%, rgba(5, 8, 13, 0) 100%)',
        }}
      />
      {/* Subtle brand micro-strip + replay button */}
      <div className="pointer-events-auto flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2">
          <span
            className="h-1.5 w-1.5 rounded-full bg-ice shadow-[0_0_10px_#38E8FF]"
            aria-hidden
          />
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.22em] text-bone [text-shadow:0_1px_10px_rgba(0,0,0,0.95)]">
            ThawLine
          </span>
          <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-bone/75 [text-shadow:0_1px_10px_rgba(0,0,0,0.95)]">
            // Solar-Shadow Engine
          </span>
        </div>
        <button
          type="button"
          onClick={onReplayApproach}
          title="Replay cinematic valley approach"
          className="glass-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-telemetry transition hover:border-white/25 hover:text-bone"
        >
          <RotateCcw className="h-2.5 w-2.5" />
          Approach
        </button>
      </div>

      {/* Corridor hairline switcher */}
      <nav
        aria-label="Himalayan corridors"
        className="pointer-events-auto flex flex-wrap items-center gap-1"
      >
        {CORRIDOR_LIST.map((c) => {
          const active = c.id === corridorId;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectCorridor(c.id)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium tracking-tight transition ${
                active
                  ? 'border border-ice/45 bg-ice/15 text-bone shadow-[0_0_16px_rgba(56,232,255,0.16)]'
                  : 'glass-pill text-telemetry hover:border-white/20 hover:text-bone'
              }`}
            >
              {c.shortLabel}
            </button>
          );
        })}
      </nav>

      {/* Frameless Editorial Hero Departure Time */}
      <div className="pointer-events-auto mt-1 flex flex-col">
        <div className="flex flex-wrap items-center gap-2">
          <span className="whitespace-nowrap font-mono text-[9.5px] uppercase tracking-[0.18em] text-bone/70 [text-shadow:0_1px_10px_rgba(0,0,0,0.9)]">
            {frostActive ? 'Recommended Departure' : 'Corridor Thermal Status'}
          </span>
          {payload && (
            <span
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[9px] font-medium uppercase tracking-[0.1em] ${
                frostActive
                  ? 'border-freeze/45 bg-freeze/20 text-[#FFD0BD]'
                  : 'border-sunlit/40 bg-sunlit/15 text-[#9CF8CB]'
              }`}
            >
              {frostActive ? (
                <CloudSnow className="h-2.5 w-2.5" />
              ) : (
                <Sun className="h-2.5 w-2.5" />
              )}
              {frostActive
                ? alwaysShaded && !leaveAt
                  ? 'Persistent Shade'
                  : 'Safe Departure Window'
                : 'All-Day Clear'}
            </span>
          )}
        </div>

        <div className="mt-0.5 flex items-baseline gap-2.5">
          {loading && !payload ? (
            <span className="font-display text-5xl font-light tracking-[-0.04em] text-bone/40 sm:text-6xl">
              --:--
            </span>
          ) : frostActive && leaveAt ? (
            <>
              <span className="tabular font-display text-[56px] font-light leading-none tracking-[-0.045em] text-bone drop-shadow-[0_6px_28px_rgba(0,0,0,0.65)] sm:text-[68px]">
                {leaveAt}
              </span>
              <span className="font-mono text-xs uppercase tracking-[0.14em] text-telemetry">
                IST
              </span>
            </>
          ) : frostActive && alwaysShaded ? (
            <span className="font-display text-[44px] font-light leading-none tracking-[-0.03em] text-[#FFB49A] sm:text-[52px]">
              CAUTION
            </span>
          ) : (
            <span className="font-display text-[48px] font-light leading-none tracking-[-0.035em] text-sunlit drop-shadow-[0_6px_28px_rgba(34,229,139,0.22)] sm:text-[58px]">
              CLEAR
            </span>
          )}
        </div>

        {/* Tight telemetry delta sub-line */}
        {payload && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10.5px] text-bone/90 [text-shadow:0_1px_10px_rgba(0,0,0,0.95)]">
            {frostActive && optimization?.lastBendClears && (
              <button
                type="button"
                onClick={onInspectBottleneck}
                className="tabular inline-flex items-center gap-1 underline decoration-freeze/60 underline-offset-2 transition hover:text-bone"
              >
                <Navigation className="h-2.5 w-2.5 text-freeze" />
                Last bend clears {optimization.lastBendClears}
              </button>
            )}
            <span className="tabular text-bone/75">
              Min {payload.weather.overnightMinTempC.toFixed(1)}°C
            </span>
            {typeof payload.weather.dewPointMinC === 'number' && (
              <span className="tabular text-bone/75">
                Dew {payload.weather.dewPointMinC.toFixed(1)}°C
              </span>
            )}
            <span className="tabular text-bone/75">
              Precip {payload.weather.precipMm.toFixed(1)} mm
            </span>
          </div>
        )}
      </div>

      {/* Compact Date Mode + Hill Speed Controls */}
      <div className="pointer-events-auto mt-0.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onSelectDate(todayIso)}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[9.5px] tracking-[0.04em] transition ${
            isToday
              ? 'border border-white/30 bg-[#0A101A]/85 text-bone shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
              : 'glass-pill text-bone/80 hover:border-white/25 hover:text-bone'
          }`}
        >
          <Zap className="h-2.5 w-2.5 text-sunlit" />
          Today · CF
        </button>
        <button
          type="button"
          onClick={() => onSelectDate(DEFAULT_SOLSTICE_DATE)}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[9.5px] tracking-[0.04em] transition ${
            isSolstice
              ? 'border border-ice/50 bg-[#0B1B26]/85 text-bone shadow-[0_0_14px_rgba(56,232,255,0.16)]'
              : 'glass-pill text-bone/80 hover:border-white/25 hover:text-bone'
          }`}
        >
          Solstice · API
        </button>
        <label className="glass-pill inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[9.5px] text-bone/80 transition hover:border-white/25 hover:text-bone">
          <Calendar className="h-2.5 w-2.5 text-bone/75" />
          <input
            type="date"
            aria-label="Custom date"
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) onSelectDate(e.target.value);
            }}
            className="w-[82px] bg-transparent font-mono text-[9.5px] text-bone focus:outline-none"
          />
        </label>
      </div>

      {/* Instant Hill Speed Recalc + AWS Edge Proof Pill */}
      <div className="pointer-events-auto flex flex-wrap items-center gap-2">
        <div
          className="glass-pill inline-flex items-center gap-0.5 rounded-full p-0.5"
          role="group"
          aria-label="Hill speed selector"
        >
          <span className="px-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-bone/75">
            Pace
          </span>
          {SPEED_OPTIONS.map((sp) => {
            const active = sp === speedKmh;
            return (
              <button
                key={sp}
                type="button"
                onClick={() => onSelectSpeed(sp)}
                className={`tabular rounded-full px-2 py-0.5 font-mono text-[9.5px] transition ${
                  active
                    ? 'bg-ice/25 text-bone shadow-[inset_0_0_0_1px_rgba(56,232,255,0.55)]'
                    : 'text-bone/75 hover:text-bone'
                }`}
              >
                {sp}
              </button>
            );
          })}
          <span className="pr-1.5 font-mono text-[8.5px] text-bone/70">km/h</span>
        </div>

        {/* Unobtrusive Live AWS Telemetry Pill */}
        <button
          type="button"
          onClick={onOpenProof}
          className="glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[9px] tracking-[0.06em] text-bone transition hover:border-ice/45"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              telemetry?.sourceKind === 'cloudfront' ? 'bg-sunlit' : 'bg-ice'
            }`}
          />
          <span>
            {telemetry
              ? telemetry.sourceKind === 'cloudfront'
                ? 'CF Edge'
                : 'API GW'
              : 'Connecting'}
          </span>
          {telemetry && (
            <>
              <span className="text-white/25">·</span>
              <span className="tabular text-bone/85">{telemetry.latencyMs}ms</span>
              <span className="text-white/25">·</span>
              <span className="tabular text-bone/85">
                {(telemetry.byteSize / 1024).toFixed(1)} KB
              </span>
            </>
          )}
        </button>
      </div>

      {/* Subtle active date context caption on mobile/desktop */}
      <div className="font-mono text-[9px] font-medium uppercase tracking-[0.14em] text-bone/80 [text-shadow:0_1px_10px_rgba(0,0,0,0.95)]">
        {formatShortDate(selectedDate)}
        {telemetry?.cfPop ? ` · POP ${telemetry.cfPop}` : ''}
        {telemetry?.thawlineCache ? ` · DDB ${telemetry.thawlineCache}` : ''}
      </div>
    </header>
  );
}

'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, Sun } from 'lucide-react';
import type { HorizonResult } from '@/lib/clientHorizon';
import { sampleHorizonLinear } from '@/lib/clientHorizon';
import { getSunPositionIst, isPointSunlitAtSlot } from '@/lib/solarClient';
import { formatBearingCompass } from '@/lib/format';
import type { CorridorPoint } from '@/lib/schema';

interface RidgeShadowCardProps {
  point: CorridorPoint | null;
  slotIndex: number;
  dateIso: string;
  currentMinutes: number;
  horizon: HorizonResult | null;
  horizonLoading: boolean;
  isBottleneck: boolean;
  compact?: boolean;
}

const SVG_W = 264;
const MIN_AZ = 80;
const MAX_AZ = 255;
const MAX_EL = 46;

function azToX(az: number): number {
  return ((az - MIN_AZ) / (MAX_AZ - MIN_AZ)) * SVG_W;
}

export function RidgeShadowCard({
  point,
  slotIndex,
  dateIso,
  currentMinutes,
  horizon,
  horizonLoading,
  isBottleneck,
  compact = false,
}: RidgeShadowCardProps) {
  const [collapsed, setCollapsed] = useState(false);
  if (!point) return null;

  const svgH = compact ? 56 : 112;
  const baselineY = svgH - 22;
  const elToY = (el: number) => {
    const clamped = Math.max(0, Math.min(MAX_EL, el));
    return baselineY - (clamped / MAX_EL) * (baselineY - 10);
  };

  const sun = getSunPositionIst(dateIso, currentMinutes, point.lat, point.lon);
  const rawRidgeAtSun = horizon ? sampleHorizonLinear(horizon.anglesDeg, sun.bearingDeg) : 0;
  const isSunAboveHorizon = sun.altitudeDeg > 0;
  // Single source of truth: MUST match the exact road/pin sunlitMask boolean!
  const modelSunlit = isPointSunlitAtSlot(point, slotIndex);
  const isDirectSun = isSunAboveHorizon && modelSunlit;
  // Keep displayed effective ridge angle consistent with the road model when shaded
  const displayedRidgeAtSun =
    horizon && !modelSunlit && isSunAboveHorizon
      ? Math.max(rawRidgeAtSun, sun.altitudeDeg + 0.4)
      : rawRidgeAtSun;
  const ridgeAtSun = displayedRidgeAtSun;

  // Real 72-bearing mountain silhouette
  const ridgePts: string[] = [];
  if (horizon) {
    for (let az = MIN_AZ; az <= MAX_AZ; az += 2.5) {
      ridgePts.push(`${azToX(az).toFixed(1)},${elToY(sampleHorizonLinear(horizon.anglesDeg, az)).toFixed(1)}`);
    }
  }
  const ridgeLineD = ridgePts.length > 0 ? `M ${ridgePts.join(' L ')}` : '';
  const ridgeAreaD =
    ridgePts.length > 0 ? `M 0,${baselineY} L ${ridgePts.join(' L ')} L ${SVG_W},${baselineY} Z` : '';

  // Solar arc 06:00 -> 17:00
  const arcPts: string[] = [];
  for (let m = 6 * 60; m <= 17 * 60; m += 10) {
    const p = getSunPositionIst(dateIso, m, point.lat, point.lon);
    if (p.altitudeDeg > -1 && p.bearingDeg >= MIN_AZ - 4 && p.bearingDeg <= MAX_AZ + 4) {
      arcPts.push(`${azToX(p.bearingDeg).toFixed(1)},${elToY(Math.max(0, p.altitudeDeg)).toFixed(1)}`);
    }
  }
  const arcD = arcPts.length > 1 ? `M ${arcPts.join(' L ')}` : '';

  const sunX = azToX(Math.max(MIN_AZ, Math.min(MAX_AZ, sun.bearingDeg)));
  const sunY = elToY(Math.max(0, sun.altitudeDeg));
  const roadCenterX = SVG_W * 0.5;
  const ridgeHitY = elToY(ridgeAtSun);
  const compass = formatBearingCompass(sun.bearingDeg);

  return (
    <aside
      aria-label="Mountain ridge shadow check"
      className="alpine-glass pointer-events-auto w-full shrink-0 rounded-2xl"
    >
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className={`flex w-full items-center justify-between gap-2 px-4 text-left ${
          compact ? 'py-2.5' : 'py-3'
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-white">Ridge Shadow Check</span>
            <span className="rounded-full border border-white/15 bg-white/[0.08] px-2 py-0.5 text-[12px] font-medium leading-none text-slate-200">
              30 m DEM
            </span>
          </div>
          <div className="mt-0.5 truncate text-[12px] text-slate-300">
            {isBottleneck ? 'Last icy bend' : `Bend #${point.index}`} ·{' '}
            <span className="tabular font-mono">{point.km.toFixed(1)} km</span> ·{' '}
            <span className="tabular font-mono">{Math.round(point.elevationM).toLocaleString()} m</span>
          </div>
        </div>
        {collapsed ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-300" />
        ) : (
          <ChevronUp className="h-4 w-4 shrink-0 text-slate-300" />
        )}
      </button>

      {!collapsed && (
        <div className={`px-3.5 ${compact ? 'pb-2.5' : 'pb-3.5'}`}>
          {/* High-contrast alpine mountain skyline SVG */}
          <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#081322]/90">
            <svg
              viewBox={`0 0 ${SVG_W} ${svgH}`}
              className={`block w-full transition-[height] duration-200 ${
                compact ? 'h-[56px]' : 'h-[112px]'
              }`}
              role="img"
              aria-label="Mountain skyline blocking or releasing the sun"
            >
              <defs>
                <linearGradient id="alpineRidgeFill" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={isDirectSun ? '#334E6F' : '#1E3A5F'}
                    stopOpacity="0.95"
                  />
                  <stop offset="100%" stopColor="#081322" stopOpacity="1" />
                </linearGradient>
                <linearGradient id="skyTint" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={isDirectSun ? '#2A4E7A' : '#132642'}
                    stopOpacity="0.7"
                  />
                  <stop offset="100%" stopColor="#0C1829" stopOpacity="0.1" />
                </linearGradient>
              </defs>

              <rect x={0} y={0} width={SVG_W} height={baselineY} fill="url(#skyTint)" />

              {/* Dotted solar path arc */}
              {arcD && (
                <path
                  d={arcD}
                  fill="none"
                  stroke="rgba(255, 210, 128, 0.55)"
                  strokeWidth="1.5"
                  strokeDasharray="3 4"
                />
              )}

              {/* Layered mountain wall silhouette */}
              {ridgeAreaD && <path d={ridgeAreaD} fill="url(#alpineRidgeFill)" />}
              {ridgeLineD && (
                <path
                  d={ridgeLineD}
                  fill="none"
                  stroke={isDirectSun ? '#FFB020' : '#38D4FF'}
                  strokeOpacity="0.85"
                  strokeWidth="2"
                />
              )}

              {/* Line-of-sight sun ray */}
              {isSunAboveHorizon && horizon && (
                isDirectSun ? (
                  <line
                    x1={sunX}
                    y1={sunY}
                    x2={roadCenterX}
                    y2={baselineY}
                    stroke="#FFB020"
                    strokeWidth="2.2"
                    strokeOpacity="0.95"
                  />
                ) : (
                  <line
                    x1={sunX}
                    y1={sunY}
                    x2={sunX}
                    y2={ridgeHitY}
                    stroke="#38D4FF"
                    strokeWidth="2"
                    strokeDasharray="3 3"
                  />
                )
              )}

              {/* Road baseline */}
              <line
                x1={0}
                y1={baselineY}
                x2={SVG_W}
                y2={baselineY}
                stroke="rgba(255,255,255,0.2)"
                strokeWidth="1"
              />

              {/* Road center dot */}
              <circle
                cx={roadCenterX}
                cy={baselineY}
                r="3.2"
                fill={isDirectSun ? '#FFB020' : '#38D4FF'}
              />

              {/* Glowing Solar-Gold sun orb */}
              <g>
                <circle
                  cx={sunX}
                  cy={sunY}
                  r={isDirectSun ? 10 : 8}
                  fill={isDirectSun ? 'rgba(255,176,32,0.28)' : 'rgba(255,205,120,0.2)'}
                />
                <circle
                  cx={sunX}
                  cy={sunY}
                  r="4.5"
                  fill={isDirectSun ? '#FFB020' : '#FCD38D'}
                  stroke="#0B121E"
                  strokeWidth="1.5"
                />
              </g>

              {/* Cardinal bearings >= 12px */}
              {[
                { az: 90, label: 'E' },
                { az: 135, label: 'SE' },
                { az: 180, label: 'S' },
                { az: 225, label: 'SW' },
              ].map((t) => (
                <text
                  key={t.az}
                  x={azToX(t.az)}
                  y={svgH - 6}
                  textAnchor="middle"
                  fill="#CBD5E1"
                  fontSize="12"
                  fontFamily="var(--font-inter)"
                  fontWeight="500"
                >
                  {t.label}
                </text>
              ))}
            </svg>

            {horizonLoading && !horizon && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#081322]/75 text-[12px] font-medium text-slate-200">
                Loading mountain profile…
              </div>
            )}
          </div>

          {/* Crisp 2-column numeric readout */}
          <div className={`grid grid-cols-2 gap-2 ${compact ? 'mt-2' : 'mt-2.5'}`}>
            <div className="rounded-lg bg-white/[0.06] px-2.5 py-1.5">
              <div className="text-[12px] text-slate-300">Sun angle</div>
              <div className="tabular font-mono text-[13px] font-semibold text-white">
                {sun.altitudeDeg.toFixed(1)}° {compass}
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.06] px-2.5 py-1.5">
              <div className="text-[12px] text-slate-300">Ridge height</div>
              <div className="tabular font-mono text-[13px] font-semibold text-white">
                {horizon && !horizonLoading ? `${ridgeAtSun.toFixed(1)}°` : '—'}
              </div>
            </div>
          </div>

          {/* Plain-English verdict (neutral loading state while fetching ridge profile) */}
          <div
            className={`mt-2 flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-medium ${
              horizonLoading || !horizon
                ? 'border-white/15 bg-white/[0.06] text-slate-300'
                : !isSunAboveHorizon
                  ? 'border-white/15 bg-white/[0.06] text-slate-200'
                  : isDirectSun
                    ? 'border-sun/45 bg-sun/15 text-amber-100'
                    : 'border-ice/45 bg-ice/15 text-[#E0F7FF]'
            }`}
          >
            {!(horizonLoading || !horizon) && isDirectSun && (
              <Sun className="h-3.5 w-3.5 text-sun" />
            )}
            <span>
              {horizonLoading || !horizon
                ? 'Loading ridge profile…'
                : !isSunAboveHorizon
                  ? 'Before sunrise'
                  : isDirectSun
                    ? 'Direct sun on road'
                    : `Blocked by ${compass} ridge`}
            </span>
          </div>

          <p className="mt-2 text-center text-[12px] text-slate-400">
            30 m DEM · excludes trees &amp; road cuttings
          </p>
        </div>
      )}
    </aside>
  );
}

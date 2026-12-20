'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, Compass, Mountain } from 'lucide-react';
import type { HorizonResult } from '@/lib/clientHorizon';
import { sampleHorizonLinear } from '@/lib/clientHorizon';
import { getSunPositionIst } from '@/lib/solarClient';
import { formatBearingCompass } from '@/lib/format';
import type { CorridorPoint } from '@/lib/schema';

interface HorizonSkylinePipProps {
  point: CorridorPoint | null;
  dateIso: string;
  currentMinutes: number;
  horizon: HorizonResult | null;
  horizonLoading: boolean;
  isBottleneck: boolean;
  compact?: boolean;
}

const SVG_W = 280;
const SVG_H = 112;
const MIN_AZ = 70; // ENE
const MAX_AZ = 270; // W
const MAX_EL = 48; // degrees vertical headroom

function azToX(az: number): number {
  return ((az - MIN_AZ) / (MAX_AZ - MIN_AZ)) * SVG_W;
}

function elToY(el: number): number {
  const clamped = Math.max(0, Math.min(MAX_EL, el));
  return SVG_H - 18 - (clamped / MAX_EL) * (SVG_H - 28);
}

export function HorizonSkylinePip({
  point,
  dateIso,
  currentMinutes,
  horizon,
  horizonLoading,
  isBottleneck,
  compact = false,
}: HorizonSkylinePipProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (!point) return null;

  const sun = getSunPositionIst(dateIso, currentMinutes, point.lat, point.lon);
  const ridgeAtSun = horizon ? sampleHorizonLinear(horizon.anglesDeg, sun.bearingDeg) : 0;
  const isSunAboveZero = sun.altitudeDeg > 0;
  const isDirectSun = isSunAboveZero && sun.altitudeDeg > ridgeAtSun;

  // Build real Himalayan ridge skyline path from 72-bearing horizon array
  const ridgePts: string[] = [];
  if (horizon) {
    for (let az = MIN_AZ; az <= MAX_AZ; az += 2.5) {
      const el = sampleHorizonLinear(horizon.anglesDeg, az);
      ridgePts.push(`${azToX(az).toFixed(1)},${elToY(el).toFixed(1)}`);
    }
  }
  const ridgeLineD = ridgePts.length > 0 ? `M ${ridgePts.join(' L ')}` : '';
  const ridgeAreaD =
    ridgePts.length > 0
      ? `M 0,${SVG_H - 18} L ${ridgePts.join(' L ')} L ${SVG_W},${SVG_H - 18} Z`
      : '';

  // Build glowing solar trajectory arc across 06:00 -> 17:00 IST
  const arcPts: string[] = [];
  for (let m = 6 * 60; m <= 17 * 60; m += 10) {
    const p = getSunPositionIst(dateIso, m, point.lat, point.lon);
    if (p.altitudeDeg > -2 && p.bearingDeg >= MIN_AZ - 4 && p.bearingDeg <= MAX_AZ + 4) {
      arcPts.push(`${azToX(p.bearingDeg).toFixed(1)},${elToY(Math.max(0, p.altitudeDeg)).toFixed(1)}`);
    }
  }
  const arcD = arcPts.length > 1 ? `M ${arcPts.join(' L ')}` : '';

  const sunX = azToX(sun.bearingDeg);
  const sunY = elToY(Math.max(0, sun.altitudeDeg));
  const sunVisibleInFrame = sun.bearingDeg >= MIN_AZ - 4 && sun.bearingDeg <= MAX_AZ + 4;

  const compass = formatBearingCompass(sun.bearingDeg);
  const blockingDir = formatBearingCompass(sun.bearingDeg);

  return (
    <aside
      aria-label="360-degree terrain horizon skyline"
      className="glass-obsidian pointer-events-auto w-full shrink-0 rounded-xl"
    >
      {/* Header row */}
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className={`flex w-full items-center justify-between px-3.5 text-left ${
          compact ? 'py-2' : 'py-2.5'
        }`}
      >
        <div className="flex items-center gap-2">
          <Mountain className="h-3.5 w-3.5 text-ice" />
          <div className="flex flex-col">
            <span className="font-mono text-[9.5px] font-medium uppercase tracking-[0.14em] text-bone">
              Horizon Ray-March
            </span>
            <span className="tabular font-mono text-[8.5px] text-telemetry">
              {isBottleneck ? 'Bottleneck ' : ''}KM {point.km.toFixed(1)} · {Math.round(point.elevationM).toLocaleString()}m
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {horizon && (
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-telemetry">
              {horizon.source === 'lambda-baked' ? 'Lambda DEM' : 'Live DEM'}
            </span>
          )}
          {collapsed ? (
            <ChevronDown className="h-3.5 w-3.5 text-telemetry" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-telemetry" />
          )}
        </div>
      </button>

      {!collapsed && (
        <div className={compact ? 'px-3 pb-2.5' : 'px-3 pb-3'}>
          {/* Luminous Ridge Silhouette + Solar Arc SVG */}
          <div className="relative overflow-hidden rounded-lg border border-white/[0.07] bg-[#04060A]/90">
            <svg
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              preserveAspectRatio="none"
              className={`block w-full transition-[height] duration-200 ${
                compact ? 'h-[62px]' : 'h-[112px]'
              }`}
              role="img"
              aria-label="Terrain horizon elevation profile and solar trajectory"
            >
              <defs>
                <linearGradient id="ridgeFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={isDirectSun ? '#22E58B' : '#EE5B2C'} stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#05070B" stopOpacity="0.92" />
                </linearGradient>
                <linearGradient id="sunArcGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#F8A94F" stopOpacity="0.4" />
                  <stop offset="50%" stopColor="#38E8FF" stopOpacity="0.88" />
                  <stop offset="100%" stopColor="#F8A94F" stopOpacity="0.35" />
                </linearGradient>
              </defs>

              {/* Horizontal elevation gridlines */}
              {[15, 30].map((el) => (
                <g key={el}>
                  <line
                    x1={0}
                    y1={elToY(el)}
                    x2={SVG_W}
                    y2={elToY(el)}
                    stroke="rgba(255,255,255,0.06)"
                    strokeDasharray="2 3"
                  />
                  <text
                    x={4}
                    y={elToY(el) - 2.5}
                    fill="rgba(138,150,163,0.65)"
                    fontSize="7.5"
                    fontFamily="var(--font-jetbrains-mono)"
                  >
                    {el}°
                  </text>
                </g>
              ))}

              {/* Solar trajectory arc */}
              {arcD && (
                <path
                  d={arcD}
                  fill="none"
                  stroke="url(#sunArcGrad)"
                  strokeWidth="1.25"
                  strokeDasharray="3 3"
                />
              )}

              {/* Real Himalayan Ridge Silhouette */}
              {ridgeAreaD && <path d={ridgeAreaD} fill="url(#ridgeFill)" />}
              {ridgeLineD && (
                <path
                  d={ridgeLineD}
                  fill="none"
                  stroke={isDirectSun ? 'rgba(34,229,139,0.72)' : 'rgba(238,91,44,0.82)'}
                  strokeWidth="1.5"
                />
              )}

              {/* Horizon baseline */}
              <line
                x1={0}
                y1={SVG_H - 18}
                x2={SVG_W}
                y2={SVG_H - 18}
                stroke="rgba(255,255,255,0.12)"
              />

              {/* Cardinal bearing ticks */}
              {[
                { az: 90, label: 'E' },
                { az: 135, label: 'SE' },
                { az: 180, label: 'S' },
                { az: 225, label: 'SW' },
                { az: 260, label: 'W' },
              ].map((t) => (
                <text
                  key={t.az}
                  x={azToX(t.az)}
                  y={SVG_H - 5.5}
                  textAnchor="middle"
                  fill="rgba(138,150,163,0.78)"
                  fontSize="8"
                  fontFamily="var(--font-jetbrains-mono)"
                >
                  {t.label}
                </text>
              ))}

              {/* Vertical sightline from sun to ridge */}
              {sunVisibleInFrame && isSunAboveZero && horizon && (
                <line
                  x1={sunX}
                  y1={sunY}
                  x2={sunX}
                  y2={elToY(ridgeAtSun)}
                  stroke={isDirectSun ? '#22E58B' : '#EE5B2C'}
                  strokeWidth="1"
                  strokeOpacity="0.65"
                  strokeDasharray="2 2"
                />
              )}

              {/* Live sun dot */}
              {sunVisibleInFrame && (
                <g>
                  <circle
                    cx={sunX}
                    cy={sunY}
                    r={isDirectSun ? 8 : 6}
                    fill={isDirectSun ? 'rgba(34,229,139,0.22)' : 'rgba(248,169,79,0.22)'}
                  />
                  <circle
                    cx={sunX}
                    cy={sunY}
                    r={3.5}
                    fill={isDirectSun ? '#22E58B' : '#F8A94F'}
                    stroke="#05070B"
                    strokeWidth="1.2"
                  />
                </g>
              )}
            </svg>

            {horizonLoading && !horizon && (
              <div className="absolute inset-0 flex items-center justify-center bg-obsidian/70 font-mono text-[9px] uppercase tracking-[0.16em] text-telemetry">
                Sampling Terrarium DEM…
              </div>
            )}
          </div>

          {/* Numeric telemetry row */}
          <div className={`grid grid-cols-3 gap-1.5 font-mono ${compact ? 'mt-1.5' : 'mt-2.5'}`}>
            <div className={`rounded-md bg-white/[0.03] px-2 ${compact ? 'py-1' : 'py-1.5'}`}>
              <div className="text-[8px] uppercase tracking-[0.12em] text-telemetry">Sun Alt</div>
              <div className="tabular mt-0.5 text-[11px] font-medium text-bone">
                {sun.altitudeDeg.toFixed(1)}°
              </div>
            </div>
            <div className="rounded-md bg-white/[0.03] px-2 py-1.5">
              <div className="flex items-center gap-0.5 text-[8px] uppercase tracking-[0.12em] text-telemetry">
                <Compass className="h-2 w-2" /> Azimuth
              </div>
              <div className="tabular mt-0.5 text-[11px] font-medium text-bone">
                {Math.round(sun.bearingDeg)}° {compass}
              </div>
            </div>
            <div className="rounded-md bg-white/[0.03] px-2 py-1.5">
              <div className="text-[8px] uppercase tracking-[0.12em] text-telemetry">Ridge</div>
              <div className="tabular mt-0.5 text-[11px] font-medium text-bone">
                {horizon ? `${ridgeAtSun.toFixed(1)}°` : '—'}
              </div>
            </div>
          </div>

          {/* Live deterministic verdict strip */}
          <div
            className={`flex items-center justify-between rounded-md border px-2.5 font-mono text-[9px] uppercase tracking-[0.1em] ${
              compact ? 'mt-1.5 py-1' : 'mt-2 py-1.5'
            } ${
              !isSunAboveZero
                ? 'border-white/10 bg-white/[0.04] text-telemetry'
                : isDirectSun
                  ? 'border-sunlit/35 bg-sunlit/10 text-sunlit'
                  : 'border-freeze/40 bg-freeze/12 text-[#FFB49A]'
            }`}
          >
            <span>
              {!isSunAboveZero
                ? 'Pre-Dawn · Below Horizon'
                : isDirectSun
                  ? 'Direct Sunlight Line-of-Sight'
                  : `Blocked by ${blockingDir} Ridge`}
            </span>
            {horizon && (
              <span className="tabular text-[8.5px] opacity-80">
                {sun.altitudeDeg > ridgeAtSun ? '+' : ''}
                {(sun.altitudeDeg - ridgeAtSun).toFixed(1)}°
              </span>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}

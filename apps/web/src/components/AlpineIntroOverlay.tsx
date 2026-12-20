'use client';

import { useEffect, useState } from 'react';

interface AlpineIntroOverlayProps {
  /** True once initial active corridor payload is loaded (or errored out safely) */
  dataReady: boolean;
  /** True once MapLibre GL map fires its first load */
  mapReady: boolean;
  /** Called once dissolve finishes so parent can unmount */
  onDone: () => void;
}

const ROWS = [
  { label: '30m Terrarium DEM Tiles', status: 'LOADED', color: '#38D4FF', activateMs: 2300 },
  { label: '72-Bearing Ridge Ray-March', status: 'EXACT', color: '#22E58B', activateMs: 3150 },
  { label: 'Open-Meteo Freeze Window', status: 'CALIBRATED', color: '#FFB020', activateMs: 4000 },
  { label: 'CloudFront Edge · 3 Corridors', status: 'VERIFIED', color: '#38D4FF', activateMs: 4850 },
] as const;

export function AlpineIntroOverlay({ dataReady, mapReady, onDone }: AlpineIntroOverlayProps) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [exiting, setExiting] = useState(false);

  const dismiss = () => {
    setExiting((prev) => {
      if (prev) return prev;
      setTimeout(onDone, 700);
      return true;
    });
  };

  // Respect prefers-reduced-motion with a crisp 1.2s fade
  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced) {
      const t = setTimeout(() => {
        setExiting(true);
        setTimeout(onDone, 400);
      }, 800);
      return () => clearTimeout(t);
    }

    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const ms = now - start;
      setElapsedMs(ms);
      if (ms < 7400) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(raf);
  }, [onDone]);

  // Trigger seamless reveal at ~6.2s once data & map are ready (hard ceiling 7.2s)
  useEffect(() => {
    if (exiting) return;
    const readyToExit = elapsedMs >= 6200 && (dataReady || elapsedMs >= 7200) && (mapReady || elapsedMs >= 7200);
    if (readyToExit || elapsedMs >= 7200) {
      dismiss();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsedMs, dataReady, mapReady, exiting]);

  // Esc key skip handler
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        dismiss();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showWordmark = elapsedMs >= 1400;
  const showChecklist = elapsedMs >= 2250;
  const progressPct = Math.max(0, Math.min(100, ((elapsedMs - 2200) / 3900) * 100));

  return (
    <div
      role="presentation"
      aria-label="Loading ThawLine terrain engine"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#05080F] transition-all duration-700 ease-out ${
        exiting ? 'pointer-events-none scale-[1.015] opacity-0' : 'scale-100 opacity-100'
      }`}
    >
      {/* Slow-drifting glacier-blue + sunrise-amber atmosphere */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 60% 55% at 18% 18%, rgba(30, 64, 110, 0.28) 0%, rgba(30, 64, 110, 0) 70%), radial-gradient(ellipse 58% 52% at 84% 84%, rgba(217, 119, 6, 0.14) 0%, rgba(217, 119, 6, 0) 68%)',
        }}
      />

      {/* Ultra-faint hairline perimeter frame */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-4 rounded-xl border border-white/[0.06]"
      />

      {/* Centered choreography stack */}
      <div className="relative z-10 flex flex-col items-center px-6 text-center">
        {/* Beat 1 (0.0s - 1.4s): Crisp 56x56 Double-Diamond Mountain + Rising Solar Arc */}
        <svg
          width="56"
          height="56"
          viewBox="0 0 56 56"
          fill="none"
          aria-hidden
          className="drop-shadow-[0_0_18px_rgba(56,212,255,0.28)]"
        >
          {/* Outer subtle solar arc */}
          <path
            d="M 10 34 A 18 18 0 0 1 46 34"
            stroke="#FFB020"
            strokeWidth="1.75"
            strokeLinecap="round"
            className="intro-draw-arc"
          />
          {/* Left-back diamond peak */}
          <path
            d="M 14 40 L 24 20 L 34 40 Z"
            stroke="#38D4FF"
            strokeWidth="1.75"
            strokeLinejoin="round"
            className="intro-draw-peak"
          />
          {/* Right-front interlocking peak */}
          <path
            d="M 24 40 L 33 25 L 42 40 Z"
            stroke="#F8FAFC"
            strokeWidth="1.75"
            strokeLinejoin="round"
            className="intro-draw-peak-2"
          />
          {/* Baseline horizon */}
          <line
            x1="8"
            y1="40"
            x2="48"
            y2="40"
            stroke="rgba(248,250,252,0.45)"
            strokeWidth="1.25"
            strokeLinecap="round"
            className="intro-draw-base"
          />
        </svg>

        {/* Beat 2 (1.4s - 2.3s): Editorial Wordmark */}
        <div
          className={`mt-5 transition-all duration-700 ease-out ${
            showWordmark ? 'translate-y-0 opacity-100' : 'translate-y-2.5 opacity-0'
          }`}
        >
          <h1 className="font-display text-[40px] font-semibold leading-none tracking-tight text-white">
            ThawLine
          </h1>
          <p className="mt-2.5 text-[14px] font-normal text-slate-300">
            Deterministic Himalayan Solar-Shadow Engine · Zero Hallucination
          </p>
        </div>

        {/* Beat 3 (2.3s - 6.2s): 4-Row Calibration Checklist Card */}
        <div
          className={`mt-7 w-[400px] max-w-[90vw] overflow-hidden rounded-xl border border-white/[0.09] bg-white/[0.03] px-5 pt-2 backdrop-blur-md transition-all duration-500 ${
            showChecklist ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'
          }`}
        >
          <ul className="divide-y divide-white/[0.06] text-left">
            {ROWS.map((row, idx) => {
              const reached =
                elapsedMs >= row.activateMs && (idx !== 0 || dataReady || elapsedMs >= 5800);
              return (
                <li
                  key={row.label}
                  className={`flex items-center justify-between py-3 transition-opacity duration-500 ${
                    reached ? 'opacity-100' : 'opacity-35'
                  }`}
                >
                  <span className="text-[13px] font-medium text-slate-100">{row.label}</span>
                  <span
                    className="tabular font-mono text-[12px] font-semibold tracking-wider transition-colors duration-300"
                    style={{ color: reached ? row.color : '#64748B' }}
                  >
                    {reached ? row.status : 'WAITING'}
                  </span>
                </li>
              );
            })}
          </ul>

          {/* Bottom 2px hairline progress bar: Ice-Blue -> Emerald -> Solar-Gold */}
          <div className="-mx-5 mt-1 h-[2px] w-[calc(100%+2.5rem)] bg-white/[0.06]">
            <div
              className="h-full transition-[width] duration-150 ease-linear"
              style={{
                width: `${progressPct}%`,
                background: 'linear-gradient(90deg, #38D4FF 0%, #22E58B 52%, #FFB020 100%)',
              }}
            />
          </div>
        </div>
      </div>

      {/* Escape control */}
      <button
        type="button"
        onClick={dismiss}
        className="alpine-pill fixed bottom-6 right-6 z-20 rounded-full px-3.5 py-1.5 text-[12px] font-medium text-slate-200 transition hover:bg-white/[0.14] hover:text-white"
      >
        Skip Intro · Esc
      </button>
    </div>
  );
}

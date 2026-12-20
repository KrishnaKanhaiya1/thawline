'use client';

import { useEffect, useRef, useState } from 'react';

interface AlpineIntroOverlayProps {
  /** True once initial active corridor payload is loaded (or errored out safely) */
  dataReady: boolean;
  /** True once MapLibre GL map fires its first load */
  mapReady: boolean;
  /** Called once dissolve finishes so parent can unmount */
  onDone: () => void;
}

const ROWS = [
  { label: '30m Terrarium DEM Tiles', status: 'LOADED', color: '#38D4FF' },
  { label: '72-Bearing Ridge Ray-March', status: 'EXACT', color: '#22E58B' },
  { label: 'Open-Meteo Freeze Window', status: 'CALIBRATED', color: '#FFB020' },
  { label: 'CloudFront Edge · 3 Corridors', status: 'VERIFIED', color: '#38D4FF' },
] as const;

/**
 * Single-run monotonic boot intro (~5.6–6.3 s, hard exit 6.5 s).
 * Strictly uses a single []-dependency useEffect with refs + startedRef /
 * hasCompletedRef guards so parent re-renders (dataReady / mapReady / prefetch)
 * can NEVER reset the timeline or revert checklist rows back to WAITING.
 */
export function AlpineIntroOverlay({ dataReady, mapReady, onDone }: AlpineIntroOverlayProps) {
  const [showWordmark, setShowWordmark] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);
  const [step, setStep] = useState(0); // strictly monotonic: 0 -> 1 -> 2 -> 3 -> 4
  const [progressPct, setProgressPct] = useState(0);
  const [exiting, setExiting] = useState(false);

  const startedRef = useRef(false);
  const hasCompletedRef = useRef(false);
  const exitingRef = useRef(false);
  const dataReadyRef = useRef(dataReady);
  const mapReadyRef = useRef(mapReady);
  const onDoneRef = useRef(onDone);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const rafRef = useRef<number | null>(null);

  dataReadyRef.current = dataReady;
  mapReadyRef.current = mapReady;
  onDoneRef.current = onDone;

  const triggerExit = useRef(() => {
    if (exitingRef.current || hasCompletedRef.current) return;
    exitingRef.current = true;
    setExiting(true);
    const finishTimer = setTimeout(() => {
      if (hasCompletedRef.current) return;
      hasCompletedRef.current = true;
      onDoneRef.current();
    }, 650);
    timersRef.current.push(finishTimer);
  });

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const schedule = (fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms);
      timersRef.current.push(id);
    };

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced) {
      setShowWordmark(true);
      setShowChecklist(true);
      setStep(4);
      setProgressPct(100);
      schedule(() => triggerExit.current(), 650);
    } else {
      // Beat 1 (0.0 - 1.0 s): SVG emblem animates immediately on mount
      // Beat 2 (1.0 - 1.6 s): Wordmark + subtitle fade in and stay opaque until final exit
      schedule(() => setShowWordmark(true), 950);
      // Beat 3 (1.6 - 5.2 s): Checklist card enters & rows advance monotonically (never revert!)
      schedule(() => setShowChecklist(true), 1450);
      schedule(() => setStep((s) => Math.max(s, 1)), 1650);
      schedule(() => setStep((s) => Math.max(s, 2)), 2550);
      schedule(() => setStep((s) => Math.max(s, 3)), 3450);
      schedule(() => setStep((s) => Math.max(s, 4)), 4350);

      // Smooth progress bar driven independently (1.5s -> 5.4s)
      const start = performance.now();
      const tick = (now: number) => {
        if (hasCompletedRef.current) return;
        const ms = now - start;
        const pct = Math.max(0, Math.min(100, ((ms - 1500) / 3800) * 100));
        setProgressPct(pct);
        if (ms < 5600 && !exitingRef.current) {
          rafRef.current = requestAnimationFrame(tick);
        }
      };
      rafRef.current = requestAnimationFrame(tick);

      // Beat 4 (5.6 - 6.3 s): Exit once ready, hard ceiling 5.85s -> unmounted <= 6.5s unconditionally
      schedule(() => {
        if (dataReadyRef.current && mapReadyRef.current) {
          triggerExit.current();
        }
      }, 5550);
      schedule(() => {
        setStep(4);
        setProgressPct(100);
        triggerExit.current();
      }, 5850);
    }

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        triggerExit.current();
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.removeEventListener('keydown', onKey);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      for (const id of timersRef.current) clearTimeout(id);
      timersRef.current = [];
      if (!hasCompletedRef.current) {
        startedRef.current = false;
      }
    };
  }, []);

  return (
    <div
      data-testid="alpine-intro-overlay"
      role="presentation"
      aria-label="Loading ThawLine terrain engine"
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#05080F] transition-all duration-[650ms] ease-out ${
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

      {/* Strictly horizontally centered choreography stack */}
      <div className="relative z-10 flex w-full max-w-[460px] flex-col items-center px-6 text-center">
        {/* Beat 1 (0.0s - 1.0s): Crisp 56x56 Double-Diamond Mountain + Rising Solar Arc */}
        <svg
          data-testid="intro-emblem"
          width="56"
          height="56"
          viewBox="0 0 56 56"
          fill="none"
          aria-hidden
          className="drop-shadow-[0_0_18px_rgba(56,212,255,0.28)]"
        >
          <path
            d="M 10 34 A 18 18 0 0 1 46 34"
            stroke="#FFB020"
            strokeWidth="1.75"
            strokeLinecap="round"
            className="intro-draw-arc"
          />
          <path
            d="M 14 40 L 24 20 L 34 40 Z"
            stroke="#38D4FF"
            strokeWidth="1.75"
            strokeLinejoin="round"
            className="intro-draw-peak"
          />
          <path
            d="M 24 40 L 33 25 L 42 40 Z"
            stroke="#F8FAFC"
            strokeWidth="1.75"
            strokeLinejoin="round"
            className="intro-draw-peak-2"
          />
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

        {/* Beat 2 (1.0s - 1.6s): Editorial Wordmark stays opaque until final exit */}
        <div
          data-testid="intro-wordmark"
          className={`mt-5 transition-all duration-500 ease-out ${
            showWordmark ? 'translate-y-0 opacity-100' : 'translate-y-2.5 opacity-0'
          }`}
        >
          <h1 className="font-display text-[40px] font-semibold leading-none tracking-tight text-white">
            ThawLine
          </h1>
          <p className="mt-2.5 text-[14px] font-normal text-slate-300">
            Deterministic Himalayan Solar-Shadow Engine
          </p>
        </div>

        {/* Beat 3 (1.6s - 5.2s): 4-Row Monotonic Calibration Checklist Card */}
        <div
          data-testid="intro-checklist"
          className={`mt-7 w-[400px] max-w-[90vw] overflow-hidden rounded-xl border border-white/[0.09] bg-white/[0.03] px-5 pt-2 backdrop-blur-md transition-all duration-500 ${
            showChecklist ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'
          }`}
        >
          <ul className="divide-y divide-white/[0.06] text-left">
            {ROWS.map((row, idx) => {
              const reached = step >= idx + 1;
              return (
                <li
                  key={row.label}
                  data-testid={`intro-row-${idx}`}
                  data-status={reached ? row.status : 'WAITING'}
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
              className="h-full transition-[width] duration-100 ease-linear"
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
        data-testid="intro-skip"
        onClick={() => triggerExit.current()}
        className="alpine-pill fixed bottom-6 right-6 z-20 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12px] font-medium text-slate-200 transition hover:bg-white/[0.14] hover:text-white"
      >
        Skip Intro · Esc
      </button>
    </div>
  );
}

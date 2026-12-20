'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cloud,
  Database,
  Globe,
  Layers,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CorridorPayload, CorridorPoint, FetchTelemetry } from '@/lib/schema';
import { getSunPositionIst } from '@/lib/solarClient';
import { formatBearingCompass, formatMinutes12h } from '@/lib/format';

interface AwsProofModalProps {
  open: boolean;
  onClose: () => void;
  telemetry: FetchTelemetry | null;
  payload: CorridorPayload | null;
  bottleneckPoint: CorridorPoint | null;
  currentMinutes: number;
  selectedDate: string;
}

type ModalTab = 'aws' | 'checks' | 'limits';

const VITEST_PROOFS = [
  {
    title: '100 m synthetic wall test',
    detail: 'Due-East 100 m cliff with 10° sun stops shadow at 567.1 m (±1 pixel).',
  },
  {
    title: 'Flat-plane zero-horizon check',
    detail: 'Zero-elevation terrain returns 0.0° horizon across all 72 compass bearings.',
  },
  {
    title: 'Winter solstice sun bearing',
    detail: 'Manali Dec 21 at 8:30 AM lands in SE (122°–138°); solar noon points due South (~180°).',
  },
  {
    title: 'Mercator latitude scale',
    detail: 'Ground scale at 32.3°N is 32.3 m/pixel (correcting the 38.2 m equator error).',
  },
  {
    title: 'Smooth tile-seam interpolation',
    detail: 'Elevation sampling glides continuously across PNG tile edges with zero spikes.',
  },
  {
    title: 'Safe-departure optimizer',
    detail: 'Handles icy bends, permanent canyon shade, and warm non-freeze days cleanly.',
  },
  {
    title: 'Bounded parallel fetching',
    detail: 'Concurrency pool keeps order intact, caps open requests, and surfaces errors.',
  },
];

export function AwsProofModal({
  open,
  onClose,
  telemetry,
  payload,
  bottleneckPoint,
  currentMinutes,
  selectedDate,
}: AwsProofModalProps) {
  const [tab, setTab] = useState<ModalTab>('aws');
  const isCf = telemetry?.sourceKind === 'cloudfront';

  const samplePt = bottleneckPoint ?? payload?.points[0] ?? null;
  const liveSun = samplePt
    ? getSunPositionIst(selectedDate, currentMinutes, samplePt.lat, samplePt.lon)
    : null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="proof-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#060C16]/75 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="proof-modal-title"
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="alpine-glass thin-scroll max-h-[86vh] w-full max-w-[700px] overflow-y-auto rounded-2xl p-5 sm:p-6"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-[12px] font-medium text-sun">
                  <ShieldCheck className="h-4 w-4" />
                  Verification &amp; transparency
                </div>
                <h2
                  id="proof-modal-title"
                  className="mt-1 font-display text-[24px] font-semibold leading-tight text-white"
                >
                  Proof &amp; AWS Architecture
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="rounded-lg border border-white/15 bg-white/[0.06] p-1.5 text-slate-300 transition hover:bg-white/[0.14] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 3 Clean Tabs */}
            <div
              role="tablist"
              aria-label="Proof sections"
              className="mt-4 grid grid-cols-3 rounded-xl border border-white/10 bg-black/25 p-1"
            >
              {(
                [
                  { id: 'aws', label: 'AWS Data Path' },
                  { id: 'checks', label: 'Model Checks' },
                  { id: 'limits', label: 'Limits & Honesty' },
                ] as const
              ).map((t) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(t.id)}
                    className={`rounded-lg py-2 text-[13px] font-medium transition ${
                      active ? 'bg-white text-slate-950' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Tab 1: AWS Data Path */}
            {tab === 'aws' && (
              <div className="mt-5 flex flex-col gap-4">
                <div className="rounded-xl border border-white/10 bg-[#081322]/90 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-300">
                    <span>Data locality in AWS us-east-1</span>
                    <span className="font-medium text-sun">
                      Active path: {isCf ? 'CloudFront Edge' : 'API Gateway + DynamoDB'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <PipeNode icon={Layers} label="Open Data S3" sub="elevation-tiles-prod" />
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    <PipeNode icon={Server} label="Step Functions" sub="Inline Map · 3 parallel" />
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    <PipeNode icon={Server} label="HorizonBuilder" sub="Lambda arm64" />
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    <PipeNode icon={Cloud} label="Private S3" sub="Daily 4:00 AM IST" active={isCf} />
                  </div>

                  <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                    <div
                      className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-[13px] ${
                        isCf
                          ? 'border-sun/55 bg-sun/15 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Globe className={`h-4 w-4 ${isCf ? 'text-sun' : 'text-slate-400'}`} />
                        <div>
                          <div className="font-medium">CloudFront CDN</div>
                          <div className="text-[12px] opacity-80">Pre-baked today file</div>
                        </div>
                      </div>
                      {isCf && <span className="text-[12px] font-semibold text-sun">Active</span>}
                    </div>
                    <div
                      className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-[13px] ${
                        !isCf && telemetry
                          ? 'border-ice/55 bg-ice/15 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Database
                          className={`h-4 w-4 ${!isCf && telemetry ? 'text-ice' : 'text-slate-400'}`}
                        />
                        <div>
                          <div className="font-medium">API Gateway + DynamoDB</div>
                          <div className="text-[12px] opacity-80">On-demand date cache</div>
                        </div>
                      </div>
                      {!isCf && telemetry && (
                        <span className="text-[12px] font-semibold text-ice">Active</span>
                      )}
                    </div>
                  </div>
                </div>

                {telemetry && (
                  <div className="rounded-xl border border-white/10 bg-[#081322]/90 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span className="font-medium text-white">Live browser response</span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-sun/45 bg-sun/15 px-2.5 py-0.5 text-[12px] font-medium text-amber-100">
                        <CheckCircle2 className="h-3.5 w-3.5 text-sun" />
                        HTTP <span className="font-mono">{telemetry.status}</span> · Schema valid
                      </span>
                    </div>
                    <div className="mt-2 break-all rounded-lg bg-black/35 px-3 py-2 font-mono text-[12px] text-slate-200">
                      GET {telemetry.url}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <Stat label="Latency" value={`${telemetry.latencyMs} ms`} />
                      <Stat label="Payload" value={`${(telemetry.byteSize / 1024).toFixed(1)} KB`} />
                      <Stat
                        label="Cache header"
                        value={
                          telemetry.xCache ??
                          telemetry.thawlineCache ??
                          (telemetry.corsExposePresent ? 'None' : 'CORS hidden')
                        }
                      />
                      <Stat
                        label="Edge POP"
                        value={telemetry.cfPop ?? (telemetry.corsExposePresent ? 'None' : 'CORS hidden')}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Model Checks (7 Vitest Proofs + Live Sun Check) */}
            {tab === 'checks' && (
              <div className="mt-5 flex flex-col gap-3">
                {liveSun && samplePt && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ice/40 bg-ice/10 px-4 py-3 text-[13px]">
                    <span className="text-slate-100">
                      Live check at <span className="font-mono">{formatMinutes12h(currentMinutes)}</span>{' '}
                      ({samplePt.lat.toFixed(2)}°N, {samplePt.lon.toFixed(2)}°E)
                    </span>
                    <span className="tabular font-mono font-semibold text-white">
                      Sun {liveSun.altitudeDeg.toFixed(1)}° · {Math.round(liveSun.bearingDeg)}°{' '}
                      {formatBearingCompass(liveSun.bearingDeg)}
                    </span>
                  </div>
                )}

                <div className="rounded-xl border border-white/10 bg-[#081322]/90 p-3.5">
                  <div className="mb-2.5 text-[13px] font-medium text-slate-200">
                    7 deterministic tests in{' '}
                    <code className="font-mono text-[12px] text-ice">infra/src/core/core.test.ts</code>
                  </div>
                  <ul className="space-y-2">
                    {VITEST_PROOFS.map((p) => (
                      <li
                        key={p.title}
                        className="flex items-start gap-2.5 rounded-lg bg-white/[0.04] px-3 py-2 text-[13px]"
                      >
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sun" />
                        <div>
                          <div className="font-medium text-white">{p.title}</div>
                          <div className="text-[12.5px] text-slate-300">{p.detail}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* Tab 3: Limits & Honesty */}
            {tab === 'limits' && (
              <div className="mt-5 flex flex-col gap-3 text-[13.5px] leading-relaxed text-slate-200">
                <div className="rounded-xl border border-sun/40 bg-sun/10 p-4">
                  <div className="flex items-center gap-2 font-semibold text-amber-100">
                    <AlertTriangle className="h-4 w-4 text-sun" />
                    What ThawLine measures — and what it does not
                  </div>
                  <p className="mt-2">
                    ThawLine computes when steep mountain ridges block direct sunlight using{' '}
                    <strong>~30 m Terrarium elevation data</strong> from AWS Open Data, paired with
                    overnight forecast temperature and precipitation from Open-Meteo.
                  </p>
                </div>
                <ul className="space-y-2.5 rounded-xl border border-white/10 bg-[#081322]/90 p-4">
                  <li>
                    <strong className="text-white">± 8 minute clearance uncertainty:</strong> Each
                    elevation pixel spans roughly 32 m across Himalayan valleys, so exact first-sun
                    clearing times carry a natural ridge-cell window of about ±8 minutes.
                  </li>
                  <li>
                    <strong className="text-white">Not modeled:</strong> Tree canopies, rock
                    overhangs, retaining walls, wind chill, snow-clearing schedules, or road salt.
                  </li>
                  <li>
                    <strong className="text-white">No ice-free guarantee:</strong> ThawLine never
                    uses AI to promise ice-free asphalt. Always follow Border Roads Organisation and
                    local district advisories and drive for visible conditions.
                  </li>
                </ul>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function PipeNode({
  icon: Icon,
  label,
  sub,
  active,
}: {
  icon: typeof Server;
  label: string;
  sub: string;
  active?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 ${
        active
          ? 'border-sun/50 bg-sun/15 text-white'
          : 'border-white/10 bg-white/[0.04] text-slate-100'
      }`}
    >
      <Icon className={`h-4 w-4 ${active ? 'text-sun' : 'text-ice'}`} />
      <div>
        <div className="text-[12px] font-medium leading-tight">{label}</div>
        <div className="text-[12px] text-slate-300">{sub}</div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-white/[0.05] px-3 py-2">
      <div className="text-[12px] text-slate-300">{label}</div>
      <div className="tabular mt-0.5 truncate font-mono text-[13px] font-semibold text-white">
        {value}
      </div>
    </div>
  );
}

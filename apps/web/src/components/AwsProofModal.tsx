'use client';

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
import type { FetchTelemetry } from '@/lib/schema';

interface AwsProofModalProps {
  open: boolean;
  onClose: () => void;
  telemetry: FetchTelemetry | null;
}

export function AwsProofModal({ open, onClose, telemetry }: AwsProofModalProps) {
  const isCf = telemetry?.sourceKind === 'cloudfront';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="aws-proof-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="aws-proof-title"
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="glass-obsidian thin-scroll max-h-[88vh] w-full max-w-[740px] overflow-y-auto rounded-2xl p-5 sm:p-6"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 font-mono text-[9.5px] uppercase tracking-[0.18em] text-ice">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Live AWS Edge Telemetry & Scientific Scope
                </div>
                <h2 id="aws-proof-title" className="mt-1 font-display text-2xl font-medium tracking-tight text-bone">
                  us-east-1 Data Locality Pipeline
                </h2>
                <p className="mt-0.5 text-xs text-telemetry">
                  Zero mocked metrics. Every header, byte size, and roundtrip below is measured live
                  in your browser.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="rounded-full border border-white/12 bg-white/[0.04] p-1.5 text-telemetry transition hover:border-white/25 hover:text-bone"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Interactive Architecture Diagram */}
            <div className="mt-5 rounded-xl border border-white/[0.08] bg-[#04060A]/80 p-4">
              <div className="mb-3 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.14em] text-telemetry">
                <span>Active Serving Path Highlighted</span>
                <span className={isCf ? 'text-sunlit' : 'text-ice'}>
                  {isCf ? 'CloudFront OAC Edge' : 'API Gateway + DynamoDB'}
                </span>
              </div>

              {/* Row 1: Compute pipeline */}
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                <Node icon={Layers} label="Open Data S3" sub="elevation-tiles-prod" />
                <ArrowRight className="h-3 w-3 shrink-0 text-white/25" />
                <Node icon={Server} label="Step Functions" sub="Inline Map · 3×" />
                <ArrowRight className="h-3 w-3 shrink-0 text-white/25" />
                <Node icon={Server} label="HorizonBuilder" sub="1024 MB arm64" />
                <ArrowRight className="h-3 w-3 shrink-0 text-white/25" />
                <Node icon={Cloud} label="Private S3" sub="/horizons + /public" active={isCf} />
              </div>

              {/* Row 2: Serving paths */}
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <div
                  className={`flex items-center justify-between rounded-lg border px-3 py-2.5 font-mono text-[10px] transition ${
                    isCf
                      ? 'border-sunlit/50 bg-sunlit/10 text-bone shadow-[0_0_24px_rgba(34,229,139,0.12)]'
                      : 'border-white/[0.07] bg-white/[0.02] text-telemetry'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Globe className={`h-4 w-4 ${isCf ? 'text-sunlit' : 'text-telemetry'}`} />
                    <div>
                      <div className="font-medium">CloudFront Edge (OAC)</div>
                      <div className="text-[9px] opacity-75">Pre-baked 04:00 AM IST</div>
                    </div>
                  </div>
                  {isCf && (
                    <span className="rounded-full bg-sunlit/20 px-2 py-0.5 text-[8.5px] uppercase text-sunlit">
                      Active
                    </span>
                  )}
                </div>

                <div
                  className={`flex items-center justify-between rounded-lg border px-3 py-2.5 font-mono text-[10px] transition ${
                    !isCf && telemetry
                      ? 'border-ice/50 bg-ice/10 text-bone shadow-[0_0_24px_rgba(56,232,255,0.12)]'
                      : 'border-white/[0.07] bg-white/[0.02] text-telemetry'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Database
                      className={`h-4 w-4 ${!isCf && telemetry ? 'text-ice' : 'text-telemetry'}`}
                    />
                    <div>
                      <div className="font-medium">API GW + DynamoDB</div>
                      <div className="text-[9px] opacity-75">Custom date cache-aside</div>
                    </div>
                  </div>
                  {!isCf && telemetry && (
                    <span className="rounded-full bg-ice/20 px-2 py-0.5 text-[8.5px] uppercase text-ice">
                      Active
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Real HTTP Response Inspector */}
            {telemetry && (
              <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#04060A]/80 p-4 font-mono">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[9.5px] uppercase tracking-[0.14em] text-telemetry">
                    Last Measured HTTP Response
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-sunlit/35 bg-sunlit/10 px-2 py-0.5 text-[9px] text-sunlit">
                    <CheckCircle2 className="h-2.5 w-2.5" />
                    HTTP {telemetry.status} · Zod VALID
                  </span>
                </div>
                <div className="mt-2 break-all rounded-lg border border-white/[0.06] bg-black/40 px-3 py-2 text-[10px] text-bone/90">
                  GET {telemetry.url}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                  <Metric label="Roundtrip" value={`${telemetry.latencyMs} ms`} />
                  <Metric label="Payload Size" value={`${(telemetry.byteSize / 1024).toFixed(2)} KB`} />
                  <Metric
                    label="Edge x-cache"
                    value={telemetry.xCache ?? (telemetry.corsExposePresent ? '—' : 'CORS hidden*')}
                  />
                  <Metric
                    label="CF POP / DDB"
                    value={
                      telemetry.cfPop ??
                      telemetry.thawlineCache ??
                      (telemetry.corsExposePresent ? '—' : 'CORS hidden*')
                    }
                  />
                </div>
                {!telemetry.corsExposePresent && (
                  <p className="mt-2.5 font-sans text-[10.5px] leading-relaxed text-telemetry">
                    * Browser security hides custom response headers (
                    <code className="text-bone/80">x-cache</code>,{' '}
                    <code className="text-bone/80">x-amz-cf-pop</code>,{' '}
                    <code className="text-bone/80">x-thawline-cache</code>) until{' '}
                    <code className="text-bone/80">Access-Control-Expose-Headers</code> is
                    deployed from the updated <code className="text-bone/80">infra/template.yaml</code>.
                    Verify directly via <code className="text-bone/80">npm run verify:live</code>.
                  </p>
                )}
                {telemetry.usedFallbackToApiGw && (
                  <p className="mt-1.5 font-sans text-[10.5px] text-shaded">
                    CloudFront object for today was not yet baked — seamlessly fell back to API
                    Gateway on-demand computation.
                  </p>
                )}
              </div>
            )}

            {/* Explicit Engineering & DEM Scientific Limits Card */}
            <div className="mt-4 rounded-xl border border-shaded/30 bg-shaded/[0.06] p-4">
              <div className="flex items-center gap-2 font-mono text-[9.5px] uppercase tracking-[0.14em] text-shaded">
                <AlertTriangle className="h-3.5 w-3.5" />
                Engineering & Scientific Scope (Mandatory Transparency)
              </div>
              <ul className="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-bone/85">
                <li>
                  • <strong>What ThawLine computes:</strong> Deterministic topographic ridge
                  solar-shade windows using ~30 m resolution AWS Open Data Terrarium DEM tiles
                  (Web Mercator z=12) paired with Open-Meteo overnight freeze thresholds.
                </li>
                <li>
                  • <strong>What ThawLine does NOT model:</strong> Tree canopies, cliff overhangs,
                  retaining walls, road-surface thermal inertia, wind chill, snow-clearing
                  operations, or real-time wet asphalt.
                </li>
                <li>
                  • <strong>Not an AI black-ice guarantee:</strong> ThawLine never claims ice-free
                  pavement or predicts black ice with ML. Always obey BRO/district advisories and
                  drive for observed road conditions.
                </li>
              </ul>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Node({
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
          ? 'border-sunlit/40 bg-sunlit/10 text-bone'
          : 'border-white/[0.08] bg-white/[0.03] text-bone/85'
      }`}
    >
      <Icon className={`h-3.5 w-3.5 ${active ? 'text-sunlit' : 'text-ice/80'}`} />
      <div>
        <div className="text-[9.5px] font-medium leading-tight">{label}</div>
        <div className="text-[8px] text-telemetry">{sub}</div>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-white/[0.03] px-2.5 py-2">
      <div className="text-[8px] uppercase tracking-[0.1em] text-telemetry">{label}</div>
      <div className="tabular mt-0.5 truncate text-[11px] font-medium text-bone">{value}</div>
    </div>
  );
}

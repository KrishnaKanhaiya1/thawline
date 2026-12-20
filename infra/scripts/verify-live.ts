import { CORRIDORS } from '../src/shared/corridors.js';
import { todayIstIso } from '../src/core/solar.js';

const CF_BASE =
  process.env.THAWLINE_CF_BASE ?? 'https://d2e5tt0othotyn.cloudfront.net';
const API_BASE =
  process.env.THAWLINE_API_BASE ??
  'https://phf9hhe20c.execute-api.us-east-1.amazonaws.com/prod';

const TODAY_IST = process.env.THAWLINE_DATE ?? todayIstIso();
const CUSTOM_DATE = process.env.THAWLINE_CUSTOM_DATE ?? '2026-12-21';

interface CheckRow {
  source: string;
  corridor: string;
  date: string;
  status: number;
  ms: string;
  kb: string;
  cache: string;
  pop: string;
  verdict: 'PASS' | 'WARN' | 'FAIL';
  detail: string;
}

function validatePayloadShape(json: unknown, expectedId: string, expectedDate: string): string | null {
  if (!json || typeof json !== 'object') return 'Not an object';
  const obj = json as Record<string, unknown>;
  if (obj.corridorId !== expectedId) return `corridorId mismatch (${String(obj.corridorId)})`;
  if (obj.date !== expectedDate) return `date mismatch (${String(obj.date)})`;
  if (!Array.isArray(obj.timeSlots) || obj.timeSlots.length < 10) return 'invalid timeSlots';
  if (!Array.isArray(obj.points) || obj.points.length < 10) return 'invalid points';
  const slotsLen = obj.timeSlots.length;
  for (const pt of obj.points as Array<Record<string, unknown>>) {
    if (typeof pt.sunlitMask !== 'string' || pt.sunlitMask.length !== slotsLen) {
      return `sunlitMask length mismatch at index ${String(pt.index)}`;
    }
    if (typeof pt.lat !== 'number' || typeof pt.lon !== 'number' || typeof pt.elevationM !== 'number') {
      return `invalid coords/elevation at index ${String(pt.index)}`;
    }
  }
  return null;
}

async function probe(
  source: string,
  url: string,
  corridorId: string,
  date: string,
): Promise<CheckRow> {
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      headers: {
        Origin: 'http://localhost:3000',
        'Accept-Encoding': 'gzip, br',
      },
      signal: AbortSignal.timeout(15_000),
    });
    const buf = await res.arrayBuffer();
    const ms = `${Math.round(performance.now() - t0)}ms`;
    const kb = `${(buf.byteLength / 1024).toFixed(1)} KB`;
    const cache =
      res.headers.get('x-cache') ??
      res.headers.get('x-thawline-cache') ??
      '—';
    const pop = res.headers.get('x-amz-cf-pop') ?? '—';

    if (!res.ok) {
      return {
        source,
        corridor: corridorId,
        date,
        status: res.status,
        ms,
        kb,
        cache,
        pop,
        verdict: 'FAIL',
        detail: `HTTP ${res.status}`,
      };
    }

    const text = new TextDecoder().decode(buf);
    const json = JSON.parse(text) as {
      points: unknown[];
      weather?: { frostRisk?: string; overnightMinTempC?: number };
      recommendation?: { leaveAt?: string | null };
      horizonProfiles?: Record<string, number[]>;
    };
    const err = validatePayloadShape(json, corridorId, date);
    if (err) {
      return {
        source,
        corridor: corridorId,
        date,
        status: res.status,
        ms,
        kb,
        cache,
        pop,
        verdict: 'FAIL',
        detail: err,
      };
    }

    const hasProfiles = Boolean(json.horizonProfiles && Object.keys(json.horizonProfiles).length > 0);
    const expose = res.headers.get('access-control-expose-headers');
    const detail = [
      `pts=${json.points.length}`,
      `frost=${json.weather?.frostRisk ?? '?'}`,
      `leave=${json.recommendation?.leaveAt ?? 'CLEAR'}`,
      hasProfiles ? 'horizons=YES' : 'horizons=NO(v1)',
      expose ? 'expose=OK' : 'expose=MISSING',
    ].join(' ');

    return {
      source,
      corridor: corridorId,
      date,
      status: res.status,
      ms,
      kb,
      cache,
      pop,
      verdict: buf.byteLength < 85 * 1024 ? 'PASS' : 'WARN',
      detail,
    };
  } catch (e) {
    return {
      source,
      corridor: corridorId,
      date,
      status: 0,
      ms: `${Math.round(performance.now() - t0)}ms`,
      kb: '0 KB',
      cache: '—',
      pop: '—',
      verdict: 'FAIL',
      detail: e instanceof Error ? e.message : String(e),
    };
  }
}

async function main() {
  const rows: CheckRow[] = [];
  const ids = Object.keys(CORRIDORS);

  console.log(`\nThawLine Live E2E Verification — today(IST)=${TODAY_IST}, custom=${CUSTOM_DATE}\n`);

  for (const id of ids) {
    // CloudFront today (run twice to verify warm HIT)
    rows.push(await probe('CF-1', `${CF_BASE}/public/${id}/${TODAY_IST}.json`, id, TODAY_IST));
    rows.push(await probe('CF-2', `${CF_BASE}/public/${id}/${TODAY_IST}.json`, id, TODAY_IST));
    // API Gateway custom date
    rows.push(await probe('API', `${API_BASE}/corridor/${id}?date=${CUSTOM_DATE}`, id, CUSTOM_DATE));
  }

  console.table(rows);

  const failures = rows.filter((r) => r.verdict === 'FAIL');
  if (failures.length > 0) {
    console.error(`\nFAILED: ${failures.length}/${rows.length} checks failed.\n`);
    process.exit(1);
  }
  console.log(`\nALL ${rows.length}/${rows.length} LIVE CHECKS PASSED.\n`);
}

main();

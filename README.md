# ThawLine — Himalayan Solar-Shadow & Safe-Departure Engine

> **At 06:40 AM on a Himalayan pass, weather apps say "Sunny."**
> Steep valley walls keep key hairpins in deep ridge shadow for 2–4 hours after astronomical sunrise — locking overnight frost and meltwater across asphalt long after the peaks glow gold.

**ThawLine** is a deterministic, zero-ML topographic solar-shadow engine and 3D terrain explorer built for **WeMakeDevs x AWS Builder Center — Winter Hacks**. It ingests **AWS Open Data Terrarium DEM tiles** inside `us-east-1`, precomputes 72-bearing horizon profiles via **AWS Step Functions**, bakes compact daily safety JSONs at **04:00 AM IST**, and serves them globally from **Amazon CloudFront** — letting drivers see *exact* sunlit clearing windows and simulate departures bend-by-bend before turning the key.

---

## Live Production AWS Endpoints

| Path | Endpoint | Backing Service | Typical Response |
| --- | --- | --- | --- |
| **Today's Pre-Baked (IST)** | `https://d2e5tt0othotyn.cloudfront.net/public/{corridorId}/{YYYY-MM-DD}.json` | CloudFront OAC → Private S3 | `64–95 ms` warm edge hit (`BLR50-P1`), `8–13 KB` |
| **Custom Date On-Demand** | `https://phf9hhe20c.execute-api.us-east-1.amazonaws.com/prod/corridor/{corridorId}?date={YYYY-MM-DD}` | HTTP API Gateway → Lambda → DynamoDB cache-aside | `HIT`/`MISS` with 24h TTL |

### Corridors Covered
- `manali-atal-tunnel` — Manali → Atal Tunnel (South Portal), NH-3 (`1,894–3,069 m`)
- `kufri-narkanda` — Kufri → Narkanda, NH-5 (`2,200–2,708 m`)
- `tangmarg-gulmarg` — Tangmarg → Gulmarg (`2,150–2,650 m`)

---

## Architecture — `us-east-1` Data Locality

```mermaid
flowchart LR
    OD["AWS Open Data S3\nelevation-tiles-prod"] --> SFN["Step Functions\nInline Map (3x parallel)"]
    SFN --> HB["HorizonBuilderLambda\n1024 MB arm64"]
    HB -->|"/horizons/{id}.json"| S3["Private S3 Bucket\nOAC + AES256"]
    EB["EventBridge Scheduler\n04:00 AM IST (22:30 UTC)"] --> DB["DailyBakeLambda\n512 MB arm64"]
    S3 --> DB
    OM["Open-Meteo Hourly\nTemp / Dew / Precip"] --> DB
    DB -->|"/public/{id}/{date}.json"| S3
    DB -->|"48h TTL"| DDB["DynamoDB\nThawLineCache"]
    S3 --> CF["CloudFront CDN\nhttp2and3 + OAC"]
    CF --> WEB["apps/web\nNext.js + MapLibre 3D"]
    WEB --> APIGW["API Gateway\nHTTP API (prod)"]
    APIGW --> DQ["DateQueryLambda\nValidation + Cache-Aside"]
    DQ <--> DDB
    S3 --> DQ
    OM --> DQ
```

### Why This Design Scales for $0
- **Data Locality in `us-east-1`:** `HorizonBuilderLambda` pulls Terrarium PNG tiles directly from `elevation-tiles-prod` in the same region ($0 cross-region transfer).
- **Precomputed Static Horizons:** Terrain doesn't move — the heavy 72-bearing × 150-step bilinear ray-march runs once per corridor, not per user request.
- **Least-Privilege IAM:** Every Lambda uses prefix-scoped S3 statements (`/horizons/*` vs `/public/*`) and exact DynamoDB actions (`GetItem`/`PutItem` — no `Scan`, `DeleteItem`, or wildcard `*`).
- **Observable Edge Telemetry:** Custom CloudFront `ResponseHeadersPolicy` and API Gateway `ExposeHeaders` expose `x-cache`, `x-amz-cf-pop`, `x-amz-cf-id`, `x-thawline-cache`, `x-thawline-source`, and `x-thawline-compute-ms` (redeploy `infra/` to activate on the live distribution).

---

## Deterministic Solar & Ray-Marching Math (`infra/src/core/`)

1. **Terrarium Elevation Decode:** `pngjs` 4-byte RGBA stride `(y * 256 + x) * 4`, decoded as `elevation_m = R * 256 + G + B / 256 - 32768`.
2. **Web Mercator Cosine Ground Scale (`z=12`):**
   $$\text{mpp}(\phi, z) = \frac{156543.03392 \cdot \cos(\phi)}{2^z}$$
   At Manali ($32.3^\circ\text{N}$), this yields **~32.3 m/px** (correcting the 18% error of ignoring latitude cosine).
3. **Bilinear Tile-Seam Interpolation:** Elevation samples sit at pixel centers `(i + 0.5)`, interpolated smoothly across stitched tile boundaries with zero nearest-neighbor staircase artifacts.
4. **72-Bearing Horizon Ray-March:** For every $5^\circ$ compass bearing $\theta$, marches $150 \times 32\text{ m}$ ($\approx 4.8\text{ km}$) using Web Mercator southward $y$-sign `dx = +sin(θ)`, `dy = -cos(θ)`, recording $\max_s \operatorname{atan2}(h_s - h_0, d_s)$.
5. **Solar Bearing Alignment:** Converts `suncalc` South-based clockwise azimuth (rad) to true-North compass bearing: `(((azRad * 180 / Math.PI) + 180) % 360 + 360) % 360`.
6. **Direct-Sun & Safe-Departure Rule:**
   - Point is sunlit when $\alpha_{\text{sun}} > 0^\circ$ and $\alpha_{\text{sun}} > H_{\text{ridge}}(\theta_{\text{sun}})$.
   - Overnight freeze rule triggers `HIGH` when overnight (20:00–07:00 IST) min temp $\le 1.0^\circ\text{C}$, or $\le 2.5^\circ\text{C}$ with precipitation $> 0.2\text{ mm}$.
   - For speed $v$ (km/h) and bend distance $d_i$ (km) clearing at $t_{\text{sun},i}$, safe departure is $\max_i \operatorname{round}(t_{\text{sun},i} - 60 \cdot d_i / v)$.
   - Permanent ravine shade (`firstSun === null`) on a freezing day explicitly remains `freezeRisk: true`.

---

## Verification — 7 Deterministic Vitest Proofs

Run the full backend proof suite, TypeScript check, and live AWS E2E probe:

```bash
cd infra
npm install
npm test            # 7 deterministic analytic proofs (Vitest)
npm run build       # tsc --noEmit (strict ES2022 / NodeNext)
npm run verify:live # Probes live CloudFront & API Gateway across all 3 corridors
```

| # | Proof | Assertion |
| --- | --- | --- |
| 1 | 100 m Vertical Wall (Due East) | At $10^\circ$ sun, shadow ends at ~567.1 m ($\pm 1.1$ pixel) |
| 2 | Flat-Plane Zero-Horizon Sanity | Zero DEM returns `0°` across all 72 bearings |
| 3 | `suncalc` Winter Solstice Bearing | Manali Dec 21 08:30 IST in `122°–138°` (SE), solar noon `~180°` (S) + calendar date validation |
| 4 | Web Mercator Cosine Scale | `z=12` at $32.3^\circ\text{N}$ is `~32.3 m/px` (not `38.2 m/px` equator value) |
| 5 | Bilinear Tile-Seam Continuity | Monotonic continuous ramp across `x=255 -> 256` tile boundary |
| 6 | Safe-Departure Optimizer | Frozen bend optimization, permanent-shade `freezeRisk: true` safety, warm-day clear |
| 7 | Bounded `mapWithConcurrency` | Order preservation, strict in-flight concurrency cap, rejection propagation |

---

## Frontend 3D Explorer (`apps/web/`)

Built with **Next.js 15 (static export) + TypeScript + Tailwind CSS + MapLibre GL v5 + Zod + Framer Motion + Lucide**.

- **Color-Blind Safe Alpine Cinema Palette:** Ice-Blue (`#38D4FF`, deepened glow for severe cold `<= -3°C`) for icy freeze shade, Alpine Slate (`#94A3B8`) for warm non-freezing shade, and Solar Amber-Gold (`#FFB020`) for direct sunlight — paired with natural satellite color, slate-blue sky, and sunrise lighting.
- **3 Clean Surfaces (>= 12px font floor, plain English):**
  1. **Top-Left Decision Card:** Corridor tabs (`Manali` / `Kufri` / `Gulmarg`), `Leave HH:MM AM` hero directive with plain-English causal sentence (`± 8 min` ridge-cell uncertainty), dynamic **Before / After** strip (`Leave 06:40 AM → X icy bends` vs `Leave HH:MM AM → 0 icy bends`), and `Settings` popover (Date & Driving Speed).
  2. **Top-Right Ridge Shadow Check:** Real 72-bearing mountain skyline silhouette (`30 m DEM`) with solar trajectory arc and ray switching from Ice-Blue blocked wall to Solar-Gold direct beam.
  3. **Bottom Playback & Test-Drive Dock:** `Play Sunrise` sweep (`6:30 → 11:30 AM`), stationary `Test Drive` simulator, shaded road profile bar, and `Valley` / `Orbit` / `2D` cameras.
- **Offline Ready & Shareable:** Prefetches all 3 corridors into `localStorage` (`thawline_cache_v2:*`) for instant switching with no mountain signal, plus a **Phone Card** overlay (`?corridor=...&date=...&speed=...` URL sharing) and tabbed **Proof & AWS** modal (`AWS Data Path`, `Model Checks`, `Limits & Honesty`).

```bash
cd apps/web
npm install
npm run dev     # Works out-of-the-box against live AWS endpoints (no .env required)
npm run build   # Static export -> apps/web/out/ (Amplify / CloudFront / Vercel ready)
```

---

## Deploying Backend Updates (`infra/`)

> **Stability note:** All CloudFormation Logical IDs, S3 bucket name (`thawline-artifacts-${AWS::AccountId}`), and DynamoDB table/key schema (`ThawLineCache`, `corridorId` HASH / `date` RANGE) are strictly preserved.

```bash
cd infra
sam build && sam deploy
```

To regenerate horizon files and daily pre-baked payloads after deploy:
```bash
aws stepfunctions start-execution \
  --region us-east-1 \
  --state-machine-arn "<STATE_MACHINE_ARN>" \
  --input '["manali-atal-tunnel", "kufri-narkanda", "tangmarg-gulmarg"]'
```

---

## Explicit Engineering & Scientific Scope

- **What ThawLine computes:** Deterministic topographic ridge solar-shadow windows at ~30 m DEM resolution (`z=12` Web Mercator Terrarium) combined with Open-Meteo overnight freeze thresholds (`temp`, `dew_point`, `precipitation`).
- **What ThawLine does NOT model:** Tree canopies, rock overhangs, retaining walls, wind chill, asphalt thermal inertia, snow-clearing operations, or live wet pavement.
- **No black-ice guarantees:** ThawLine does **not** use AI/ML to predict black ice or guarantee ice-free roads. Always follow BRO/district advisories and drive for real-world conditions.

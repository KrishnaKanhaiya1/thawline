# Ask the Dev
- https://share.gemini.google/SUxh48MBbjlI

# ThawLine — AWS Serverless Infrastructure (`infra/`)

**ThawLine** is a 3D Himalayan Winter Road Safety & Safe-Departure Engine. Mountain ridges keep key Himalayan roads and hairpin bends in shadow for hours after sunrise, leaving overnight frost and black ice frozen even when weather apps report sunny skies.

This repository contains the **AWS SAM (`infra/`)** serverless backend that ingests real 3D elevation data (AWS Open Data Terrarium), computes terrain horizon profiles in parallel, bakes daily `<50 KB` sun-shadow safety files at 4:00 AM IST, and serves on-demand custom-date queries with sub-150ms caching.

---

## Corridors Covered
* `manali-atal-tunnel` — Manali to Atal Tunnel (South Portal)
* `kufri-narkanda` — Kufri to Narkanda (NH-5)
* `tangmarg-gulmarg` — Tangmarg to Gulmarg

---

## Architecture Overview

```text
[AWS Open Data: s3://elevation-tiles-prod]
                    │
                    ▼
[AWS Step Functions (Inline Map — 3 Corridors in Parallel)]
                    │
                    ▼
        [HorizonBuilderLambda (1024 MB, arm64)]
                    │  writes static /horizons/{id}.json
                    ▼
       [Amazon S3 (Private Bucket + OAC)] ◄────────────────────────┐
          │                         │                              │
          │ reads horizons          │ serves /public/{id}/{date}   │
          ▼                         ▼                              │
[EventBridge Scheduler]      [Amazon CloudFront CDN]               │
  (04:00 AM IST Daily)       (x-cache: Hit from cloudfront)        │
          │                                                        │
          ▼                                                        │
  [DailyBakeLambda] ──► Open-Meteo API ──► writes /public/*.json ──┘
          │
          └──► writes cache (48h TTL) ──► [Amazon DynamoDB (ThawLineCache)]
                                                        ▲
                                                        │ cache-aside (HIT/MISS)
[Frontend App] ──► [API Gateway (HTTP API)] ──► [DateQueryLambda]
```

### AWS Services Used
1. **Amazon S3 (`thawline-artifacts-<account-id>`):** 100% private bucket storing static mountain horizon profiles (`/horizons/{corridorId}.json`) and daily pre-baked `<50 KB` safety files (`/public/{corridorId}/{date}.json`).
2. **AWS Step Functions (`BuildCorridorsStateMachine`) + `HorizonBuilderLambda`:** Inline Map state that processes all 3 Himalayan corridors in parallel, pulling Terrarium DEM tiles and running `@thawline/core` ray-marching (`1024 MB` RAM, `60s` timeout, `arm64`).
3. **Amazon EventBridge Scheduler + `DailyBakeLambda`:** Scheduled daily at **04:00 AM IST** (`cron(30 22 * * ? *)` UTC) to combine static horizons with live Open-Meteo overnight weather, bake `/public/` JSONs, and warm DynamoDB.
4. **API Gateway (HTTP API) + `DateQueryLambda` + DynamoDB (`ThawLineCache`):** Handles custom date queries (`GET /corridor/{id}?date=YYYY-MM-DD`) using a DynamoDB cache-aside pattern with automatic TTL expiration.
5. **Amazon CloudFront (with OAC):** Edge-caches `/public/*` JSONs with `Cache-Control: public, max-age=3600, s-maxage=86400` for fast loads on patchy mountain 3G.

---

## API & Data Contract

### Endpoints (GET — No Auth Required)
* **Today's Pre-Baked Data (CloudFront CDN):**
  ```text
  GET https://<CLOUDFRONT_DOMAIN>/public/{corridorId}/{YYYY-MM-DD}.json
  ```
* **Custom Date Query (API Gateway + DynamoDB Cache):**
  ```text
  GET https://<API_GATEWAY_URL>/prod/corridor/{corridorId}?date={YYYY-MM-DD}
  ```

### Response JSON Schema
Both endpoints return the exact same compact `<50 KB` JSON format:

```json
{
  "corridorId": "manali-atal-tunnel",
  "name": "Manali – Atal Tunnel (South Portal)",
  "date": "2026-12-21",
  "generatedAt": "2026-12-19T18:14:22.734Z",
  "weather": {
    "overnightMinTempC": -2.4,
    "precipMm": 0.4,
    "frostRisk": "HIGH"
  },
  "recommendation": {
    "leaveAt": "09:40",
    "speedKmh": 35,
    "controllingPointIndex": 48
  },
  "timeSlots": ["06:00", "06:10", "06:20", "...", "16:30"],
  "points": [
    {
      "index": 0,
      "lat": 32.2432,
      "lon": 77.1887,
      "km": 0,
      "elevationM": 1894,
      "firstSun": "07:30",
      "lastSun": "16:30",
      "freezeRisk": true,
      "sunlitMask": "0000000001111111111111111111111111111111111111111111111111111111"
    }
  ]
}
```

### Frontend Time-Slider Color Logic
Each character in `sunlitMask` (`"0"` = shaded, `"1"` = sunlit) aligns 1-to-1 with `timeSlots`. For slider index `i`:
* `point.sunlitMask[i] === "1"` → **Sunlit (Green)**
* `point.sunlitMask[i] === "0"` and `point.freezeRisk === true` → **Freeze-Risk (Red)**
* `point.sunlitMask[i] === "0"` and `point.freezeRisk === false` → **Shaded (Blue/Gray)**

---

## Project Structure

```text
infra/
├── template.yaml                  # Complete AWS SAM stack
├── samconfig.toml                 # Deployment parameters
├── package.json                   # AWS SDK v3, pngjs, suncalc, esbuild
├── tsconfig.json
└── src/
    ├── core/                      # @thawline/core math & DEM engine
    ├── shared/corridors.ts        # Corridor waypoints & payload formatter
    ├── horizon-builder/index.ts   # Step Functions parallel DEM worker
    ├── daily-bake/index.ts        # 04:00 AM IST EventBridge baker
    └── date-query/index.ts        # API Gateway + DynamoDB cache-aside handler
```

---

## Deployment Guide

### Prerequisites
* Node.js 20+
* AWS CLI configured (`aws configure`)
* AWS SAM CLI installed (`sam --version`)

### 1. Install Dependencies & Deploy
```bash
cd infra
npm install
export PATH="$PWD/node_modules/.bin:$PATH"
sam build && sam deploy
```

### 2. Build Static Terrain Horizons (Step Functions)
Trigger the parallel Inline Map across all 3 corridors (replace `<REGION>` and `<STATE_MACHINE_ARN>` from the deploy outputs):
```bash
aws stepfunctions start-execution \
  --region <REGION> \
  --state-machine-arn "<STATE_MACHINE_ARN>" \
  --input '["manali-atal-tunnel", "kufri-narkanda", "tangmarg-gulmarg"]'
```

### 3. Trigger Initial Daily Bake
Populate S3 `/public/` and DynamoDB immediately without waiting for 04:00 AM IST:
```bash
aws lambda invoke \
  --region <REGION> \
  --function-name $(aws cloudformation describe-stack-resources --region <REGION> --stack-name thawline-prod --query "StackResources[?LogicalResourceId=='DailyBakeLambda'].PhysicalResourceId" --output text) \
  /tmp/bake-out.json && cat /tmp/bake-out.json
```

### 4. Verify Caching
```bash
# CloudFront Edge Cache (run twice -> verify x-cache: Hit from cloudfront)
curl -I "https://<CLOUDFRONT_DOMAIN>/public/manali-atal-tunnel/<YYYY-MM-DD>.json"

# DynamoDB Cache-Aside (run twice -> verify X-ThawLine-Cache: MISS then HIT)
curl -i "https://<API_GATEWAY_URL>/prod/corridor/manali-atal-tunnel?date=2026-12-21" | head -n 10
```

---

## Security & Cost Design
* **Least-Privilege IAM:** Every Lambda function uses scoped SAM policy templates (`S3ReadPolicy`, `S3WritePolicy`, `DynamoDBCrudPolicy`)—no wildcard `*` write permissions or hardcoded credentials.
* **Private S3 + OAC:** All public S3 access is blocked; only CloudFront can read `/public/*` via Origin Access Control (SigV4).
* **$0 Serverless Footprint:** Uses Node.js 20 on `arm64` (Graviton2), DynamoDB `PAY_PER_REQUEST` with TTL, HTTP API Gateway, and pre-baked static JSONs—operating completely within AWS Free Tier limits.

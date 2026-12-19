=== Ask the Dev
- https://share.gemini.google/SUxh48MBbjlI

ThawLine Backend API & JSON Contract (us-east-1 — LIVE)

=== 1. LIVE ENDPOINTS (GET, no body/auth needed) ===
- Today's pre-baked data (Fast CloudFront CDN, <50 KB):
  GET https://d9silwetc73u4.cloudfront.net/public/{corridorId}/{YYYY-MM-DD}.json

- Custom date query (On-demand API + DynamoDB cache):
  GET https://a5nttwv9o1.execute-api.us-east-1.amazonaws.com/prod/corridor/{corridorId}?date={YYYY-MM-DD}

Valid corridorId values:
- manali-atal-tunnel
- kufri-narkanda
- tangmarg-gulmarg

Live test URL (stub):
https://a5nttwv9o1.execute-api.us-east-1.amazonaws.com/prod/corridor/manali-atal-tunnel?date=2026-12-21


=== 2. OUTPUT JSON FORMAT ===
{
  "corridorId": "manali-atal-tunnel",
  "name": "Manali – Atal Tunnel (South Portal)",
  "date": "2026-12-21",
  "generatedAt": "2026-12-21T04:00:12+05:30",
  "weather": {
    "overnightMinTempC": -4.2,
    "dewPointC": -6.1,
    "precipMm": 0.4,
    "frostRisk": "HIGH"
  },
  "recommendation": {
    "leaveAt": "10:15",
    "reason": "Last high-risk shaded hairpin (Solang Hairpin #4) receives direct sunlight at 10:00 AM (+15m thaw buffer).",
    "firstSunlitTime": "07:45",
    "fullyClearTime": "10:15"
  },
  "timeSlots": [
    "07:00", "07:15", "07:30", "07:45", "08:00", "08:15",
    "08:30", "08:45", "09:00", "09:15", "09:30", "09:45",
    "10:00", "10:15", "10:30", "10:45", "11:00"
  ],
  "segments": [
    {
      "id": "seg-001",
      "coords": [[77.1887, 32.2432], [77.1895, 32.2451]],
      "elevationM": 2140,
      "isHairpin": false,
      "sunHitTime": "08:15",
      "thawTime": "08:30",
      "sunlitMask": "00000111111111111"
    },
    {
      "id": "seg-014",
      "name": "Solang Hairpin #4",
      "coords": [[77.1562, 32.3164], [77.1558, 32.3179]],
      "elevationM": 2890,
      "isHairpin": true,
      "sunHitTime": "10:00",
      "thawTime": "10:15",
      "sunlitMask": "00000000000011111"
    }
  ]
}


=== 3. KEY-BY-KEY EXPLANATION ===

Top-Level:
- corridorId (string): Unique road ID (manali-atal-tunnel | kufri-narkanda | tangmarg-gulmarg).
- name (string): Display title for the UI header.
- date (string): Evaluated date in YYYY-MM-DD format.
- generatedAt (string): ISO-8601 IST timestamp of when the data was baked/cached.

weather:
- overnightMinTempC (number): Lowest overnight temp (°C). If <= 0, shaded segments are Freeze-Risk (red).
- dewPointC (number): Dew point (°C) for frost/black-ice likelihood.
- precipMm (number): Overnight rain/snow precipitation (mm).
- frostRisk (string): Overall risk badge ("LOW" | "MODERATE" | "HIGH").

recommendation:
- leaveAt (string): Recommended safe departure time (HH:MM IST).
- reason (string): Plain-English explanation naming the bottleneck bend.
- firstSunlitTime (string): When the first road segment receives direct sunlight.
- fullyClearTime (string): When the last freeze-risk segment finishes thawing.

timeSlots:
- timeSlots (string[]): Ordered 15-min timestamps powering the time slider. Length matches every sunlitMask.

segments (array of road stretches):
- id (string): Unique segment ID (for MapLibre feature ID).
- name (string, optional): Landmark/hairpin name for the bend inspector.
- coords ([lng, lat][]): Road polyline points in GeoJSON/MapLibre [longitude, latitude] order.
- elevationM (number): Altitude in meters above sea level.
- isHairpin (boolean): true if sharp hairpin bend (for highlighting/pins).
- sunHitTime (string): Exact time (HH:MM) sunlight clears the mountain ridge.
- thawTime (string): sunHitTime + thaw buffer when ice is expected to melt.
- sunlitMask (string): Binary string ("0" = shaded, "1" = sunlit) aligned 1-to-1 with timeSlots.

Time Slider Color Logic (for slider index i):
- sunlitMask[i] === "1" -> Sunlit (Green)
- sunlitMask[i] === "0" && weather.overnightMinTempC <= 0 -> Freeze-Risk (Red)
- sunlitMask[i] === "0" && weather.overnightMinTempC > 0 -> Shaded (Blue/Gray)

CORS: Currently open (*) for local dev. Send your deployed frontend URL tomorrow so I can lock CORS before 1:30 PM.

---
name: arx-flight-intelligence
description: Extend ARX flight-globe layers with public aviation feeds, source provenance, and safe provider handling.
---

# ARX Flight Intelligence

1. Read `resources/catalog.json` and `resources/godseye-integration.md` before adding a provider.
2. Keep provider logic behind a small adapter. Preserve source, observation time, rate limits, and error states.
3. Treat ADS-B positions as reported observations. Do not infer passenger identity, ownership, or complete routes from an ICAO address or single state vector.
4. Show missing values as unknown. Do not present stale markers as live.
5. Keep keys server-side and review provider terms before enabling feeds.
6. Narrate only available telemetry and identify it as approximate public-feed data.

Current implementation: Three.js globe, regional ADS-B.lol polling, selected-aircraft card, and browser speech synthesis.

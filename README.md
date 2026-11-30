# ProteusMatrix Engine — Edge & Web Worker Data Transformation Suite

Public engineering repository for **[ProteusMatrix.com](https://proteusmatrix.com)** — 1,216 deterministic client-side Web Worker and Cloudflare Workers data transformation utilities spanning geospatial, regulated fintech/EDI/healthcare, and schema-codegen domains.

## Architecture Overview

- **`src/data/matrix-registry.ts`**: Declarative catalog of `1,216` deterministic format converters across 3 domains (`geospatial-tabular`, `regulated-fintech-sec`, `ops-schema-codegen`) with assimilation policies (`full_clean`, `schema_and_scrubbed_only`, `local_quarantine`).
- **`src/workers/transmute.worker.ts` & `src/lib/transmute-core.ts`**: Off-thread Web Worker compute pipeline returning deterministic outputs, byte/compression metrics, and SHA-256 verification digests.
- **`src/lib/pii-scrubber.ts`**: Automated PII/PHI detection and redaction (`evaluateAndScrubForAssimilation`, `detectPhiSignature`, `scrubSensitiveText`) prior to schema transformation or payload analysis.
- **`src/lib/edge-cache.ts` & `src/middleware.ts`**: Cloudflare Workers edge caching, security headers, and dynamic sitemap/search-index routes.
- **`tests/matrix/`**: Vitest suites verifying 1,216-tool registry integrity, navigation graph, PII scrubbing, and ZIP payload safety.

## Local Development & Verification

```bash
npm ci
npm test
npm run build
```

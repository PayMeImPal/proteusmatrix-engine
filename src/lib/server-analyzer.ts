import {
  MATRIX_TOOLS,
  TOOL_BY_SLUG,
  type AssimilationPolicy,
  type MatrixToolSpec,
} from '../data/matrix-registry';
import { readBoundedBytes } from './bounded-body';
import { detectPhiSignature, scrubSensitiveText } from './pii-scrubber';

export const MAX_ANALYZE_SAMPLE_BYTES = 64 * 1024;
const MAX_ANALYZE_BODY_BYTES = MAX_ANALYZE_SAMPLE_BYTES + 8 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 40;

interface RateBucket {
  count: number;
  resetAt: number;
}

const analyzeRateBuckets = new Map<string, RateBucket>();

export function resetAnalyzeRateLimiter(): void {
  analyzeRateBuckets.clear();
}

export function checkAnalyzeRateLimit(
  clientKey: string,
  nowMs = Date.now()
): { allowed: boolean; retryAfterSec: number } {
  const existing = analyzeRateBuckets.get(clientKey);
  if (!existing || nowMs >= existing.resetAt) {
    analyzeRateBuckets.set(clientKey, {
      count: 1,
      resetAt: nowMs + RATE_WINDOW_MS,
    });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (existing.count >= RATE_MAX_REQUESTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export interface DetectedFormatMatch {
  formatId: string;
  label: string;
  confidencePct: number;
  reason: string;
}

export interface PayloadAnomaly {
  severity: 'ok' | 'info' | 'warn';
  code: string;
  detail: string;
}

export interface PipelineChainHop {
  slug: string;
  shortTitle: string;
  policy: AssimilationPolicy;
}

export interface RecommendedChain {
  title: string;
  rationale: string;
  hops: PipelineChainHop[];
}

export interface AnalyzePayloadResult {
  ok: true;
  rawBytes: number;
  shannonEntropy: number;
  theoreticalMinBytes: number;
  lineCount: number;
  printableAsciiPct: number;
  byteClasses: {
    whitespacePct: number;
    digitsPct: number;
    alphaPct: number;
    structuralPct: number;
    highBytePct: number;
  };
  gzipBytes: number;
  deflateBytes: number;
  gzipRatioPct: number;
  deflateRatioPct: number;
  redactionCount: number;
  categoriesRedacted: string[];
  detectedFormats: DetectedFormatMatch[];
  anomalies: PayloadAnomaly[];
  recommendedChains: RecommendedChain[];
}

const FALLBACK_LABELS: Record<string, string> = {
  geojson: 'GeoJSON FeatureCollection',
  wkt: 'Well-Known Text (WKT)',
  topojson: 'TopoJSON Topology',
  kml: 'Keyhole Markup Language (KML)',
  'x12-850-po': 'ANSI X12 850 Purchase Order',
  'hl7-v2-adt': 'HL7 v2.x ADT Message',
  'x12-837p-claim': 'HIPAA X12 837P Professional Claim',
  'swift-mt103': 'SWIFT MT103 Wire Transfer',
  'iso20022-pain001': 'ISO 20022 pain.001 Credit Transfer XML',
  'har-12-archive': 'HTTP Archive (HAR 1.2)',
  'openapi-31-json': 'OpenAPI 3.1 Specification JSON',
  'curl-command': 'cURL HTTP CLI Command',
  'posix-cron': 'POSIX Crontab Expression',
  'nginx-access-log': 'Nginx Combined Access Log',
  'prometheus-openmetrics': 'Prometheus / OpenMetrics Exposition',
  'metes-bounds-legal': 'Surveyor Metes & Bounds Legal Description',
  'sql-create-table': 'SQL CREATE TABLE DDL',
  'yaml-manifest': 'YAML Configuration Manifest',
  'toml-config': 'TOML Configuration File',
  jsonl: 'JSON Lines (JSONL)',
  'relational-csv': 'Relational CSV',
  'json-payload': 'JSON Object / Array Payload',
};

const { FORMAT_LABEL_BY_ID, ADJACENCY_BY_SOURCE } = (() => {
  const labels = new Map<string, string>(Object.entries(FALLBACK_LABELS));
  const adj = new Map<string, MatrixToolSpec[]>();

  for (const tool of MATRIX_TOOLS) {
    labels.set(tool.sourceFormat.id, tool.sourceFormat.label);
    labels.set(tool.targetFormat.id, tool.targetFormat.label);
    const list = adj.get(tool.sourceFormat.id);
    if (list) {
      list.push(tool);
    } else {
      adj.set(tool.sourceFormat.id, [tool]);
    }
  }

  return { FORMAT_LABEL_BY_ID: labels, ADJACENCY_BY_SOURCE: adj };
})();

function toBufferBackedBytes(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text);
  const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  copy.set(encoded);
  return copy;
}

async function measureCompressedBytes(
  bytes: Uint8Array<ArrayBuffer>,
  format: 'gzip' | 'deflate-raw'
): Promise<number> {
  if (typeof CompressionStream === 'undefined') {
    return bytes.byteLength;
  }
  try {
    const cs = new CompressionStream(format);
    const writer = cs.writable.getWriter();
    const reader = cs.readable.getReader();

    const readTotal = async (): Promise<number> => {
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) total += value.byteLength;
      }
      return total;
    };

    const [, total] = await Promise.all([
      writer.write(bytes).then(() => writer.close()),
      readTotal(),
    ]);
    return total;
  } catch {
    return bytes.byteLength;
  }
}

function scoreGrammars(text: string): DetectedFormatMatch[] {
  const trimmed = text.trim();
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  let parsedJson: unknown = undefined;
  let isJson = false;
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      parsedJson = JSON.parse(trimmed);
      isJson = true;
    } catch {
      isJson = false;
    }
  }

  const candidates: DetectedFormatMatch[] = [];
  const pushScore = (formatId: string, confidencePct: number, reason: string) => {
    const clamped = Math.max(0, Math.min(99, Math.round(confidencePct)));
    if (clamped <= 0) return;
    candidates.push({
      formatId,
      label: FORMAT_LABEL_BY_ID.get(formatId) ?? formatId,
      confidencePct: clamped,
      reason,
    });
  };

  // JSON-family structural grammars
  if (isJson && parsedJson !== null && typeof parsedJson === 'object') {
    const obj = Array.isArray(parsedJson)
      ? null
      : (parsedJson as Record<string, unknown>);

    if (
      obj &&
      ((obj.type === 'FeatureCollection' && Array.isArray(obj.features)) ||
        (obj.type === 'Feature' && 'geometry' in obj) ||
        (typeof obj.type === 'string' &&
          /^(Point|MultiPoint|LineString|MultiLineString|Polygon|MultiPolygon|GeometryCollection)$/.test(
            obj.type
          ) &&
          ('coordinates' in obj || 'geometries' in obj)))
    ) {
      pushScore('geojson', 98, 'RFC 7946 GeoJSON root type and geometry members');
    }

    if (obj && obj.type === 'Topology' && typeof obj.objects === 'object' && obj.objects !== null) {
      pushScore('topojson', 97, 'TopoJSON Topology container with objects/arcs');
    }

    if (
      obj &&
      typeof obj.log === 'object' &&
      obj.log !== null &&
      Array.isArray((obj.log as Record<string, unknown>).entries)
    ) {
      pushScore('har-12-archive', 97, 'HAR 1.2 log.entries HTTP capture array');
    }

    if (
      obj &&
      typeof obj.openapi === 'string' &&
      obj.openapi.startsWith('3.') &&
      typeof obj.paths === 'object' &&
      obj.paths !== null
    ) {
      pushScore('openapi-31-json', 97, `OpenAPI ${obj.openapi} specification paths`);
    }

    pushScore(
      'json-payload',
      Array.isArray(parsedJson) ? 84 : 82,
      'Valid RFC 8259 JSON structure'
    );
  } else {
    if (/"type"\s*:\s*"FeatureCollection"/.test(trimmed) && /"features"\s*:/.test(trimmed)) {
      pushScore('geojson', 78, 'GeoJSON FeatureCollection markers');
    }
    if (/"type"\s*:\s*"Topology"/.test(trimmed) && /"objects"\s*:/.test(trimmed)) {
      pushScore('topojson', 76, 'TopoJSON Topology markers');
    }
    if (/"openapi"\s*:\s*"3\./.test(trimmed) && /"paths"\s*:/.test(trimmed)) {
      pushScore('openapi-31-json', 76, 'OpenAPI 3.x markers');
    }
    if (/"log"\s*:\s*\{[\s\S]*"entries"\s*:\s*\[/.test(trimmed)) {
      pushScore('har-12-archive', 75, 'HAR 1.2 log/entries markers');
    }
  }

  // JSONL (multi-line independent JSON objects)
  if (!isJson && lines.length >= 2) {
    let validJsonLines = 0;
    for (const line of lines.slice(0, 50)) {
      if (
        (line.startsWith('{') && line.endsWith('}')) ||
        (line.startsWith('[') && line.endsWith(']'))
      ) {
        try {
          JSON.parse(line);
          validJsonLines++;
        } catch {
          // ignore
        }
      }
    }
    const sampleLen = Math.min(lines.length, 50);
    if (validJsonLines >= 2 && validJsonLines / sampleLen >= 0.7) {
      pushScore('jsonl', 95, `${validJsonLines}/${sampleLen} lines parse as standalone JSON records`);
    }
  }

  // WKT spatial literals
  if (
    /^\s*(?:SRID=\d+;)?(?:POINT|LINESTRING|POLYGON|MULTIPOINT|MULTILINESTRING|MULTIPOLYGON|GEOMETRYCOLLECTION)\s*(?:Z|M|ZM)?\s*\(/im.test(
      trimmed
    )
  ) {
    pushScore('wkt', 96, 'OGC WKT geometry primitive signature');
  }

  // XML family (KML, ISO 20022 pain.001, generic XML)
  if (/<kml\b/i.test(trimmed) && (/<Placemark\b/i.test(trimmed) || /opengis\.net\/kml/i.test(trimmed))) {
    pushScore('kml', 97, 'KML <kml>/<Placemark> spatial XML schema');
  }
  if (
    (/pain\.001/i.test(trimmed) || /<CstmrCdtTrfInitn\b/.test(trimmed)) &&
    (/<Document\b/.test(trimmed) || /<PmtInf\b/.test(trimmed))
  ) {
    pushScore('iso20022-pain001', 98, 'ISO 20022 pain.001 CstmrCdtTrfInitn credit transfer XML');
  }
  if (/\bMISMO\b/i.test(trimmed) && /<DEAL\b/i.test(trimmed)) {
    pushScore('mismo-34-xml', 95, 'MISMO v3.4 DEAL/COLLATERAL mortgage XML');
  }
  if (/^\s*(?:<\?xml\b|<[A-Za-z_][A-Za-z0-9:_-]*[\s>])/.test(trimmed) && /<\/[A-Za-z_][A-Za-z0-9:_-]*>/.test(trimmed)) {
    pushScore('xml-document', 70, 'Well-formed XML element tree');
  }

  // Healthcare & Supply-Chain EDI
  if (/(?:^|\r?\n)MSH\|/.test(trimmed) && (/\bPID\|/.test(trimmed) || /\bEVN\|/.test(trimmed) || /\bADT\^/.test(trimmed))) {
    pushScore('hl7-v2-adt', 98, 'HL7 v2 MSH|/PID| clinical segment delimiter signature');
  }
  if (/\bST\*837\*/.test(trimmed) || /005010X222/.test(trimmed) || (/\bISA\*/.test(trimmed) && /\bCLM\*/.test(trimmed))) {
    pushScore('x12-837p-claim', 98, 'ANSI X12 837P healthcare claim ST*837/CLM* envelope');
  }
  if (/\bST\*850\*/.test(trimmed) || (/\bISA\*/.test(trimmed) && (/\bBEG\*/.test(trimmed) || /\bPO1\*/.test(trimmed)))) {
    pushScore('x12-850-po', 97, 'ANSI X12 850 purchase order ST*850/BEG* envelope');
  }

  // Financial Wire
  if (/:20:/.test(trimmed) && (/:32A:/.test(trimmed) || /:50K:/.test(trimmed) || /:59:/.test(trimmed) || /\{1:F01/.test(trimmed))) {
    pushScore('swift-mt103', 97, 'SWIFT MT103 :20:/:32A:/:50K: wire block fields');
  }

  // cURL command
  if (/^\s*curl\s+/m.test(trimmed) && (/(?:https?:\/\/|\s-[XHd]\s|\s--(?:header|request|data)\b)/i.test(trimmed))) {
    pushScore('curl-command', 96, 'cURL CLI invocation with HTTP flags/URL');
  }

  // Nginx Combined Access Log
  const nginxHits = lines.filter((l) =>
    /^\S+\s+\S+\s+\S+\s+\[[^\]]+\]\s+"(?:GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+[^"]+"\s+\d{3}\s+\d+/.test(l)
  ).length;
  if (nginxHits > 0) {
    pushScore(
      'nginx-access-log',
      nginxHits >= 2 ? 97 : 92,
      `Nginx Combined Log Format (${nginxHits} matching HTTP access line${nginxHits > 1 ? 's' : ''})`
    );
  }

  // CEF & Syslog observability extras
  if (/^CEF:\d+\|[^|]*\|[^|]*\|/m.test(trimmed)) {
    pushScore('cef-security-log', 96, 'ArcSight CEF:0 security event pipe header');
  }
  if (/^<\d{1,3}>1\s+\d{4}-\d{2}-\d{2}T/m.test(trimmed)) {
    pushScore('syslog-rfc5424', 94, 'RFC 5424 priority/ISO-8601 syslog stream');
  }

  // Prometheus / OpenMetrics (metric names cannot end in ':' before value, distinguishing YAML 'key: 123')
  const hasPromComments = /^#\s+(?:HELP|TYPE)\s+[a-zA-Z_:][a-zA-Z0-9_:]*/m.test(trimmed);
  const promSamples = lines.filter((l) =>
    /^[a-zA-Z_][a-zA-Z0-9_]*(?::[a-zA-Z0-9_]+)*(\{[^}]*\})?\s+[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?(?:\s+\d+)?$/.test(l)
  ).length;
  if (hasPromComments || promSamples >= 2) {
    pushScore(
      'prometheus-openmetrics',
      hasPromComments ? 97 : 90,
      'OpenMetrics HELP/TYPE directives and labeled numeric samples'
    );
  }

  // Surveyor Metes & Bounds Legal Description
  const hasBearings =
    /[NS]\s*\d{1,3}[°d\s]+\d{1,2}['’m\s]+(?:\d{1,2}(?:\.\d+)?["”s]?\s*)?[EW]/i.test(trimmed);
  const hasPob = /\b(?:BEGINNING\s+AT|POINT\s+OF\s+BEGINNING|THENCE)\b/i.test(trimmed);
  if ((hasBearings && hasPob) || (hasBearings && /\b(?:FT|FEET|CHAINS|RODS)\b/i.test(trimmed))) {
    pushScore('metes-bounds-legal', 97, 'Quadrant bearing traverse calls (THENCE/DEG/FT)');
  }

  // POSIX Cron (5-field expression with optional trailing command, excluding 6/7-field Quartz with '?' or weekday names)
  const cronHits = lines.filter(
    (l) =>
      !l.startsWith('#') &&
      /^(?:@(?:hourly|daily|weekly|monthly|yearly|annually|reboot)|(?:\*|\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)(?:\/\d+)?(?:\s+(?:\*|\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)(?:\/\d+)?){4})(?:\s+(?!\?)(?!MON|TUE|WED|THU|FRI|SAT|SUN)\S.*)?$/.test(
        l
      )
  ).length;
  if (cronHits > 0 && !isJson) {
    pushScore(
      'posix-cron',
      94,
      `5-field POSIX crontab schedule expression (${cronHits} line${cronHits > 1 ? 's' : ''})`
    );
  }

  // SQL CREATE TABLE DDL
  if (/\bCREATE\s+(?:OR\s+REPLACE\s+)?TABLE\b[\s\S]*\(/i.test(trimmed)) {
    pushScore('sql-create-table', 95, 'SQL CREATE TABLE DDL block');
  } else if (/\bINSERT\s+INTO\b[\s\S]*\bVALUES\b/i.test(trimmed)) {
    pushScore('sql-create-table', 74, 'SQL INSERT statement syntax');
  }

  // TOML Config
  if (!isJson && !/^</.test(trimmed)) {
    const tomlSections = lines.filter((l) => /^\[[A-Za-z0-9_.-]+\]$/.test(l)).length;
    const tomlAssigns = lines.filter((l) =>
      /^[A-Za-z0-9_.-]+\s*=\s*(?:"[^"]*"|'[^']*'|\d+(?:\.\d+)?|true|false|\[.*\])$/.test(l)
    ).length;
    if (tomlAssigns >= 2 || (tomlSections >= 1 && tomlAssigns >= 1)) {
      pushScore('toml-config', 88, 'TOML [section] headers and typed key = value pairs');
    }
  }

  // YAML Manifest
  if (!isJson && !/^</.test(trimmed) && !/^\s*curl\s+/m.test(trimmed)) {
    const yamlLines = lines.filter((l) =>
      /^(?:---|\s*-\s+\S+|\s*[A-Za-z_][A-Za-z0-9_.-]*:\s*(?:\S.*)?)$/.test(l)
    ).length;
    if (yamlLines >= 2) {
      const hasManifestKeys = /^(?:apiVersion|kind|services|openapi|name|service_name):/m.test(trimmed);
      pushScore(
        'yaml-manifest',
        hasManifestKeys ? 90 : 82,
        'YAML key: value indentation and sequence framing'
      );
    }
  }

  // Relational CSV
  if (!isJson && !/^</.test(trimmed) && !/\bMSH\||\bISA\*/.test(trimmed) && lines.length >= 2) {
    const commaCounts = lines
      .slice(0, 20)
      .filter((l) => !l.startsWith('#'))
      .map((l) => (l.match(/,/g) ?? []).length);
    const firstCommas = commaCounts[0] ?? 0;
    if (
      commaCounts.length >= 2 &&
      firstCommas >= 1 &&
      commaCounts.every((c) => c === firstCommas)
    ) {
      pushScore(
        'relational-csv',
        87,
        `Consistent ${firstCommas + 1}-column comma-delimited tabular rows`
      );
    }
  }

  candidates.sort((a, b) => b.confidencePct - a.confidencePct);
  if (candidates.length === 0) {
    pushScore('json-payload', 15, 'Unclassified text fallback — inspect structure manually');
  }

  return candidates.slice(0, 5);
}

function buildRecommendedChains(
  topFormatId: string,
  currentSlug?: string
): RecommendedChain[] {
  const startSpec = currentSlug ? TOOL_BY_SLUG.get(currentSlug) : undefined;
  const originFormat = topFormatId || startSpec?.sourceFormat.id || 'json-payload';
  const firstHops = ADJACENCY_BY_SOURCE.get(originFormat) ?? [];

  const chains: RecommendedChain[] = [];
  const seenKeys = new Set<string>();

  const addChain = (
    title: string,
    rationale: string,
    hops: MatrixToolSpec[]
  ) => {
    if (chains.length >= 4) return;
    const key = hops.map((h) => h.slug).join('->');
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    chains.push({
      title,
      rationale,
      hops: hops.map((h) => ({
        slug: h.slug,
        shortTitle: h.shortTitle,
        policy: h.assimilationPolicy,
      })),
    });
  };

  // Prioritize 2-hop chains via clean intermediates for multi-stage pipelines
  const cleanFirstHops = firstHops.filter((t) => t.assimilationPolicy === 'full_clean');
  const orderedFirst = [
    ...cleanFirstHops,
    ...firstHops.filter((t) => t.assimilationPolicy !== 'full_clean'),
  ];

  for (const hop1 of orderedFirst.slice(0, 12)) {
    if (chains.length >= 2) break;
    const secondHops = (ADJACENCY_BY_SOURCE.get(hop1.targetFormat.id) ?? []).filter(
      (h2) =>
        h2.targetFormat.id !== originFormat &&
        h2.targetFormat.id !== hop1.targetFormat.id
    );
    const preferredHop2 =
      secondHops.find((h2) => h2.assimilationPolicy === 'full_clean') ??
      secondHops[0];
    if (preferredHop2) {
      addChain(
        `${hop1.sourceFormat.shortLabel} → ${hop1.targetFormat.shortLabel} → ${preferredHop2.targetFormat.shortLabel}`,
        `2-hop pipeline normalizing ${hop1.sourceFormat.shortLabel} via ${hop1.targetFormat.shortLabel} into ${preferredHop2.targetFormat.shortLabel}`,
        [hop1, preferredHop2]
      );
    }
  }

  // Add direct 1-hop routes from top detected format (excluding currentSlug if already on it)
  for (const hop1 of orderedFirst) {
    if (chains.length >= 4) break;
    if (currentSlug && hop1.slug === currentSlug) continue;
    addChain(
      `${hop1.sourceFormat.shortLabel} → ${hop1.targetFormat.shortLabel}`,
      `Direct 1-hop ${hop1.engineFamily} transmutation (${hop1.assimilationPolicy})`,
      [hop1]
    );
  }

  // Fallback if currentSlug was the only route
  if (chains.length === 0 && startSpec) {
    addChain(
      startSpec.shortTitle,
      `Active route (${startSpec.assimilationPolicy})`,
      [startSpec]
    );
  }

  return chains;
}

/** Run all 4 server-side payload analysis passes on scrubbed sample text. */
export async function analyzePayload(
  rawSample: string,
  currentSlug?: string
): Promise<AnalyzePayloadResult> {
  // Mandatory scrub BEFORE any metric/grammar/anomaly output so secrets are never echoed
  const scrubbed = scrubSensitiveText(rawSample);
  const safeText = scrubbed.text;
  const bytes = toBufferBackedBytes(safeText);
  const rawBytes = bytes.byteLength;

  const freq = new Uint32Array(256);
  let whitespace = 0;
  let digits = 0;
  let alpha = 0;
  let structural = 0;
  let highByte = 0;
  let printableAscii = 0;
  let controlChars = 0;

  for (let i = 0; i < rawBytes; i++) {
    const b = bytes[i]!;
    freq[b] = (freq[b] ?? 0) + 1;

    if (b === 0x09 || b === 0x0a || b === 0x0d || b === 0x20) {
      whitespace++;
      printableAscii++;
    } else if (b >= 0x30 && b <= 0x39) {
      digits++;
      printableAscii++;
    } else if ((b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a)) {
      alpha++;
      printableAscii++;
    } else if (b >= 0x80) {
      highByte++;
    } else {
      structural++;
      if (b >= 0x21 && b <= 0x7e) {
        printableAscii++;
      } else {
        controlChars++;
      }
    }
  }

  let entropyRaw = 0;
  if (rawBytes > 0) {
    for (let i = 0; i < 256; i++) {
      const count = freq[i] ?? 0;
      if (count === 0) continue;
      const p = count / rawBytes;
      entropyRaw -= p * Math.log2(p);
    }
  }
  const shannonEntropy = Number(Math.max(0, Math.min(8, entropyRaw)).toFixed(2));
  const theoreticalMinBytes = Math.ceil((rawBytes * shannonEntropy) / 8);
  const lineCount = safeText.length === 0 ? 0 : safeText.split(/\r?\n/).length;

  const pct = (count: number): number =>
    rawBytes > 0 ? Number(((count / rawBytes) * 100).toFixed(1)) : 0;

  const printableAsciiPct = pct(printableAscii);
  const byteClasses = {
    whitespacePct: pct(whitespace),
    digitsPct: pct(digits),
    alphaPct: pct(alpha),
    structuralPct: pct(structural),
    highBytePct: pct(highByte),
  };

  const [gzipBytes, deflateBytes] = await Promise.all([
    measureCompressedBytes(bytes, 'gzip'),
    measureCompressedBytes(bytes, 'deflate-raw'),
  ]);
  const gzipRatioPct =
    rawBytes > 0 ? Number(((gzipBytes / rawBytes) * 100).toFixed(1)) : 100;
  const deflateRatioPct =
    rawBytes > 0 ? Number(((deflateBytes / rawBytes) * 100).toFixed(1)) : 100;

  const detectedFormats = scoreGrammars(safeText);
  const topFormatId = detectedFormats[0]?.formatId ?? 'json-payload';

  const anomalies: PayloadAnomaly[] = [];
  if (scrubbed.redactionCount > 0) {
    anomalies.push({
      severity: 'warn',
      code: 'SENSITIVE_SECRET_DETECTED',
      detail: `Scrubbed ${scrubbed.redactionCount} sensitive pattern(s) [${scrubbed.categories.join(', ')}] before edge analysis.`,
    });
  }
  if (detectPhiSignature(rawSample)) {
    anomalies.push({
      severity: 'warn',
      code: 'HIPAA_PHI_SIGNATURE',
      detail: 'Healthcare HL7/X12/FHIR PHI signature detected; route requires local_quarantine.',
    });
  }
  if (byteClasses.highBytePct > 5) {
    anomalies.push({
      severity: 'info',
      code: 'NON_ASCII_UTF8_BYTES',
      detail: `${byteClasses.highBytePct}% non-ASCII UTF-8 bytes detected (e.g., degree symbols or multilingual fields).`,
    });
  }
  if (controlChars > 0) {
    anomalies.push({
      severity: 'warn',
      code: 'CONTROL_CHAR_ANOMALY',
      detail: `Detected ${controlChars} ASCII control byte(s); printable ASCII ratio is ${printableAsciiPct}%.`,
    });
  }
  if (shannonEntropy > 7.2) {
    anomalies.push({
      severity: 'info',
      code: 'HIGH_ENTROPY_PAYLOAD',
      detail: `Shannon entropy ${shannonEntropy} bits/byte approaches random/pre-compressed ceiling.`,
    });
  }
  if (safeText.includes('\r\n') && /(?:^|[^\r])\n/.test(safeText)) {
    anomalies.push({
      severity: 'info',
      code: 'MIXED_CRLF_LF',
      detail: 'Mixed CRLF and LF line endings detected across input lines.',
    });
  }
  if (anomalies.length === 0) {
    anomalies.push({
      severity: 'ok',
      code: 'CLEAN_HYGIENE',
      detail: 'Zero PII/secret patterns or structural framing anomalies detected across sample.',
    });
  }

  const recommendedChains = buildRecommendedChains(topFormatId, currentSlug);

  return {
    ok: true,
    rawBytes,
    shannonEntropy,
    theoreticalMinBytes,
    lineCount,
    printableAsciiPct,
    byteClasses,
    gzipBytes,
    deflateBytes,
    gzipRatioPct,
    deflateRatioPct,
    redactionCount: scrubbed.redactionCount,
    categoriesRedacted: scrubbed.categories,
    detectedFormats,
    anomalies,
    recommendedChains,
  };
}

function jsonReply(
  body: Record<string, unknown>,
  status: number,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

/** HTTP handler for POST /api/analyze-payload with rate limit & 64 KiB cap. */
export async function handleAnalyzeRequest(
  request: Request,
  nowMs = Date.now()
): Promise<Response> {
  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';

  const rate = checkAnalyzeRateLimit(clientIp, nowMs);
  if (!rate.allowed) {
    return jsonReply(
      { ok: false, error: 'RATE_LIMITED' },
      429,
      { 'Retry-After': String(rate.retryAfterSec) }
    );
  }

  const bounded = await readBoundedBytes(request, MAX_ANALYZE_BODY_BYTES);
  if (!bounded.ok) {
    return jsonReply(
      {
        ok: false,
        error: bounded.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'EMPTY_BODY',
      },
      bounded.status
    );
  }

  let parsed: { sample?: unknown; currentSlug?: unknown };
  try {
    parsed = JSON.parse(new TextDecoder().decode(bounded.bytes)) as {
      sample?: unknown;
      currentSlug?: unknown;
    };
  } catch {
    return jsonReply({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const sample = typeof parsed?.sample === 'string' ? parsed.sample : '';
  if (!sample.trim()) {
    return jsonReply({ ok: false, error: 'EMPTY_SAMPLE' }, 400);
  }

  const sampleByteLen = new TextEncoder().encode(sample).byteLength;
  if (sampleByteLen > MAX_ANALYZE_SAMPLE_BYTES) {
    return jsonReply({ ok: false, error: 'SAMPLE_TOO_LARGE' }, 413);
  }

  const currentSlug =
    typeof parsed?.currentSlug === 'string' ? parsed.currentSlug : undefined;

  const result = await analyzePayload(sample, currentSlug);
  return jsonReply(result as unknown as Record<string, unknown>, 200);
}

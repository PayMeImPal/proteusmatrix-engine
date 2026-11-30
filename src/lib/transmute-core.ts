import type { DialectConfig, MatrixToolSpec } from '../data/matrix-registry';
import type { FieldMappingEntry } from './pii-scrubber';
import {
  parseObservabilitySource,
  serializeObservabilityTarget,
} from './engines/infra-observability';
import {
  inferSchemaFromObject,
  parseScheduleAst,
  parseSchemaSource,
  serializeScheduleTarget,
  serializeSchemaTarget,
} from './engines/ops-schema';
import {
  parseMunicipalSource,
  serializeMunicipalTarget,
} from './engines/real-estate-municipal';
import {
  parseApiSource,
  parseFintechRecords,
  parseHealthcareClinical,
  serializeApiTarget,
  serializeFintechTarget,
  serializeHealthcareTarget,
} from './engines/regulated';
import { parseSpatialSource, serializeSpatialTarget } from './engines/spatial';
import {
  collectHeaders,
  parseDelimited,
  parseTabularSource,
  serializeDelimited,
  serializeTabularTarget,
  type DataRow,
} from './engines/tabular';

export interface TransmuteTargetConfig {
  slug: string;
  engineFamily: MatrixToolSpec['engineFamily'];
  sourceFormat: { id: string };
  targetFormat: { id: string };
  defaultDialect: DialectConfig;
}

export interface TransmuteResult {
  output: string;
  inputBytes: number;
  outputBytes: number;
  gzipEstimateBytes: number;
  byteDeltaPct: number;
  rowCount: number;
  lineCount: number;
  parseTimeMs: number;
  fieldMappings: FieldMappingEntry[];
  schemaSignature: string;
  warnings: string[];
}

const textEncoder = new TextEncoder();

function computeFnv1aSignature(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `SIG-${(hash >>> 0).toString(16).padStart(8, '0').toUpperCase()}`;
}

function previewString(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  const raw = typeof val === 'object' ? JSON.stringify(val) : String(val);
  return raw.length > 48 ? `${raw.slice(0, 45)}...` : raw;
}

function mappingsFromRows(rows: DataRow[], targetId: string): FieldMappingEntry[] {
  if (rows.length === 0) return [];
  const headers = collectHeaders(rows);
  const first = rows[0] ?? {};
  return headers.slice(0, 24).map((h) => {
    const val = first[h];
    const srcType = val === null ? 'null' : Array.isArray(val) ? 'array' : typeof val;
    let tgtType = srcType === 'number' ? 'DOUBLE / INT64' : srcType === 'boolean' ? 'BOOLEAN' : 'VARCHAR / STRING';
    if (targetId.includes('sql') || targetId.includes('ddl')) {
      tgtType = srcType === 'number' ? 'DOUBLE PRECISION' : srcType === 'boolean' ? 'BOOLEAN' : 'TEXT';
    }
    return {
      sourcePath: h,
      sourceType: srcType,
      targetField: h.replace(/[^a-zA-Z0-9_]/g, '_'),
      targetType: tgtType,
      nullable: rows.some((r) => r[h] === null || r[h] === undefined),
      samplePreview: previewString(val),
    };
  });
}

function estimateGzipBytes(text: string): number {
  const bytes = textEncoder.encode(text).length;
  if (bytes === 0) return 0;
  // Deterministic structural entropy estimate for server SSR summary
  const uniqueChars = new Set(text.slice(0, 2048)).size;
  const ratio = Math.min(0.85, Math.max(0.22, uniqueChars / 96));
  return Math.max(24, Math.round(bytes * ratio + 18));
}

const SINGLE_JSON_TARGETS = new Set([
  'geojson',
  'topojson',
  'parquet-rowgroup-json',
  'arrow-ipc-json',
  'fhir-r4-bundle',
  'iso20022-json',
  'openapi-31-json',
  'schedule-execution-forecast',
  'json-schema-2020',
  'avro-record-schema',
  'otlp-logs-json',
  'terraform-tfvars-json',
  'clean-json-tree',
]);

const DELIMITED_DEFAULT_MAP: Record<string, ',' | '\t' | '|'> = {
  'relational-csv': ',',
  'csv-coords': ',',
  'csv-claims-audit': ',',
  tsv: '\t',
  'psv-pipe': '|',
};

function mergeDialect(base: DialectConfig, override?: DialectConfig): DialectConfig {
  if (!override) return { ...base };
  return {
    ...base,
    ...(override.delimiter !== undefined ? { delimiter: override.delimiter } : {}),
    ...(override.srid !== undefined && Number.isFinite(override.srid) ? { srid: override.srid } : {}),
    ...(override.tableName !== undefined && override.tableName.trim() !== ''
      ? { tableName: override.tableName.trim() }
      : {}),
    ...(override.strictNulls !== undefined ? { strictNulls: override.strictNulls } : {}),
    ...(override.indent !== undefined && Number.isFinite(override.indent) ? { indent: override.indent } : {}),
    ...(override.namespace !== undefined && override.namespace.trim() !== ''
      ? { namespace: override.namespace.trim() }
      : {}),
  };
}

function applyDialectPostFormat(
  output: string,
  tgtId: string,
  fieldMappings: FieldMappingEntry[],
  dialect: DialectConfig,
  override?: DialectConfig
): string {
  if (!override || !output) return output;
  let result = output;

  // 1. Delimiter override for delimited targets
  const defaultDelim = DELIMITED_DEFAULT_MAP[tgtId];
  if (defaultDelim && override.delimiter && override.delimiter !== defaultDelim) {
    const rows = parseDelimited(result, defaultDelim);
    if (rows.length > 0) {
      result = serializeDelimited(rows, override.delimiter);
    }
  }

  // 2. Indent override for JSON single-document targets (excludes JSONL/NDJSON)
  if (override.indent !== undefined && SINGLE_JSON_TARGETS.has(tgtId)) {
    try {
      const parsed: unknown = JSON.parse(result);
      result =
        dialect.indent === 0
          ? JSON.stringify(parsed)
          : JSON.stringify(parsed, null, dialect.indent ?? 2);
    } catch {
      // keep engine output if non-JSON
    }
  }

  // 3. Strict nulls override for SQL DDL targets (non-ClickHouse)
  if (
    override.strictNulls !== undefined &&
    (tgtId === 'sql-postgres-insert' ||
      tgtId === 'sql-mysql-insert' ||
      tgtId === 'sqlite-upsert-sql' ||
      tgtId === 'duckdb-ddl' ||
      tgtId === 'snowflake-copy-ddl')
  ) {
    const nonNullableSet = new Set(
      fieldMappings.filter((m) => !m.nullable).map((m) => m.targetField)
    );
    const createEnd = result.indexOf(');');
    if (createEnd > 0) {
      const ddlHead = result.slice(0, createEnd);
      const rest = result.slice(createEnd);
      const updatedHead = ddlHead
        .split('\n')
        .map((line) => {
          const colM = /^(\s*["`]?([a-zA-Z0-9_]+)["`]?\s+[A-Z0-9_(),\s]+?)(,?)$/.exec(line);
          if (!colM || /^\s*CREATE\s+TABLE/i.test(line)) return line;
          const body = colM[1]!.replace(/\s+NOT\s+NULL/gi, '');
          const comma = colM[3] ?? '';
          const colName = colM[2]!;
          if (override.strictNulls && nonNullableSet.has(colName)) {
            return `${body} NOT NULL${comma}`;
          }
          return `${body}${comma}`;
        })
        .join('\n');
      result = `${updatedHead}${rest}`;
    }
  }

  return result;
}

export function transmuteCore(
  rawInput: string,
  tool: TransmuteTargetConfig,
  dialectOverride?: DialectConfig
): TransmuteResult {
  const t0 = performance.now();
  const warnings: string[] = [];
  const dialect = mergeDialect(tool.defaultDialect, dialectOverride);
  const srcId = tool.sourceFormat.id;
  const tgtId = tool.targetFormat.id;

  let output = '';
  let rowCount = 0;
  let fieldMappings: FieldMappingEntry[] = [];

  switch (tool.engineFamily) {
    case 'spatial': {
      const features = parseSpatialSource(srcId, rawInput, warnings);
      output = serializeSpatialTarget(tgtId, features, dialect);
      rowCount = features.length;
      const sampleRows: DataRow[] = features.map((f) => ({
        geometry_type: f.type,
        ...f.properties,
      }));
      fieldMappings = mappingsFromRows(sampleRows, tgtId);
      break;
    }

    case 'tabular': {
      const rows = parseTabularSource(srcId, rawInput, warnings);
      output = serializeTabularTarget(tgtId, rows, dialect);
      rowCount = rows.length;
      fieldMappings = mappingsFromRows(rows, tgtId);
      break;
    }

    case 'healthcare': {
      const clinical = parseHealthcareClinical(srcId, rawInput);
      output = serializeHealthcareTarget(tgtId, clinical, dialect);
      rowCount = clinical.auditRows.length;
      fieldMappings = mappingsFromRows(clinical.auditRows, tgtId);
      break;
    }

    case 'fintech': {
      const rows = parseFintechRecords(srcId, rawInput);
      output = serializeFintechTarget(tgtId, rows, dialect);
      rowCount = rows.length;
      fieldMappings = mappingsFromRows(rows, tgtId);
      break;
    }

    case 'api': {
      const endpoints = parseApiSource(srcId, rawInput);
      output = serializeApiTarget(tgtId, endpoints);
      rowCount = endpoints.length;
      fieldMappings = endpoints.slice(0, 12).map((ep, idx) => ({
        sourcePath: `${ep.method} ${ep.url}`,
        sourceType: 'http_endpoint',
        targetField: ep.name || `endpoint_${idx + 1}`,
        targetType: tgtId,
        nullable: ep.bodyJson === null,
        samplePreview: previewString(ep.bodyJson ?? ep.url),
      }));
      break;
    }

    case 'schedule': {
      const ast = parseScheduleAst(srcId, rawInput);
      output = serializeScheduleTarget(tgtId, ast);
      rowCount = 1;
      fieldMappings = [
        { sourcePath: 'minute', sourceType: 'cron_field', targetField: 'minute', targetType: tgtId, nullable: false, samplePreview: ast.minute },
        { sourcePath: 'hour', sourceType: 'cron_field', targetField: 'hour', targetType: tgtId, nullable: false, samplePreview: ast.hour },
        { sourcePath: 'dayOfMonth', sourceType: 'cron_field', targetField: 'day_of_month', targetType: tgtId, nullable: false, samplePreview: ast.dayOfMonth },
        { sourcePath: 'month', sourceType: 'cron_field', targetField: 'month', targetType: tgtId, nullable: false, samplePreview: ast.month },
        { sourcePath: 'dayOfWeek', sourceType: 'cron_field', targetField: 'day_of_week', targetType: tgtId, nullable: false, samplePreview: ast.dayOfWeek },
      ];
      break;
    }

    case 'schema': {
      const parsed = parseSchemaSource(srcId, rawInput, warnings);
      const modelName =
        dialectOverride?.tableName &&
        dialectOverride.tableName.trim() !== '' &&
        dialectOverride.tableName !== 'proteus_records'
          ? dialectOverride.tableName.trim()
          : parsed.modelName;
      const fields =
        dialectOverride?.strictNulls === false
          ? parsed.fields.map((f) => ({ ...f, nullable: false }))
          : parsed.fields;
      output = serializeSchemaTarget(tgtId, modelName, fields, dialect);
      rowCount = fields.length;
      fieldMappings = fields.map((f) => ({
        sourcePath: f.name,
        sourceType: f.type,
        targetField: f.name,
        targetType: `${tgtId}:${f.type}`,
        nullable: f.nullable,
        samplePreview: previewString(f.sampleValue),
      }));
      break;
    }

    case 'observability': {
      const parsed = parseObservabilitySource(srcId, rawInput, warnings);
      output = serializeObservabilityTarget(tgtId, parsed, dialect);
      rowCount = parsed.rows.length;
      if (srcId === 'terraform-hcl-vars' && parsed.schemaFields.length > 0) {
        fieldMappings = parsed.schemaFields.map((f) => ({
          sourcePath: f.name,
          sourceType: f.type,
          targetField: f.name,
          targetType: `${tgtId}:${f.type}`,
          nullable: dialect.strictNulls === false ? false : f.nullable,
          samplePreview: previewString(f.sampleValue),
        }));
      } else {
        fieldMappings = mappingsFromRows(parsed.rows, tgtId);
      }
      break;
    }

    case 'municipal': {
      const parsed = parseMunicipalSource(srcId, rawInput, warnings);
      output = serializeMunicipalTarget(tgtId, parsed, dialect);
      rowCount = Math.max(parsed.rows.length, parsed.features.length);
      fieldMappings = mappingsFromRows(parsed.rows, tgtId);
      break;
    }
  }

  output = applyDialectPostFormat(output, tgtId, fieldMappings, dialect, dialectOverride);

  // Fallback mapping inspection if an engine produced minimal metadata
  if (fieldMappings.length === 0 && rawInput.trim()) {
    const inferred = inferSchemaFromObject({ raw_bytes: rawInput.length, target_format: tgtId });
    fieldMappings = inferred.map((f) => ({
      sourcePath: f.name,
      sourceType: f.type,
      targetField: f.name,
      targetType: tgtId,
      nullable: f.nullable,
      samplePreview: previewString(f.sampleValue),
    }));
  }

  const inputBytes = textEncoder.encode(rawInput).byteLength;
  const outputBytes = textEncoder.encode(output).byteLength;
  const byteDeltaPct =
    inputBytes === 0
      ? 0
      : Number((((outputBytes - inputBytes) / inputBytes) * 100).toFixed(1));
  const lineCount = output ? output.split('\n').length : 0;
  const parseTimeMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
  const schemaSignature = computeFnv1aSignature(
    `${tool.slug}:${fieldMappings.map((m) => `${m.sourcePath}:${m.targetType}`).join('|')}`
  );

  return {
    output,
    inputBytes,
    outputBytes,
    gzipEstimateBytes: estimateGzipBytes(output),
    byteDeltaPct,
    rowCount,
    lineCount,
    parseTimeMs,
    fieldMappings,
    schemaSignature,
    warnings,
  };
}

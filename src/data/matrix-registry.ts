export type AssimilationPolicy =
  | 'full_clean'
  | 'schema_and_scrubbed_only'
  | 'local_quarantine';

export type MatrixCategoryId =
  | 'geospatial-tabular'
  | 'regulated-fintech-sec'
  | 'ops-schema-codegen';

export interface FormatDescriptor {
  id: string;
  label: string;
  shortLabel: string;
  mimeType: string;
  fileExt: string;
  specStandard: string;
  typicalUseCase: string;
  family:
    | 'spatial'
    | 'tabular'
    | 'edi-supply'
    | 'healthcare'
    | 'fintech'
    | 'api'
    | 'schedule'
    | 'schema'
    | 'observability'
    | 'municipal';
}

export interface DialectConfig {
  delimiter?: ',' | '\t' | '|';
  srid?: number;
  tableName?: string;
  strictNulls?: boolean;
  indent?: number;
  namespace?: string;
}

export interface MatrixToolSpec {
  slug: string;
  title: string;
  shortTitle: string;
  category: MatrixCategoryId;
  subcategory: string;
  sourceFormat: FormatDescriptor;
  targetFormat: FormatDescriptor;
  assimilationPolicy: AssimilationPolicy;
  defaultDialect: DialectConfig;
  sampleInput: string;
  reverseSlug: string | null;
  engineFamily:
    | 'spatial'
    | 'tabular'
    | 'healthcare'
    | 'fintech'
    | 'api'
    | 'schedule'
    | 'schema'
    | 'observability'
    | 'municipal';
}

export interface CategoryMeta {
  id: MatrixCategoryId;
  label: string;
  code: string;
  summary: string;
  defaultPolicyBadge: string;
}

export const MATRIX_CATEGORIES: Record<MatrixCategoryId, CategoryMeta> = {
  'geospatial-tabular': {
    id: 'geospatial-tabular',
    label: 'Geospatial, Columnar & Supply-Chain',
    code: 'DOM-01 // SPATIAL-TABULAR',
    summary:
      'Client-side geometry projection, columnar JSONL/Arrow/Parquet normalization, nested catalog flattening, and ANSI X12 850/810 supply-chain parsing.',
    defaultPolicyBadge: 'COMMUNITY INDEXED (PII SCRUBBED)',
  },
  'regulated-fintech-sec': {
    id: 'regulated-fintech-sec',
    label: 'Healthcare EDI, Financial Wire & API SDKs',
    code: 'DOM-02 // REGULATED-SEC',
    summary:
      'Auto-quarantined HL7 v2 / X12 837 / 835 / FHIR R4 clinical translators alongside scrubbed-schema-only SWIFT MT103, ISO 20022, HAR, and OpenAPI SDK generators.',
    defaultPolicyBadge: 'AUTO-QUARANTINED / SCHEMA-ONLY',
  },
  'ops-schema-codegen': {
    id: 'ops-schema-codegen',
    label: 'Ops Schedules & Typed Schema Codegen',
    code: 'DOM-03 // OPS-CODEGEN',
    summary:
      'Deterministic Cron/Quartz/Systemd/EventBridge schedule AST compilation and structural TypeScript, Zod, Pydantic v2, Drizzle, Prisma, and SQL DDL synthesis.',
    defaultPolicyBadge: 'COMMUNITY INDEXED (PII SCRUBBED)',
  },
};

const FORMATS: Record<string, FormatDescriptor> = {
  // Spatial
  geojson: {
    id: 'geojson',
    label: 'GeoJSON FeatureCollection',
    shortLabel: 'GeoJSON',
    mimeType: 'application/geo+json',
    fileExt: 'geojson',
    specStandard: 'RFC 7946',
    typicalUseCase: 'Web GIS polygon & point vector interchange',
    family: 'spatial',
  },
  wkt: {
    id: 'wkt',
    label: 'Well-Known Text (WKT)',
    shortLabel: 'WKT',
    mimeType: 'text/plain',
    fileExt: 'wkt',
    specStandard: 'OGC 06-103r4',
    typicalUseCase: 'Spatial database geometry literals & QGIS inspection',
    family: 'spatial',
  },
  'ewkt-postgis': {
    id: 'ewkt-postgis',
    label: 'PostGIS EWKT (SRID-Tagged)',
    shortLabel: 'EWKT',
    mimeType: 'text/plain',
    fileExt: 'ewkt',
    specStandard: 'PostGIS Extended WKT',
    typicalUseCase: 'SRID-explicit spatial SQL geometry imports',
    family: 'spatial',
  },
  topojson: {
    id: 'topojson',
    label: 'TopoJSON Topology',
    shortLabel: 'TopoJSON',
    mimeType: 'application/json',
    fileExt: 'topojson',
    specStandard: 'TopoJSON v1.0',
    typicalUseCase: 'Arc-quantized compact boundary encoding',
    family: 'spatial',
  },
  kml: {
    id: 'kml',
    label: 'KML 2.2 Placemarks',
    shortLabel: 'KML',
    mimeType: 'application/vnd.google-earth.kml+xml',
    fileExt: 'kml',
    specStandard: 'OGC KML 2.2',
    typicalUseCase: 'Google Earth & municipal parcel overlays',
    family: 'spatial',
  },
  gpx: {
    id: 'gpx',
    label: 'GPX 1.1 Waypoints/Tracks',
    shortLabel: 'GPX',
    mimeType: 'application/gpx+xml',
    fileExt: 'gpx',
    specStandard: 'Topografix GPX 1.1',
    typicalUseCase: 'Field inspection GPS waypoints & route logs',
    family: 'spatial',
  },
  'csv-coords': {
    id: 'csv-coords',
    label: 'Coordinate CSV (Lat/Lon/WKT)',
    shortLabel: 'CSV-Coords',
    mimeType: 'text/csv',
    fileExt: 'csv',
    specStandard: 'RFC 4180 + WGS84',
    typicalUseCase: 'Spreadsheet geocoded property & asset ledgers',
    family: 'spatial',
  },
  'esri-feature-json': {
    id: 'esri-feature-json',
    label: 'Esri ArcGIS FeatureSet JSON',
    shortLabel: 'EsriJSON',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'ArcGIS REST Geometry Spec',
    typicalUseCase: 'County GIS ArcGIS REST API responses',
    family: 'spatial',
  },
  'sql-postgis-insert': {
    id: 'sql-postgis-insert',
    label: 'PostGIS SQL INSERT (ST_GeomFromText)',
    shortLabel: 'PostGIS SQL',
    mimeType: 'application/sql',
    fileExt: 'sql',
    specStandard: 'PostgreSQL / PostGIS 3.x',
    typicalUseCase: 'Direct spatial table bulk loading',
    family: 'spatial',
  },
  'duckdb-spatial-ddl': {
    id: 'duckdb-spatial-ddl',
    label: 'DuckDB Spatial DDL + INSERT',
    shortLabel: 'DuckDB Spatial',
    mimeType: 'application/sql',
    fileExt: 'sql',
    specStandard: 'DuckDB Spatial Extension',
    typicalUseCase: 'In-process analytical spatial joins',
    family: 'spatial',
  },

  // Tabular, Columnar, Directory & Supply-Chain
  'parquet-rowgroup-json': {
    id: 'parquet-rowgroup-json',
    label: 'Parquet RowGroup JSON',
    shortLabel: 'Parquet JSON',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'Apache Parquet Logical Metadata',
    typicalUseCase: 'Columnar warehouse export normalization',
    family: 'tabular',
  },
  'arrow-ipc-json': {
    id: 'arrow-ipc-json',
    label: 'Apache Arrow Schema/Batch JSON',
    shortLabel: 'Arrow JSON',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'Apache Arrow Columnar Format',
    typicalUseCase: 'Zero-copy columnar vector batch inspection',
    family: 'tabular',
  },
  jsonl: {
    id: 'jsonl',
    label: 'JSON Lines (JSONL)',
    shortLabel: 'JSONL',
    mimeType: 'application/x-ndjson',
    fileExt: 'jsonl',
    specStandard: 'JSON Lines Spec',
    typicalUseCase: 'Streaming warehouse & LLM/analytics ingestion',
    family: 'tabular',
  },
  ndjson: {
    id: 'ndjson',
    label: 'Newline-Delimited JSON (NDJSON)',
    shortLabel: 'NDJSON',
    mimeType: 'application/x-ndjson',
    fileExt: 'ndjson',
    specStandard: 'NDJSON 1.0',
    typicalUseCase: 'Log streaming & bulk API payloads',
    family: 'tabular',
  },
  'relational-csv': {
    id: 'relational-csv',
    label: 'Normalized Relational CSV',
    shortLabel: 'CSV',
    mimeType: 'text/csv',
    fileExt: 'csv',
    specStandard: 'RFC 4180',
    typicalUseCase: 'Flattened relational spreadsheet interchange',
    family: 'tabular',
  },
  tsv: {
    id: 'tsv',
    label: 'Tab-Separated Values (TSV)',
    shortLabel: 'TSV',
    mimeType: 'text/tab-separated-values',
    fileExt: 'tsv',
    specStandard: 'IANA text/tab-separated-values',
    typicalUseCase: 'PostgreSQL COPY & Unix pipeline interchange',
    family: 'tabular',
  },
  'psv-pipe': {
    id: 'psv-pipe',
    label: 'Pipe-Delimited Values (PSV)',
    shortLabel: 'PSV',
    mimeType: 'text/plain',
    fileExt: 'psv',
    specStandard: 'Pipe-Delimited Municipal Extract',
    typicalUseCase: 'County tax roll & legacy ERP flat exports',
    family: 'tabular',
  },
  'nested-json-catalog': {
    id: 'nested-json-catalog',
    label: 'Nested JSON Directory / Catalog',
    shortLabel: 'Nested JSON',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'RFC 8259',
    typicalUseCase: 'Deeply nested product & vendor directory flattening',
    family: 'tabular',
  },
  'dynamodb-item-json': {
    id: 'dynamodb-item-json',
    label: 'DynamoDB AttributeValue JSON',
    shortLabel: 'DynamoDB JSON',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'AWS DynamoDB Low-Level JSON',
    typicalUseCase: 'Unmarshalling AWS DynamoDB backup exports',
    family: 'tabular',
  },
  'x12-850-po': {
    id: 'x12-850-po',
    label: 'ANSI X12 850 Purchase Order',
    shortLabel: 'X12 850',
    mimeType: 'application/edi-x12',
    fileExt: 'edi',
    specStandard: 'ASC X12 004010/005010',
    typicalUseCase: 'B2B supply-chain purchase order line extraction',
    family: 'edi-supply',
  },
  'x12-810-invoice': {
    id: 'x12-810-invoice',
    label: 'ANSI X12 810 Invoice',
    shortLabel: 'X12 810',
    mimeType: 'application/edi-x12',
    fileExt: 'edi',
    specStandard: 'ASC X12 004010/005010',
    typicalUseCase: 'Accounts payable invoice line reconciliation',
    family: 'edi-supply',
  },
  'edifact-orders': {
    id: 'edifact-orders',
    label: 'UN/EDIFACT ORDERS',
    shortLabel: 'EDIFACT',
    mimeType: 'application/edifact',
    fileExt: 'edi',
    specStandard: 'ISO 9735 UN/EDIFACT',
    typicalUseCase: 'International freight & procurement EDI normalization',
    family: 'edi-supply',
  },
  'sql-postgres-insert': {
    id: 'sql-postgres-insert',
    label: 'PostgreSQL DDL + INSERT',
    shortLabel: 'Postgres SQL',
    mimeType: 'application/sql',
    fileExt: 'sql',
    specStandard: 'PostgreSQL 16+',
    typicalUseCase: 'Idempotent relational table seeding',
    family: 'tabular',
  },
  'sql-mysql-insert': {
    id: 'sql-mysql-insert',
    label: 'MySQL 8 DDL + INSERT',
    shortLabel: 'MySQL SQL',
    mimeType: 'application/sql',
    fileExt: 'sql',
    specStandard: 'MySQL 8.0 InnoDB',
    typicalUseCase: 'Backtick-quoted relational database imports',
    family: 'tabular',
  },
  'sqlite-upsert-sql': {
    id: 'sqlite-upsert-sql',
    label: 'SQLite UPSERT SQL',
    shortLabel: 'SQLite SQL',
    mimeType: 'application/sql',
    fileExt: 'sql',
    specStandard: 'SQLite 3.45+',
    typicalUseCase: 'Embedded SQLite ON CONFLICT DO UPDATE loading',
    family: 'tabular',
  },
  'duckdb-ddl': {
    id: 'duckdb-ddl',
    label: 'DuckDB Analytical DDL + INSERT',
    shortLabel: 'DuckDB DDL',
    mimeType: 'application/sql',
    fileExt: 'sql',
    specStandard: 'DuckDB 1.x',
    typicalUseCase: 'Zero-server OLAP local dataset querying',
    family: 'tabular',
  },
  'snowflake-copy-ddl': {
    id: 'snowflake-copy-ddl',
    label: 'Snowflake CREATE TABLE + COPY',
    shortLabel: 'Snowflake DDL',
    mimeType: 'application/sql',
    fileExt: 'sql',
    specStandard: 'Snowflake SQL',
    typicalUseCase: 'Cloud data warehouse staging table generation',
    family: 'tabular',
  },
  'bigquery-load-jsonl': {
    id: 'bigquery-load-jsonl',
    label: 'BigQuery Schema + JSONL Load',
    shortLabel: 'BigQuery JSONL',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'Google BigQuery v2',
    typicalUseCase: 'BigQuery bq load schema & NDJSON bundle',
    family: 'tabular',
  },
  'parquet-schema-ddl': {
    id: 'parquet-schema-ddl',
    label: 'Parquet Message Schema DDL',
    shortLabel: 'Parquet Schema',
    mimeType: 'text/plain',
    fileExt: 'parquet.schema',
    specStandard: 'Apache Parquet Schema IDL',
    typicalUseCase: 'Strongly-typed Parquet physical column definitions',
    family: 'tabular',
  },
  'markdown-spec-table': {
    id: 'markdown-spec-table',
    label: 'GFM Markdown Spec Table',
    shortLabel: 'Markdown Table',
    mimeType: 'text/markdown',
    fileExt: 'md',
    specStandard: 'GitHub Flavored Markdown',
    typicalUseCase: 'Documentation & engineering runbook tables',
    family: 'tabular',
  },

  // Healthcare (STRICT LOCAL QUARANTINE)
  'hl7-v2-adt': {
    id: 'hl7-v2-adt',
    label: 'HL7 v2.5 ADT^A01 Message',
    shortLabel: 'HL7 ADT',
    mimeType: 'x-application/hl7-v2+er7',
    fileExt: 'hl7',
    specStandard: 'HL7 v2.5.1 ER7',
    typicalUseCase: 'Patient admit/discharge/transfer pipe parsing',
    family: 'healthcare',
  },
  'hl7-v2-oru': {
    id: 'hl7-v2-oru',
    label: 'HL7 v2.5 ORU^R01 Lab Result',
    shortLabel: 'HL7 ORU',
    mimeType: 'x-application/hl7-v2+er7',
    fileExt: 'hl7',
    specStandard: 'HL7 v2.5.1 Observation',
    typicalUseCase: 'Diagnostic lab OBX observation normalization',
    family: 'healthcare',
  },
  'hl7-v2-orm': {
    id: 'hl7-v2-orm',
    label: 'HL7 v2.5 ORM^O01 Order',
    shortLabel: 'HL7 ORM',
    mimeType: 'x-application/hl7-v2+er7',
    fileExt: 'hl7',
    specStandard: 'HL7 v2.5.1 Order Entry',
    typicalUseCase: 'Clinical order ORC/OBR segment inspection',
    family: 'healthcare',
  },
  'x12-837p-claim': {
    id: 'x12-837p-claim',
    label: 'HIPAA X12 837P Professional Claim',
    shortLabel: 'X12 837P',
    mimeType: 'application/edi-x12',
    fileExt: '837',
    specStandard: 'ASC X12N 005010X222A1',
    typicalUseCase: 'Professional claim CLM/SV1/NM1 local inspection',
    family: 'healthcare',
  },
  'x12-837i-institutional': {
    id: 'x12-837i-institutional',
    label: 'HIPAA X12 837I Institutional Claim',
    shortLabel: 'X12 837I',
    mimeType: 'application/edi-x12',
    fileExt: '837',
    specStandard: 'ASC X12N 005010X223A2',
    typicalUseCase: 'Facility inpatient revenue code SV2 extraction',
    family: 'healthcare',
  },
  'x12-835-era': {
    id: 'x12-835-era',
    label: 'HIPAA X12 835 Remittance Advice',
    shortLabel: 'X12 835',
    mimeType: 'application/edi-x12',
    fileExt: '835',
    specStandard: 'ASC X12N 005010X221A1',
    typicalUseCase: 'Payer ERA CLP/CAS/SVC payment adjustment auditing',
    family: 'healthcare',
  },
  'fhir-r4-bundle': {
    id: 'fhir-r4-bundle',
    label: 'HL7 FHIR R4 Bundle JSON',
    shortLabel: 'FHIR R4',
    mimeType: 'application/fhir+json',
    fileExt: 'json',
    specStandard: 'HL7 FHIR R4 (4.0.1)',
    typicalUseCase: 'Interoperable FHIR resource graph synthesis',
    family: 'healthcare',
  },
  'csv-claims-audit': {
    id: 'csv-claims-audit',
    label: 'Local Clinical/Claims Audit CSV',
    shortLabel: 'Claims CSV',
    mimeType: 'text/csv',
    fileExt: 'csv',
    specStandard: 'Local Air-Gapped Audit CSV',
    typicalUseCase: 'Air-gapped denial & procedure line auditing',
    family: 'healthcare',
  },
  'jsonl-clinical-events': {
    id: 'jsonl-clinical-events',
    label: 'Local Clinical Events JSONL',
    shortLabel: 'Events JSONL',
    mimeType: 'application/x-ndjson',
    fileExt: 'jsonl',
    specStandard: 'Air-Gapped NDJSON',
    typicalUseCase: 'Local warehouse staging for quarantined messages',
    family: 'healthcare',
  },

  // Financial Wire & Ledger (SCHEMA & SCRUBBED ONLY)
  'swift-mt103': {
    id: 'swift-mt103',
    label: 'SWIFT MT103 Single Customer Credit',
    shortLabel: 'SWIFT MT103',
    mimeType: 'text/plain',
    fileExt: 'mt103',
    specStandard: 'SWIFT FIN MT103',
    typicalUseCase: 'Cross-border wire block {4:} field extraction',
    family: 'fintech',
  },
  'swift-mt940': {
    id: 'swift-mt940',
    label: 'SWIFT MT940 Customer Statement',
    shortLabel: 'SWIFT MT940',
    mimeType: 'text/plain',
    fileExt: 'mt940',
    specStandard: 'SWIFT FIN MT940',
    typicalUseCase: 'Treasury :61: / :86: bank statement reconciliation',
    family: 'fintech',
  },
  'iso20022-pain001': {
    id: 'iso20022-pain001',
    label: 'ISO 20022 pain.001.001.09 XML',
    shortLabel: 'pain.001 XML',
    mimeType: 'application/xml',
    fileExt: 'xml',
    specStandard: 'ISO 20022 CustomerCreditTransferInitiation',
    typicalUseCase: 'SEPA/FedNow payment initiation parsing',
    family: 'fintech',
  },
  'iso20022-camt053': {
    id: 'iso20022-camt053',
    label: 'ISO 20022 camt.053.001.08 XML',
    shortLabel: 'camt.053 XML',
    mimeType: 'application/xml',
    fileExt: 'xml',
    specStandard: 'ISO 20022 BankToCustomerStatement',
    typicalUseCase: 'Treasury XML statement entry normalization',
    family: 'fintech',
  },
  'nacha-ach-batch': {
    id: 'nacha-ach-batch',
    label: 'NACHA ACH Fixed-Width File',
    shortLabel: 'NACHA ACH',
    mimeType: 'text/plain',
    fileExt: 'ach',
    specStandard: 'Nacha Operating Rules (94-char)',
    typicalUseCase: 'Batch header/detail 1/5/6/8/9 record auditing',
    family: 'fintech',
  },
  'fix-44-execution': {
    id: 'fix-44-execution',
    label: 'FIX 4.4 ExecutionReport (Tag=Value)',
    shortLabel: 'FIX 4.4',
    mimeType: 'text/plain',
    fileExt: 'fix',
    specStandard: 'FIX Protocol 4.4',
    typicalUseCase: 'Order execution fill & symbol tag decoding',
    family: 'fintech',
  },
  'iso20022-json': {
    id: 'iso20022-json',
    label: 'ISO 20022 Canonical JSON',
    shortLabel: 'ISO20022 JSON',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'ISO 20022 JSON Schema',
    typicalUseCase: 'Modern treasury API JSON payloads',
    family: 'fintech',
  },

  // API Traces & Typed SDKs (SCHEMA & SCRUBBED ONLY)
  'har-12-archive': {
    id: 'har-12-archive',
    label: 'HTTP Archive (HAR 1.2)',
    shortLabel: 'HAR 1.2',
    mimeType: 'application/json',
    fileExt: 'har',
    specStandard: 'W3C HAR 1.2',
    typicalUseCase: 'Browser network trace to typed client SDKs',
    family: 'api',
  },
  'curl-command': {
    id: 'curl-command',
    label: 'cURL CLI Invocation',
    shortLabel: 'cURL',
    mimeType: 'text/x-shellscript',
    fileExt: 'sh',
    specStandard: 'POSIX cURL flags',
    typicalUseCase: 'Ad-hoc shell HTTP requests to production SDKs',
    family: 'api',
  },
  'openapi-31-json': {
    id: 'openapi-31-json',
    label: 'OpenAPI 3.1 Specification JSON',
    shortLabel: 'OpenAPI JSON',
    mimeType: 'application/json',
    fileExt: 'openapi.json',
    specStandard: 'OpenAPI 3.1.0',
    typicalUseCase: 'API contract to multi-language HTTP clients',
    family: 'api',
  },
  'openapi-31-yaml': {
    id: 'openapi-31-yaml',
    label: 'OpenAPI 3.1 YAML',
    shortLabel: 'OpenAPI YAML',
    mimeType: 'application/yaml',
    fileExt: 'openapi.yaml',
    specStandard: 'OpenAPI 3.1.0 YAML',
    typicalUseCase: 'Swagger/OpenAPI YAML contract synthesis',
    family: 'api',
  },
  'postman-v21': {
    id: 'postman-v21',
    label: 'Postman Collection v2.1',
    shortLabel: 'Postman v2.1',
    mimeType: 'application/json',
    fileExt: 'postman_collection.json',
    specStandard: 'Postman Schema v2.1.0',
    typicalUseCase: 'API workspace collection migration to code',
    family: 'api',
  },
  'graphql-sdl': {
    id: 'graphql-sdl',
    label: 'GraphQL Schema SDL',
    shortLabel: 'GraphQL SDL',
    mimeType: 'text/plain',
    fileExt: 'graphql',
    specStandard: 'GraphQL Spec October 2021',
    typicalUseCase: 'Type system contract & typed client generation',
    family: 'api',
  },
  'typescript-fetch-sdk': {
    id: 'typescript-fetch-sdk',
    label: 'TypeScript Typed Fetch Client',
    shortLabel: 'TS Fetch SDK',
    mimeType: 'application/typescript',
    fileExt: 'ts',
    specStandard: 'TypeScript 5.7 + Fetch API',
    typicalUseCase: 'Zero-dependency browser/worker typed HTTP SDK',
    family: 'api',
  },
  'zod-iosdk-client': {
    id: 'zod-iosdk-client',
    label: 'TypeScript + Zod Validated Client',
    shortLabel: 'Zod SDK',
    mimeType: 'application/typescript',
    fileExt: 'ts',
    specStandard: 'Zod v3 Runtime Contract',
    typicalUseCase: 'Runtime-verified B2B API integration client',
    family: 'api',
  },
  'python-httpx-sdk': {
    id: 'python-httpx-sdk',
    label: 'Python httpx + Pydantic Client',
    shortLabel: 'Python httpx',
    mimeType: 'text/x-python',
    fileExt: 'py',
    specStandard: 'Python 3.12 + httpx',
    typicalUseCase: 'Async/sync typed Python backend API client',
    family: 'api',
  },
  'go-nethttp-client': {
    id: 'go-nethttp-client',
    label: 'Go net/http Typed Client',
    shortLabel: 'Go Client',
    mimeType: 'text/x-go',
    fileExt: 'go',
    specStandard: 'Go 1.23 net/http',
    typicalUseCase: 'Idiomatic Go struct & context HTTP wrapper',
    family: 'api',
  },
  'rust-reqwest-client': {
    id: 'rust-reqwest-client',
    label: 'Rust reqwest + serde Client',
    shortLabel: 'Rust reqwest',
    mimeType: 'text/rust',
    fileExt: 'rs',
    specStandard: 'Rust 2021 + reqwest',
    typicalUseCase: 'Memory-safe typed Rust API connector',
    family: 'api',
  },
  'playwright-api-spec': {
    id: 'playwright-api-spec',
    label: 'Playwright APIRequest Test Spec',
    shortLabel: 'Playwright API',
    mimeType: 'application/typescript',
    fileExt: 'spec.ts',
    specStandard: 'Playwright Test Runner',
    typicalUseCase: 'Automated contract regression test suites',
    family: 'api',
  },
  'k6-load-test': {
    id: 'k6-load-test',
    label: 'Grafana k6 Load Test Script',
    shortLabel: 'k6 Script',
    mimeType: 'application/javascript',
    fileExt: 'k6.js',
    specStandard: 'Grafana k6 ESM',
    typicalUseCase: 'Endpoint latency & throughput stress scripts',
    family: 'api',
  },
  'hurl-runbook': {
    id: 'hurl-runbook',
    label: 'Hurl Plaintext HTTP Runbook',
    shortLabel: 'Hurl Spec',
    mimeType: 'text/plain',
    fileExt: 'hurl',
    specStandard: 'Hurl HTTP Test Format',
    typicalUseCase: 'CI smoke assertions & response schema checks',
    family: 'api',
  },

  // Ops Scheduling
  'posix-cron': {
    id: 'posix-cron',
    label: 'POSIX Crontab Expression (5-Field)',
    shortLabel: 'POSIX Cron',
    mimeType: 'text/plain',
    fileExt: 'cron',
    specStandard: 'IEEE Std 1003.1 / Vixie Cron',
    typicalUseCase: 'Linux daemon & container job scheduling',
    family: 'schedule',
  },
  'quartz-cron': {
    id: 'quartz-cron',
    label: 'Quartz Scheduler Expression (6/7-Field)',
    shortLabel: 'Quartz Cron',
    mimeType: 'text/plain',
    fileExt: 'quartz',
    specStandard: 'Quartz Enterprise Job Scheduler',
    typicalUseCase: 'JVM / Spring / enterprise batch triggers',
    family: 'schedule',
  },
  'aws-eventbridge-cron': {
    id: 'aws-eventbridge-cron',
    label: 'AWS EventBridge Cron Rule',
    shortLabel: 'EventBridge',
    mimeType: 'text/plain',
    fileExt: 'eb.cron',
    specStandard: 'AWS EventBridge Schedule Spec',
    typicalUseCase: 'Serverless Lambda & ECS Fargate schedules',
    family: 'schedule',
  },
  'systemd-calendar': {
    id: 'systemd-calendar',
    label: 'systemd OnCalendar= Spec',
    shortLabel: 'OnCalendar',
    mimeType: 'text/plain',
    fileExt: 'conf',
    specStandard: 'systemd.time(7)',
    typicalUseCase: 'Native Linux systemd timer calendar triggers',
    family: 'schedule',
  },
  'systemd-timer-unit': {
    id: 'systemd-timer-unit',
    label: 'systemd .timer + .service Unit Pair',
    shortLabel: 'systemd Timer',
    mimeType: 'text/plain',
    fileExt: 'timer',
    specStandard: 'systemd.timer(5)',
    typicalUseCase: 'Production Linux daemon timer + unit deployment',
    family: 'schedule',
  },
  'k8s-cronjob-yaml': {
    id: 'k8s-cronjob-yaml',
    label: 'Kubernetes batch/v1 CronJob YAML',
    shortLabel: 'K8s CronJob',
    mimeType: 'application/yaml',
    fileExt: 'yaml',
    specStandard: 'Kubernetes batch/v1',
    typicalUseCase: 'Cluster-native scheduled container workloads',
    family: 'schedule',
  },
  'github-actions-cron': {
    id: 'github-actions-cron',
    label: 'GitHub Actions schedule: YAML',
    shortLabel: 'GHA Schedule',
    mimeType: 'application/yaml',
    fileExt: 'yml',
    specStandard: 'GitHub Actions Workflow Syntax',
    typicalUseCase: 'Scheduled CI/CD pipeline triggers',
    family: 'schedule',
  },
  'airflow-schedule': {
    id: 'airflow-schedule',
    label: 'Apache Airflow DAG Schedule',
    shortLabel: 'Airflow DAG',
    mimeType: 'text/x-python',
    fileExt: 'py',
    specStandard: 'Apache Airflow 2.x',
    typicalUseCase: 'ETL DAG timetable migration & verification',
    family: 'schedule',
  },
  'schedule-execution-forecast': {
    id: 'schedule-execution-forecast',
    label: 'Next-10 UTC Execution Forecast',
    shortLabel: 'UTC Forecast',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'ISO-8601 UTC Schedule Audit',
    typicalUseCase: 'Pre-deploy schedule fire-time verification',
    family: 'schedule',
  },

  // Schema & ORM Codegen
  'json-payload': {
    id: 'json-payload',
    label: 'Arbitrary JSON Payload',
    shortLabel: 'JSON',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'RFC 8259',
    typicalUseCase: 'API response & event payload type inference',
    family: 'schema',
  },
  'yaml-manifest': {
    id: 'yaml-manifest',
    label: 'YAML Configuration Manifest',
    shortLabel: 'YAML',
    mimeType: 'application/yaml',
    fileExt: 'yaml',
    specStandard: 'YAML 1.2',
    typicalUseCase: 'Service config to strict validation schemas',
    family: 'schema',
  },
  'toml-config': {
    id: 'toml-config',
    label: 'TOML Configuration File',
    shortLabel: 'TOML',
    mimeType: 'application/toml',
    fileExt: 'toml',
    specStandard: 'TOML v1.0.0',
    typicalUseCase: 'Cargo/pyproject/Wrangler config typing',
    family: 'schema',
  },
  'sql-create-table': {
    id: 'sql-create-table',
    label: 'SQL CREATE TABLE DDL',
    shortLabel: 'SQL DDL',
    mimeType: 'application/sql',
    fileExt: 'sql',
    specStandard: 'ANSI SQL DDL',
    typicalUseCase: 'Reverse-engineering SQL schemas into app models',
    family: 'schema',
  },
  'dotenv-schema': {
    id: 'dotenv-schema',
    label: '.env Environment Matrix',
    shortLabel: '.env Config',
    mimeType: 'text/plain',
    fileExt: 'env',
    specStandard: '12-Factor Env Manifest',
    typicalUseCase: 'Runtime env var validation schema generation',
    family: 'schema',
  },
  'typescript-interfaces': {
    id: 'typescript-interfaces',
    label: 'TypeScript Strict Interfaces',
    shortLabel: 'TypeScript',
    mimeType: 'application/typescript',
    fileExt: 'd.ts',
    specStandard: 'TypeScript 5.7',
    typicalUseCase: 'Compile-time structural interface definitions',
    family: 'schema',
  },
  'zod-schema': {
    id: 'zod-schema',
    label: 'Zod Runtime Validation Schema',
    shortLabel: 'Zod Schema',
    mimeType: 'application/typescript',
    fileExt: 'schema.ts',
    specStandard: 'Zod v3',
    typicalUseCase: 'Boundary parsing & TypeScript type inference',
    family: 'schema',
  },
  'valibot-schema': {
    id: 'valibot-schema',
    label: 'Valibot Modular Schema',
    shortLabel: 'Valibot',
    mimeType: 'application/typescript',
    fileExt: 'valibot.ts',
    specStandard: 'Valibot v1',
    typicalUseCase: 'Tree-shakeable edge bundle validation',
    family: 'schema',
  },
  'typebox-schema': {
    id: 'typebox-schema',
    label: 'TypeBox JSON-Schema Runtime Type',
    shortLabel: 'TypeBox',
    mimeType: 'application/typescript',
    fileExt: 'typebox.ts',
    specStandard: '@sinclair/typebox',
    typicalUseCase: 'Fastify / AJV zero-overhead compiled validators',
    family: 'schema',
  },
  'pydantic-v2': {
    id: 'pydantic-v2',
    label: 'Pydantic v2 BaseModel (Python)',
    shortLabel: 'Pydantic v2',
    mimeType: 'text/x-python',
    fileExt: 'py',
    specStandard: 'Pydantic v2 / Python 3.12',
    typicalUseCase: 'FastAPI & data engineering model validation',
    family: 'schema',
  },
  'json-schema-2020': {
    id: 'json-schema-2020',
    label: 'JSON Schema Draft 2020-12',
    shortLabel: 'JSON Schema',
    mimeType: 'application/schema+json',
    fileExt: 'schema.json',
    specStandard: 'JSON Schema 2020-12',
    typicalUseCase: 'Cross-language contract & OpenAPI sub-schemas',
    family: 'schema',
  },
  'prisma-model': {
    id: 'prisma-model',
    label: 'Prisma ORM Schema Model',
    shortLabel: 'Prisma',
    mimeType: 'text/plain',
    fileExt: 'prisma',
    specStandard: 'Prisma Schema Language',
    typicalUseCase: 'Postgres/MySQL Prisma client model bootstrapping',
    family: 'schema',
  },
  'drizzle-pg-table': {
    id: 'drizzle-pg-table',
    label: 'Drizzle ORM pgTable Definition',
    shortLabel: 'Drizzle ORM',
    mimeType: 'application/typescript',
    fileExt: 'schema.ts',
    specStandard: 'Drizzle ORM PostgreSQL',
    typicalUseCase: 'Serverless edge SQL schema definition',
    family: 'schema',
  },
  'avro-record-schema': {
    id: 'avro-record-schema',
    label: 'Apache Avro Record Schema (.avsc)',
    shortLabel: 'Avro Schema',
    mimeType: 'application/json',
    fileExt: 'avsc',
    specStandard: 'Apache Avro 1.11',
    typicalUseCase: 'Kafka Schema Registry topic definitions',
    family: 'schema',
  },
  'protobuf-proto3': {
    id: 'protobuf-proto3',
    label: 'Protocol Buffers v3 (.proto)',
    shortLabel: 'Protobuf v3',
    mimeType: 'text/plain',
    fileExt: 'proto',
    specStandard: 'Google Protobuf proto3',
    typicalUseCase: 'gRPC & binary wire message definitions',
    family: 'schema',
  },
  'rust-serde-struct': {
    id: 'rust-serde-struct',
    label: 'Rust serde Derive Structs',
    shortLabel: 'Rust serde',
    mimeType: 'text/rust',
    fileExt: 'rs',
    specStandard: 'serde 1.0 + serde_json',
    typicalUseCase: 'High-throughput Rust worker deserialization',
    family: 'schema',
  },
  'go-json-struct': {
    id: 'go-json-struct',
    label: 'Go Structs with JSON Tags',
    shortLabel: 'Go Struct',
    mimeType: 'text/x-go',
    fileExt: 'go',
    specStandard: 'Go encoding/json',
    typicalUseCase: 'Microservice JSON payload unmarshalling',
    family: 'schema',
  },

  // Infrastructure, Logs & Observability
  'nginx-access-log': {
    id: 'nginx-access-log',
    label: 'Nginx Combined Access Log',
    shortLabel: 'Nginx Log',
    mimeType: 'text/plain',
    fileExt: 'log',
    specStandard: 'Nginx Combined Log Format',
    typicalUseCase: 'Reverse-proxy HTTP access line parsing to ClickHouse & OTLP',
    family: 'observability',
  },
  'syslog-rfc5424': {
    id: 'syslog-rfc5424',
    label: 'Syslog RFC 5424 Event Stream',
    shortLabel: 'Syslog 5424',
    mimeType: 'text/plain',
    fileExt: 'syslog',
    specStandard: 'IETF RFC 5424',
    typicalUseCase: 'Structured host/daemon syslog normalization to OTLP & SQL',
    family: 'observability',
  },
  'cef-security-log': {
    id: 'cef-security-log',
    label: 'ArcSight CEF Security Log',
    shortLabel: 'CEF Log',
    mimeType: 'text/plain',
    fileExt: 'cef',
    specStandard: 'Common Event Format v25',
    typicalUseCase: 'SIEM firewall/IDS alert normalization (schema-scrubbed)',
    family: 'observability',
  },
  'prometheus-openmetrics': {
    id: 'prometheus-openmetrics',
    label: 'Prometheus / OpenMetrics Exposition',
    shortLabel: 'OpenMetrics',
    mimeType: 'text/plain',
    fileExt: 'prom',
    specStandard: 'OpenMetrics 1.0 / Prometheus Text',
    typicalUseCase: 'Metric exposition sample parsing to OTLP, ClickHouse & DuckDB',
    family: 'observability',
  },
  'docker-compose-yaml': {
    id: 'docker-compose-yaml',
    label: 'Docker Compose Manifest YAML',
    shortLabel: 'Compose YAML',
    mimeType: 'application/yaml',
    fileExt: 'yml',
    specStandard: 'Compose Specification',
    typicalUseCase: 'Container stack migration to Kubernetes Deployment + Service YAML',
    family: 'observability',
  },
  'terraform-hcl-vars': {
    id: 'terraform-hcl-vars',
    label: 'Terraform HCL Variable Blocks',
    shortLabel: 'Terraform HCL',
    mimeType: 'text/plain',
    fileExt: 'tf',
    specStandard: 'HashiCorp HCL2',
    typicalUseCase: 'IaC variable blocks to tfvars.json, Zod & JSON Schema',
    family: 'observability',
  },
  'xml-document': {
    id: 'xml-document',
    label: 'Hierarchical XML Document',
    shortLabel: 'XML Doc',
    mimeType: 'application/xml',
    fileExt: 'xml',
    specStandard: 'W3C XML 1.0',
    typicalUseCase: 'Hierarchical XML tree parsing to clean JSON, CSV & SQL',
    family: 'observability',
  },
  'otlp-logs-json': {
    id: 'otlp-logs-json',
    label: 'OpenTelemetry OTLP Logs JSON',
    shortLabel: 'OTLP JSON',
    mimeType: 'application/json',
    fileExt: 'otlp.json',
    specStandard: 'OpenTelemetry OTLP v1.3',
    typicalUseCase: 'Vendor-neutral OTLP resourceLogs telemetry interchange',
    family: 'observability',
  },
  'clickhouse-ddl': {
    id: 'clickhouse-ddl',
    label: 'ClickHouse MergeTree DDL + INSERT',
    shortLabel: 'ClickHouse DDL',
    mimeType: 'application/sql',
    fileExt: 'sql',
    specStandard: 'ClickHouse MergeTree SQL',
    typicalUseCase: 'High-ingest columnar observability table schemas & seed rows',
    family: 'observability',
  },
  'k8s-manifest-yaml': {
    id: 'k8s-manifest-yaml',
    label: 'Kubernetes Deployment + Service YAML',
    shortLabel: 'K8s Manifest',
    mimeType: 'application/yaml',
    fileExt: 'yaml',
    specStandard: 'Kubernetes apps/v1 + v1',
    typicalUseCase: 'Cluster workload Deployment & Service manifest synthesis',
    family: 'observability',
  },
  'terraform-tfvars-json': {
    id: 'terraform-tfvars-json',
    label: 'Terraform Variables JSON (.tfvars.json)',
    shortLabel: 'tfvars JSON',
    mimeType: 'application/json',
    fileExt: 'tfvars.json',
    specStandard: 'Terraform JSON Variable Syntax',
    typicalUseCase: 'CI/CD automated Terraform variable value injection',
    family: 'observability',
  },
  'clean-json-tree': {
    id: 'clean-json-tree',
    label: 'Normalized Hierarchical JSON Tree',
    shortLabel: 'Clean JSON Tree',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'RFC 8259',
    typicalUseCase: 'Clean nested AST JSON without XML/YAML noise',
    family: 'observability',
  },

  // Real Estate, Land Records & Municipal
  'reso-property-json': {
    id: 'reso-property-json',
    label: 'RESO Web API Property Dictionary JSON',
    shortLabel: 'RESO Property',
    mimeType: 'application/json',
    fileExt: 'json',
    specStandard: 'RESO Data Dictionary 2.0',
    typicalUseCase: 'MLS property listings to GeoJSON, PostGIS & warehouse SQL',
    family: 'municipal',
  },
  'mismo-34-xml': {
    id: 'mismo-34-xml',
    label: 'MISMO v3.4 Loan & Collateral XML',
    shortLabel: 'MISMO 3.4 XML',
    mimeType: 'application/xml',
    fileExt: 'xml',
    specStandard: 'MISMO Reference Model v3.4',
    typicalUseCase: 'Mortgage loan & property package parsing (schema-scrubbed)',
    family: 'municipal',
  },
  'county-tax-fixedwidth': {
    id: 'county-tax-fixedwidth',
    label: 'County Tax Assessment Roll (Fixed-Width)',
    shortLabel: 'Tax Roll Fixed',
    mimeType: 'text/plain',
    fileExt: 'txt',
    specStandard: 'Municipal Fixed-Width Tax Extract',
    typicalUseCase: 'County PVA delinquency & tax assessment roll extraction',
    family: 'municipal',
  },
  'metes-bounds-legal': {
    id: 'metes-bounds-legal',
    label: 'Surveyor Metes & Bounds Legal Description',
    shortLabel: 'Metes & Bounds',
    mimeType: 'text/plain',
    fileExt: 'legal.txt',
    specStandard: 'PLSS / Quadrant Bearing Traverse',
    typicalUseCase: 'Deed bearing/distance calls to closed WGS84 GeoJSON/PostGIS polygons',
    family: 'municipal',
  },
  'alta-settlement-csv': {
    id: 'alta-settlement-csv',
    label: 'ALTA Closing Statement Settlement CSV',
    shortLabel: 'ALTA Ledger CSV',
    mimeType: 'text/csv',
    fileExt: 'csv',
    specStandard: 'ALTA Settlement Statement Spec',
    typicalUseCase: 'Real estate closing debit/credit ledger normalization',
    family: 'municipal',
  },
};

export const SAMPLE_INPUTS: Record<string, string> = {
  geojson: JSON.stringify(
    {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            parcel_id: '040A-05-028',
            municipality: 'Bowling Green',
            zoning: 'RS-1D',
            assessed_usd: 184500,
          },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [-86.44381, 36.98512],
                [-86.44315, 36.98512],
                [-86.44315, 36.98468],
                [-86.44381, 36.98468],
                [-86.44381, 36.98512],
              ],
            ],
          },
        },
        {
          type: 'Feature',
          properties: {
            parcel_id: '039A-03-178',
            municipality: 'Bowling Green',
            zoning: 'RM-3',
            assessed_usd: 142000,
          },
          geometry: {
            type: 'Point',
            coordinates: [-86.45521, 36.99104],
          },
        },
      ],
    },
    null,
    2
  ),
  wkt: `POLYGON ((-86.44381 36.98512, -86.44315 36.98512, -86.44315 36.98468, -86.44381 36.98468, -86.44381 36.98512))\nPOINT (-86.45521 36.99104)`,
  'ewkt-postgis': `SRID=4326;POLYGON((-86.44381 36.98512, -86.44315 36.98512, -86.44315 36.98468, -86.44381 36.98468, -86.44381 36.98512))\nSRID=4326;POINT(-86.45521 36.99104)`,
  topojson: JSON.stringify(
    {
      type: 'Topology',
      transform: { scale: [0.0001, 0.0001], translate: [-86.46, 36.98] },
      objects: {
        parcels: {
          type: 'GeometryCollection',
          geometries: [
            {
              type: 'Polygon',
              arcs: [[0]],
              properties: { parcel_id: '040A-05-028', assessed_usd: 184500 },
            },
          ],
        },
      },
      arcs: [
        [
          [162, 51],
          [7, 0],
          [0, -4],
          [-7, 0],
          [0, 4],
        ],
      ],
    },
    null,
    2
  ),
  kml: `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n  <Document>\n    <Placemark>\n      <name>Parcel 040A-05-028</name>\n      <ExtendedData><Data name="zoning"><value>RS-1D</value></Data></ExtendedData>\n      <Polygon><outerBoundaryIs><LinearRing><coordinates>-86.44381,36.98512,0 -86.44315,36.98512,0 -86.44315,36.98468,0 -86.44381,36.98468,0 -86.44381,36.98512,0</coordinates></LinearRing></outerBoundaryIs></Polygon>\n    </Placemark>\n  </Document>\n</kml>`,
  gpx: `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="ProteusFieldSurvey">\n  <wpt lat="36.98512" lon="-86.44381"><name>040A-05-028</name><desc>Corner Stake NW</desc></wpt>\n  <wpt lat="36.99104" lon="-86.45521"><name>039A-03-178</name><desc>Frontage Marker</desc></wpt>\n</gpx>`,
  'csv-coords': `parcel_id,zoning,assessed_usd,lat,lon\n040A-05-028,RS-1D,184500,36.98512,-86.44381\n039A-03-178,RM-3,142000,36.99104,-86.45521`,
  'esri-feature-json': JSON.stringify(
    {
      geometryType: 'esriGeometryPolygon',
      spatialReference: { wkid: 4326 },
      features: [
        {
          attributes: { parcel_id: '040A-05-028', zoning: 'RS-1D', assessed_usd: 184500 },
          geometry: {
            rings: [
              [
                [-86.44381, 36.98512],
                [-86.44315, 36.98512],
                [-86.44315, 36.98468],
                [-86.44381, 36.98468],
                [-86.44381, 36.98512],
              ],
            ],
          },
        },
      ],
    },
    null,
    2
  ),
  'parquet-rowgroup-json': JSON.stringify(
    {
      schema: [
        { name: 'parcel_id', type: 'BYTE_ARRAY', logicalType: 'STRING' },
        { name: 'tax_year', type: 'INT32' },
        { name: 'delinquent_usd', type: 'DOUBLE' },
        { name: 'is_active', type: 'BOOLEAN' },
      ],
      rowGroups: [
        {
          rows: [
            { parcel_id: '040A-05-028', tax_year: 2025, delinquent_usd: 2841.5, is_active: true },
            { parcel_id: '039A-03-178', tax_year: 2025, delinquent_usd: 4190.25, is_active: true },
          ],
        },
      ],
    },
    null,
    2
  ),
  'arrow-ipc-json': JSON.stringify(
    {
      schema: {
        fields: [
          { name: 'sku', type: { name: 'utf8' } },
          { name: 'warehouse_code', type: { name: 'utf8' } },
          { name: 'qty_on_hand', type: { name: 'int', bitWidth: 32 } },
          { name: 'unit_cost_usd', type: { name: 'floatingpoint', precision: 'DOUBLE' } },
        ],
      },
      batches: [
        {
          count: 2,
          columns: [
            { name: 'sku', DATA: ['IND-VALVE-400', 'PUMP-SEAL-92'] },
            { name: 'warehouse_code', DATA: ['SDF-01', 'BNA-04'] },
            { name: 'qty_on_hand', DATA: [142, 68] },
            { name: 'unit_cost_usd', DATA: [84.5, 29.95] },
          ],
        },
      ],
    },
    null,
    2
  ),
  jsonl: `{"record_id":"ORD-9001","vendor":"APEX INDUSTRIAL","amount_usd":4820.50,"tax_exempt":true,"region":"US-KY"}\n{"record_id":"ORD-9002","vendor":"VALLEY STEEL","amount_usd":1290.00,"tax_exempt":false,"region":"US-TN"}`,
  ndjson: `{"event_id":"EVT-101","node":"us-east-gw-01","status":"HEALTHY","latency_ms":14.2}\n{"event_id":"EVT-102","node":"us-west-edge-02","status":"STANDBY","latency_ms":21.8}`,
  'relational-csv': `vendor_id,company_name,category,annual_spend_usd,verified,updated_at\nVND-101,Bluegrass Aggregates LLC,Materials,184250.00,true,2026-11-18T14:22:00Z\nVND-102,Cumberland Civil Corp,Engineering,92400.50,true,2026-11-19T09:10:00Z`,
  tsv: `sku\tdescription\tunit_price_usd\tstock_qty\nBRG-2204\tIndustrial Bearing Assembly\t48.75\t310\nGKT-8810\tHigh-Temp Flange Gasket\t12.40\t1250`,
  'psv-pipe': `parcel_id|county|tax_year|principal_due|penalty_due|status\n040A-05-028|WARREN|2025|2140.00|321.00|DELINQUENT\n051A-37-049|WARREN|2025|1680.50|0.00|CURRENT`,
  'nested-json-catalog': JSON.stringify(
    {
      catalog_id: 'B2B-MRO-2026',
      suppliers: [
        {
          supplier_code: 'SUP-401',
          company: 'Ohio Valley Hydraulics',
          hq: { city: 'Louisville', state: 'KY', zip: '40202' },
          terms: { net_days: 30, freight_fob: 'ORIGIN' },
        },
        {
          supplier_code: 'SUP-402',
          company: 'MidSouth Fasteners Inc',
          hq: { city: 'Nashville', state: 'TN', zip: '37201' },
          terms: { net_days: 45, freight_fob: 'DESTINATION' },
        },
      ],
    },
    null,
    2
  ),
  'dynamodb-item-json': JSON.stringify(
    [
      {
        pk: { S: 'ASSET#040A-05-028' },
        valuation_usd: { N: '184500' },
        inspected: { BOOL: true },
        tags: { SS: ['commercial', 'zoned-rs1d'] },
      },
      {
        pk: { S: 'ASSET#039A-03-178' },
        valuation_usd: { N: '142000' },
        inspected: { BOOL: false },
        tags: { SS: ['multi-family', 'watchlist'] },
      },
    ],
    null,
    2
  ),
  'x12-850-po': `ISA*00*          *00*          *ZZ*BUYERORG01     *ZZ*SUPPLIER99     *261126*1200*U*00401*000000101*0*P*>~\nGS*PO*BUYERORG01*SUPPLIER99*20261126*1200*101*X*004010~\nST*850*0001~\nBEG*00*NE*TEST-PO-88410**20261126~\nN1*ST*CENTRAL RECEIVING DOCK*92*WH-04~\nPO1*001*120*EA*42.50*PE*BP*VALVE-884-SS~\nPO1*002*50*BX*18.00*PE*BP*SEAL-KIT-10~\nCTT*2*170~\nSE*7*0001~\nGE*1*101~\nIEA*1*000000101~`,
  'x12-810-invoice': `ISA*00*          *00*          *ZZ*SUPPLIER99     *ZZ*BUYERORG01     *261126*1430*U*00401*000000202*0*P*>~\nGS*IN*SUPPLIER99*BUYERORG01*20261126*1430*202*X*004010~\nST*810*0002~\nBIG*20261126*INV-77320*20261120*TEST-PO-88410~\nN1*BT*ACCOUNTS PAYABLE DEPT*92*AP-01~\nIT1*001*120*EA*42.50**BP*VALVE-884-SS~\nTDS*510000~\nSE*6*0002~\nGE*1*202~\nIEA*1*000000202~`,
  'edifact-orders': `UNB+UNOA:3+BUYERCO:14+SELLERCO:14+261126:1200+1001'\nUNH+1+ORDERS:D:96A:UN'\nBGM+220+ORD-SYNTH-550+9'\nDTM+137:20261126:102'\nLIN+1++PN-90210:BP'\nQTY+21:40:PCE'\nPRI+AAA:125.50'\nUNT+7+1'\nUNZ+1+1001'`,

  // Healthcare (synthetic test fixtures strictly)
  'hl7-v2-adt': `MSH|^~\\&|EHR_TEST|FACILITY_SYNTH|INTERFACE|DEST|202611261200||ADT^A01|MSG0001|P|2.5.1\nEVN|A01|202611261200\nPID|1||PAT-SYNTH-001^^^TESTMRN||TESTPATIENT^JANE^A||19800101|F|||100 TEST BLVD^^ANYTOWN^KY^42101\nPV1|1|I|WARD3^301^A||||12345^SYNTHDOC^ROBERT|||MED`,
  'hl7-v2-oru': `MSH|^~\\&|LAB_SIM|FACILITY_SYNTH|EHR|DEST|202611261215||ORU^R01|MSG0002|P|2.5.1\nPID|1||PAT-SYNTH-002^^^TESTMRN||TESTPATIENT^ALEX^M||19750505|M\nOBR|1|ORD-100|LAB-200|24323-8^CMP PANEL^LN|||202611261200\nOBX|1|NM|2345-7^GLUCOSE^LN||94|mg/dL|70-99|N|||F`,
  'hl7-v2-orm': `MSH|^~\\&|CPOE_SIM|FACILITY_SYNTH|RAD|DEST|202611261300||ORM^O01|MSG0003|P|2.5.1\nPID|1||PAT-SYNTH-003^^^TESTMRN||TESTPATIENT^SAM||19900202|U\nORC|NW|ORD-SYNTH-771\nOBR|1|ORD-SYNTH-771||71046^CHEST XRAY 2V^CPT|||202611261300`,
  'x12-837p-claim': `ISA*00*          *00*          *ZZ*SUBMITTERTEST  *ZZ*CLEARINGTEST   *261126*1000*^*00501*000000010*0*T*:~\nGS*HC*SUBMITTERTEST*CLEARINGTEST*20261126*1000*10*X*005010X222A1~\nST*837*0001*005010X222A1~\nNM1*85*2*SYNTHETIC CLINIC LLC*****XX*1999999992~\nNM1*IL*1*TESTSUBSCRIBER*PATRICIA****MI*SYNTHID0001~\nCLM*CLAIM-SYNTH-01*285.00***11:B:1*Y*A*Y*Y~\nSV1*HC:99214*185.00*UN*1***1~\nSV1*HC:93000*100.00*UN*1***1~\nSE*8*0001~\nGE*1*10~\nIEA*1*000000010~`,
  'x12-837i-institutional': `ISA*00*          *00*          *ZZ*HOSPITALSIM    *ZZ*CLEARINGTEST   *261126*1030*^*00501*000000011*0*T*:~\nGS*HC*HOSPITALSIM*CLEARINGTEST*20261126*1030*11*X*005010X223A2~\nST*837*0001*005010X223A2~\nNM1*85*2*REGIONAL TEST HOSPITAL*****XX*1888888884~\nCLM*INST-SYNTH-09*4200.00***11:A:1*Y*A*Y*Y~\nSV2*0450*HC:99284*2200.00*UN*1~\nSV2*0250**2000.00*UN*1~\nSE*7*0001~\nGE*1*11~\nIEA*1*000000011~`,
  'x12-835-era': `ISA*00*          *00*          *ZZ*PAYERSIM       *ZZ*PROVIDERTEST   *261126*1100*^*00501*000000012*0*T*:~\nGS*HP*PAYERSIM*PROVIDERTEST*20261126*1100*12*X*005010X221A1~\nST*835*0001~\nBPR*I*240.00*C*ACH*CTX*01*000000000*DA*0000000000*1999999999**01*000000000*DA*0000000000*20261126~\nCLP*CLAIM-SYNTH-01*1*285.00*240.00*0.00*12*PAYERREF100~\nCAS*CO*45*45.00~\nSVC*HC:99214*185.00*160.00**1~\nSE*7*0001~\nGE*1*12~\nIEA*1*000000012~`,
  'fhir-r4-bundle': JSON.stringify(
    {
      resourceType: 'Bundle',
      type: 'collection',
      entry: [
        {
          resource: {
            resourceType: 'Patient',
            id: 'PAT-SYNTH-001',
            gender: 'female',
            birthDate: '1980-01-01',
            name: [{ family: 'Testpatient', given: ['Jane'] }],
          },
        },
        {
          resource: {
            resourceType: 'Observation',
            id: 'OBS-SYNTH-01',
            status: 'final',
            code: { coding: [{ system: 'http://loinc.org', code: '2345-7', display: 'Glucose' }] },
            valueQuantity: { value: 94, unit: 'mg/dL' },
          },
        },
      ],
    },
    null,
    2
  ),

  // Financial Wire & Ledger (synthetic test fixtures)
  'swift-mt103': `{1:F01EXAMPBANKXXX0000000000}{2:I103DESTBANKXXXXN}{4:\n:20:REF-SYNTH-20261126\n:23B:CRED\n:32A:261126USD125000,00\n:50K:/0000000001\nACME MANUFACTURING CORP\nLOUISVILLE KY US\n:59:/0000000002\nMIDWEST LOGISTICS LLC\nCHICAGO IL US\n:70:INV-88210 EQUIPMENT SETTLEMENT\n:71A:SHA\n-}`,
  'swift-mt940': `{1:F01EXAMPBANKXXX0000000000}{2:I940DESTBANKXXXXN}{4:\n:20:STMT-20261126\n:25:EXAMPBANK/0000000001\n:28C:00124/001\n:60F:C261125USD500000,00\n:61:2611261126D12500,00NTRFWIREREF001\n:86:VENDOR SETTLEMENT TEST-PO-88410\n:62F:C261126USD487500,00\n-}`,
  'iso20022-pain001': `<?xml version="1.0" encoding="UTF-8"?>\n<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09">\n  <CstmrCdtTrfInitn>\n    <GrpHdr><MsgId>MSG-SYNTH-9901</MsgId><CreDtTm>2026-11-26T14:00:00Z</CreDtTm><NbOfTxs>1</NbOfTxs></GrpHdr>\n    <PmtInf>\n      <PmtInfId>PMT-001</PmtInfId>\n      <CdtTrfTxInf>\n        <PmtId><EndToEndId>E2E-SYNTH-401</EndToEndId></PmtId>\n        <Amt><InstdAmt Ccy="USD">42500.00</InstdAmt></Amt>\n        <Cdtr><Nm>SYNTHETIC VENDOR CORP</Nm></Cdtr>\n      </CdtTrfTxInf>\n    </PmtInf>\n  </CstmrCdtTrfInitn>\n</Document>`,
  'iso20022-camt053': `<?xml version="1.0" encoding="UTF-8"?>\n<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">\n  <BkToCstmrStmt>\n    <GrpHdr><MsgId>CAMT-SYNTH-01</MsgId><CreDtTm>2026-11-26T18:00:00Z</CreDtTm></GrpHdr>\n    <Stmt>\n      <Id>STMT-001</Id>\n      <Ntry><Amt Ccy="USD">18950.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-11-26</Dt></BookgDt><AddtlNtryInf>BATCH SETTLEMENT 01</AddtlNtryInf></Ntry>\n    </Stmt>\n  </BkToCstmrStmt>\n</Document>`,
  'nacha-ach-batch': `101 000000000 0000000002611261200A094101EXAMPLE TREASURY BANK  ACME PAYROLL CORP            \n5200ACME PAYROLL CORP                   PPDPAYROLL   261126261126   1000000000000001\n622000000000000000000001000000000125000SYNTH001       SYNTHETIC PAYEE A       0000000010000001\n8200000001000000000000000000000000000125000000000000000000000000000000000000000000000001\n900000100000100000001000000000000000000000000000125000                                       `,
  'fix-44-execution': `8=FIX.4.4|9=142|35=8|49=VENUE_SIM|56=DESK_SIM|34=42|52=20261126-15:30:00.120|37=ORD-9910|17=EXEC-4401|150=2|39=2|55=MSFT|54=1|32=100|31=418.25|10=128|`,

  // API Traces & Contracts
  'har-12-archive': JSON.stringify(
    {
      log: {
        version: '1.2',
        entries: [
          {
            request: {
              method: 'POST',
              url: 'https://api.example.com/v1/parcels/lookup?county=warren',
              headers: [
                { name: 'Content-Type', value: 'application/json' },
                { name: 'Authorization', value: 'Bearer tok_example_redacted_000' },
              ],
              postData: {
                mimeType: 'application/json',
                text: '{"parcelId":"040A-05-028","includeDelinquency":true}',
              },
            },
            response: { status: 200 },
          },
        ],
      },
    },
    null,
    2
  ),
  'curl-command': `curl -X POST 'https://api.example.com/v1/orders/quote' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer tok_example_redacted_000' \\\n  -d '{"sku":"VALVE-884-SS","quantity":25,"rush":false}'`,
  'openapi-31-json': JSON.stringify(
    {
      openapi: '3.1.0',
      info: { title: 'Logistics Telemetry API', version: '1.2.0' },
      servers: [{ url: 'https://api.example.com/v1' }],
      paths: {
        '/shipments/{id}': {
          get: {
            operationId: 'getShipmentStatus',
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: { '200': { description: 'OK' } },
          },
        },
        '/shipments': {
          post: {
            operationId: 'createShipment',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      carrier: { type: 'string' },
                      weightKg: { type: 'number' },
                      expedited: { type: 'boolean' },
                    },
                  },
                },
              },
            },
            responses: { '201': { description: 'Created' } },
          },
        },
      },
    },
    null,
    2
  ),
  'openapi-31-yaml': `openapi: 3.1.0\ninfo:\n  title: Logistics Telemetry API\n  version: 1.2.0\nservers:\n  - url: https://api.example.com/v1\npaths:\n  /shipments:\n    post:\n      operationId: createShipment\n      responses:\n        '201':\n          description: Created`,
  'postman-v21': JSON.stringify(
    {
      info: { name: 'Warehouse Dispatch API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [
        {
          name: 'Create Dispatch',
          request: {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json' }],
            url: { raw: 'https://api.example.com/v1/dispatches' },
            body: { mode: 'raw', raw: '{"dock":"WH-04","pallets":14}' },
          },
        },
      ],
    },
    null,
    2
  ),
  'graphql-sdl': `type ParcelAsset {\n  id: ID!\n  parcelNumber: String!\n  assessedValueUsd: Float!\n  taxDelinquent: Boolean!\n  updatedAt: String\n}\n\ntype Query {\n  parcelAsset(id: ID!): ParcelAsset\n}`,

  // Scheduling
  'posix-cron': `*/15 6-22 * * 1-5`,
  'quartz-cron': `0 0/15 6-22 ? * MON-FRI *`,
  'aws-eventbridge-cron': `cron(0/15 6-22 ? * MON-FRI *)`,
  'systemd-calendar': `Mon..Fri *-*-* 06..22:00/15:00`,
  'k8s-cronjob-yaml': `apiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: proteus-etl-sync\nspec:\n  schedule: "*/15 6-22 * * 1-5"\n  jobTemplate:\n    spec:\n      template:\n        spec:\n          containers:\n            - name: worker\n              image: ghcr.io/proteus/etl:2026.11\n          restartPolicy: OnFailure`,
  'github-actions-cron': `on:\n  schedule:\n    - cron: '*/15 6-22 * * 1-5'`,
  'airflow-schedule': `with DAG("proteus_warehouse_sync", schedule="*/15 6-22 * * 1-5", catchup=False) as dag:\n    pass`,

  // Schema & ORM Codegen
  'json-payload': JSON.stringify(
    {
      batch_id: '550e8400-e29b-41d4-a716-446655440000',
      parcel_number: '040A-05-028',
      assessed_usd: 184500,
      tax_rate_pct: 1.14,
      delinquent: false,
      inspected_at: '2026-11-26T16:45:00Z',
      tags: ['commercial', 'verified'],
      owner: {
        entity_name: 'BLUEGRASS HOLDINGS LLC',
        state: 'KY',
      },
    },
    null,
    2
  ),
  'yaml-manifest': `service_name: catalog-sync-worker\nport: 8080\nmax_payload_mb: 5.0\nfailover_enabled: true\nprimary_node: us-east-gw-01\ntags:\n  - edge\n  - telemetry`,
  'toml-config': `service_name = "catalog-sync-worker"\nport = 8080\ntimeout_ms = 2500\nfailover_enabled = true\ncompression = "gzip"`,
  'sql-create-table': `CREATE TABLE distressed_parcels (\n  id INTEGER PRIMARY KEY,\n  parcel_id VARCHAR(32) NOT NULL,\n  assessed_usd NUMERIC(12,2) NOT NULL,\n  delinquent_years INT DEFAULT 0,\n  verified BOOLEAN NOT NULL,\n  updated_at TIMESTAMP\n);`,
  'dotenv-schema': `PORT=8080\nINGEST_TIMEOUT_MS=2500\nENABLE_FAILOVER=true\nSITE_ORIGIN=https://proteusmatrix.com\nMAX_BATCH_FILES=500`,

  // Infrastructure, Logs & Observability (synthetic fixtures)
  'nginx-access-log': [
    `198.51.100.14 - - [26/Nov/2026:14:22:08 +0000] "POST /api/v1/ingest HTTP/1.1" 202 512 "https://matrix.example.com/" "ProteusProbe/2.1"`,
    `203.0.113.42 - - [26/Nov/2026:14:22:11 +0000] "GET /api/v1/parcels/040A-05-028 HTTP/1.1" 200 1840 "-" "Mozilla/5.0 (X11; Linux x86_64)"`,
    `192.0.2.88 - - [26/Nov/2026:14:22:15 +0000] "GET /api/v1/export/bulk HTTP/1.1" 502 256 "-" "curl/8.5.0"`,
  ].join('\n'),
  'syslog-rfc5424': [
    `<165>1 2026-11-26T14:22:10.000Z us-east-gw-01 catalog-sync-worker 4821 ID47 [meta sequenceId="1"] Accepted compressed batch sha256=deadbeef`,
    `<131>1 2026-11-26T14:22:14.250Z us-west-edge-02 ha-gateway 1094 ID48 [meta failover="true"] Primary upstream timeout 2500ms; spooled locally`,
  ].join('\n'),
  'cef-security-log': [
    `CEF:0|ProteusSec|EdgeGateway|2.4.1|1004|RateLimitExceeded|6|src=198.51.100.77 dst=203.0.113.10 spt=54122 dpt=443 proto=TCP act=blocked suser=svc_probe_test rt=1700000000`,
    `CEF:0|ProteusSec|EdgeGateway|2.4.1|2009|HmacSignatureInvalid|8|src=192.0.2.91 dst=203.0.113.10 spt=49810 dpt=8080 proto=TCP act=dropped request=/v1/ingest rt=1700000015`,
  ].join('\n'),
  'prometheus-openmetrics': [
    `# HELP http_requests_total Total HTTP requests handled by edge worker`,
    `# TYPE http_requests_total counter`,
    `http_requests_total{method="POST",status="202",node="us-east-gw-01"} 42.5 1700000000`,
    `http_requests_total{method="GET",status="200",node="us-west-edge-02"} 184 1700000000`,
    `# HELP worker_queue_depth Current spooled payload depth`,
    `# TYPE worker_queue_depth gauge`,
    `worker_queue_depth{queue="ingest",node="us-west-edge-02"} 7 1700000005`,
  ].join('\n'),
  'docker-compose-yaml': [
    `services:`,
    `  ingest-api:`,
    `    image: ghcr.io/proteus/ingest-daemon:2026.11`,
    `    container_name: catalog-sync-api`,
    `    restart: unless-stopped`,
    `    ports:`,
    `      - "8080:8080"`,
    `    environment:`,
    `      PORT: "8080"`,
    `      ROLE: "primary-gateway"`,
    `    volumes:`,
    `      - ./Data/assimilated_datasets:/var/lib/proteus`,
    `    deploy:`,
    `      replicas: 2`,
    `  metrics-exporter:`,
    `    image: prom/node-exporter:v1.8.2`,
    `    restart: always`,
    `    ports:`,
    `      - "9100:9100"`,
    `    depends_on:`,
    `      - ingest-api`,
  ].join('\n'),
  'terraform-hcl-vars': [
    `variable "cluster_name" {`,
    `  type        = string`,
    `  description = "Primary ingestion cluster identifier"`,
    `  default     = "prod-cluster-east"`,
    `}`,
    ``,
    `variable "worker_replicas" {`,
    `  type        = number`,
    `  description = "Number of edge worker containers"`,
    `  default     = 4`,
    `}`,
    ``,
    `variable "enable_airgap_lock" {`,
    `  type        = bool`,
    `  description = "Default air-gapped policy override"`,
    `  default     = true`,
    `}`,
    ``,
    `variable "allowed_cidrs" {`,
    `  type        = list(string)`,
    `  description = "Internal mesh subnets"`,
    `  default     = ["10.100.10.0/24", "192.0.2.0/24"]`,
    `}`,
  ].join('\n'),
  'xml-document': [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<EventBatch environment="staging" cluster="prod-cluster-east">`,
    `  <Event id="EVT-101" severity="INFO">`,
    `    <Node>us-east-gw-01</Node>`,
    `    <LatencyMs>14.2</LatencyMs>`,
    `    <Accepted>true</Accepted>`,
    `  </Event>`,
    `  <Event id="EVT-102" severity="WARN">`,
    `    <Node>us-west-edge-02</Node>`,
    `    <LatencyMs>48.7</LatencyMs>`,
    `    <Accepted>true</Accepted>`,
    `  </Event>`,
    `</EventBatch>`,
  ].join('\n'),

  // Real Estate, Land Records & Municipal (synthetic fixtures)
  'reso-property-json': JSON.stringify(
    {
      '@odata.context': 'https://api.example.com/reso/odata/$metadata#Property',
      value: [
        {
          ListingKey: 'RESO-SYNTH-1001',
          ParcelNumber: '040A-05-028',
          StandardStatus: 'Active',
          ListPrice: 289000,
          UnparsedAddress: '100 SYNTHETIC OAK AVE',
          City: 'Bowling Green',
          StateOrProvince: 'KY',
          PostalCode: '42101',
          CountyOrParish: 'Warren',
          Latitude: 36.98512,
          Longitude: -86.44381,
          LivingArea: 1840,
          BedroomsTotal: 3,
          BathroomsTotalInteger: 2,
          YearBuilt: 1998,
          TaxAnnualAmount: 2140.5,
        },
        {
          ListingKey: 'RESO-SYNTH-1002',
          ParcelNumber: '039A-03-178',
          StandardStatus: 'Pending',
          ListPrice: 215000,
          UnparsedAddress: '240 DEMO PINE BLVD',
          City: 'Bowling Green',
          StateOrProvince: 'KY',
          PostalCode: '42101',
          CountyOrParish: 'Warren',
          Latitude: 36.99104,
          Longitude: -86.45521,
          LivingArea: 1520,
          BedroomsTotal: 3,
          BathroomsTotalInteger: 2,
          YearBuilt: 1986,
          TaxAnnualAmount: 1680.0,
        },
      ],
    },
    null,
    2
  ),
  'mismo-34-xml': [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<MESSAGE MISMOVersionID="3.4.0">`,
    `  <DEAL_SETS>`,
    `    <DEAL_SET>`,
    `      <DEALS>`,
    `        <DEAL xlink:label="DEAL-SYNTH-01">`,
    `          <COLLATERALS>`,
    `            <COLLATERAL>`,
    `              <SUBJECT_PROPERTY>`,
    `                <ADDRESS>`,
    `                  <AddressLineText>100 SYNTHETIC OAK AVE</AddressLineText>`,
    `                  <CityName>Bowling Green</CityName>`,
    `                  <StateCode>KY</StateCode>`,
    `                  <PostalCode>42101</PostalCode>`,
    `                  <CountyName>Warren</CountyName>`,
    `                </ADDRESS>`,
    `                <LOCATION_IDENTIFIER>`,
    `                  <ParcelIdentifier>040A-05-028</ParcelIdentifier>`,
    `                  <LatitudeNumber>36.98512</LatitudeNumber>`,
    `                  <LongitudeNumber>-86.44381</LongitudeNumber>`,
    `                </LOCATION_IDENTIFIER>`,
    `                <PROPERTY_DETAIL>`,
    `                  <PropertyEstimatedValueAmount>289000.00</PropertyEstimatedValueAmount>`,
    `                  <PropertyUsageType>Investment</PropertyUsageType>`,
    `                </PROPERTY_DETAIL>`,
    `              </SUBJECT_PROPERTY>`,
    `            </COLLATERAL>`,
    `          </COLLATERALS>`,
    `          <LOANS>`,
    `            <LOAN>`,
    `              <LOAN_IDENTIFIERS><LOAN_IDENTIFIER><LoanIdentifier>LN-SYNTH-4401</LoanIdentifier></LOAN_IDENTIFIER></LOAN_IDENTIFIERS>`,
    `              <LTV><LTVRatioPercent>75.0</LTVRatioPercent></LTV>`,
    `              <TERMS_OF_LOAN>`,
    `                <NoteAmount>216750.00</NoteAmount>`,
    `                <NoteRatePercent>6.375</NoteRatePercent>`,
    `                <LoanPurposeType>Purchase</LoanPurposeType>`,
    `              </TERMS_OF_LOAN>`,
    `            </LOAN>`,
    `          </LOANS>`,
    `        </DEAL>`,
    `      </DEALS>`,
    `    </DEAL_SET>`,
    `  </DEAL_SETS>`,
    `</MESSAGE>`,
  ].join('\n'),
  'county-tax-fixedwidth': [
    `040A-05-028 2026100 SYNTHETIC OAK AVE     BLUEGRASS HOLDINGS LLC        RS-1D   000184500.000002140.50+36.985120-086.443810DELINQUENT`,
    `039A-03-178 2026240 DEMO PINE BLVD        CUMBERLAND TRUST TEST         RM-3    000142000.000000000.00+36.991040-086.455210CURRENT`,
  ].join('\n'),
  'metes-bounds-legal': [
    `PARCEL 040A-05-028`,
    `BEGINNING AT 36.98512, -86.44381;`,
    `THENCE N 89°30'00" E 180.0 FT;`,
    `THENCE S 00°30'00" E 120.0 FT;`,
    `THENCE S 89°30'00" W 180.0 FT;`,
    `THENCE N 00°30'00" W 120.0 FT TO THE POINT OF BEGINNING.`,
  ].join('\n'),
  'alta-settlement-csv': [
    `line_no,section,category,description,payee_or_payor,buyer_debit_usd,buyer_credit_usd,seller_debit_usd,seller_credit_usd,parcel_id,latitude,longitude,closing_date`,
    `101,Consideration,SalePrice,Contract Sales Price,Synthetic Escrow Co,289000.00,0.00,0.00,289000.00,040A-05-028,36.98512,-86.44381,2026-11-26`,
    `202,LoanFunds,NewLoan,First Mortgage Principal,Demo Lending Corp,0.00,216750.00,0.00,0.00,040A-05-028,36.98512,-86.44381,2026-11-26`,
    `504,Prorations,Taxes,Warren County Tax Proration,County Sheriff Tax Office,0.00,1920.50,1920.50,0.00,040A-05-028,36.98512,-86.44381,2026-11-26`,
    `1101,TitleCharges,SettlementFee,Title Examination & Closing Fee,Bluegrass Title Test LLC,1250.00,0.00,0.00,0.00,040A-05-028,36.98512,-86.44381,2026-11-26`,
  ].join('\n'),
};

function makeToolSpec(
  srcId: string,
  tgtId: string,
  category: MatrixCategoryId,
  subcategory: string,
  assimilationPolicy: AssimilationPolicy,
  engineFamily: MatrixToolSpec['engineFamily']
): MatrixToolSpec {
  const sourceFormat = FORMATS[srcId]!;
  const targetFormat = FORMATS[tgtId]!;
  const slug = `${srcId}-to-${tgtId}`;
  return {
    slug,
    title: `${sourceFormat.shortLabel} to ${targetFormat.shortLabel} Converter`,
    shortTitle: `${sourceFormat.shortLabel} -> ${targetFormat.shortLabel}`,
    category,
    subcategory,
    sourceFormat,
    targetFormat,
    assimilationPolicy,
    defaultDialect: {
      delimiter: tgtId === 'tsv' ? '\t' : tgtId === 'psv-pipe' ? '|' : ',',
      srid: 4326,
      tableName: 'proteus_records',
      strictNulls: true,
      indent: 2,
      namespace: 'proteus.matrix',
    },
    sampleInput: SAMPLE_INPUTS[srcId] ?? SAMPLE_INPUTS['json-payload']!,
    reverseSlug: null,
    engineFamily,
  };
}

function buildMatrixRegistry(): MatrixToolSpec[] {
  const specs: MatrixToolSpec[] = [];
  const seen = new Set<string>();

  const pushUnique = (spec: MatrixToolSpec) => {
    if (spec.sourceFormat.id === spec.targetFormat.id) return;
    if (seen.has(spec.slug)) return;
    seen.add(spec.slug);
    specs.push(spec);
  };

  // 1A. Domain 1: Geospatial Vector Interchange (full_clean)
  const spatialSources = [
    'geojson',
    'wkt',
    'ewkt-postgis',
    'topojson',
    'kml',
    'gpx',
    'csv-coords',
    'esri-feature-json',
  ];
  const spatialTargets = [
    'geojson',
    'wkt',
    'ewkt-postgis',
    'topojson',
    'kml',
    'gpx',
    'csv-coords',
    'sql-postgis-insert',
    'duckdb-spatial-ddl',
    'jsonl',
    'relational-csv',
  ];
  for (const s of spatialSources) {
    for (const t of spatialTargets) {
      pushUnique(
        makeToolSpec(
          s,
          t,
          'geospatial-tabular',
          'Geospatial Vector & GIS',
          'full_clean',
          'spatial'
        )
      );
    }
  }

  // 1B. Domain 1: Columnar, Nested Directory & X12 Supply-Chain Interchange (full_clean)
  const tabularSources = [
    'parquet-rowgroup-json',
    'arrow-ipc-json',
    'jsonl',
    'ndjson',
    'relational-csv',
    'tsv',
    'psv-pipe',
    'nested-json-catalog',
    'dynamodb-item-json',
    'json-payload',
    'x12-850-po',
    'x12-810-invoice',
    'edifact-orders',
  ];
  const tabularTargets = [
    'relational-csv',
    'tsv',
    'psv-pipe',
    'jsonl',
    'ndjson',
    'sql-postgres-insert',
    'sql-mysql-insert',
    'sqlite-upsert-sql',
    'duckdb-ddl',
    'snowflake-copy-ddl',
    'bigquery-load-jsonl',
    'parquet-schema-ddl',
    'arrow-ipc-json',
    'markdown-spec-table',
    'x12-850-po',
    'x12-810-invoice',
  ];
  for (const s of tabularSources) {
    for (const t of tabularTargets) {
      pushUnique(
        makeToolSpec(
          s,
          t,
          'geospatial-tabular',
          s.startsWith('x12-') || s.startsWith('edifact')
            ? 'Supply-Chain EDI (850/810/EDIFACT)'
            : 'Columnar, Catalog & Warehouse SQL',
          'full_clean',
          'tabular'
        )
      );
    }
  }

  // 1C. Domain 1 / 2: Real Estate, Land Records & Municipal (mismo-34-xml => schema_and_scrubbed_only)
  const municipalSources = [
    'reso-property-json',
    'mismo-34-xml',
    'county-tax-fixedwidth',
    'metes-bounds-legal',
    'alta-settlement-csv',
  ];
  const municipalTargets = [
    'geojson',
    'wkt',
    'ewkt-postgis',
    'topojson',
    'kml',
    'gpx',
    'csv-coords',
    'sql-postgis-insert',
    'duckdb-spatial-ddl',
    'relational-csv',
    'tsv',
    'psv-pipe',
    'jsonl',
    'ndjson',
    'sql-postgres-insert',
    'sql-mysql-insert',
    'sqlite-upsert-sql',
    'duckdb-ddl',
    'snowflake-copy-ddl',
    'bigquery-load-jsonl',
    'parquet-schema-ddl',
    'arrow-ipc-json',
    'markdown-spec-table',
    'typescript-interfaces',
    'zod-schema',
    'valibot-schema',
    'typebox-schema',
    'pydantic-v2',
    'json-schema-2020',
    'prisma-model',
    'drizzle-pg-table',
    'avro-record-schema',
    'protobuf-proto3',
    'graphql-sdl',
    'rust-serde-struct',
    'go-json-struct',
  ];
  for (const s of municipalSources) {
    const isMismo = s === 'mismo-34-xml';
    for (const t of municipalTargets) {
      pushUnique(
        makeToolSpec(
          s,
          t,
          isMismo ? 'regulated-fintech-sec' : 'geospatial-tabular',
          isMismo
            ? 'Mortgage & Loan XML (MISMO 3.4)'
            : 'Real Estate, Land Records & Municipal',
          isMismo ? 'schema_and_scrubbed_only' : 'full_clean',
          'municipal'
        )
      );
    }
  }

  // 2A. Domain 2: Healthcare Clinical & Claims (STRICT local_quarantine)
  const healthSources = [
    'hl7-v2-adt',
    'hl7-v2-oru',
    'hl7-v2-orm',
    'x12-837p-claim',
    'x12-837i-institutional',
    'x12-835-era',
    'fhir-r4-bundle',
  ];
  const healthTargets = [
    'fhir-r4-bundle',
    'hl7-v2-adt',
    'csv-claims-audit',
    'jsonl-clinical-events',
    'duckdb-ddl',
    'typescript-interfaces',
    'zod-schema',
    'valibot-schema',
    'typebox-schema',
    'pydantic-v2',
    'json-schema-2020',
    'prisma-model',
    'drizzle-pg-table',
    'avro-record-schema',
    'protobuf-proto3',
    'graphql-sdl',
    'rust-serde-struct',
    'go-json-struct',
  ];
  for (const s of healthSources) {
    for (const t of healthTargets) {
      pushUnique(
        makeToolSpec(
          s,
          t,
          'regulated-fintech-sec',
          'Healthcare EDI & HL7/FHIR (Local Quarantine)',
          'local_quarantine',
          'healthcare'
        )
      );
    }
  }

  // 2B. Domain 2: Financial Wire & Treasury (schema_and_scrubbed_only)
  const fintechSources = [
    'swift-mt103',
    'swift-mt940',
    'iso20022-pain001',
    'iso20022-camt053',
    'nacha-ach-batch',
    'fix-44-execution',
  ];
  const fintechTargets = [
    'iso20022-json',
    'relational-csv',
    'jsonl',
    'sql-postgres-insert',
    'duckdb-ddl',
    'markdown-spec-table',
    'typescript-interfaces',
    'zod-schema',
    'valibot-schema',
    'typebox-schema',
    'pydantic-v2',
    'json-schema-2020',
    'prisma-model',
    'drizzle-pg-table',
    'avro-record-schema',
    'protobuf-proto3',
    'graphql-sdl',
    'rust-serde-struct',
    'go-json-struct',
  ];
  for (const s of fintechSources) {
    for (const t of fintechTargets) {
      pushUnique(
        makeToolSpec(
          s,
          t,
          'regulated-fintech-sec',
          'SWIFT / ISO 20022 / Treasury Wire',
          'schema_and_scrubbed_only',
          'fintech'
        )
      );
    }
  }

  // 2C. Domain 2: API Traces & Typed SDKs (schema_and_scrubbed_only)
  const apiSources = [
    'har-12-archive',
    'curl-command',
    'openapi-31-json',
    'openapi-31-yaml',
    'postman-v21',
    'graphql-sdl',
  ];
  const apiTargets = [
    'typescript-fetch-sdk',
    'zod-iosdk-client',
    'python-httpx-sdk',
    'go-nethttp-client',
    'rust-reqwest-client',
    'openapi-31-json',
    'curl-command',
    'playwright-api-spec',
    'k6-load-test',
    'hurl-runbook',
  ];
  for (const s of apiSources) {
    for (const t of apiTargets) {
      pushUnique(
        makeToolSpec(
          s,
          t,
          'regulated-fintech-sec',
          'API Traces, OpenAPI & Typed SDKs',
          'schema_and_scrubbed_only',
          'api'
        )
      );
    }
  }

  // 3A. Domain 3: Ops Scheduling & Orchestration (full_clean)
  const schedSources = [
    'posix-cron',
    'quartz-cron',
    'aws-eventbridge-cron',
    'systemd-calendar',
    'k8s-cronjob-yaml',
    'github-actions-cron',
    'airflow-schedule',
  ];
  const schedTargets = [
    'systemd-timer-unit',
    'posix-cron',
    'quartz-cron',
    'aws-eventbridge-cron',
    'k8s-cronjob-yaml',
    'github-actions-cron',
    'schedule-execution-forecast',
  ];
  for (const s of schedSources) {
    for (const t of schedTargets) {
      pushUnique(
        makeToolSpec(
          s,
          t,
          'ops-schema-codegen',
          'Cron, Systemd & Orchestration',
          'full_clean',
          'schedule'
        )
      );
    }
  }

  // 3B. Domain 3: Schema, Validation & ORM Codegen (full_clean)
  const schemaSources = [
    'json-payload',
    'relational-csv',
    'jsonl',
    'ndjson',
    'yaml-manifest',
    'toml-config',
    'sql-create-table',
    'dotenv-schema',
    'nested-json-catalog',
    'parquet-rowgroup-json',
    'arrow-ipc-json',
    'dynamodb-item-json',
  ];
  const schemaTargets = [
    'typescript-interfaces',
    'zod-schema',
    'valibot-schema',
    'typebox-schema',
    'pydantic-v2',
    'json-schema-2020',
    'prisma-model',
    'drizzle-pg-table',
    'avro-record-schema',
    'protobuf-proto3',
    'graphql-sdl',
    'rust-serde-struct',
    'go-json-struct',
  ];
  for (const s of schemaSources) {
    for (const t of schemaTargets) {
      pushUnique(
        makeToolSpec(
          s,
          t,
          'ops-schema-codegen',
          'Schema Inference & ORM Codegen',
          'full_clean',
          'schema'
        )
      );
    }
  }

  // 3C. Domain 3 / 2: Infrastructure, Logs & Observability (cef-security-log => schema_and_scrubbed_only)
  const observabilitySources = [
    'nginx-access-log',
    'syslog-rfc5424',
    'cef-security-log',
    'prometheus-openmetrics',
    'docker-compose-yaml',
    'terraform-hcl-vars',
    'xml-document',
  ];
  const observabilityTargets = [
    'otlp-logs-json',
    'clickhouse-ddl',
    'k8s-manifest-yaml',
    'terraform-tfvars-json',
    'clean-json-tree',
    'relational-csv',
    'tsv',
    'psv-pipe',
    'jsonl',
    'ndjson',
    'duckdb-ddl',
    'sql-postgres-insert',
    'sql-mysql-insert',
    'sqlite-upsert-sql',
    'snowflake-copy-ddl',
    'bigquery-load-jsonl',
    'parquet-schema-ddl',
    'arrow-ipc-json',
    'markdown-spec-table',
    'typescript-interfaces',
    'zod-schema',
    'valibot-schema',
    'typebox-schema',
    'pydantic-v2',
    'json-schema-2020',
    'prisma-model',
    'drizzle-pg-table',
    'avro-record-schema',
    'protobuf-proto3',
    'graphql-sdl',
    'rust-serde-struct',
    'go-json-struct',
  ];
  for (const s of observabilitySources) {
    const isCef = s === 'cef-security-log';
    for (const t of observabilityTargets) {
      pushUnique(
        makeToolSpec(
          s,
          t,
          isCef ? 'regulated-fintech-sec' : 'ops-schema-codegen',
          isCef ? 'Security SIEM Logs (CEF)' : 'Infrastructure, Logs & Observability',
          isCef ? 'schema_and_scrubbed_only' : 'full_clean',
          'observability'
        )
      );
    }
  }

  const crossObsSources = [
    'json-payload',
    'yaml-manifest',
    'toml-config',
    'dotenv-schema',
    'jsonl',
    'ndjson',
    'relational-csv',
  ];
  const nativeObsTargets = [
    'otlp-logs-json',
    'clickhouse-ddl',
    'k8s-manifest-yaml',
    'terraform-tfvars-json',
    'clean-json-tree',
  ];
  for (const s of crossObsSources) {
    for (const t of nativeObsTargets) {
      pushUnique(
        makeToolSpec(
          s,
          t,
          'ops-schema-codegen',
          'Infrastructure, Logs & Observability',
          'full_clean',
          'observability'
        )
      );
    }
  }

  const bySlug = new Map<string, MatrixToolSpec>(specs.map((s) => [s.slug, s]));
  for (const spec of specs) {
    const rev = `${spec.targetFormat.id}-to-${spec.sourceFormat.id}`;
    if (bySlug.has(rev)) {
      spec.reverseSlug = rev;
    }
  }

  return specs;
}

export const MATRIX_TOOLS: MatrixToolSpec[] = buildMatrixRegistry();

export const TOOL_BY_SLUG: Map<string, MatrixToolSpec> = new Map(
  MATRIX_TOOLS.map((t) => [t.slug, t])
);

export const TOOLS_BY_CATEGORY: Record<MatrixCategoryId, MatrixToolSpec[]> = {
  'geospatial-tabular': MATRIX_TOOLS.filter((t) => t.category === 'geospatial-tabular'),
  'regulated-fintech-sec': MATRIX_TOOLS.filter((t) => t.category === 'regulated-fintech-sec'),
  'ops-schema-codegen': MATRIX_TOOLS.filter((t) => t.category === 'ops-schema-codegen'),
};

export interface SearchIndexItem {
  s: string;
  t: string;
  c: MatrixCategoryId;
  p: AssimilationPolicy;
  sub: string;
}

export function buildSearchIndex(): SearchIndexItem[] {
  return MATRIX_TOOLS.map((tool) => ({
    s: tool.slug,
    t: tool.shortTitle,
    c: tool.category,
    p: tool.assimilationPolicy,
    sub: tool.subcategory,
  }));
}

export function getRelatedTools(tool: MatrixToolSpec, limit = 12): MatrixToolSpec[] {
  const out: MatrixToolSpec[] = [];
  const seen = new Set<string>([tool.slug]);

  if (tool.reverseSlug) {
    const rev = TOOL_BY_SLUG.get(tool.reverseSlug);
    if (rev) {
      out.push(rev);
      seen.add(rev.slug);
    }
  }

  for (const candidate of MATRIX_TOOLS) {
    if (out.length >= limit) break;
    if (seen.has(candidate.slug)) continue;
    if (
      candidate.sourceFormat.id === tool.sourceFormat.id ||
      candidate.targetFormat.id === tool.targetFormat.id
    ) {
      out.push(candidate);
      seen.add(candidate.slug);
    }
  }

  for (const candidate of TOOLS_BY_CATEGORY[tool.category]) {
    if (out.length >= limit) break;
    if (!seen.has(candidate.slug)) {
      out.push(candidate);
      seen.add(candidate.slug);
    }
  }

  return out;
}

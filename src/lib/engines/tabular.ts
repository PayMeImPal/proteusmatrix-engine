import type { DialectConfig } from '../../data/matrix-registry';

export type DataRow = Record<string, unknown>;

export function parseDelimited(text: string, delimiter: string): DataRow[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      continue;
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.length > 0)) rows.push(row);
  }

  if (rows.length === 0) return [];
  const headers = rows[0]!.map((h, idx) => h.trim() || `col_${idx}`);
  const out: DataRow[] = [];
  for (let r = 1; r < rows.length; r++) {
    const vals = rows[r]!;
    const obj: DataRow = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]!] = coerceScalar((vals[c] ?? '').trim());
    }
    out.push(obj);
  }
  return out;
}

export function coerceScalar(raw: string): unknown {
  if (raw === '' || raw.toLowerCase() === 'null') return null;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^-?\d+$/.test(raw)) {
    const n = Number(raw);
    if (Number.isSafeInteger(n)) return n;
  }
  if (/^-?\d+\.\d+$/.test(raw)) {
    const f = Number(raw);
    if (Number.isFinite(f)) return f;
  }
  return raw;
}

export function flattenRecord(
  input: unknown,
  prefix = '',
  out: DataRow = {}
): DataRow {
  if (input === null || typeof input !== 'object') {
    if (prefix) out[prefix] = input;
    return out;
  }
  if (Array.isArray(input)) {
    if (input.length === 0 && prefix) {
      out[prefix] = '[]';
      return out;
    }
    if (input.every((x) => x === null || typeof x !== 'object')) {
      out[prefix || 'values'] = input.join('; ');
      return out;
    }
    input.forEach((item, idx) => {
      flattenRecord(item, prefix ? `${prefix}_${idx}` : `item_${idx}`, out);
    });
    return out;
  }
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length === 0 && prefix) {
    out[prefix] = '{}';
    return out;
  }
  for (const [k, v] of entries) {
    const nextKey = prefix ? `${prefix}_${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      flattenRecord(v, nextKey, out);
    } else if (Array.isArray(v)) {
      if (v.every((x) => x === null || typeof x !== 'object')) {
        out[nextKey] = v.join('; ');
      } else {
        out[nextKey] = JSON.stringify(v);
      }
    } else {
      out[nextKey] = v;
    }
  }
  return out;
}

function unmarshalDynamoValue(av: unknown): unknown {
  if (!av || typeof av !== 'object') return av;
  const rec = av as Record<string, unknown>;
  if ('S' in rec) return String(rec.S ?? '');
  if ('N' in rec) return coerceScalar(String(rec.N ?? '0'));
  if ('BOOL' in rec) return Boolean(rec.BOOL);
  if ('NULL' in rec) return null;
  if ('SS' in rec && Array.isArray(rec.SS)) return rec.SS;
  if ('NS' in rec && Array.isArray(rec.NS)) return rec.NS.map((n) => Number(n));
  if ('L' in rec && Array.isArray(rec.L)) return rec.L.map(unmarshalDynamoValue);
  if ('M' in rec && rec.M && typeof rec.M === 'object') {
    const obj: DataRow = {};
    for (const [k, v] of Object.entries(rec.M as Record<string, unknown>)) {
      obj[k] = unmarshalDynamoValue(v);
    }
    return obj;
  }
  const plain: DataRow = {};
  for (const [k, v] of Object.entries(rec)) {
    plain[k] = unmarshalDynamoValue(v);
  }
  return plain;
}

function parseX12SupplyChain(raw: string): DataRow[] {
  const clean = raw.replace(/\r?\n/g, '');
  const segTerminator = clean.includes('~') ? '~' : '\n';
  const segments = clean
    .split(segTerminator)
    .map((s) => s.trim())
    .filter(Boolean);

  let docType = '850';
  let docNumber = 'UNKNOWN';
  let docDate = '';
  let partyName = '';
  let totalCents = '';
  const rows: DataRow[] = [];

  for (const seg of segments) {
    const parts = seg.split('*');
    const tag = parts[0] ?? '';
    if (tag === 'ST') docType = parts[1] ?? docType;
    if (tag === 'BEG') {
      docNumber = parts[3] ?? docNumber;
      docDate = parts[5] ?? docDate;
    }
    if (tag === 'BIG') {
      docDate = parts[1] ?? docDate;
      docNumber = parts[2] ?? docNumber;
    }
    if (tag === 'N1') {
      partyName = parts[2] ?? partyName;
    }
    if (tag === 'TDS') {
      totalCents = parts[1] ?? '';
    }
    if (tag === 'PO1' || tag === 'IT1') {
      rows.push({
        transaction_set: docType,
        document_number: docNumber,
        document_date: docDate,
        party_name: partyName || 'COUNTERPARTY',
        line_no: parts[1] ?? String(rows.length + 1),
        quantity: Number(parts[2] ?? 0) || 0,
        uom: parts[3] ?? 'EA',
        unit_price_usd: Number(parts[4] ?? 0) || 0,
        sku: parts[7] ?? parts[6] ?? 'SKU-UNSPECIFIED',
      });
    }
  }

  if (rows.length === 0) {
    rows.push({
      transaction_set: docType,
      document_number: docNumber,
      document_date: docDate,
      party_name: partyName || 'COUNTERPARTY',
      total_amount_usd: totalCents ? Number(totalCents) / 100 : 0,
    });
  }
  return rows;
}

function parseEdifactOrders(raw: string): DataRow[] {
  const segs = raw
    .replace(/\r?\n/g, '')
    .split("'")
    .map((s) => s.trim())
    .filter(Boolean);
  let orderId = 'ORD-000';
  let orderDate = '';
  const rows: DataRow[] = [];
  let current: DataRow | null = null;

  for (const seg of segs) {
    const parts = seg.split('+');
    const tag = parts[0] ?? '';
    if (tag === 'BGM') orderId = parts[2] ?? orderId;
    if (tag === 'DTM') {
      const dtParts = (parts[1] ?? '').split(':');
      orderDate = dtParts[1] ?? orderDate;
    }
    if (tag === 'LIN') {
      if (current) rows.push(current);
      const itemParts = (parts[3] ?? '').split(':');
      current = {
        order_id: orderId,
        order_date: orderDate,
        line_no: parts[1] ?? '1',
        sku: itemParts[0] ?? 'ITEM',
        quantity: 1,
        unit_price: 0,
      };
    }
    if (tag === 'QTY' && current) {
      const qp = (parts[1] ?? '').split(':');
      current.quantity = Number(qp[1] ?? 1) || 1;
      current.uom = qp[2] ?? 'PCE';
    }
    if (tag === 'PRI' && current) {
      const pp = (parts[1] ?? '').split(':');
      current.unit_price = Number(pp[1] ?? 0) || 0;
    }
  }
  if (current) rows.push(current);
  return rows.length > 0 ? rows : [{ order_id: orderId, order_date: orderDate }];
}

export function parseTabularSource(
  sourceId: string,
  raw: string,
  warnings: string[]
): DataRow[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (sourceId === 'relational-csv') return parseDelimited(trimmed, ',');
  if (sourceId === 'tsv') return parseDelimited(trimmed, '\t');
  if (sourceId === 'psv-pipe') return parseDelimited(trimmed, '|');

  if (sourceId === 'jsonl' || sourceId === 'ndjson') {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const out: DataRow[] = [];
    for (const line of lines) {
      try {
        const obj: unknown = JSON.parse(line);
        out.push(
          obj && typeof obj === 'object' && !Array.isArray(obj)
            ? flattenRecord(obj)
            : { value: obj }
        );
      } catch {
        warnings.push('Skipped malformed JSONL line during streaming parse.');
      }
    }
    return out;
  }

  if (sourceId === 'x12-850-po' || sourceId === 'x12-810-invoice') {
    return parseX12SupplyChain(trimmed);
  }
  if (sourceId === 'edifact-orders') {
    return parseEdifactOrders(trimmed);
  }

  // JSON-based formats: parquet-rowgroup-json, arrow-ipc-json, nested-json-catalog, dynamodb-item-json
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (sourceId === 'parquet-rowgroup-json' && parsed && typeof parsed === 'object') {
      const rgs = (parsed as { rowGroups?: Array<{ rows?: DataRow[] }> }).rowGroups;
      if (Array.isArray(rgs)) {
        const flat: DataRow[] = [];
        for (const rg of rgs) {
          if (Array.isArray(rg.rows)) {
            for (const row of rg.rows) flat.push(flattenRecord(row));
          }
        }
        if (flat.length > 0) return flat;
      }
    }
    if (sourceId === 'arrow-ipc-json' && parsed && typeof parsed === 'object') {
      const batches = (
        parsed as {
          batches?: Array<{
            count?: number;
            columns?: Array<{ name: string; DATA?: unknown[] }>;
          }>;
        }
      ).batches;
      if (Array.isArray(batches)) {
        const rows: DataRow[] = [];
        for (const batch of batches) {
          const cols = batch.columns ?? [];
          const count =
            batch.count ?? Math.max(0, ...cols.map((c) => c.DATA?.length ?? 0));
          for (let i = 0; i < count; i++) {
            const r: DataRow = {};
            for (const c of cols) {
              r[c.name] = c.DATA?.[i] ?? null;
            }
            rows.push(r);
          }
        }
        if (rows.length > 0) return rows;
      }
    }
    if (sourceId === 'dynamodb-item-json') {
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      return arr.map((item) => flattenRecord(unmarshalDynamoValue(item)));
    }
    if (sourceId === 'nested-json-catalog' && parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>;
      const arrayField = Object.entries(rec).find(([, v]) => Array.isArray(v));
      if (arrayField) {
        const [arrKey, arrVal] = arrayField;
        const scalarCtx: DataRow = {};
        for (const [k, v] of Object.entries(rec)) {
          if (k !== arrKey && (v === null || typeof v !== 'object')) {
            scalarCtx[k] = v;
          }
        }
        return (arrVal as unknown[]).map((el) =>
          flattenRecord(el, '', { ...scalarCtx })
        );
      }
    }
    if (Array.isArray(parsed)) {
      return parsed.map((item) => flattenRecord(item));
    }
    return [flattenRecord(parsed)];
  } catch {
    warnings.push('Input JSON malformed; fell back to raw text row wrapper.');
    return [{ raw_line: trimmed }];
  }
}

export function collectHeaders(rows: DataRow[]): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const r of rows) {
    for (const k of Object.keys(r)) {
      if (!seen.has(k)) {
        seen.add(k);
        ordered.push(k);
      }
    }
  }
  return ordered.length > 0 ? ordered : ['value'];
}

function escapeDelimited(val: unknown, delimiter: string): string {
  if (val === null || val === undefined) return '';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (
    str.includes(delimiter) ||
    str.includes('"') ||
    str.includes('\n') ||
    str.includes('\r')
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeDelimited(rows: DataRow[], delimiter: string): string {
  const headers = collectHeaders(rows);
  const lines = [headers.map((h) => escapeDelimited(h, delimiter)).join(delimiter)];
  for (const r of rows) {
    lines.push(headers.map((h) => escapeDelimited(r[h], delimiter)).join(delimiter));
  }
  return lines.join('\n');
}

function inferSqlType(values: unknown[], dialect: 'pg' | 'mysql' | 'sqlite' | 'duckdb' | 'snowflake' | 'bq' | 'parquet'): string {
  const nonNull = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (nonNull.length === 0) {
    return dialect === 'bq' ? 'STRING' : dialect === 'parquet' ? 'OPTIONAL BINARY (STRING)' : 'TEXT';
  }
  if (nonNull.every((v) => typeof v === 'boolean')) {
    if (dialect === 'bq') return 'BOOL';
    if (dialect === 'parquet') return 'REQUIRED BOOLEAN';
    if (dialect === 'sqlite') return 'INTEGER';
    return 'BOOLEAN';
  }
  if (nonNull.every((v) => typeof v === 'number' && Number.isInteger(v))) {
    if (dialect === 'bq') return 'INT64';
    if (dialect === 'parquet') return 'REQUIRED INT64';
    if (dialect === 'snowflake') return 'NUMBER(38,0)';
    return 'BIGINT';
  }
  if (nonNull.every((v) => typeof v === 'number')) {
    if (dialect === 'bq') return 'FLOAT64';
    if (dialect === 'parquet') return 'REQUIRED DOUBLE';
    if (dialect === 'sqlite') return 'REAL';
    return 'DOUBLE PRECISION';
  }
  if (dialect === 'bq') return 'STRING';
  if (dialect === 'parquet') return 'OPTIONAL BINARY (STRING)';
  if (dialect === 'snowflake') return 'VARCHAR(16777216)';
  return 'TEXT';
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  return `'${str.replace(/'/g, "''")}'`;
}

function safeIdentifier(name: string): string {
  return name.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'col';
}

export function serializeTabularTarget(
  targetId: string,
  rows: DataRow[],
  dialect: DialectConfig
): string {
  const tableName = safeIdentifier(dialect.tableName || 'proteus_records');
  const headers = collectHeaders(rows);

  if (targetId === 'relational-csv') return serializeDelimited(rows, ',');
  if (targetId === 'tsv') return serializeDelimited(rows, '\t');
  if (targetId === 'psv-pipe') return serializeDelimited(rows, '|');
  if (targetId === 'jsonl' || targetId === 'ndjson') {
    return rows.map((r) => JSON.stringify(r)).join('\n');
  }

  if (targetId === 'markdown-spec-table') {
    const sep = headers.map(() => '---').join(' | ');
    const head = `| ${headers.join(' | ')} |`;
    const div = `| ${sep} |`;
    const body = rows.map(
      (r) =>
        `| ${headers
          .map((h) => String(r[h] ?? '').replace(/\|/g, '\\|'))
          .join(' | ')} |`
    );
    return [head, div, ...body].join('\n');
  }

  if (targetId === 'arrow-ipc-json') {
    const fields = headers.map((h) => ({
      name: h,
      type: {
        name: inferSqlType(
          rows.map((r) => r[h]),
          'duckdb'
        ).toLowerCase(),
      },
      nullable: true,
    }));
    const columns = headers.map((h) => ({
      name: h,
      DATA: rows.map((r) => r[h] ?? null),
    }));
    return JSON.stringify(
      { schema: { fields }, batches: [{ count: rows.length, columns }] },
      null,
      2
    );
  }

  if (targetId === 'parquet-schema-ddl') {
    const cols = headers.map((h) => {
      const t = inferSqlType(
        rows.map((r) => r[h]),
        'parquet'
      );
      return `  ${t.toLowerCase()} ${safeIdentifier(h)};`;
    });
    return `message ${tableName}_record {\n${cols.join('\n')}\n}`;
  }

  if (targetId === 'bigquery-load-jsonl') {
    const bqSchema = headers.map((h) => ({
      name: safeIdentifier(h),
      type: inferSqlType(
        rows.map((r) => r[h]),
        'bq'
      ),
      mode: 'NULLABLE',
    }));
    const ndjson = rows.map((r) => JSON.stringify(r)).join('\n');
    return `${JSON.stringify({ bigquerySchema: bqSchema }, null, 2)}\n\n-- JSONL_DATA\n${ndjson}`;
  }

  if (targetId === 'x12-850-po' || targetId === 'x12-810-invoice') {
    const isInv = targetId === 'x12-810-invoice';
    const stCode = isInv ? '810' : '850';
    const lines = [
      `ISA*00*          *00*          *ZZ*PROTEUS        *ZZ*PARTNER        *261126*1200*U*00401*000000001*0*P*>~`,
      `GS*${isInv ? 'IN' : 'PO'}*PROTEUS*PARTNER*20261126*1200*1*X*004010~`,
      `ST*${stCode}*0001~`,
      isInv
        ? `BIG*20261126*${String(rows[0]?.document_number ?? 'INV-001')}*20261126*${String(rows[0]?.order_id ?? 'PO-001')}~`
        : `BEG*00*NE*${String(rows[0]?.document_number ?? rows[0]?.order_id ?? 'PO-001')}**20261126~`,
    ];
    rows.forEach((r, idx) => {
      const qty = Number(r.quantity ?? r.qty_on_hand ?? 1) || 1;
      const uom = String(r.uom ?? 'EA');
      const price = Number(r.unit_price_usd ?? r.unit_price ?? r.amount_usd ?? 0).toFixed(2);
      const sku = String(r.sku ?? r.record_id ?? r.parcel_id ?? `ITEM-${idx + 1}`);
      if (isInv) {
        lines.push(`IT1*${String(idx + 1).padStart(3, '0')}*${qty}*${uom}*${price}**BP*${sku}~`);
      } else {
        lines.push(`PO1*${String(idx + 1).padStart(3, '0')}*${qty}*${uom}*${price}*PE*BP*${sku}~`);
      }
    });
    lines.push(`CTT*${rows.length}~`, `SE*${rows.length + 3}*0001~`, `GE*1*1~`, `IEA*1*000000001~`);
    return lines.join('\n');
  }

  // SQL DDL + INSERT variants
  const q = targetId === 'sql-mysql-insert' ? '`' : '"';
  const dialectKey =
    targetId === 'sql-mysql-insert'
      ? 'mysql'
      : targetId === 'sqlite-upsert-sql'
        ? 'sqlite'
        : targetId === 'duckdb-ddl'
          ? 'duckdb'
          : targetId === 'snowflake-copy-ddl'
            ? 'snowflake'
            : 'pg';

  const colDefs = headers.map((h) => {
    const t = inferSqlType(
      rows.map((r) => r[h]),
      dialectKey
    );
    return `  ${q}${safeIdentifier(h)}${q} ${t}`;
  });

  const ddl = `CREATE TABLE IF NOT EXISTS ${q}${tableName}${q} (\n${colDefs.join(',\n')}\n);`;
  if (targetId === 'snowflake-copy-ddl') {
    const stageCopy = `COPY INTO ${tableName} (${headers.map(safeIdentifier).join(', ')})\nFROM @proteus_stage/${tableName}.jsonl\nFILE_FORMAT = (TYPE = 'JSON');`;
    const sampleInserts = rows
      .slice(0, 50)
      .map(
        (r) =>
          `INSERT INTO ${tableName} (${headers.map(safeIdentifier).join(', ')}) VALUES (${headers
            .map((h) => sqlLiteral(r[h]))
            .join(', ')});`
      );
    return [ddl, '', stageCopy, '', ...sampleInserts].join('\n');
  }

  const colList = headers.map((h) => `${q}${safeIdentifier(h)}${q}`).join(', ');
  const inserts = rows.map((r) => {
    const vals = headers.map((h) => sqlLiteral(r[h])).join(', ');
    if (targetId === 'sqlite-upsert-sql' && headers.length > 0) {
      const pk = safeIdentifier(headers[0]!);
      const sets = headers
        .slice(1)
        .map((h) => `${q}${safeIdentifier(h)}${q}=excluded.${q}${safeIdentifier(h)}${q}`)
        .join(', ');
      return sets
        ? `INSERT INTO ${q}${tableName}${q} (${colList}) VALUES (${vals}) ON CONFLICT(${q}${pk}${q}) DO UPDATE SET ${sets};`
        : `INSERT OR IGNORE INTO ${q}${tableName}${q} (${colList}) VALUES (${vals});`;
    }
    return `INSERT INTO ${q}${tableName}${q} (${colList}) VALUES (${vals});`;
  });

  return [ddl, '', ...inserts].join('\n');
}

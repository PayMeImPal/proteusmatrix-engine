import type { DialectConfig } from '../../data/matrix-registry';
import { coerceScalar, parseDelimited } from './tabular';

export interface ScheduleAST {
  minute: string;
  hour: string;
  dayOfMonth: string;
  month: string;
  dayOfWeek: string;
  jobName: string;
  sourceSpec: string;
}

export interface SchemaFieldIR {
  name: string;
  type: 'string' | 'integer' | 'float' | 'boolean' | 'iso_datetime' | 'uuid' | 'array' | 'object';
  nullable: boolean;
  sampleValue: unknown;
  children?: SchemaFieldIR[];
}

function toCamelCase(s: string): string {
  return s
    .replace(/[^a-zA-Z0-9]+(.)/g, (_, c: string) => c.toUpperCase())
    .replace(/^[A-Z]/, (c) => c.toLowerCase())
    .replace(/[^a-zA-Z0-9_]/g, '') || 'field';
}

function toPascalCase(s: string): string {
  const camel = toCamelCase(s);
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}

function toSnakeCase(s: string): string {
  return (
    s
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase() || 'field'
  );
}

function convertDowToPosix(token: string): string {
  const map: Record<string, string> = {
    SUN: '0',
    MON: '1',
    TUE: '2',
    WED: '3',
    THU: '4',
    FRI: '5',
    SAT: '6',
  };
  let out = token.toUpperCase();
  for (const [k, v] of Object.entries(map)) {
    out = out.replaceAll(k, v);
  }
  return out === '?' ? '*' : out;
}

function convertDowToQuartz(token: string): string {
  const map: Record<string, string> = {
    '0': 'SUN',
    '1': 'MON',
    '2': 'TUE',
    '3': 'WED',
    '4': 'THU',
    '5': 'FRI',
    '6': 'SAT',
    '7': 'SUN',
  };
  if (token === '*') return '?';
  return token.replace(/\b[0-7]\b/g, (d) => map[d] ?? d);
}

export function parseScheduleAst(sourceId: string, raw: string): ScheduleAST {
  const trimmed = raw.trim();
  const jobMatch = /name:\s*([a-zA-Z0-9_-]+)|DAG\("([^"]+)"/.exec(trimmed);
  const jobName = jobMatch?.[1] || jobMatch?.[2] || 'proteus-sync-job';

  if (sourceId === 'systemd-calendar') {
    // e.g. Mon..Fri *-*-* 06..22:00/15:00
    const dow = /Mon\.\.Fri/i.test(trimmed) ? '1-5' : '*';
    const timeMatch = /(\d{2}(?:\.\.\d{2})?):(\d{2}(?:\/\d+)?)/.exec(trimmed);
    const hour = timeMatch?.[1]?.replace('..', '-') ?? '*';
    const min = timeMatch?.[2]?.startsWith('00/') ? `*/${timeMatch[2].split('/')[1]}` : timeMatch?.[2] ?? '0';
    return {
      minute: min,
      hour,
      dayOfMonth: '*',
      month: '*',
      dayOfWeek: dow,
      jobName,
      sourceSpec: trimmed,
    };
  }

  let expr = trimmed;
  if (sourceId === 'aws-eventbridge-cron') {
    const m = /cron\(([^)]+)\)/i.exec(trimmed);
    expr = m?.[1] ?? trimmed;
  } else if (
    sourceId === 'k8s-cronjob-yaml' ||
    sourceId === 'github-actions-cron' ||
    sourceId === 'airflow-schedule'
  ) {
    const m = /(?:schedule|cron)\s*[:=]\s*["']([^"']+)["']/.exec(trimmed);
    expr = m?.[1] ?? '*/15 * * * *';
  }

  const fields = expr.split(/\s+/).filter(Boolean);
  if (fields.length >= 6) {
    // Quartz / EventBridge: sec/min or min hour dom month dow year
    const isQuartz = sourceId === 'quartz-cron' || (fields[0] === '0' && fields.length >= 6);
    if (isQuartz) {
      return {
        minute: (fields[1] ?? '*').replace(/^0\//, '*/'),
        hour: fields[2] ?? '*',
        dayOfMonth: fields[3] === '?' ? '*' : fields[3] ?? '*',
        month: fields[4] ?? '*',
        dayOfWeek: convertDowToPosix(fields[5] ?? '*'),
        jobName,
        sourceSpec: trimmed,
      };
    }
    return {
      minute: (fields[0] ?? '*').replace(/^0\//, '*/'),
      hour: fields[1] ?? '*',
      dayOfMonth: fields[2] === '?' ? '*' : fields[2] ?? '*',
      month: fields[3] ?? '*',
      dayOfWeek: convertDowToPosix(fields[4] ?? '*'),
      jobName,
      sourceSpec: trimmed,
    };
  }

  return {
    minute: fields[0] ?? '0',
    hour: fields[1] ?? '*',
    dayOfMonth: fields[2] ?? '*',
    month: fields[3] ?? '*',
    dayOfWeek: convertDowToPosix(fields[4] ?? '*'),
    jobName,
    sourceSpec: trimmed,
  };
}

function matchCronField(expr: string, val: number): boolean {
  if (expr === '*' || expr === '?') return true;
  for (const part of expr.split(',')) {
    const [rangePart, stepStr] = part.split('/');
    const step = stepStr ? Number(stepStr) : 1;
    if (rangePart === '*') {
      if (val % step === 0) return true;
      continue;
    }
    if (rangePart?.includes('-')) {
      const [s, e] = rangePart.split('-').map(Number);
      if (s !== undefined && e !== undefined && val >= s && val <= e && (val - s) % step === 0) {
        return true;
      }
      continue;
    }
    if (Number(rangePart) === val) return true;
  }
  return false;
}

function computeNextRuns(ast: ScheduleAST, count = 10): string[] {
  const runs: string[] = [];
  const base = Date.UTC(2026, 10, 26, 18, 0, 0);
  const maxMinutes = 60 * 24 * 14;
  for (let m = 0; m < maxMinutes && runs.length < count; m++) {
    const d = new Date(base + m * 60_000);
    if (
      matchCronField(ast.minute, d.getUTCMinutes()) &&
      matchCronField(ast.hour, d.getUTCHours()) &&
      matchCronField(ast.dayOfMonth, d.getUTCDate()) &&
      matchCronField(ast.month, d.getUTCMonth() + 1) &&
      matchCronField(ast.dayOfWeek, d.getUTCDay())
    ) {
      runs.push(d.toISOString());
    }
  }
  return runs;
}

export function serializeScheduleTarget(targetId: string, ast: ScheduleAST): string {
  const posix = `${ast.minute} ${ast.hour} ${ast.dayOfMonth} ${ast.month} ${ast.dayOfWeek}`;
  const qMin = ast.minute.startsWith('*/') ? `0/${ast.minute.slice(2)}` : ast.minute;
  const qDom = ast.dayOfWeek !== '*' && ast.dayOfMonth === '*' ? '?' : ast.dayOfMonth;
  const qDow = convertDowToQuartz(ast.dayOfWeek);

  if (targetId === 'posix-cron') return posix;
  if (targetId === 'quartz-cron') return `0 ${qMin} ${ast.hour} ${qDom} ${ast.month} ${qDow} *`;
  if (targetId === 'aws-eventbridge-cron') {
    return `cron(${qMin} ${ast.hour} ${qDom} ${ast.month} ${qDow} *)`;
  }
  if (targetId === 'systemd-timer-unit') {
    const dowCal = ast.dayOfWeek === '1-5' ? 'Mon..Fri ' : '';
    const hourCal = ast.hour.replace('-', '..');
    const minCal = ast.minute.startsWith('*/') ? `00/${ast.minute.slice(2)}` : ast.minute.padStart(2, '0');
    const onCal = `${dowCal}*-*-* ${hourCal}:${minCal}:00`;
    return `# /etc/systemd/system/${ast.jobName}.timer\n[Unit]\nDescription=Schedule for ${ast.jobName}\n\n[Timer]\nOnCalendar=${onCal}\nPersistent=true\nUnit=${ast.jobName}.service\n\n[Install]\nWantedBy=timers.target\n\n# /etc/systemd/system/${ast.jobName}.service\n[Unit]\nDescription=Worker service for ${ast.jobName}\n\n[Service]\nType=oneshot\nExecStart=/usr/local/bin/run-${ast.jobName}`;
  }
  if (targetId === 'k8s-cronjob-yaml') {
    return `apiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: ${ast.jobName}\nspec:\n  schedule: "${posix}"\n  concurrencyPolicy: Forbid\n  jobTemplate:\n    spec:\n      template:\n        spec:\n          containers:\n            - name: runner\n              image: ghcr.io/proteus/runner:latest\n          restartPolicy: OnFailure`;
  }
  if (targetId === 'github-actions-cron') {
    return `on:\n  schedule:\n    - cron: '${posix}'`;
  }
  return JSON.stringify(
    {
      posixExpression: posix,
      nextExecutionsUtc: computeNextRuns(ast, 10),
    },
    null,
    2
  );
}

function classifyScalar(val: unknown): SchemaFieldIR['type'] {
  if (typeof val === 'boolean') return 'boolean';
  if (typeof val === 'number') return Number.isInteger(val) ? 'integer' : 'float';
  if (typeof val === 'string') {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val)) {
      return 'uuid';
    }
    if (/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?$/.test(val)) {
      return 'iso_datetime';
    }
    return 'string';
  }
  if (Array.isArray(val)) return 'array';
  if (val !== null && typeof val === 'object') return 'object';
  return 'string';
}

export function inferSchemaFromObject(obj: Record<string, unknown>): SchemaFieldIR[] {
  const fields: SchemaFieldIR[] = [];
  for (const [key, val] of Object.entries(obj)) {
    const nullable = val === null || val === undefined;
    const type = nullable ? 'string' : classifyScalar(val);
    const field: SchemaFieldIR = {
      name: key,
      type,
      nullable,
      sampleValue: val,
    };
    if (type === 'object' && val && typeof val === 'object' && !Array.isArray(val)) {
      field.children = inferSchemaFromObject(val as Record<string, unknown>);
    } else if (type === 'array' && Array.isArray(val) && val.length > 0) {
      const first = val[0];
      if (first && typeof first === 'object' && !Array.isArray(first)) {
        field.children = inferSchemaFromObject(first as Record<string, unknown>);
      }
    }
    fields.push(field);
  }
  return fields;
}

function parseYamlSimple(raw: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const lines = raw.split(/\r?\n/);
  let currentArrKey: string | null = null;
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const itemMatch = /^\s*-\s+(.+)$/.exec(line);
    if (itemMatch?.[1] && currentArrKey) {
      const arr = (out[currentArrKey] as unknown[]) ?? [];
      arr.push(coerceScalar(itemMatch[1].trim()));
      out[currentArrKey] = arr;
      continue;
    }
    const kv = /^([a-zA-Z0-9_.-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (kv?.[1]) {
      const val = (kv[2] ?? '').trim();
      if (!val) {
        currentArrKey = kv[1];
        out[kv[1]] = [];
      } else {
        currentArrKey = null;
        out[kv[1]] = coerceScalar(val.replace(/^['"]|['"]$/g, ''));
      }
    }
  }
  return out;
}

function parseTomlSimple(raw: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const line of raw.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean || clean.startsWith('#') || clean.startsWith('[')) continue;
    const eqIdx = clean.indexOf('=');
    if (eqIdx === -1) continue;
    const key = clean.slice(0, eqIdx).trim();
    const valRaw = clean.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    out[key] = coerceScalar(valRaw);
  }
  return out;
}

function parseSqlCreateTable(raw: string): SchemaFieldIR[] {
  const fields: SchemaFieldIR[] = [];
  const bodyMatch = /\(([\s\S]+)\)/.exec(raw);
  const inner = bodyMatch?.[1] ?? raw;
  for (const line of inner.split(/,\s*\n|,\s*(?=[a-zA-Z"`])/)) {
    const clean = line.trim().replace(/;$/, '');
    if (!clean || /^(PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|INDEX)\b/i.test(clean)) continue;
    const tokens = clean.split(/\s+/);
    const name = (tokens[0] ?? 'col').replace(/["`[\]]/g, '');
    const sqlType = (tokens[1] ?? 'TEXT').toUpperCase();
    const notNull = /NOT\s+NULL|PRIMARY\s+KEY/i.test(clean);
    let type: SchemaFieldIR['type'] = 'string';
    if (/INT|SERIAL|BIGINT/i.test(sqlType)) type = 'integer';
    else if (/NUMERIC|DECIMAL|FLOAT|DOUBLE|REAL/i.test(sqlType)) type = 'float';
    else if (/BOOL/i.test(sqlType)) type = 'boolean';
    else if (/TIMESTAMP|DATE|TIME/i.test(sqlType)) type = 'iso_datetime';
    else if (/UUID/i.test(sqlType)) type = 'uuid';
    fields.push({ name, type, nullable: !notNull, sampleValue: sqlType });
  }
  return fields;
}

export function parseSchemaSource(
  sourceId: string,
  raw: string,
  warnings: string[]
): { modelName: string; fields: SchemaFieldIR[] } {
  const trimmed = raw.trim();
  if (!trimmed) return { modelName: 'ProteusRecord', fields: [] };

  if (sourceId === 'sql-create-table') {
    const tblM = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([a-zA-Z0-9_]+)/i.exec(trimmed);
    return {
      modelName: toPascalCase(tblM?.[1] ?? 'ProteusRecord'),
      fields: parseSqlCreateTable(trimmed),
    };
  }
  if (sourceId === 'yaml-manifest') {
    return { modelName: 'ServiceConfig', fields: inferSchemaFromObject(parseYamlSimple(trimmed)) };
  }
  if (sourceId === 'toml-config') {
    return { modelName: 'TomlConfig', fields: inferSchemaFromObject(parseTomlSimple(trimmed)) };
  }
  if (sourceId === 'dotenv-schema') {
    const obj: Record<string, unknown> = {};
    for (const line of trimmed.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const eq = t.indexOf('=');
      if (eq > 0) obj[t.slice(0, eq).trim()] = coerceScalar(t.slice(eq + 1).trim());
    }
    return { modelName: 'EnvConfig', fields: inferSchemaFromObject(obj) };
  }
  if (sourceId === 'relational-csv') {
    const rows = parseDelimited(trimmed, ',');
    return {
      modelName: 'CsvRowRecord',
      fields: inferSchemaFromObject(rows[0] ?? {}),
    };
  }
  if (sourceId === 'jsonl' || sourceId === 'ndjson') {
    const firstLine = trimmed.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '{}';
    try {
      const obj = JSON.parse(firstLine) as Record<string, unknown>;
      return { modelName: 'StreamEvent', fields: inferSchemaFromObject(obj) };
    } catch {
      warnings.push('Malformed JSONL header row during schema inference.');
      return { modelName: 'StreamEvent', fields: [] };
    }
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    const obj = Array.isArray(parsed)
      ? ((parsed[0] as Record<string, unknown>) ?? {})
      : ((parsed as Record<string, unknown>) ?? {});
    return { modelName: 'ProteusPayload', fields: inferSchemaFromObject(obj) };
  } catch {
    warnings.push('Malformed JSON input; inferred empty fallback schema.');
    return { modelName: 'ProteusPayload', fields: [] };
  }
}

export function serializeSchemaTarget(
  targetId: string,
  modelName: string,
  fields: SchemaFieldIR[],
  dialect: DialectConfig
): string {
  const safeModel = toPascalCase(modelName || 'ProteusRecord');
  const snakeModel = toSnakeCase(dialect.tableName || safeModel);

  if (targetId === 'typescript-interfaces') {
    const renderNested = (name: string, flds: SchemaFieldIR[]): string[] => {
      const nestedBlocks: string[] = [];
      const lines = flds.map((f) => {
        let tsType = 'string';
        if (f.type === 'integer' || f.type === 'float') tsType = 'number';
        else if (f.type === 'boolean') tsType = 'boolean';
        else if (f.type === 'array') tsType = f.children ? `${toPascalCase(f.name)}Item[]` : 'unknown[]';
        else if (f.type === 'object') {
          const sub = toPascalCase(f.name);
          if (f.children) nestedBlocks.push(...renderNested(sub, f.children));
          tsType = f.children ? sub : 'Record<string, unknown>';
        }
        return `  ${f.name}: ${tsType}${f.nullable ? ' | null' : ''};`;
      });
      return [...nestedBlocks, `export interface ${name} {\n${lines.join('\n')}\n}`];
    };
    return renderNested(safeModel, fields).join('\n\n');
  }

  if (targetId === 'zod-schema') {
    const toZod = (f: SchemaFieldIR): string => {
      let z = 'z.string()';
      if (f.type === 'uuid') z = 'z.string().uuid()';
      else if (f.type === 'iso_datetime') z = 'z.string().datetime()';
      else if (f.type === 'integer') z = 'z.number().int()';
      else if (f.type === 'float') z = 'z.number()';
      else if (f.type === 'boolean') z = 'z.boolean()';
      else if (f.type === 'array') z = 'z.array(z.string())';
      else if (f.type === 'object' && f.children) {
        z = `z.object({\n${f.children.map((c) => `    ${c.name}: ${toZod(c)},`).join('\n')}\n  })`;
      }
      return f.nullable ? `${z}.nullable()` : z;
    };
    return `import { z } from 'zod';\n\nexport const ${safeModel}Schema = z.object({\n${fields
      .map((f) => `  ${f.name}: ${toZod(f)},`)
      .join('\n')}\n});\n\nexport type ${safeModel} = z.infer<typeof ${safeModel}Schema>;`;
  }

  if (targetId === 'valibot-schema') {
    const toVali = (f: SchemaFieldIR): string => {
      let v = 'v.string()';
      if (f.type === 'uuid') v = 'v.pipe(v.string(), v.uuid())';
      else if (f.type === 'integer') v = 'v.pipe(v.number(), v.integer())';
      else if (f.type === 'float') v = 'v.number()';
      else if (f.type === 'boolean') v = 'v.boolean()';
      else if (f.type === 'array') v = 'v.array(v.string())';
      else if (f.type === 'object' && f.children) {
        v = `v.object({\n${f.children.map((c) => `    ${c.name}: ${toVali(c)},`).join('\n')}\n  })`;
      }
      return f.nullable ? `v.nullable(${v})` : v;
    };
    return `import * as v from 'valibot';\n\nexport const ${safeModel}Schema = v.object({\n${fields
      .map((f) => `  ${f.name}: ${toVali(f)},`)
      .join('\n')}\n});`;
  }

  if (targetId === 'typebox-schema') {
    const toTb = (f: SchemaFieldIR): string => {
      if (f.type === 'integer') return 'Type.Integer()';
      if (f.type === 'float') return 'Type.Number()';
      if (f.type === 'boolean') return 'Type.Boolean()';
      if (f.type === 'array') return 'Type.Array(Type.String())';
      if (f.type === 'object' && f.children) {
        return `Type.Object({\n${f.children.map((c) => `    ${c.name}: ${toTb(c)},`).join('\n')}\n  })`;
      }
      return 'Type.String()';
    };
    return `import { Type, type Static } from '@sinclair/typebox';\n\nexport const ${safeModel} = Type.Object({\n${fields
      .map((f) => `  ${f.name}: ${toTb(f)},`)
      .join('\n')}\n});\n\nexport type ${safeModel}Type = Static<typeof ${safeModel}>;`;
  }

  if (targetId === 'pydantic-v2') {
    const pyType = (f: SchemaFieldIR): string => {
      let t = 'str';
      if (f.type === 'integer') t = 'int';
      else if (f.type === 'float') t = 'float';
      else if (f.type === 'boolean') t = 'bool';
      else if (f.type === 'iso_datetime') t = 'datetime';
      else if (f.type === 'uuid') t = 'UUID';
      else if (f.type === 'array') t = 'list[str]';
      else if (f.type === 'object') t = 'dict[str, Any]';
      return f.nullable ? `${t} | None = None` : t;
    };
    return `from datetime import datetime\nfrom typing import Any\nfrom uuid import UUID\nfrom pydantic import BaseModel\n\nclass ${safeModel}(BaseModel):\n${fields
      .map((f) => `    ${toSnakeCase(f.name)}: ${pyType(f)}`)
      .join('\n')}`;
  }

  if (targetId === 'json-schema-2020') {
    const toJs = (f: SchemaFieldIR): Record<string, unknown> => {
      if (f.type === 'integer') return { type: 'integer' };
      if (f.type === 'float') return { type: 'number' };
      if (f.type === 'boolean') return { type: 'boolean' };
      if (f.type === 'uuid') return { type: 'string', format: 'uuid' };
      if (f.type === 'iso_datetime') return { type: 'string', format: 'date-time' };
      if (f.type === 'array') return { type: 'array', items: { type: 'string' } };
      if (f.type === 'object' && f.children) {
        return {
          type: 'object',
          properties: Object.fromEntries(f.children.map((c) => [c.name, toJs(c)])),
          required: f.children.filter((c) => !c.nullable).map((c) => c.name),
        };
      }
      return { type: 'string' };
    };
    return JSON.stringify(
      {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        title: safeModel,
        type: 'object',
        additionalProperties: false,
        properties: Object.fromEntries(fields.map((f) => [f.name, toJs(f)])),
        required: fields.filter((f) => !f.nullable).map((f) => f.name),
      },
      null,
      2
    );
  }

  if (targetId === 'prisma-model') {
    const pType = (f: SchemaFieldIR): string => {
      if (f.type === 'integer') return 'Int';
      if (f.type === 'float') return 'Float';
      if (f.type === 'boolean') return 'Boolean';
      if (f.type === 'iso_datetime') return 'DateTime';
      if (f.type === 'object' || f.type === 'array') return 'Json';
      return 'String';
    };
    return `model ${safeModel} {\n  id Int @id @default(autoincrement())\n${fields
      .filter((f) => f.name !== 'id')
      .map((f) => `  ${toCamelCase(f.name)} ${pType(f)}${f.nullable ? '?' : ''}`)
      .join('\n')}\n}`;
  }

  if (targetId === 'drizzle-pg-table') {
    const dType = (f: SchemaFieldIR): string => {
      const col = toSnakeCase(f.name);
      let base = `text('${col}')`;
      if (f.type === 'integer') base = `integer('${col}')`;
      else if (f.type === 'float') base = `doublePrecision('${col}')`;
      else if (f.type === 'boolean') base = `boolean('${col}')`;
      else if (f.type === 'iso_datetime') base = `timestamp('${col}', { withTimezone: true })`;
      else if (f.type === 'uuid') base = `uuid('${col}')`;
      else if (f.type === 'object' || f.type === 'array') base = `jsonb('${col}')`;
      return f.nullable ? base : `${base}.notNull()`;
    };
    return `import { pgTable, text, integer, doublePrecision, boolean, timestamp, uuid, jsonb } from 'drizzle-orm/pg-core';\n\nexport const ${toCamelCase(
      snakeModel
    )} = pgTable('${snakeModel}', {\n${fields
      .map((f) => `  ${toCamelCase(f.name)}: ${dType(f)},`)
      .join('\n')}\n});`;
  }

  if (targetId === 'avro-record-schema') {
    const avroType = (f: SchemaFieldIR): unknown => {
      let t: unknown = 'string';
      if (f.type === 'integer') t = 'long';
      else if (f.type === 'float') t = 'double';
      else if (f.type === 'boolean') t = 'boolean';
      else if (f.type === 'array') t = { type: 'array', items: 'string' };
      else if (f.type === 'object') t = 'string';
      return f.nullable ? ['null', t] : t;
    };
    return JSON.stringify(
      {
        type: 'record',
        name: safeModel,
        namespace: dialect.namespace || 'com.proteus.matrix',
        fields: fields.map((f) => ({ name: toSnakeCase(f.name), type: avroType(f) })),
      },
      null,
      2
    );
  }

  if (targetId === 'protobuf-proto3') {
    const pbType = (f: SchemaFieldIR): string => {
      if (f.type === 'integer') return 'int64';
      if (f.type === 'float') return 'double';
      if (f.type === 'boolean') return 'bool';
      if (f.type === 'array') return 'repeated string';
      return 'string';
    };
    return `syntax = "proto3";\npackage ${dialect.namespace || 'proteus.matrix'};\n\nmessage ${safeModel} {\n${fields
      .map((f, idx) => `  ${pbType(f)} ${toSnakeCase(f.name)} = ${idx + 1};`)
      .join('\n')}\n}`;
  }

  if (targetId === 'graphql-sdl') {
    const gqlType = (f: SchemaFieldIR): string => {
      let t = 'String';
      if (f.type === 'integer') t = 'Int';
      else if (f.type === 'float') t = 'Float';
      else if (f.type === 'boolean') t = 'Boolean';
      else if (f.type === 'uuid') t = 'ID';
      else if (f.type === 'array') t = '[String!]';
      return f.nullable ? t : `${t}!`;
    };
    return `type ${safeModel} {\n${fields
      .map((f) => `  ${toCamelCase(f.name)}: ${gqlType(f)}`)
      .join('\n')}\n}`;
  }

  if (targetId === 'rust-serde-struct') {
    const rsType = (f: SchemaFieldIR): string => {
      let t = 'String';
      if (f.type === 'integer') t = 'i64';
      else if (f.type === 'float') t = 'f64';
      else if (f.type === 'boolean') t = 'bool';
      else if (f.type === 'array') t = 'Vec<String>';
      else if (f.type === 'object') t = 'serde_json::Value';
      return f.nullable ? `Option<${t}>` : t;
    };
    return `use serde::{Deserialize, Serialize};\n\n#[derive(Debug, Serialize, Deserialize)]\npub struct ${safeModel} {\n${fields
      .map((f) => `    #[serde(rename = "${f.name}")]\n    pub ${toSnakeCase(f.name)}: ${rsType(f)},`)
      .join('\n')}\n}`;
  }

  // go-json-struct
  const goType = (f: SchemaFieldIR): string => {
    if (f.type === 'integer') return f.nullable ? '*int64' : 'int64';
    if (f.type === 'float') return f.nullable ? '*float64' : 'float64';
    if (f.type === 'boolean') return f.nullable ? '*bool' : 'bool';
    if (f.type === 'array') return '[]string';
    if (f.type === 'object') return 'map[string]any';
    return f.nullable ? '*string' : 'string';
  };
  return `package matrix\n\ntype ${safeModel} struct {\n${fields
    .map((f) => `\t${toPascalCase(f.name)} ${goType(f)} \`json:"${f.name}"\``)
    .join('\n')}\n}`;
}

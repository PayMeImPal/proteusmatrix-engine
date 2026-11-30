import type { DialectConfig } from '../../data/matrix-registry';
import {
  inferSchemaFromObject,
  serializeSchemaTarget,
  type SchemaFieldIR,
} from './ops-schema';
import {
  coerceScalar,
  collectHeaders,
  flattenRecord,
  parseDelimited,
  serializeTabularTarget,
  type DataRow,
} from './tabular';

export interface OtlpLogRecordIR {
  timeUnixNano: string;
  severityNumber: number;
  severityText: string;
  body: string;
  attributes: Record<string, unknown>;
}

export interface ObservabilityParsed {
  sourceId: string;
  modelName: string;
  rows: DataRow[];
  tree: unknown;
  otlpRecords: OtlpLogRecordIR[];
  schemaFields: SchemaFieldIR[];
  tfvarsMap?: Record<string, unknown>;
  composeServices?: ComposeServiceIR[];
}

interface ComposeServiceIR {
  name: string;
  image: string;
  containerName?: string;
  ports: string[];
  environment: Record<string, string>;
  volumes: string[];
  dependsOn: string[];
  restart?: string;
  command?: string;
  networks: string[];
  replicas: number;
}

const MONTH_MAP: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

function toUnixNanoFromEpoch(epochNum: number): string {
  if (!Number.isFinite(epochNum) || epochNum <= 0) {
    return '1700000000000000000';
  }
  if (epochNum < 1e12) {
    // seconds (possibly fractional)
    const wholeSec = Math.floor(epochNum);
    const subNs = Math.round((epochNum - wholeSec) * 1e9);
    return (BigInt(wholeSec) * 1_000_000_000n + BigInt(subNs)).toString();
  }
  if (epochNum < 1e15) {
    // milliseconds
    return (BigInt(Math.round(epochNum)) * 1_000_000n).toString();
  }
  return BigInt(Math.round(epochNum)).toString();
}

function isoToUnixNano(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '1700000000000000000';
  return (BigInt(ms) * 1_000_000n).toString();
}

function parseNginxTimestamp(rawTs: string): { iso: string; nano: string } {
  // e.g. 26/Nov/2026:14:22:08 +0000
  const m = /^(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})\s+([+-])(\d{2})(\d{2})$/.exec(
    rawTs.trim()
  );
  if (!m) {
    return { iso: rawTs.trim(), nano: isoToUnixNano(rawTs.trim()) };
  }
  const day = Number(m[1]);
  const month = MONTH_MAP[m[2] ?? 'Jan'] ?? 0;
  const year = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = Number(m[6]);
  const sign = m[7] === '-' ? -1 : 1;
  const tzMinutes = sign * (Number(m[8]) * 60 + Number(m[9]));
  const utcMs = Date.UTC(year, month, day, hour, min, sec) - tzMinutes * 60_000;
  return {
    iso: new Date(utcMs).toISOString(),
    nano: (BigInt(utcMs) * 1_000_000n).toString(),
  };
}

function parseNginxAccessLogs(raw: string, warnings: string[]): ObservabilityParsed {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows: DataRow[] = [];
  const otlpRecords: OtlpLogRecordIR[] = [];

  const rx =
    /^(\S+)\s+(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+"([A-Z]+)\s+([^\s"]+)\s*([^"]*)"\s+(\d{3})\s+(\d+|-)(?:\s+"([^"]*)"\s+"([^"]*)")?/;

  for (const line of lines) {
    const m = rx.exec(line);
    if (!m) {
      warnings.push(`Unparsed nginx access log line: ${line.slice(0, 60)}`);
      continue;
    }
    const ip = m[1] ?? '0.0.0.0';
    const ts = parseNginxTimestamp(m[4] ?? '');
    const method = m[5] ?? 'GET';
    const path = m[6] ?? '/';
    const protocol = (m[7] ?? 'HTTP/1.1').trim() || 'HTTP/1.1';
    const status = Number(m[8] ?? 200);
    const bytes = m[9] === '-' ? 0 : Number(m[9] ?? 0);
    const referer = m[10] ?? '-';
    const user_agent = m[11] ?? '-';

    const row: DataRow = {
      ip,
      timestamp: ts.iso,
      method,
      path,
      status,
      bytes,
      user_agent,
      protocol,
      referer,
    };
    rows.push(row);

    const sevNum = status >= 500 ? 17 : status >= 400 ? 13 : 9;
    const sevText = status >= 500 ? 'ERROR' : status >= 400 ? 'WARN' : 'INFO';
    otlpRecords.push({
      timeUnixNano: ts.nano,
      severityNumber: sevNum,
      severityText: sevText,
      body: line,
      attributes: row,
    });
  }

  return {
    sourceId: 'nginx-access-log',
    modelName: 'NginxAccessLog',
    rows,
    tree: rows,
    otlpRecords,
    schemaFields: inferSchemaFromObject(
      rows[0] ?? {
        ip: '198.51.100.1',
        timestamp: '2026-11-26T00:00:00.000Z',
        method: 'GET',
        path: '/',
        status: 200,
        bytes: 0,
        user_agent: 'Mozilla/5.0',
      }
    ),
  };
}

const SYSLOG_SEV_NAMES = [
  'EMERGENCY',
  'ALERT',
  'CRITICAL',
  'ERROR',
  'WARN',
  'NOTICE',
  'INFO',
  'DEBUG',
];

function syslogSevToOtlp(sev: number): number {
  if (sev <= 1) return 21; // FATAL
  if (sev <= 3) return 17; // ERROR
  if (sev === 4) return 13; // WARN
  if (sev <= 6) return 9; // INFO
  return 5; // DEBUG
}

function parseSyslogRfc5424(raw: string, warnings: string[]): ObservabilityParsed {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows: DataRow[] = [];
  const otlpRecords: OtlpLogRecordIR[] = [];

  const rx5424 =
    /^<(\d{1,3})>(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\[(?:[^\]]|\\\])+\]|-)\s*(.*)$/;
  const rx3164 = /^<(\d{1,3})>([A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+(\S+)\s+([^:\s]+)(?:\[(\d+)\])?:\s*(.*)$/;

  for (const line of lines) {
    const m = rx5424.exec(line);
    if (m) {
      const priority = Number(m[1] ?? 14);
      const facility = Math.floor(priority / 8);
      const severity = priority % 8;
      const severity_text = SYSLOG_SEV_NAMES[severity] ?? 'INFO';
      const version = Number(m[2] ?? 1);
      const timestamp = m[3] === '-' ? '2026-11-26T00:00:00.000Z' : (m[3] ?? '');
      const hostname = m[4] ?? '-';
      const app_name = m[5] ?? '-';
      const proc_id = m[6] ?? '-';
      const msg_id = m[7] ?? '-';
      const structured_data = m[8] ?? '-';
      const message = m[9] ?? '';

      const row: DataRow = {
        priority,
        facility,
        severity,
        severity_text,
        version,
        timestamp,
        hostname,
        app_name,
        proc_id,
        msg_id,
        structured_data,
        message,
      };
      rows.push(row);
      otlpRecords.push({
        timeUnixNano: isoToUnixNano(timestamp),
        severityNumber: syslogSevToOtlp(severity),
        severityText: severity_text,
        body: message || line,
        attributes: row,
      });
      continue;
    }

    const m3 = rx3164.exec(line);
    if (m3) {
      const priority = Number(m3[1] ?? 14);
      const facility = Math.floor(priority / 8);
      const severity = priority % 8;
      const severity_text = SYSLOG_SEV_NAMES[severity] ?? 'INFO';
      const row: DataRow = {
        priority,
        facility,
        severity,
        severity_text,
        version: 0,
        timestamp: m3[2] ?? '',
        hostname: m3[3] ?? '-',
        app_name: m3[4] ?? '-',
        proc_id: m3[5] ?? '-',
        msg_id: '-',
        structured_data: '-',
        message: m3[6] ?? '',
      };
      rows.push(row);
      otlpRecords.push({
        timeUnixNano: '1700000000000000000',
        severityNumber: syslogSevToOtlp(severity),
        severityText: severity_text,
        body: String(row.message),
        attributes: row,
      });
      continue;
    }

    warnings.push(`Unparsed syslog line: ${line.slice(0, 60)}`);
  }

  return {
    sourceId: 'syslog-rfc5424',
    modelName: 'SyslogEvent',
    rows,
    tree: rows,
    otlpRecords,
    schemaFields: inferSchemaFromObject(
      rows[0] ?? {
        priority: 165,
        facility: 20,
        severity: 5,
        severity_text: 'NOTICE',
        version: 1,
        timestamp: '2026-11-26T00:00:00Z',
        hostname: 'node-01',
        app_name: 'service',
        proc_id: '100',
        msg_id: 'ID1',
        structured_data: '-',
        message: 'event',
      }
    ),
  };
}

function splitCefHeader(cefBody: string): string[] {
  const parts: string[] = [];
  let cur = '';
  for (let i = 0; i < cefBody.length; i++) {
    const ch = cefBody[i]!;
    if (ch === '\\' && i + 1 < cefBody.length && cefBody[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (ch === '|' && parts.length < 7) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur);
  return parts;
}

function parseCefExtension(ext: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const matches: Array<{ key: string; start: number; valStart: number }> = [];
  const rx = /(?:^|\s)([a-zA-Z0-9_.]+)=/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(ext)) !== null) {
    matches.push({
      key: m[1]!,
      start: m.index,
      valStart: m.index + m[0].length,
    });
  }
  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i]!;
    const end = i + 1 < matches.length ? matches[i + 1]!.start : ext.length;
    const rawVal = ext.slice(cur.valStart, end).replace(/\\=/g, '=').trim();
    out[cur.key] = coerceScalar(rawVal);
  }
  return out;
}

function parseCefSecurityLogs(raw: string, warnings: string[]): ObservabilityParsed {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows: DataRow[] = [];
  const otlpRecords: OtlpLogRecordIR[] = [];

  for (const line of lines) {
    const cefIdx = line.indexOf('CEF:');
    if (cefIdx === -1) {
      warnings.push(`Skipped non-CEF line: ${line.slice(0, 60)}`);
      continue;
    }
    const prefix = line.slice(0, cefIdx).trim();
    const parts = splitCefHeader(line.slice(cefIdx));
    if (parts.length < 7) {
      warnings.push(`Malformed CEF header: ${line.slice(0, 60)}`);
      continue;
    }
    const cefVerStr = (parts[0] ?? 'CEF:0').replace(/^CEF:/i, '');
    const vendor = parts[1] ?? 'UnknownVendor';
    const product = parts[2] ?? 'UnknownProduct';
    const device_version = parts[3] ?? '1.0';
    const signature_id = parts[4] ?? '0';
    const event_name = parts[5] ?? 'SecurityEvent';
    const severityRaw = parts[6] ?? '5';
    const severityNum = Number(severityRaw);
    const severity = Number.isFinite(severityNum) ? severityNum : severityRaw;
    const ext = parseCefExtension(parts[7] ?? '');

    const row: DataRow = {
      cef_version: Number(cefVerStr) || 0,
      vendor,
      product,
      device_version,
      signature_id,
      event_name,
      severity,
      ...(prefix ? { syslog_header: prefix } : {}),
      ...ext,
    };
    rows.push(row);

    const rt = ext.rt;
    const nano =
      typeof rt === 'number'
        ? toUnixNanoFromEpoch(rt)
        : typeof rt === 'string' && rt
          ? isoToUnixNano(rt)
          : '1700000000000000000';
    const sevInt = typeof severity === 'number' ? severity : 5;
    const sevNum = sevInt >= 8 ? 17 : sevInt >= 5 ? 13 : 9;
    const sevText = sevInt >= 8 ? 'ERROR' : sevInt >= 5 ? 'WARN' : 'INFO';
    otlpRecords.push({
      timeUnixNano: nano,
      severityNumber: sevNum,
      severityText: sevText,
      body: `${vendor}/${product} [${signature_id}] ${event_name}`,
      attributes: row,
    });
  }

  return {
    sourceId: 'cef-security-log',
    modelName: 'CefSecurityEvent',
    rows,
    tree: rows,
    otlpRecords,
    schemaFields: inferSchemaFromObject(
      rows[0] ?? {
        cef_version: 0,
        vendor: 'ProteusSec',
        product: 'Gateway',
        device_version: '1.0',
        signature_id: '100',
        event_name: 'Alert',
        severity: 5,
      }
    ),
  };
}

function parsePromLabels(rawLabels: string): Record<string, string> {
  const labels: Record<string, string> = {};
  const rx = /([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*"((?:[^"\\]|\\.)*)"/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(rawLabels)) !== null) {
    labels[m[1]!] = (m[2] ?? '').replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/\\n/g, '\n');
  }
  return labels;
}

function parsePrometheusOpenMetrics(raw: string, warnings: string[]): ObservabilityParsed {
  const lines = raw.split(/\r?\n/);
  const helpMap = new Map<string, string>();
  const typeMap = new Map<string, string>();
  const rows: DataRow[] = [];
  const treeItems: Array<Record<string, unknown>> = [];
  const otlpRecords: OtlpLogRecordIR[] = [];

  const metricRx =
    /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{([^}]*)\})?\s+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|NaN|[+-]?Inf)(?:\s+(\d+(?:\.\d+)?))?$/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === '# EOF') continue;
    if (line.startsWith('# HELP ')) {
      const rest = line.slice(7).trim();
      const sp = rest.indexOf(' ');
      if (sp > 0) helpMap.set(rest.slice(0, sp), rest.slice(sp + 1).trim());
      continue;
    }
    if (line.startsWith('# TYPE ')) {
      const rest = line.slice(7).trim();
      const sp = rest.indexOf(' ');
      if (sp > 0) typeMap.set(rest.slice(0, sp), rest.slice(sp + 1).trim());
      continue;
    }
    if (line.startsWith('#')) continue;

    const m = metricRx.exec(line);
    if (!m) {
      warnings.push(`Unparsed OpenMetrics line: ${line.slice(0, 60)}`);
      continue;
    }
    const metric_name = m[1]!;
    const labels = m[2] ? parsePromLabels(m[2]) : {};
    const valStr = m[3]!;
    const value =
      valStr === 'NaN'
        ? 0
        : valStr === '+Inf' || valStr === 'Inf' || valStr === '-Inf'
          ? 0
          : Number(valStr);
    const tsNum = m[4] ? Number(m[4]) : 1700000000;
    const nano = toUnixNanoFromEpoch(tsNum);
    const epochMs = tsNum < 1e12 ? Math.round(tsNum * 1000) : Math.round(tsNum);
    const timestamp = new Date(epochMs).toISOString();
    const metric_type = typeMap.get(metric_name) ?? 'untyped';
    const help = helpMap.get(metric_name) ?? '';

    const flatLabels: DataRow = {};
    for (const [lk, lv] of Object.entries(labels)) {
      flatLabels[`label_${lk}`] = lv;
    }

    const row: DataRow = {
      metric_name,
      metric_type,
      value,
      timestamp,
      timestamp_epoch: tsNum,
      labels_json: JSON.stringify(labels),
      ...flatLabels,
      ...(help ? { help } : {}),
    };
    rows.push(row);

    treeItems.push({
      metric_name,
      metric_type,
      ...(help ? { help } : {}),
      labels,
      value,
      timestamp_epoch: tsNum,
      timestamp,
    });

    otlpRecords.push({
      timeUnixNano: nano,
      severityNumber: 9,
      severityText: 'INFO',
      body: `${metric_name} = ${value}`,
      attributes: {
        metric_name,
        metric_type,
        value,
        timestamp_epoch: tsNum,
        ...labels,
        ...(help ? { help } : {}),
      },
    });
  }

  return {
    sourceId: 'prometheus-openmetrics',
    modelName: 'OpenMetricsSample',
    rows,
    tree: { metrics: treeItems },
    otlpRecords,
    schemaFields: inferSchemaFromObject(
      rows[0] ?? {
        metric_name: 'metric_total',
        metric_type: 'counter',
        value: 0,
        timestamp: '2026-11-26T00:00:00.000Z',
        timestamp_epoch: 1700000000,
        labels_json: '{}',
      }
    ),
  };
}

interface YamlLine {
  indent: number;
  text: string;
}

function stripYamlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && line[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]!))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseYamlScalar(raw: string): unknown {
  const s = raw.trim();
  if (!s || s === '~' || s === 'null') return null;
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((part) => parseYamlScalar(part));
  }
  return coerceScalar(s);
}

function parseYamlBlock(lines: YamlLine[], idx: number, minIndent: number): [unknown, number] {
  if (idx >= lines.length) return [{}, idx];
  const first = lines[idx]!;
  if (first.text.startsWith('- ') || first.text === '-') {
    const arr: unknown[] = [];
    const seqIndent = first.indent;
    let i = idx;
    while (i < lines.length) {
      const cur = lines[i]!;
      if (cur.indent < seqIndent) break;
      if (cur.indent > seqIndent) {
        i++;
        continue;
      }
      if (!cur.text.startsWith('- ') && cur.text !== '-') break;
      const afterDash = cur.text === '-' ? '' : cur.text.slice(2).trim();
      if (!afterDash) {
        const [nested, nextIdx] = parseYamlBlock(lines, i + 1, seqIndent + 1);
        arr.push(nested);
        i = nextIdx;
      } else {
        const colonIdx = afterDash.indexOf(':');
        if (
          colonIdx > 0 &&
          !afterDash.startsWith('"') &&
          !afterDash.startsWith("'") &&
          (afterDash.length === colonIdx + 1 || afterDash[colonIdx + 1] === ' ')
        ) {
          // Inline object inside sequence item
          const obj: Record<string, unknown> = {};
          const k = afterDash.slice(0, colonIdx).trim();
          const vRaw = afterDash.slice(colonIdx + 1).trim();
          if (vRaw) {
            obj[k] = parseYamlScalar(vRaw);
            i++;
          } else {
            const [nested, nextIdx] = parseYamlBlock(lines, i + 1, seqIndent + 2);
            obj[k] = nested;
            i = nextIdx;
          }
          if (i < lines.length && lines[i]!.indent > seqIndent && !lines[i]!.text.startsWith('- ')) {
            const [restObj, nextIdx] = parseYamlBlock(lines, i, seqIndent + 2);
            if (restObj && typeof restObj === 'object' && !Array.isArray(restObj)) {
              Object.assign(obj, restObj);
            }
            i = nextIdx;
          }
          arr.push(obj);
        } else {
          arr.push(parseYamlScalar(afterDash));
          i++;
        }
      }
    }
    return [arr, i];
  }

  const map: Record<string, unknown> = {};
  const mapIndent = first.indent;
  let i = idx;
  while (i < lines.length) {
    const cur = lines[i]!;
    if (cur.indent < minIndent || cur.indent < mapIndent) break;
    if (cur.indent > mapIndent) {
      i++;
      continue;
    }
    if (cur.text.startsWith('- ')) break;
    const colonIdx = cur.text.indexOf(':');
    if (colonIdx === -1) {
      i++;
      continue;
    }
    const key = cur.text.slice(0, colonIdx).trim().replace(/^['"]|['"]$/g, '');
    const rest = cur.text.slice(colonIdx + 1).trim();
    if (rest) {
      map[key] = parseYamlScalar(rest);
      i++;
    } else if (i + 1 < lines.length && lines[i + 1]!.indent > mapIndent) {
      const [child, nextIdx] = parseYamlBlock(lines, i + 1, mapIndent + 1);
      map[key] = child;
      i = nextIdx;
    } else if (
      i + 1 < lines.length &&
      lines[i + 1]!.indent === mapIndent &&
      (lines[i + 1]!.text.startsWith('- ') || lines[i + 1]!.text === '-')
    ) {
      const [child, nextIdx] = parseYamlBlock(lines, i + 1, mapIndent);
      map[key] = child;
      i = nextIdx;
    } else {
      map[key] = null;
      i++;
    }
  }
  return [map, i];
}

function parseYamlDocument(raw: string): Record<string, unknown> {
  const prepared: YamlLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const noComment = stripYamlComment(rawLine);
    if (!noComment.trim() || noComment.trim() === '---' || noComment.trim() === '...') continue;
    const indentMatch = /^(\s*)/.exec(noComment);
    const indent = indentMatch?.[1]?.length ?? 0;
    prepared.push({ indent, text: noComment.trim() });
  }
  if (prepared.length === 0) return {};
  const [tree] = parseYamlBlock(prepared, 0, 0);
  return tree && typeof tree === 'object' && !Array.isArray(tree)
    ? (tree as Record<string, unknown>)
    : { items: tree };
}

function parseDockerComposeYaml(raw: string): ObservabilityParsed {
  const tree = parseYamlDocument(raw);
  const servicesObj =
    tree.services && typeof tree.services === 'object' && !Array.isArray(tree.services)
      ? (tree.services as Record<string, Record<string, unknown>>)
      : {};

  const composeServices: ComposeServiceIR[] = [];
  const rows: DataRow[] = [];
  const otlpRecords: OtlpLogRecordIR[] = [];

  for (const [svcName, cfg] of Object.entries(servicesObj)) {
    const ports = Array.isArray(cfg.ports) ? cfg.ports.map(String) : [];
    const volumes = Array.isArray(cfg.volumes) ? cfg.volumes.map(String) : [];
    const networks = Array.isArray(cfg.networks)
      ? cfg.networks.map(String)
      : cfg.networks && typeof cfg.networks === 'object'
        ? Object.keys(cfg.networks)
        : [];
    const dependsOn = Array.isArray(cfg.depends_on)
      ? cfg.depends_on.map(String)
      : cfg.depends_on && typeof cfg.depends_on === 'object'
        ? Object.keys(cfg.depends_on)
        : [];

    const environment: Record<string, string> = {};
    if (Array.isArray(cfg.environment)) {
      for (const item of cfg.environment) {
        const s = String(item);
        const eq = s.indexOf('=');
        if (eq > 0) environment[s.slice(0, eq)] = s.slice(eq + 1);
      }
    } else if (cfg.environment && typeof cfg.environment === 'object') {
      for (const [ek, ev] of Object.entries(cfg.environment as Record<string, unknown>)) {
        environment[ek] = ev === null ? '' : String(ev);
      }
    }

    const deployReplicas = Number(
      ((cfg.deploy as Record<string, unknown> | undefined)?.replicas as number | undefined) ?? 1
    );
    const svc: ComposeServiceIR = {
      name: svcName,
      image: String(cfg.image ?? 'alpine:latest'),
      containerName: cfg.container_name ? String(cfg.container_name) : undefined,
      ports,
      environment,
      volumes,
      dependsOn,
      restart: cfg.restart ? String(cfg.restart) : undefined,
      command: Array.isArray(cfg.command)
        ? cfg.command.map(String).join(' ')
        : cfg.command
          ? String(cfg.command)
          : undefined,
      networks,
      replicas: Number.isFinite(deployReplicas) && deployReplicas > 0 ? deployReplicas : 1,
    };
    composeServices.push(svc);

    const row: DataRow = {
      service_name: svc.name,
      image: svc.image,
      replicas: svc.replicas,
      ports: ports.join('; '),
      environment_keys: Object.keys(environment).join('; '),
      volumes: volumes.join('; '),
      depends_on: dependsOn.join('; '),
      restart: svc.restart ?? 'unless-stopped',
      networks: networks.join('; '),
    };
    rows.push(row);
    otlpRecords.push({
      timeUnixNano: '1700000000000000000',
      severityNumber: 9,
      severityText: 'INFO',
      body: `compose service ${svc.name} (${svc.image})`,
      attributes: row,
    });
  }

  if (rows.length === 0) {
    rows.push(flattenRecord(tree));
  }

  return {
    sourceId: 'docker-compose-yaml',
    modelName: 'ComposeServiceSpec',
    rows,
    tree,
    otlpRecords,
    composeServices,
    schemaFields: inferSchemaFromObject(
      rows[0] ?? {
        service_name: 'app',
        image: 'nginx:alpine',
        replicas: 1,
        ports: '8080:80',
      }
    ),
  };
}

function parseHclValue(raw: string): unknown {
  const s = raw.trim();
  if (!s || s === 'null') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+$/.test(s)) return Number(s);
  if (/^-?\d+\.\d+$/.test(s)) return Number(s);
  if (s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n');
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevel(inner, ',').map((part) => parseHclValue(part));
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const inner = s.slice(1, -1).trim();
    const obj: Record<string, unknown> = {};
    for (const line of inner.split(/\r?\n|,(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
      const eq = line.indexOf('=');
      if (eq > 0) {
        const k = line.slice(0, eq).trim().replace(/^["']|["']$/g, '');
        const v = line.slice(eq + 1).trim();
        obj[k] = parseHclValue(v);
      }
    }
    return obj;
  }
  return s;
}

function splitTopLevel(text: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"' && text[i - 1] !== '\\') inStr = !inStr;
    if (!inStr) {
      if (ch === '[' || ch === '{' || ch === '(') depth++;
      else if (ch === ']' || ch === '}' || ch === ')') depth--;
      else if (ch === sep && depth === 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function hclTypeToSchemaType(hclType: string, defVal: unknown): SchemaFieldIR['type'] {
  const t = hclType.toLowerCase().trim();
  if (t === 'number') return typeof defVal === 'number' && !Number.isInteger(defVal) ? 'float' : 'integer';
  if (t === 'bool') return 'boolean';
  if (t.startsWith('list') || t.startsWith('set') || t.startsWith('tuple')) return 'array';
  if (t.startsWith('map') || t.startsWith('object')) return 'object';
  if (t === 'string') return 'string';
  if (typeof defVal === 'boolean') return 'boolean';
  if (typeof defVal === 'number') return Number.isInteger(defVal) ? 'integer' : 'float';
  if (Array.isArray(defVal)) return 'array';
  if (defVal !== null && typeof defVal === 'object') return 'object';
  return 'string';
}

function parseTerraformHclVars(raw: string): ObservabilityParsed {
  const rows: DataRow[] = [];
  const tfvarsMap: Record<string, unknown> = {};
  const schemaFields: SchemaFieldIR[] = [];
  const otlpRecords: OtlpLogRecordIR[] = [];

  const varHeaderRx = /variable\s+"([^"]+)"\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = varHeaderRx.exec(raw)) !== null) {
    const varName = m[1]!;
    let depth = 1;
    let i = m.index + m[0].length;
    let inStr = false;
    while (i < raw.length && depth > 0) {
      const ch = raw[i]!;
      if (ch === '"' && raw[i - 1] !== '\\') inStr = !inStr;
      else if (!inStr) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
      }
      i++;
    }
    const body = raw.slice(m.index + m[0].length, i - 1);

    // Extract top-level key = value assignments inside variable block
    const attrs: Record<string, string> = {};
    const bodyLines = body.split(/\r?\n/);
    for (let li = 0; li < bodyLines.length; li++) {
      const trimmed = bodyLines[li]!.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      let valBuf = trimmed.slice(eq + 1).trim();
      let bDepth =
        (valBuf.match(/[\[{]/g)?.length ?? 0) - (valBuf.match(/[\]}]/g)?.length ?? 0);
      while (bDepth > 0 && li + 1 < bodyLines.length) {
        li++;
        const nextLine = bodyLines[li]!.trim();
        valBuf += `\n${nextLine}`;
        bDepth +=
          (nextLine.match(/[\[{]/g)?.length ?? 0) - (nextLine.match(/[\]}]/g)?.length ?? 0);
      }
      attrs[k] = valBuf;
    }

    const hclType = (attrs.type ?? 'string').trim();
    const description = attrs.description ? String(parseHclValue(attrs.description)) : '';
    const sensitive = attrs.sensitive ? Boolean(parseHclValue(attrs.sensitive)) : false;
    const nullable = attrs.nullable ? Boolean(parseHclValue(attrs.nullable)) : attrs.default === 'null';
    const parsedDefault =
      attrs.default !== undefined ? parseHclValue(attrs.default) : hclType === 'number' ? 0 : hclType === 'bool' ? false : '';

    tfvarsMap[varName] = parsedDefault;

    const row: DataRow = {
      variable_name: varName,
      hcl_type: hclType,
      default_value:
        parsedDefault !== null && typeof parsedDefault === 'object'
          ? JSON.stringify(parsedDefault)
          : parsedDefault,
      description,
      sensitive,
      nullable,
    };
    rows.push(row);

    schemaFields.push({
      name: varName,
      type: hclTypeToSchemaType(hclType, parsedDefault),
      nullable,
      sampleValue: parsedDefault,
    });

    otlpRecords.push({
      timeUnixNano: '1700000000000000000',
      severityNumber: 9,
      severityText: 'INFO',
      body: `variable "${varName}" (${hclType})`,
      attributes: row,
    });
  }

  return {
    sourceId: 'terraform-hcl-vars',
    modelName: 'TerraformVariables',
    rows,
    tree: tfvarsMap,
    tfvarsMap,
    otlpRecords,
    schemaFields,
  };
}

export interface XmlNode {
  tag: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  text: string;
}

export function parseXmlTree(raw: string): XmlNode | null {
  const cleaned = raw
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, inner: string) =>
      inner.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    )
    .trim();

  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  const tagRx = /<(\/?)([a-zA-Z_][\w:.-]*)([^>]*?)(\/?)>/g;
  let lastIndex = 0;
  let m: RegExpExecArray | null;

  const decodeEntities = (s: string): string =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');

  while ((m = tagRx.exec(cleaned)) !== null) {
    const textChunk = cleaned.slice(lastIndex, m.index).trim();
    if (textChunk && stack.length > 0) {
      const top = stack[stack.length - 1]!;
      top.text = top.text ? `${top.text} ${decodeEntities(textChunk)}` : decodeEntities(textChunk);
    }
    lastIndex = m.index + m[0].length;

    const isClose = m[1] === '/';
    const tag = m[2]!;
    const attrStr = m[3] ?? '';
    const isSelfClosing = m[4] === '/';

    if (isClose) {
      while (stack.length > 0) {
        const popped = stack.pop()!;
        if (popped.tag === tag) break;
      }
      continue;
    }

    const attributes: Record<string, string> = {};
    const attrRx = /([a-zA-Z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am: RegExpExecArray | null;
    while ((am = attrRx.exec(attrStr)) !== null) {
      attributes[am[1]!] = decodeEntities(am[2] ?? am[3] ?? '');
    }

    const node: XmlNode = { tag, attributes, children: [], text: '' };
    if (stack.length > 0) {
      stack[stack.length - 1]!.children.push(node);
    } else if (!root) {
      root = node;
    }
    if (!isSelfClosing) {
      stack.push(node);
    }
  }
  return root;
}

export function xmlNodeToCleanObject(node: XmlNode): unknown {
  const hasAttrs = Object.keys(node.attributes).length > 0;
  if (node.children.length === 0) {
    const scalar = node.text ? coerceScalar(node.text) : '';
    if (!hasAttrs) return scalar;
    return {
      '@attributes': node.attributes,
      ...(node.text ? { '#text': scalar } : {}),
    };
  }

  const out: Record<string, unknown> = {};
  if (hasAttrs) {
    out['@attributes'] = node.attributes;
  }
  const counts = new Map<string, number>();
  for (const child of node.children) {
    counts.set(child.tag, (counts.get(child.tag) ?? 0) + 1);
  }
  for (const child of node.children) {
    const val = xmlNodeToCleanObject(child);
    if ((counts.get(child.tag) ?? 0) > 1) {
      const existing = out[child.tag];
      if (Array.isArray(existing)) existing.push(val);
      else out[child.tag] = [val];
    } else {
      out[child.tag] = val;
    }
  }
  if (node.text) out['#text'] = coerceScalar(node.text);
  return out;
}

function findRepeatingRecords(node: XmlNode): XmlNode[] {
  const byTag = new Map<string, XmlNode[]>();
  for (const child of node.children) {
    const arr = byTag.get(child.tag) ?? [];
    arr.push(child);
    byTag.set(child.tag, arr);
  }
  for (const [, group] of byTag) {
    if (group.length > 1) return group;
  }
  for (const child of node.children) {
    const nested = findRepeatingRecords(child);
    if (nested.length > 1) return nested;
  }
  return [];
}

function parseXmlDocumentSource(raw: string, warnings: string[]): ObservabilityParsed {
  const root = parseXmlTree(raw);
  if (!root) {
    warnings.push('No valid XML root element matched.');
    return {
      sourceId: 'xml-document',
      modelName: 'XmlDocument',
      rows: [],
      tree: {},
      otlpRecords: [],
      schemaFields: [],
    };
  }

  const cleanObj = { [root.tag]: xmlNodeToCleanObject(root) };
  const repeating = findRepeatingRecords(root);
  const rows: DataRow[] =
    repeating.length > 0
      ? repeating.map((n) => flattenRecord(xmlNodeToCleanObject(n)))
      : [flattenRecord(xmlNodeToCleanObject(root))];

  const otlpRecords: OtlpLogRecordIR[] = rows.map((r) => ({
    timeUnixNano: '1700000000000000000',
    severityNumber: 9,
    severityText: 'INFO',
    body: `<${root.tag}> record`,
    attributes: r,
  }));

  return {
    sourceId: 'xml-document',
    modelName: root.tag.replace(/[^a-zA-Z0-9_]/g, '') || 'XmlDocument',
    rows,
    tree: cleanObj,
    otlpRecords,
    schemaFields: inferSchemaFromObject(rows[0] ?? {}),
  };
}

function parseGenericOpsInput(
  sourceId: string,
  raw: string,
  warnings: string[]
): ObservabilityParsed {
  const trimmed = raw.trim();
  let rows: DataRow[] = [];
  let tree: unknown = {};

  if (sourceId === 'yaml-manifest') {
    const doc = parseYamlDocument(trimmed);
    tree = doc;
    rows = [flattenRecord(doc)];
  } else if (sourceId === 'toml-config') {
    const obj: Record<string, unknown> = {};
    for (const line of trimmed.split(/\r?\n/)) {
      const clean = line.trim();
      if (!clean || clean.startsWith('#') || clean.startsWith('[')) continue;
      const eq = clean.indexOf('=');
      if (eq > 0) {
        obj[clean.slice(0, eq).trim()] = coerceScalar(
          clean.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
        );
      }
    }
    tree = obj;
    rows = [obj];
  } else if (sourceId === 'dotenv-schema') {
    const obj: Record<string, unknown> = {};
    for (const line of trimmed.split(/\r?\n/)) {
      const clean = line.trim();
      if (!clean || clean.startsWith('#')) continue;
      const eq = clean.indexOf('=');
      if (eq > 0) obj[clean.slice(0, eq).trim()] = coerceScalar(clean.slice(eq + 1).trim());
    }
    tree = obj;
    rows = [obj];
  } else if (sourceId === 'jsonl' || sourceId === 'ndjson') {
    const parsedItems: unknown[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      try {
        const val: unknown = JSON.parse(t);
        parsedItems.push(val);
        rows.push(
          val && typeof val === 'object' && !Array.isArray(val)
            ? flattenRecord(val)
            : { value: val }
        );
      } catch {
        warnings.push('Skipped malformed JSONL line.');
      }
    }
    tree = parsedItems;
  } else if (sourceId === 'relational-csv') {
    rows = parseDelimited(trimmed, ',');
    tree = rows;
  } else {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      tree = parsed;
      rows = Array.isArray(parsed)
        ? parsed.map((el) => flattenRecord(el))
        : [flattenRecord(parsed)];
    } catch {
      warnings.push('Malformed JSON payload; wrapped as raw record.');
      rows = [{ raw_payload: trimmed }];
      tree = { raw_payload: trimmed };
    }
  }

  const otlpRecords: OtlpLogRecordIR[] = rows.map((r) => ({
    timeUnixNano:
      typeof r.timestamp === 'string'
        ? isoToUnixNano(r.timestamp)
        : typeof r.inspected_at === 'string'
          ? isoToUnixNano(r.inspected_at)
          : '1700000000000000000',
    severityNumber: 9,
    severityText: 'INFO',
    body: JSON.stringify(r),
    attributes: r,
  }));

  return {
    sourceId,
    modelName: 'ObservabilityPayload',
    rows,
    tree,
    otlpRecords,
    schemaFields: inferSchemaFromObject(rows[0] ?? {}),
  };
}

export function parseObservabilitySource(
  sourceId: string,
  raw: string,
  warnings: string[]
): ObservabilityParsed {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      sourceId,
      modelName: 'ObservabilityRecord',
      rows: [],
      tree: {},
      otlpRecords: [],
      schemaFields: [],
    };
  }
  if (sourceId === 'nginx-access-log') return parseNginxAccessLogs(trimmed, warnings);
  if (sourceId === 'syslog-rfc5424') return parseSyslogRfc5424(trimmed, warnings);
  if (sourceId === 'cef-security-log') return parseCefSecurityLogs(trimmed, warnings);
  if (sourceId === 'prometheus-openmetrics') return parsePrometheusOpenMetrics(trimmed, warnings);
  if (sourceId === 'docker-compose-yaml') return parseDockerComposeYaml(trimmed);
  if (sourceId === 'terraform-hcl-vars') return parseTerraformHclVars(trimmed);
  if (sourceId === 'xml-document') return parseXmlDocumentSource(trimmed, warnings);
  return parseGenericOpsInput(sourceId, trimmed, warnings);
}

function toOtlpAnyValue(val: unknown): Record<string, unknown> {
  if (typeof val === 'boolean') return { boolValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { intValue: String(val) } : { doubleValue: val };
  }
  if (val === null || val === undefined) return { stringValue: '' };
  if (typeof val === 'object') return { stringValue: JSON.stringify(val) };
  return { stringValue: String(val) };
}

function clickhouseTypeForValues(colName: string, values: unknown[], strictNulls: boolean): string {
  const hasNull = values.some((v) => v === null || v === undefined || v === '');
  const nonNull = values.filter((v) => v !== null && v !== undefined && v !== '');
  let base = 'String';
  if (nonNull.length > 0) {
    if (nonNull.every((v) => typeof v === 'boolean')) {
      base = 'Bool';
    } else if (nonNull.every((v) => typeof v === 'number' && Number.isInteger(v))) {
      base = nonNull.every((v) => Number(v) >= 0) ? 'UInt64' : 'Int64';
    } else if (nonNull.every((v) => typeof v === 'number')) {
      base = 'Float64';
    } else if (
      /timestamp|created_at|updated_at/i.test(colName) &&
      nonNull.every((v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v))
    ) {
      base = "DateTime64(3, 'UTC')";
    }
  }
  return strictNulls && hasNull ? `Nullable(${base})` : base;
}

function safeId(name: string): string {
  return name.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'col';
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  const s = typeof val === 'object' ? JSON.stringify(val) : String(val);
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function jsonWithIndent(obj: unknown, indent?: number): string {
  if (indent === 0) return JSON.stringify(obj);
  return JSON.stringify(obj, null, indent ?? 2);
}

function renderYamlObject(obj: unknown, indentStep: number, level = 0): string {
  const pad = ' '.repeat(level * indentStep);
  if (Array.isArray(obj)) {
    return obj
      .map((item) => {
        if (item !== null && typeof item === 'object') {
          const lines = renderYamlObject(item, indentStep, level + 1).split('\n');
          const first = lines[0]?.trimStart() ?? '';
          const rest = lines.slice(1).join('\n');
          return rest ? `${pad}- ${first}\n${rest}` : `${pad}- ${first}`;
        }
        return `${pad}- ${formatYamlScalar(item)}`;
      })
      .join('\n');
  }
  if (obj !== null && typeof obj === 'object') {
    const entries = Object.entries(obj as Record<string, unknown>).filter(([, v]) => v !== undefined);
    return entries
      .map(([k, v]) => {
        if (v !== null && typeof v === 'object') {
          if (Array.isArray(v) && v.length === 0) return `${pad}${k}: []`;
          if (!Array.isArray(v) && Object.keys(v as object).length === 0) return `${pad}${k}: {}`;
          return `${pad}${k}:\n${renderYamlObject(v, indentStep, level + 1)}`;
        }
        return `${pad}${k}: ${formatYamlScalar(v)}`;
      })
      .join('\n');
  }
  return `${pad}${formatYamlScalar(obj)}`;
}

function formatYamlScalar(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const s = String(v);
  if (/^[\w./:-]+$/.test(s) && s !== 'true' && s !== 'false' && s !== 'null') return s;
  return JSON.stringify(s);
}

export function serializeObservabilityTarget(
  targetId: string,
  parsed: ObservabilityParsed,
  dialect: DialectConfig
): string {
  const indent = dialect.indent;
  const tableName = safeId(dialect.tableName || 'proteus_records');
  const namespace = dialect.namespace || 'proteus.observability';
  const strictNulls = dialect.strictNulls ?? true;

  if (targetId === 'otlp-logs-json') {
    const payload = {
      resourceLogs: [
        {
          resource: {
            attributes: [
              { key: 'service.name', value: { stringValue: tableName } },
              { key: 'proteus.source_format', value: { stringValue: parsed.sourceId } },
            ],
          },
          scopeLogs: [
            {
              scope: { name: namespace, version: '1.0.0' },
              logRecords: parsed.otlpRecords.map((rec) => ({
                timeUnixNano: rec.timeUnixNano,
                severityNumber: rec.severityNumber,
                severityText: rec.severityText,
                body: { stringValue: rec.body },
                attributes: Object.entries(rec.attributes).map(([k, v]) => ({
                  key: k,
                  value: toOtlpAnyValue(v),
                })),
              })),
            },
          ],
        },
      ],
    };
    return jsonWithIndent(payload, indent);
  }

  if (targetId === 'clickhouse-ddl') {
    const rows = parsed.rows.length > 0 ? parsed.rows : [{ status: 'empty' }];
    const headers = collectHeaders(rows);
    const preferredKeys = [
      'timestamp',
      'metric_name',
      'variable_name',
      'service_name',
      'event_name',
      'ip',
    ];
    const preferredOrder =
      preferredKeys.find((k) => headers.includes(k)) ?? headers[0]!;

    const colLines = headers.map((h) => {
      const vals = rows.map((r) => r[h]);
      // Ensure ORDER BY key column is never Nullable in MergeTree
      const chType =
        h === preferredOrder
          ? clickhouseTypeForValues(h, vals, false)
          : clickhouseTypeForValues(h, vals, strictNulls);
      return `  \`${safeId(h)}\` ${chType}`;
    });

    const ddl = [
      `CREATE TABLE IF NOT EXISTS \`${tableName}\` (`,
      colLines.join(',\n'),
      `)`,
      `ENGINE = MergeTree()`,
      `ORDER BY (\`${safeId(preferredOrder)}\`);`,
    ].join('\n');

    const colList = headers.map((h) => `\`${safeId(h)}\``).join(', ');
    const inserts = rows.map((r) => {
      const vals = headers.map((h) => sqlLiteral(r[h])).join(', ');
      return `INSERT INTO \`${tableName}\` (${colList}) VALUES (${vals});`;
    });

    return [ddl, '', ...inserts].join('\n');
  }

  if (targetId === 'k8s-manifest-yaml') {
    const step = indent === 4 ? 4 : 2;
    const nsName = namespace.replace(/[^a-z0-9-]/gi, '-').toLowerCase() || 'default';
    if (parsed.composeServices && parsed.composeServices.length > 0) {
      const docs: string[] = [];
      for (const svc of parsed.composeServices) {
        const appLabel = svc.name.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
        const parsedPorts = svc.ports.map((p) => {
          const clean = p.split('/')[0] ?? '80';
          const parts = clean.split(':');
          const targetPort = Number(parts[parts.length - 1]) || 80;
          const hostPort = parts.length > 1 ? Number(parts[parts.length - 2]) || targetPort : targetPort;
          return { port: hostPort, targetPort };
        });

        const envList = Object.entries(svc.environment).map(([k, v]) => ({ name: k, value: v }));
        const containerSpec: Record<string, unknown> = {
          name: appLabel,
          image: svc.image,
          ...(svc.command ? { args: svc.command.split(/\s+/) } : {}),
          ...(parsedPorts.length > 0
            ? { ports: parsedPorts.map((p) => ({ containerPort: p.targetPort })) }
            : {}),
          ...(envList.length > 0 ? { env: envList } : {}),
        };

        const dep = {
          apiVersion: 'apps/v1',
          kind: 'Deployment',
          metadata: { name: appLabel, namespace: nsName, labels: { app: appLabel } },
          spec: {
            replicas: svc.replicas,
            selector: { matchLabels: { app: appLabel } },
            template: {
              metadata: { labels: { app: appLabel } },
              spec: { containers: [containerSpec] },
            },
          },
        };
        docs.push(renderYamlObject(dep, step));

        if (parsedPorts.length > 0) {
          const k8sSvc = {
            apiVersion: 'v1',
            kind: 'Service',
            metadata: { name: `${appLabel}-svc`, namespace: nsName },
            spec: {
              selector: { app: appLabel },
              ports: parsedPorts.map((p, idx) => ({
                name: `port-${idx}`,
                port: p.port,
                targetPort: p.targetPort,
              })),
            },
          };
          docs.push(renderYamlObject(k8sSvc, step));
        }
      }
      return docs.join('\n---\n');
    }

    const appName = tableName.replace(/_/g, '-').toLowerCase();
    const configData: Record<string, string> = {};
    if (parsed.tfvarsMap) {
      for (const [k, v] of Object.entries(parsed.tfvarsMap)) {
        configData[k] = typeof v === 'string' ? v : JSON.stringify(v);
      }
    } else {
      configData['records.json'] = JSON.stringify(parsed.rows.slice(0, 10));
    }

    const deployment = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: {
        name: appName,
        namespace: nsName,
        labels: { 'app.kubernetes.io/name': appName, 'proteus.source': parsed.sourceId },
      },
      spec: {
        replicas: 1,
        selector: { matchLabels: { app: appName } },
        template: {
          metadata: { labels: { app: appName } },
          spec: {
            containers: [
              {
                name: appName,
                image: 'ghcr.io/proteus/observability-agent:2026.11',
                ports: [{ containerPort: 8080 }],
                envFrom: [{ configMapRef: { name: `${appName}-config` } }],
              },
            ],
          },
        },
      },
    };
    const service = {
      apiVersion: 'v1',
      kind: 'Service',
      metadata: { name: `${appName}-svc`, namespace: nsName },
      spec: {
        selector: { app: appName },
        ports: [{ name: 'http', port: 80, targetPort: 8080 }],
      },
    };
    const cm = {
      apiVersion: 'v1',
      kind: 'ConfigMap',
      metadata: { name: `${appName}-config`, namespace: nsName },
      data: configData,
    };
    return [renderYamlObject(cm, step), renderYamlObject(deployment, step), renderYamlObject(service, step)].join(
      '\n---\n'
    );
  }

  if (targetId === 'terraform-tfvars-json') {
    if (parsed.tfvarsMap) {
      return jsonWithIndent(parsed.tfvarsMap, indent);
    }
    const mapOut: Record<string, unknown> = {};
    if (parsed.tree && typeof parsed.tree === 'object' && !Array.isArray(parsed.tree)) {
      Object.assign(mapOut, parsed.tree);
    } else {
      mapOut[tableName] = parsed.rows;
    }
    return jsonWithIndent(mapOut, indent);
  }

  if (targetId === 'clean-json-tree') {
    return jsonWithIndent(parsed.tree, indent);
  }

  // Schema targets
  const schemaTargets = new Set([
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
  ]);
  if (schemaTargets.has(targetId)) {
    const fields =
      parsed.schemaFields.length > 0
        ? parsed.schemaFields
        : inferSchemaFromObject(parsed.rows[0] ?? {});
    const adjusted = strictNulls
      ? fields
      : fields.map((f) => ({ ...f, nullable: false }));
    const modelName =
      dialect.tableName && dialect.tableName !== 'proteus_records'
        ? dialect.tableName
        : parsed.modelName;
    return serializeSchemaTarget(targetId, modelName, adjusted, dialect);
  }

  // Tabular / Warehouse SQL targets
  return serializeTabularTarget(targetId, parsed.rows, dialect);
}

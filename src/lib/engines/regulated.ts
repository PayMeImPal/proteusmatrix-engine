import type { DialectConfig } from '../../data/matrix-registry';
import {
  inferSchemaFromObject,
  serializeSchemaTarget,
} from './ops-schema';
import { serializeTabularTarget, type DataRow } from './tabular';

function extractXmlTag(xml: string, tag: string): string {
  const m = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'i').exec(xml);
  return m?.[1]?.trim() ?? '';
}

export function parseHealthcareClinical(
  sourceId: string,
  raw: string
): { bundle: Record<string, unknown>; auditRows: DataRow[] } {
  const trimmed = raw.trim();
  const auditRows: DataRow[] = [];
  const entries: Array<{ resource: Record<string, unknown> }> = [];

  if (sourceId.startsWith('hl7-v2-')) {
    const lines = trimmed.split(/\r?\n/).filter(Boolean);
    let msgType = 'ADT^A01';
    for (const line of lines) {
      const segs = line.split('|');
      const id = segs[0] ?? '';
      if (id === 'MSH') {
        msgType = segs[8] ?? msgType;
      } else if (id === 'PID') {
        const patId = (segs[3] ?? '').split('^')[0] || 'PAT-UNSPECIFIED';
        const nameParts = (segs[5] ?? '').split('^');
        const gender = segs[8] ?? 'unknown';
        const dob = segs[7] ?? '';
        entries.push({
          resource: {
            resourceType: 'Patient',
            id: patId,
            name: [{ family: nameParts[0] || '', given: [nameParts[1] || ''] }],
            gender: gender === 'F' ? 'female' : gender === 'M' ? 'male' : 'unknown',
            birthDate:
              dob.length === 8 ? `${dob.slice(0, 4)}-${dob.slice(4, 6)}-${dob.slice(6, 8)}` : dob,
          },
        });
        auditRows.push({
          standard: 'HL7v2',
          message_type: msgType,
          record_id: patId,
          code: 'PID',
          value: `${nameParts[0] ?? ''}, ${nameParts[1] ?? ''}`.trim(),
          unit_or_status: gender,
        });
      } else if (id === 'OBX') {
        const codeParts = (segs[3] ?? '').split('^');
        entries.push({
          resource: {
            resourceType: 'Observation',
            status: segs[11] === 'F' ? 'final' : 'preliminary',
            code: { coding: [{ code: codeParts[0] ?? '', display: codeParts[1] ?? '' }] },
            valueQuantity: { value: Number(segs[5] ?? 0) || segs[5] || '', unit: segs[6] ?? '' },
          },
        });
        auditRows.push({
          standard: 'HL7v2',
          message_type: msgType,
          record_id: codeParts[0] ?? 'OBX',
          code: codeParts[1] ?? 'Observation',
          value: segs[5] ?? '',
          unit_or_status: segs[6] ?? 'final',
        });
      }
    }
  } else if (sourceId.startsWith('x12-83')) {
    const segs = trimmed
      .replace(/\r?\n/g, '')
      .split('~')
      .map((s) => s.trim())
      .filter(Boolean);
    let currentClaim = 'CLAIM-001';
    for (const seg of segs) {
      const p = seg.split('*');
      const tag = p[0] ?? '';
      if (tag === 'CLM' || tag === 'CLP') {
        currentClaim = p[1] ?? currentClaim;
        const charge = Number(p[2] ?? p[3] ?? 0) || 0;
        entries.push({
          resource: {
            resourceType: sourceId === 'x12-835-era' ? 'ExplanationOfBenefit' : 'Claim',
            id: currentClaim,
            status: 'active',
            total: { value: charge, currency: 'USD' },
          },
        });
        auditRows.push({
          standard: sourceId.toUpperCase(),
          claim_id: currentClaim,
          segment: tag,
          procedure_or_reason: 'HEADER',
          billed_usd: charge,
          paid_usd: tag === 'CLP' ? Number(p[4] ?? 0) || 0 : charge,
        });
      } else if (tag === 'SV1' || tag === 'SV2' || tag === 'SVC') {
        const proc = tag === 'SV2' ? p[2] || p[1] || '' : p[1] || '';
        const billed = Number(p[2] ?? p[3] ?? 0) || 0;
        auditRows.push({
          standard: sourceId.toUpperCase(),
          claim_id: currentClaim,
          segment: tag,
          procedure_or_reason: proc,
          billed_usd: billed,
          paid_usd: tag === 'SVC' ? Number(p[3] ?? 0) || 0 : billed,
        });
      }
    }
  } else {
    // fhir-r4-bundle
    try {
      const bundle = JSON.parse(trimmed) as {
        entry?: Array<{ resource?: Record<string, unknown> }>;
      };
      for (const e of bundle.entry ?? []) {
        if (!e.resource) continue;
        entries.push({ resource: e.resource });
        auditRows.push({
          standard: 'FHIR_R4',
          resource_type: String(e.resource.resourceType ?? 'Resource'),
          record_id: String(e.resource.id ?? 'unknown'),
          status: String(e.resource.status ?? e.resource.gender ?? 'active'),
        });
      }
    } catch {
      auditRows.push({ standard: 'FHIR_R4', error: 'invalid_json' });
    }
  }

  return {
    bundle: { resourceType: 'Bundle', type: 'collection', entry: entries },
    auditRows:
      auditRows.length > 0
        ? auditRows
        : [{ standard: sourceId, status: 'parsed_empty' }],
  };
}

export function serializeHealthcareTarget(
  targetId: string,
  parsed: { bundle: Record<string, unknown>; auditRows: DataRow[] },
  dialect: DialectConfig
): string {
  if (targetId === 'fhir-r4-bundle') {
    return JSON.stringify(parsed.bundle, null, 2);
  }
  if (targetId === 'hl7-v2-adt') {
    const first = parsed.auditRows[0] ?? {};
    return [
      `MSH|^~\\&|PROTEUS_LOCAL|QUARANTINE|EHR|DEST|202611261200||ADT^A01|MSG001|P|2.5.1`,
      `PID|1||${String(first.record_id ?? first.claim_id ?? 'PAT-SYNTH-001')}^^^LOCAL||TESTPATIENT^SYNTH`,
      `PV1|1|O|LOCAL_AUDIT`,
    ].join('\n');
  }
  if (targetId === 'csv-claims-audit') {
    return serializeTabularTarget('relational-csv', parsed.auditRows, dialect);
  }
  if (targetId === 'jsonl-clinical-events') {
    return serializeTabularTarget('jsonl', parsed.auditRows, dialect);
  }
  if (targetId === 'duckdb-ddl') {
    return serializeTabularTarget('duckdb-ddl', parsed.auditRows, dialect);
  }
  return serializeSchemaTarget(
    targetId,
    'ClinicalAuditRecord',
    inferSchemaFromObject(parsed.auditRows[0] ?? {}),
    dialect
  );
}

export function parseFintechRecords(sourceId: string, raw: string): DataRow[] {
  const trimmed = raw.trim();
  if (sourceId === 'swift-mt103' || sourceId === 'swift-mt940') {
    const rec: DataRow = { format: sourceId.toUpperCase() };
    const tagRegex = /:(\d{2}[A-Z]?):([^\r\n:]+)/g;
    let m: RegExpExecArray | null;
    while ((m = tagRegex.exec(trimmed)) !== null) {
      rec[`tag_${m[1]}`] = m[2]!.trim();
    }
    if (typeof rec.tag_32A === 'string' && rec.tag_32A.length >= 9) {
      rec.value_date = rec.tag_32A.slice(0, 6);
      rec.currency = rec.tag_32A.slice(6, 9);
      rec.amount = Number(rec.tag_32A.slice(9).replace(',', '.')) || 0;
    }
    return [rec];
  }

  if (sourceId === 'iso20022-pain001' || sourceId === 'iso20022-camt053') {
    return [
      {
        schema: sourceId,
        msg_id: extractXmlTag(trimmed, 'MsgId') || 'MSG-001',
        created_at: extractXmlTag(trimmed, 'CreDtTm') || '2026-11-26T00:00:00Z',
        reference_id:
          extractXmlTag(trimmed, 'EndToEndId') || extractXmlTag(trimmed, 'Id') || 'REF-001',
        currency: /Ccy="([A-Z]{3})"/.exec(trimmed)?.[1] ?? 'USD',
        amount: Number(extractXmlTag(trimmed, 'InstdAmt') || extractXmlTag(trimmed, 'Amt')) || 0,
        counterparty:
          extractXmlTag(trimmed, 'Nm') || extractXmlTag(trimmed, 'AddtlNtryInf') || 'COUNTERPARTY',
      },
    ];
  }

  if (sourceId === 'nacha-ach-batch') {
    const lines = trimmed.split(/\r?\n/).filter(Boolean);
    const entries: DataRow[] = [];
    for (const line of lines) {
      if (line.startsWith('6')) {
        entries.push({
          record_type: '6_ENTRY_DETAIL',
          transaction_code: line.slice(1, 3),
          routing_dfi: line.slice(3, 11),
          amount_usd: Number(line.slice(29, 39)) / 100,
          individual_id: line.slice(39, 54).trim(),
          individual_name: line.slice(54, 76).trim(),
          trace_number: line.slice(79, 94).trim(),
        });
      }
    }
    return entries.length > 0 ? entries : [{ record_type: 'NACHA_BATCH', lines: lines.length }];
  }

  // fix-44-execution
  const rec: DataRow = { protocol: 'FIX.4.4' };
  const tagMap: Record<string, string> = {
    '35': 'msg_type',
    '49': 'sender_comp_id',
    '56': 'target_comp_id',
    '37': 'order_id',
    '17': 'exec_id',
    '55': 'symbol',
    '54': 'side',
    '32': 'last_qty',
    '31': 'last_px',
  };
  for (const pair of trimmed.split('|')) {
    const [k, v] = pair.split('=');
    if (k && v !== undefined) {
      const label = tagMap[k] ?? `tag_${k}`;
      rec[label] = k === '32' || k === '31' ? Number(v) || 0 : v;
    }
  }
  return [rec];
}

export function serializeFintechTarget(
  targetId: string,
  rows: DataRow[],
  dialect: DialectConfig
): string {
  if (targetId === 'iso20022-json') {
    return JSON.stringify(
      {
        Document: {
          schemaVersion: 'iso20022.canonical.v1',
          entries: rows,
        },
      },
      null,
      2
    );
  }
  if (
    targetId === 'relational-csv' ||
    targetId === 'jsonl' ||
    targetId === 'sql-postgres-insert' ||
    targetId === 'duckdb-ddl' ||
    targetId === 'markdown-spec-table'
  ) {
    return serializeTabularTarget(targetId, rows, dialect);
  }
  return serializeSchemaTarget(
    targetId,
    'FinancialLedgerEntry',
    inferSchemaFromObject(rows[0] ?? {}),
    dialect
  );
}

export interface ApiEndpointIR {
  name: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  bodyJson: Record<string, unknown> | null;
}

export function parseApiSource(sourceId: string, raw: string): ApiEndpointIR[] {
  const trimmed = raw.trim();
  if (sourceId === 'curl-command') {
    const method = /-X\s+([A-Z]+)/i.exec(trimmed)?.[1]?.toUpperCase() || 'GET';
    const url = /['"]?(https?:\/\/[^\s'"]+)['"]?/.exec(trimmed)?.[1] || 'https://api.example.com/v1/resource';
    const headers: Record<string, string> = {};
    const hdrRx = /-H\s+['"]([^'"]+)['"]/g;
    let hm: RegExpExecArray | null;
    while ((hm = hdrRx.exec(trimmed)) !== null) {
      const idx = hm[1]!.indexOf(':');
      if (idx > 0) headers[hm[1]!.slice(0, idx).trim()] = hm[1]!.slice(idx + 1).trim();
    }
    const bodyMatch = /(?:-d|--data-raw|--data)\s+['"]([\s\S]*?)['"]/.exec(trimmed);
    let bodyJson: Record<string, unknown> | null = null;
    if (bodyMatch?.[1]) {
      try {
        bodyJson = JSON.parse(bodyMatch[1]) as Record<string, unknown>;
      } catch {
        bodyJson = { rawPayload: bodyMatch[1] };
      }
    }
    return [{ name: 'executeCurlRequest', method, url, headers, bodyJson }];
  }

  if (sourceId === 'graphql-sdl') {
    const typeM = /type\s+([A-Za-z0-9_]+)\s*\{([^}]+)\}/.exec(trimmed);
    const bodyJson: Record<string, unknown> = {};
    for (const line of (typeM?.[2] ?? '').split(/\r?\n/)) {
      const f = /^\s*([a-zA-Z0-9_]+)\s*:/.exec(line);
      if (f?.[1]) bodyJson[f[1]] = 'string';
    }
    return [
      {
        name: `query${typeM?.[1] ?? 'Resource'}`,
        method: 'POST',
        url: 'https://api.example.com/graphql',
        headers: { 'Content-Type': 'application/json' },
        bodyJson,
      },
    ];
  }

  if (sourceId === 'openapi-31-yaml') {
    const url = /url:\s*(\S+)/.exec(trimmed)?.[1] || 'https://api.example.com/v1';
    const path = /\n\s{2}(\/[^\s:]+):/.exec(trimmed)?.[1] || '/resource';
    const op = /operationId:\s*(\S+)/.exec(trimmed)?.[1] || 'invokeEndpoint';
    return [
      {
        name: op,
        method: 'POST',
        url: `${url.replace(/\/$/, '')}${path}`,
        headers: { 'Content-Type': 'application/json' },
        bodyJson: { id: 'example-001' },
      },
    ];
  }

  try {
    const json = JSON.parse(trimmed) as Record<string, unknown>;
    if (sourceId === 'har-12-archive') {
      const entries = (json.log as { entries?: Array<{ request?: Record<string, unknown> }> })?.entries ?? [];
      return entries.slice(0, 12).map((e, idx) => {
        const req = e.request ?? {};
        const hdrs: Record<string, string> = {};
        for (const h of (req.headers as Array<{ name: string; value: string }>) ?? []) {
          hdrs[h.name] = h.value;
        }
        let bodyJson: Record<string, unknown> | null = null;
        const postText = (req.postData as { text?: string })?.text;
        if (postText) {
          try {
            bodyJson = JSON.parse(postText) as Record<string, unknown>;
          } catch {
            bodyJson = { raw: postText };
          }
        }
        return {
          name: `harRequest${idx + 1}`,
          method: String(req.method ?? 'GET'),
          url: String(req.url ?? 'https://api.example.com'),
          headers: hdrs,
          bodyJson,
        };
      });
    }

    if (sourceId === 'postman-v21') {
      const items = (json.item as Array<{ name?: string; request?: Record<string, unknown> }>) ?? [];
      return items.map((it, idx) => {
        const req = it.request ?? {};
        const urlObj = req.url as { raw?: string } | string | undefined;
        const url = typeof urlObj === 'string' ? urlObj : urlObj?.raw ?? 'https://api.example.com';
        let bodyJson: Record<string, unknown> | null = null;
        const rawBody = (req.body as { raw?: string })?.raw;
        if (rawBody) {
          try {
            bodyJson = JSON.parse(rawBody) as Record<string, unknown>;
          } catch {
            bodyJson = { raw: rawBody };
          }
        }
        return {
          name: (it.name ?? `request${idx + 1}`).replace(/[^a-zA-Z0-9]/g, ''),
          method: String(req.method ?? 'GET'),
          url,
          headers: { 'Content-Type': 'application/json' },
          bodyJson,
        };
      });
    }

    // openapi-31-json
    const baseUrl = ((json.servers as Array<{ url?: string }>)?.[0]?.url ?? 'https://api.example.com').replace(/\/$/, '');
    const paths = (json.paths as Record<string, Record<string, Record<string, unknown>>>) ?? {};
    const out: ApiEndpointIR[] = [];
    for (const [p, methods] of Object.entries(paths)) {
      for (const [m, op] of Object.entries(methods)) {
        out.push({
          name: String(op.operationId ?? `${m}${p.replace(/[^a-zA-Z0-9]/g, '')}`),
          method: m.toUpperCase(),
          url: `${baseUrl}${p}`,
          headers: { 'Content-Type': 'application/json' },
          bodyJson: m.toLowerCase() === 'get' ? null : { payload: 'sample' },
        });
      }
    }
    return out.length > 0 ? out : [{ name: 'apiCall', method: 'GET', url: baseUrl, headers: {}, bodyJson: null }];
  } catch {
    return [{ name: 'apiFallback', method: 'GET', url: 'https://api.example.com', headers: {}, bodyJson: null }];
  }
}

export function serializeApiTarget(targetId: string, endpoints: ApiEndpointIR[]): string {
  const first = endpoints[0] ?? {
    name: 'requestApi',
    method: 'GET',
    url: 'https://api.example.com',
    headers: {},
    bodyJson: null,
  };

  if (targetId === 'typescript-fetch-sdk') {
    return endpoints
      .map(
        (ep) =>
          `export async function ${ep.name}(${ep.bodyJson ? 'payload: Record<string, unknown>, ' : ''}token?: string): Promise<unknown> {\n  const res = await fetch('${ep.url}', {\n    method: '${ep.method}',\n    headers: {\n      'Content-Type': 'application/json',\n      ...(token ? { Authorization: \`Bearer \${token}\` } : {}),\n    },${ep.bodyJson ? '\n    body: JSON.stringify(payload),' : ''}\n  });\n  if (!res.ok) throw new Error(\`HTTP \${res.status}\`);\n  return res.json();\n}`
      )
      .join('\n\n');
  }

  if (targetId === 'zod-iosdk-client') {
    const schemaFields = Object.keys(first.bodyJson ?? { id: '1' })
      .map((k) => `  ${k}: z.unknown(),`)
      .join('\n');
    return `import { z } from 'zod';\n\nexport const RequestSchema = z.object({\n${schemaFields}\n});\n\nexport async function ${first.name}(input: z.infer<typeof RequestSchema>) {\n  const body = RequestSchema.parse(input);\n  const res = await fetch('${first.url}', { method: '${first.method}', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });\n  return res.json();\n}`;
  }

  if (targetId === 'python-httpx-sdk') {
    return `import httpx\n\ndef ${first.name}(client: httpx.Client, payload: dict | None = None) -> dict:\n    resp = client.request("${first.method}", "${first.url}", json=payload)\n    resp.raise_for_status()\n    return resp.json()`;
  }

  if (targetId === 'go-nethttp-client') {
    return `package sdk\n\nimport (\n\t"bytes"\n\t"net/http"\n)\n\nfunc ${first.name.charAt(0).toUpperCase() + first.name.slice(1)}(client *http.Client, body []byte) (*http.Response, error) {\n\treq, err := http.NewRequest("${first.method}", "${first.url}", bytes.NewReader(body))\n\tif err != nil {\n\t\treturn nil, err\n\t}\n\treq.Header.Set("Content-Type", "application/json")\n\treturn client.Do(req)\n}`;
  }

  if (targetId === 'rust-reqwest-client') {
    return `use reqwest::Client;\nuse serde_json::Value;\n\npub async fn ${first.name}(client: &Client, payload: &Value) -> Result<Value, reqwest::Error> {\n    client\n        .request(reqwest::Method::${first.method}, "${first.url}")\n        .json(payload)\n        .send()\n        .await?\n        .json::<Value>()\n        .await\n}`;
  }

  if (targetId === 'openapi-31-json') {
    const paths: Record<string, unknown> = {};
    for (const ep of endpoints) {
      let pathKey = '/';
      try {
        pathKey = new URL(ep.url).pathname || '/';
      } catch {
        pathKey = '/resource';
      }
      paths[pathKey] = {
        [ep.method.toLowerCase()]: {
          operationId: ep.name,
          responses: { '200': { description: 'OK' } },
        },
      };
    }
    return JSON.stringify(
      { openapi: '3.1.0', info: { title: 'Synthesized API', version: '1.0.0' }, paths },
      null,
      2
    );
  }

  if (targetId === 'curl-command') {
    return endpoints
      .map(
        (ep) =>
          `curl -X ${ep.method} '${ep.url}' \\\n  -H 'Content-Type: application/json'${
            ep.bodyJson ? ` \\\n  -d '${JSON.stringify(ep.bodyJson)}'` : ''
          }`
      )
      .join('\n\n');
  }

  if (targetId === 'playwright-api-spec') {
    return `import { test, expect } from '@playwright/test';\n\ntest('${first.name} contract', async ({ request }) => {\n  const res = await request.${first.method.toLowerCase()}('${first.url}'${
      first.bodyJson ? `, { data: ${JSON.stringify(first.bodyJson)} }` : ''
    });\n  expect(res.ok()).toBeTruthy();\n});`;
  }

  if (targetId === 'k6-load-test') {
    return `import http from 'k6/http';\nimport { check } from 'k6';\n\nexport const options = { vus: 10, duration: '30s' };\nexport default function () {\n  const res = http.request('${first.method}', '${first.url}', ${
      first.bodyJson ? `JSON.stringify(${JSON.stringify(first.bodyJson)})` : 'null'
    }, { headers: { 'Content-Type': 'application/json' } });\n  check(res, { 'status is 2xx': (r) => r.status >= 200 && r.status < 300 });\n}`;
  }

  // hurl-runbook
  return `${first.method} ${first.url}\nContent-Type: application/json\n${
    first.bodyJson ? `${JSON.stringify(first.bodyJson, null, 2)}\n` : ''
  }HTTP 200`;
}

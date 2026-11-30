import { describe, expect, it } from 'vitest';
import {
  evaluateAndScrubForAssimilation,
  scrubSensitiveText,
  scrubStructuredValue,
} from '../../src/lib/pii-scrubber';
import {
  buildZipArchive,
  buildZipArchiveDeflate,
  crc32,
} from '../../src/lib/zip-writer';

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const readAll = async (): Promise<Uint8Array> => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  };

  const chunk = new Uint8Array(new ArrayBuffer(compressed.byteLength));
  chunk.set(compressed);
  const [, out] = await Promise.all([
    writer.write(chunk).then(() => writer.close()),
    readAll(),
  ]);
  return out;
}

interface ParsedZipEntry {
  name: string;
  localFlags: number;
  localMethod: number;
  localCrc: number;
  localCompressedSize: number;
  localUncompressedSize: number;
  cdMethod: number;
  cdFlags: number;
  cdCrc: number;
  cdCompressedSize: number;
  cdUncompressedSize: number;
  payload: Uint8Array;
}

function parseZipEntries(zip: Uint8Array): ParsedZipEntry[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder();

  const eocdOffset = zip.length - 22;
  expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
  const entryCount = view.getUint16(eocdOffset + 8, true);
  const cdStart = view.getUint32(eocdOffset + 16, true);

  const results: ParsedZipEntry[] = [];
  let cdCursor = cdStart;

  for (let i = 0; i < entryCount; i++) {
    expect(view.getUint32(cdCursor, true)).toBe(0x02014b50);
    const cdFlags = view.getUint16(cdCursor + 8, true);
    const cdMethod = view.getUint16(cdCursor + 10, true);
    const cdCrc = view.getUint32(cdCursor + 16, true);
    const cdCompressedSize = view.getUint32(cdCursor + 20, true);
    const cdUncompressedSize = view.getUint32(cdCursor + 24, true);
    const cdNameLen = view.getUint16(cdCursor + 28, true);
    const cdExtraLen = view.getUint16(cdCursor + 30, true);
    const cdCommentLen = view.getUint16(cdCursor + 32, true);
    const localOffset = view.getUint32(cdCursor + 42, true);
    const cdName = decoder.decode(
      zip.subarray(cdCursor + 46, cdCursor + 46 + cdNameLen)
    );
    cdCursor += 46 + cdNameLen + cdExtraLen + cdCommentLen;

    expect(view.getUint32(localOffset, true)).toBe(0x04034b50);
    const localFlags = view.getUint16(localOffset + 6, true);
    const localMethod = view.getUint16(localOffset + 8, true);
    const localCrc = view.getUint32(localOffset + 14, true);
    const localCompressedSize = view.getUint32(localOffset + 18, true);
    const localUncompressedSize = view.getUint32(localOffset + 22, true);
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const localName = decoder.decode(
      zip.subarray(localOffset + 30, localOffset + 30 + localNameLen)
    );
    expect(localName).toBe(cdName);

    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const payload = zip.subarray(dataStart, dataStart + localCompressedSize);

    results.push({
      name: localName,
      localFlags,
      localMethod,
      localCrc,
      localCompressedSize,
      localUncompressedSize,
      cdMethod,
      cdFlags,
      cdCrc,
      cdCompressedSize,
      cdUncompressedSize,
      payload,
    });
  }

  return results;
}

describe('PII/Secret Scrubber V2 & redactionBreakdown', () => {
  it('redacts PEM/SSH private key blocks with [REDACTED_PRIVATE_KEY]', () => {
    const sample = [
      'deploy_config:',
      '-----BEGIN OPENSSH PRIVATE KEY-----',
      'b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW',
      'QyNTUxOQAAACBTestSyntheticKeyMaterialDoNotUseInProd0000000000000000000',
      '-----END OPENSSH PRIVATE KEY-----',
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEAtSyntheticRsaBlockLineOne1234567890',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');

    const res = scrubSensitiveText(sample);
    expect(res.text).not.toContain('BEGIN OPENSSH PRIVATE KEY');
    expect(res.text).not.toContain('BEGIN RSA PRIVATE KEY');
    expect(res.text).not.toContain('b3BlbnNzaC1rZXktdjE');
    expect(res.text).toContain('[REDACTED_PRIVATE_KEY]');
    expect(res.redactionCount).toBe(2);
    expect(res.redactionBreakdown.private_key).toBe(2);
  });

  it('masks password segments in credentialed DB/broker URIs without mangling non-credentialed URIs', () => {
    const sample = [
      'PG=postgresql://proteus_etl:Sup3rS3cretPass!@db.internal.local:5432/warehouse?sslmode=require',
      'PAIR=mysql://root:MySqlPass99@10.0.0.4:3306/app,mongodb+srv://ingest:MongoSecret42@cluster0.example.net/prod',
      'CACHE=redis://default:RedisAuth77@cache.internal:6379/0',
      'CACHE_TLS=rediss://:EmptyUserSecret@tls-cache.internal:6380/1',
      'BROKER=amqp://guest:RabbitPass88@mq.internal:5672/%2F',
      'SAFE=postgres://localhost:5432/public_docs',
    ].join('\n');

    const res = scrubSensitiveText(sample);
    expect(res.text).toContain('postgresql://proteus_etl:[REDACTED_URI_SECRET]@db.internal.local:5432/warehouse?sslmode=require');
    expect(res.text).toContain('mysql://root:[REDACTED_URI_SECRET]@10.0.0.4:3306/app');
    expect(res.text).toContain('mongodb+srv://ingest:[REDACTED_URI_SECRET]@cluster0.example.net/prod');
    expect(res.text).toContain('redis://default:[REDACTED_URI_SECRET]@cache.internal:6379/0');
    expect(res.text).toContain('rediss://:[REDACTED_URI_SECRET]@tls-cache.internal:6380/1');
    expect(res.text).toContain('amqp://guest:[REDACTED_URI_SECRET]@mq.internal:5672/%2F');
    expect(res.text).toContain('SAFE=postgres://localhost:5432/public_docs');

    for (const secret of ['Sup3rS3cretPass!', 'MySqlPass99', 'MongoSecret42', 'RedisAuth77', 'EmptyUserSecret', 'RabbitPass88']) {
      expect(res.text).not.toContain(secret);
    }
    expect(res.redactionBreakdown.connection_uri).toBe(6);
    expect(res.redactionCount).toBe(6);
  });

  it('redacts OpenAI, Anthropic, GCP, GitLab PATs and Slack webhooks and populates redactionBreakdown', () => {
    const gcpKey = 'AIza' + 'SySyntheticTestKey0123456789abcdef12'; // 39 chars
    const sample = [
      'openai_key=sk-proj-SyntheticOpenAIProjKey1234567890',
      'anthropic_api_key=sk-ant-api03-SyntheticAnthropicKey9876543210',
      `gcp=${gcpKey}`,
      'gitlab=glpat-SyntheticGitLabPat123456',
      'slack=https://hooks.slack.com/services/T00000000/B00000000/SyntheticWebhookToken99',
    ].join('\n');

    const res = scrubSensitiveText(sample);
    expect(res.text).not.toContain('sk-proj-SyntheticOpenAIProjKey1234567890');
    expect(res.text).not.toContain('sk-ant-api03-SyntheticAnthropicKey9876543210');
    expect(res.text).not.toContain(gcpKey);
    expect(res.text).not.toContain('glpat-SyntheticGitLabPat123456');
    expect(res.text).not.toContain('hooks.slack.com/services/');
    expect(res.redactionBreakdown.api_secret).toBe(4);
    expect(res.redactionBreakdown.slack_webhook).toBe(1);
    expect(res.redactionCount).toBe(5);
  });

  it('redacts US Medicare MBI & DEA numbers in key-value context and structured JSON', () => {
    const textSample = [
      'mbi=1EG4TE5MK72',
      'mbi: "2C94-TE7-MK31"',
      '"dea_number": "AB1234563"',
      'parcel_id=1EG4TE5MK72', // bare non-MBI/DEA context must not false-positive
    ].join('\n');

    const textRes = scrubSensitiveText(textSample);
    expect(textRes.text).toContain('mbi=[REDACTED_MBI]');
    expect(textRes.text).toContain('mbi: "[REDACTED_MBI]"');
    expect(textRes.text).toContain('"dea_number": "[REDACTED_DEA]"');
    expect(textRes.text).toContain('parcel_id=1EG4TE5MK72');
    expect(textRes.redactionBreakdown.mbi).toBe(2);
    expect(textRes.redactionBreakdown.dea_number).toBe(1);
    expect(textRes.redactionCount).toBe(3);

    const structured = scrubStructuredValue({
      mbi: '1EG4TE5MK72',
      dea_number: 'AB1234563',
      nested: {
        memo: 'backup mbi=1EG4-TE5-MK72',
        token: 'sk-proj-SyntheticStructuredKey123456',
      },
    });
    expect(structured.redactionCount).toBe(4);
    expect(structured.redactionBreakdown['field:mbi']).toBe(1);
    expect(structured.redactionBreakdown['field:dea_number']).toBe(1);
    expect(structured.redactionBreakdown.mbi).toBe(1);
    expect(structured.redactionBreakdown.api_secret).toBe(1);
  });

  it('includes accurate redactionBreakdown on AssimilationDecision for clean and quarantined routes', () => {
    const cleanDecision = evaluateAndScrubForAssimilation({
      toolSlug: 'nginx-access-log-to-clickhouse-ddl',
      assimilationPolicy: 'full_clean',
      rawInput: 'GET /health HTTP/1.1',
      transmutedOutput: JSON.stringify({
        db: 'postgres://etl:SecretPass99@db.example.org:5432/logs',
        openai: 'sk-proj-SyntheticPayloadKey123456789',
      }),
      fieldMappings: [],
      rowCount: 1,
      schemaSignature: 'SIG-11223344',
      sha256: 'a'.repeat(64),
      egressDisabled: false,
    });

    expect(cleanDecision.allowDispatch).toBe(true);
    expect(cleanDecision.redactionCount).toBe(2);
    expect(cleanDecision.redactionBreakdown).toEqual({
      connection_uri: 1,
      api_secret: 1,
    });

    const lockedDecision = evaluateAndScrubForAssimilation({
      toolSlug: 'nginx-access-log-to-clickhouse-ddl',
      assimilationPolicy: 'full_clean',
      rawInput: 'GET /health HTTP/1.1',
      transmutedOutput: 'ok',
      fieldMappings: [],
      rowCount: 1,
      schemaSignature: 'SIG-11223344',
      sha256: 'b'.repeat(64),
      egressDisabled: true,
    });
    expect(lockedDecision.allowDispatch).toBe(false);
    expect(lockedDecision.redactionBreakdown).toEqual({});
  });
});

describe('Client Deflate ZIP Writer (buildZipArchiveDeflate)', () => {
  it('writes method 8 deflated entries with bit-3 clear and round-trips via DecompressionStream', async () => {
    const csvPayload = Array.from(
      { length: 80 },
      (_, idx) => `040A-05-${String(idx).padStart(3, '0')},RS-1D,WARREN_KY,185000`
    ).join('\n');
    const jsonPayload = JSON.stringify(
      Array.from({ length: 40 }, (_, i) => ({
        parcelId: `P-${i}`,
        zoning: 'RS-1D',
        county: 'Warren',
      })),
      null,
      2
    );

    const zip = await buildZipArchiveDeflate([
      { name: 'parcels.csv', content: csvPayload },
      { name: 'nested/records.json', content: jsonPayload },
    ]);

    const parsed = parseZipEntries(zip);
    expect(parsed).toHaveLength(2);

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const expectedEntries = [
      { name: 'parcels.csv', raw: encoder.encode(csvPayload), text: csvPayload },
      { name: 'nested/records.json', raw: encoder.encode(jsonPayload), text: jsonPayload },
    ];

    for (let i = 0; i < expectedEntries.length; i++) {
      const got = parsed[i]!;
      const exp = expectedEntries[i]!;

      expect(got.name).toBe(exp.name);
      expect(got.localMethod).toBe(8);
      expect(got.cdMethod).toBe(8);
      // Bit 3 (0x0008) must be clear; UTF-8 flag (0x0800) must be set
      expect(got.localFlags & 0x0008).toBe(0);
      expect(got.cdFlags & 0x0008).toBe(0);
      expect(got.localFlags & 0x0800).toBe(0x0800);

      const expectedCrc = crc32(exp.raw);
      expect(got.localCrc).toBe(expectedCrc);
      expect(got.cdCrc).toBe(expectedCrc);
      expect(got.localUncompressedSize).toBe(exp.raw.length);
      expect(got.cdUncompressedSize).toBe(exp.raw.length);
      expect(got.localCompressedSize).toBeLessThan(exp.raw.length);
      expect(got.cdCompressedSize).toBe(got.localCompressedSize);

      const inflated = await inflateRaw(got.payload);
      expect(crc32(inflated)).toBe(expectedCrc);
      expect(decoder.decode(inflated)).toBe(exp.text);
    }
  });

  it('falls back cleanly to method 0 when compressed payload is larger than raw or CompressionStream is absent', async () => {
    const tinyEntries = [
      { name: 'empty.txt', content: '' },
      { name: 'tiny.txt', content: 'abc' },
    ];

    const fallbackZip = await buildZipArchiveDeflate(tinyEntries);
    const parsedTiny = parseZipEntries(fallbackZip);
    expect(parsedTiny).toHaveLength(2);
    for (const entry of parsedTiny) {
      expect(entry.localMethod).toBe(0);
      expect(entry.cdMethod).toBe(0);
      expect(entry.localCompressedSize).toBe(entry.localUncompressedSize);
    }

    const compressible = [
      { name: 'repeat.txt', content: 'PROTEUS_MATRIX_'.repeat(100) },
    ];
    const OriginalCompressionStream = globalThis.CompressionStream;
    try {
      // Simulate runtime without CompressionStream
      Object.defineProperty(globalThis, 'CompressionStream', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      const noStreamZip = await buildZipArchiveDeflate(compressible);
      const syncZip = buildZipArchive(compressible);
      expect(noStreamZip).toEqual(syncZip);
    } finally {
      Object.defineProperty(globalThis, 'CompressionStream', {
        value: OriginalCompressionStream,
        configurable: true,
        writable: true,
      });
    }
  });
});

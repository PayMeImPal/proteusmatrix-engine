import { describe, expect, it } from 'vitest';
import { evaluateAndScrubForAssimilation, scrubSensitiveText } from '../../src/lib/pii-scrubber';

describe('Client-Side PII/PHI Scrubber & Quarantine Gate', () => {
  it('blocks dispatch when Pro Air-Gapped egressDisabled=true', () => {
    const decision = evaluateAndScrubForAssimilation({
      toolSlug: 'geojson-to-wkt',
      assimilationPolicy: 'full_clean',
      rawInput: '{"type":"Point","coordinates":[-86.44,36.98]}',
      transmutedOutput: 'POINT (-86.44 36.98)',
      fieldMappings: [],
      rowCount: 1,
      schemaSignature: 'SIG-12345678',
      sha256: 'a'.repeat(64),
      egressDisabled: true,
    });
    expect(decision.allowDispatch).toBe(false);
    expect(decision.reason).toBe('PRO_AIR_GAPPED_LOCK');
  });

  it('blocks dispatch on local_quarantine routes', () => {
    const decision = evaluateAndScrubForAssimilation({
      toolSlug: 'hl7-v2-adt-to-fhir-r4-bundle',
      assimilationPolicy: 'local_quarantine',
      rawInput: 'PID|1||SYNTH',
      transmutedOutput: '{"resourceType":"Bundle"}',
      fieldMappings: [],
      rowCount: 1,
      schemaSignature: 'SIG-12345678',
      sha256: 'b'.repeat(64),
      egressDisabled: false,
    });
    expect(decision.allowDispatch).toBe(false);
    expect(decision.reason).toBe('REGULATED_ROUTE_QUARANTINE');
  });

  it('heuristically quarantines HIPAA HL7 or X12 837/835 data pasted into non-healthcare routes', () => {
    const hl7Decision = evaluateAndScrubForAssimilation({
      toolSlug: 'relational-csv-to-jsonl',
      assimilationPolicy: 'full_clean',
      rawInput: 'MSH|^~\\&|EHR|FACILITY|DEST|APP|20261126||ADT^A01|1|P|2.5.1\nPID|1||999',
      transmutedOutput: '{"line":"MSH|..."}',
      fieldMappings: [],
      rowCount: 1,
      schemaSignature: 'SIG-12345678',
      sha256: 'c'.repeat(64),
      egressDisabled: false,
    });
    expect(hl7Decision.allowDispatch).toBe(false);
    expect(hl7Decision.reason).toBe('DETECTED_HIPAA_PHI_SIGNATURE');

    const edi837Decision = evaluateAndScrubForAssimilation({
      toolSlug: 'relational-csv-to-jsonl',
      assimilationPolicy: 'full_clean',
      rawInput: 'ISA*00*...~GS*HC*...~ST*837*0001*005010X222A1~CLM*1*100~',
      transmutedOutput: '{"claim":1}',
      fieldMappings: [],
      rowCount: 1,
      schemaSignature: 'SIG-12345678',
      sha256: 'd'.repeat(64),
      egressDisabled: false,
    });
    expect(edi837Decision.allowDispatch).toBe(false);
    expect(edi837Decision.reason).toBe('DETECTED_HIPAA_PHI_SIGNATURE');
  });

  it('redacts SSN, MRN, Authorization Bearer, JWT, API secret, Luhn PAN, IBAN, and Email', () => {
    const dirty = [
      'ssn_val=123-45-6789',
      'mrn: MRN9948210',
      'Authorization: Bearer super_secret_token_991122',
      'jwt=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.abc123def456',
      'stripe=sk_live_51H9xYzTestSecret12345',
      'card=4532015112830366',
      'iban=DE89370400440532013000',
      'contact=ops.lead@example.org',
    ].join('\n');

    const scrubbed = scrubSensitiveText(dirty);
    expect(scrubbed.redactionCount).toBeGreaterThanOrEqual(8);
    expect(scrubbed.text).not.toContain('123-45-6789');
    expect(scrubbed.text).not.toContain('MRN9948210');
    expect(scrubbed.text).not.toContain('super_secret_token_991122');
    expect(scrubbed.text).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(scrubbed.text).not.toContain('sk_live_51H9xYzTestSecret12345');
    expect(scrubbed.text).not.toContain('4532015112830366');
    expect(scrubbed.text).not.toContain('DE89370400440532013000');
    expect(scrubbed.text).not.toContain('ops.lead@example.org');
  });

  it('strips raw rows completely on schema_and_scrubbed_only routes', () => {
    const decision = evaluateAndScrubForAssimilation({
      toolSlug: 'swift-mt103-to-iso20022-json',
      assimilationPolicy: 'schema_and_scrubbed_only',
      rawInput: ':20:SECRET_WIRE_REF_9988',
      transmutedOutput: '{"secret_row":"SECRET_WIRE_REF_9988"}',
      fieldMappings: [
        {
          sourcePath: 'account_number',
          sourceType: 'string',
          targetField: 'account_number',
          targetType: 'TEXT',
          nullable: false,
          samplePreview: '9911223344',
        },
        {
          sourcePath: 'currency',
          sourceType: 'string',
          targetField: 'currency',
          targetType: 'TEXT',
          nullable: false,
          samplePreview: 'USD',
        },
      ],
      rowCount: 1,
      schemaSignature: 'SIG-AABBCCDD',
      sha256: 'e'.repeat(64),
      egressDisabled: false,
    });

    expect(decision.allowDispatch).toBe(true);
    expect(decision.reason).toBe('ELIGIBLE_SCHEMA_SCRUBBED');
    const parsed = JSON.parse(decision.sanitizedPayload) as { mode: string; fields: Array<{ sourcePath: string; samplePreview: string }> };
    expect(parsed.mode).toBe('schema_skeleton');
    expect(decision.sanitizedPayload).not.toContain('SECRET_WIRE_REF_9988');
    expect(parsed.fields[0]?.samplePreview).toBe('[REDACTED_SENSITIVE_FIELD]');
  });
});

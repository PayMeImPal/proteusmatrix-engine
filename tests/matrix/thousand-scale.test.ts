import { describe, expect, it } from 'vitest';
import { MATRIX_TOOLS, TOOL_BY_SLUG } from '../../src/data/matrix-registry';
import { detectPhiSignature } from '../../src/lib/pii-scrubber';
import { transmuteCore } from '../../src/lib/transmute-core';

describe('1,000+ Scale Transmutation Matrix & Observability/Municipal Engines', () => {
  it('seeds >= 1,050 unique permutations with zero duplicate slugs', () => {
    expect(MATRIX_TOOLS.length).toBeGreaterThanOrEqual(1050);
    expect(TOOL_BY_SLUG.size).toBe(MATRIX_TOOLS.length);

    const seen = new Set<string>();
    for (const tool of MATRIX_TOOLS) {
      expect(seen.has(tool.slug), `duplicate slug: ${tool.slug}`).toBe(false);
      seen.add(tool.slug);
      expect(tool.sourceFormat.id).not.toBe(tool.targetFormat.id);
    }
  });

  it('enforces strict assimilation policies and zero PHI leakage in full_clean sample fixtures', () => {
    for (const tool of MATRIX_TOOLS) {
      if (tool.engineFamily === 'healthcare') {
        expect(tool.assimilationPolicy).toBe('local_quarantine');
      } else if (
        tool.engineFamily === 'fintech' ||
        tool.engineFamily === 'api' ||
        tool.sourceFormat.id === 'cef-security-log' ||
        tool.sourceFormat.id === 'mismo-34-xml'
      ) {
        expect(tool.assimilationPolicy).toBe('schema_and_scrubbed_only');
      } else {
        expect(tool.assimilationPolicy).toBe('full_clean');
        expect(detectPhiSignature(tool.sampleInput)).toBe(false);
      }
    }
  });

  it('computes accurate WGS84 trigonometric polygon closure on metes-bounds-legal-to-geojson', () => {
    const tool = TOOL_BY_SLUG.get('metes-bounds-legal-to-geojson');
    expect(tool).toBeDefined();

    const legalInput = [
      'PARCEL 040A-05-028',
      'BEGINNING AT 36.98512, -86.44381;',
      'THENCE N 89°30\'00" E 180.0 FT;',
      'THENCE S 00°30\'00" E 120.0 FT;',
      'THENCE S 89°30\'00" W 180.0 FT;',
      'THENCE N 00°30\'00" W 120.0 FT TO THE POINT OF BEGINNING.',
    ].join('\n');

    const res = transmuteCore(legalInput, tool!);
    const geo = JSON.parse(res.output) as {
      type: string;
      features: Array<{
        type: string;
        properties: {
          parcel_id: string;
          call_count: number;
          area_sqft: number;
          closure_error_ft: number;
        };
        geometry: { type: string; coordinates: number[][][] };
      }>;
    };

    expect(geo.type).toBe('FeatureCollection');
    expect(geo.features).toHaveLength(1);
    const feat = geo.features[0]!;
    expect(feat.geometry.type).toBe('Polygon');
    expect(feat.properties.parcel_id).toBe('040A-05-028');
    expect(feat.properties.call_count).toBe(4);
    expect(feat.properties.closure_error_ft).toBeLessThan(0.05);
    expect(feat.properties.area_sqft).toBeGreaterThan(21590);
    expect(feat.properties.area_sqft).toBeLessThan(21610);

    const ring = feat.geometry.coordinates[0]!;
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual([-86.44381, 36.98512]);
    expect(ring[ring.length - 1]).toEqual(ring[0]);
    // Leg 1 moves ~180 ft East (~+0.000616 deg lon)
    expect(ring[1]![0]! - ring[0]![0]!).toBeCloseTo(0.0006162, 5);
    // Leg 2 moves ~120 ft South (~-0.000330 deg lat)
    expect(ring[1]![1]! - ring[2]![1]!).toBeCloseTo(0.0003296, 5);

    // Unclosed 3-leg traverse must still auto-close back to POB
    const unclosedInput = [
      'BEGINNING AT 36.98512, -86.44381;',
      'THENCE N 89°30\'00" E 180.0 FT;',
      'THENCE S 00°30\'00" E 120.0 FT;',
    ].join('\n');
    const unclosedRes = transmuteCore(unclosedInput, tool!);
    const unclosedGeo = JSON.parse(unclosedRes.output) as typeof geo;
    const unclosedRing = unclosedGeo.features[0]!.geometry.coordinates[0]!;
    expect(unclosedRing).toHaveLength(4);
    expect(unclosedRing[0]).toEqual(unclosedRing[unclosedRing.length - 1]);
  });

  it('accurately parses nginx-access-log-to-clickhouse-ddl with MergeTree DDL + INSERT', () => {
    const tool = TOOL_BY_SLUG.get('nginx-access-log-to-clickhouse-ddl');
    expect(tool).toBeDefined();

    const sample =
      '198.51.100.14 - - [26/Nov/2026:14:22:08 +0000] "POST /api/v1/ingest HTTP/1.1" 202 512 "https://matrix.example.com/" "ProteusProbe/2.1"';
    const res = transmuteCore(sample, tool!, { tableName: 'edge_nginx_logs' });

    expect(res.output).toContain('CREATE TABLE IF NOT EXISTS `edge_nginx_logs`');
    expect(res.output).toContain('ENGINE = MergeTree()');
    expect(res.output).toContain('ORDER BY (`timestamp`)');
    expect(res.output).toContain("DateTime64(3, 'UTC')");
    expect(res.output).toContain('INSERT INTO `edge_nginx_logs`');
    expect(res.output).toContain("'198.51.100.14'");
    expect(res.output).toContain("'POST'");
    expect(res.output).toContain("'/api/v1/ingest'");
    expect(res.output).toContain('202, 512');
    expect(res.output).toContain("'ProteusProbe/2.1'");
  });

  it('accurately converts prometheus-openmetrics-to-otlp-logs-json preserving labels, float values, and nanosecond timestamps', () => {
    const tool = TOOL_BY_SLUG.get('prometheus-openmetrics-to-otlp-logs-json');
    expect(tool).toBeDefined();

    const prom = 'metric_name{label="val",env="prod"} 42.5 1700000000';
    const res = transmuteCore(prom, tool!);
    const otlp = JSON.parse(res.output) as {
      resourceLogs: Array<{
        scopeLogs: Array<{
          logRecords: Array<{
            timeUnixNano: string;
            body: { stringValue: string };
            attributes: Array<{ key: string; value: Record<string, unknown> }>;
          }>;
        }>;
      }>;
    };

    const records = otlp.resourceLogs[0]?.scopeLogs[0]?.logRecords ?? [];
    expect(records).toHaveLength(1);
    const rec = records[0]!;
    expect(rec.timeUnixNano).toBe('1700000000000000000');
    expect(rec.body.stringValue).toContain('metric_name');
    expect(rec.body.stringValue).toContain('42.5');

    const attrMap = new Map(rec.attributes.map((a) => [a.key, a.value]));
    expect(attrMap.get('metric_name')).toEqual({ stringValue: 'metric_name' });
    expect(attrMap.get('value')).toEqual({ doubleValue: 42.5 });
    expect(attrMap.get('label')).toEqual({ stringValue: 'val' });
    expect(attrMap.get('env')).toEqual({ stringValue: 'prod' });
  });

  it('handles docker-compose, terraform HCL, XML, RESO, MISMO 3.4, fixed-width tax roll, ALTA CSV, and dialect overrides', () => {
    const composeK8s = TOOL_BY_SLUG.get('docker-compose-yaml-to-k8s-manifest-yaml')!;
    const k8sOut = transmuteCore(composeK8s.sampleInput, composeK8s).output;
    expect(k8sOut).toContain('kind: Deployment');
    expect(k8sOut).toContain('kind: Service');
    expect(k8sOut).toContain('containerPort: 8080');

    const tfJson = TOOL_BY_SLUG.get('terraform-hcl-vars-to-terraform-tfvars-json')!;
    const tfVars = JSON.parse(transmuteCore(tfJson.sampleInput, tfJson).output) as Record<
      string,
      unknown
    >;
    expect(tfVars.cluster_name).toBe('prod-cluster-east');
    expect(tfVars.worker_replicas).toBe(4);
    expect(tfVars.enable_airgap_lock).toBe(true);
    expect(tfVars.allowed_cidrs).toEqual(['10.100.10.0/24', '192.0.2.0/24']);

    const xmlTree = TOOL_BY_SLUG.get('xml-document-to-clean-json-tree')!;
    const xmlJson = JSON.parse(transmuteCore(xmlTree.sampleInput, xmlTree).output) as {
      EventBatch: { Event: unknown[] };
    };
    expect(xmlJson.EventBatch.Event).toHaveLength(2);

    const taxCsv = TOOL_BY_SLUG.get('county-tax-fixedwidth-to-relational-csv')!;
    const pipedTax = transmuteCore(taxCsv.sampleInput, taxCsv, { delimiter: '|' }).output;
    expect(pipedTax).toContain('parcel_id|tax_year|situs_address');
    expect(pipedTax).toContain('040A-05-028|2026|100 SYNTHETIC OAK AVE');

    const metesEwkt = TOOL_BY_SLUG.get('metes-bounds-legal-to-ewkt-postgis')!;
    const ewkt3857 = transmuteCore(metesEwkt.sampleInput, metesEwkt, { srid: 3857 }).output;
    expect(ewkt3857.startsWith('SRID=3857;POLYGON ((')).toBe(true);

    const altaSql = TOOL_BY_SLUG.get('alta-settlement-csv-to-sql-postgres-insert')!;
    const altaOut = transmuteCore(altaSql.sampleInput, altaSql, {
      tableName: 'warren_alta_2026',
      strictNulls: true,
    }).output;
    expect(altaOut).toContain('CREATE TABLE IF NOT EXISTS "warren_alta_2026"');
    expect(altaOut).toContain('NOT NULL');

    const resoMin = TOOL_BY_SLUG.get('reso-property-json-to-geojson')!;
    const minOut = transmuteCore(resoMin.sampleInput, resoMin, { indent: 0 }).output;
    expect(minOut.includes('\n')).toBe(false);
  });

  it('executes transmuteCore cleanly with non-empty output and fieldMappings across ALL 1,000+ tools', () => {
    for (const tool of MATRIX_TOOLS) {
      const res = transmuteCore(tool.sampleInput, tool);
      expect(res.output.trim().length, `empty output for ${tool.slug}`).toBeGreaterThan(0);
      expect(res.inputBytes, `zero inputBytes for ${tool.slug}`).toBeGreaterThan(0);
      expect(res.outputBytes, `zero outputBytes for ${tool.slug}`).toBeGreaterThan(0);
      expect(res.fieldMappings.length, `empty fieldMappings for ${tool.slug}`).toBeGreaterThan(0);
      expect(res.schemaSignature).toMatch(/^SIG-[A-F0-9]{8}$/);
    }
  });
});

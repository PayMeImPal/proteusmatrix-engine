import { describe, expect, it } from 'vitest';
import {
  MATRIX_CATEGORIES,
  MATRIX_TOOLS,
  TOOL_BY_SLUG,
  TOOLS_BY_CATEGORY,
  type MatrixToolSpec,
} from '../../src/data/matrix-registry';
import {
  getCompatibleSwitchers,
  getMegaMenuTree,
  getScenarioPresets,
} from '../../src/lib/navigation-graph';
import { evaluateAndScrubForAssimilation, scrubSensitiveText } from '../../src/lib/pii-scrubber';
import { transmuteCore } from '../../src/lib/transmute-core';

describe('SSR Navigation Graph, Switchers, Downstream Pipes & Scenario Presets', () => {
  it('builds deterministic 3-domain MegaMenuTree covering all subcategories and accurate counts', () => {
    const tree = getMegaMenuTree(8);
    expect(tree).toHaveLength(3);

    let summed = 0;
    for (const domain of tree) {
      expect(domain.id in MATRIX_CATEGORIES).toBe(true);
      expect(domain.totalCount).toBe(TOOLS_BY_CATEGORY[domain.id].length);
      summed += domain.totalCount;

      let subSum = 0;
      for (const sub of domain.subcategories) {
        expect(sub.count).toBeGreaterThan(0);
        expect(sub.tools.length).toBeGreaterThan(0);
        expect(sub.tools.length).toBeLessThanOrEqual(8);
        subSum += sub.count;
        for (const item of sub.tools) {
          expect(TOOL_BY_SLUG.has(item.slug)).toBe(true);
        }
      }
      expect(subSum).toBe(domain.totalCount);
    }
    expect(summed).toBe(MATRIX_TOOLS.length);
  });

  it('computes accurate alternativeSources, alternativeTargets, and downstreamPipes', () => {
    const sampleSlugs = [
      'metes-bounds-legal-to-geojson',
      'nginx-access-log-to-jsonl',
      'csv-coords-to-wkt',
      'hl7-v2-adt-to-fhir-r4-bundle',
      'har-12-archive-to-openapi-31-json',
      'posix-cron-to-k8s-cronjob-yaml',
    ];

    for (const slug of sampleSlugs) {
      const tool = TOOL_BY_SLUG.get(slug);
      expect(tool, `missing tool ${slug}`).toBeDefined();
      const sw = getCompatibleSwitchers(tool!, 14);

      expect(sw.alternativeSources.length).toBeGreaterThan(0);
      expect(sw.alternativeSources.length).toBeLessThanOrEqual(14);
      for (const alt of sw.alternativeSources) {
        const spec = TOOL_BY_SLUG.get(alt.slug)!;
        expect(spec.targetFormat.id).toBe(tool!.targetFormat.id);
        expect(spec.slug).not.toBe(tool!.slug);
      }

      expect(sw.alternativeTargets.length).toBeGreaterThan(0);
      expect(sw.alternativeTargets.length).toBeLessThanOrEqual(14);
      for (const alt of sw.alternativeTargets) {
        const spec = TOOL_BY_SLUG.get(alt.slug)!;
        expect(spec.sourceFormat.id).toBe(tool!.sourceFormat.id);
        expect(spec.slug).not.toBe(tool!.slug);
      }

      expect(sw.downstreamPipes.length).toBeGreaterThan(0);
      expect(sw.downstreamPipes.length).toBeLessThanOrEqual(14);
      for (const pipe of sw.downstreamPipes) {
        const spec = TOOL_BY_SLUG.get(pipe.slug)!;
        expect(spec.sourceFormat.id).toBe(tool!.targetFormat.id);
      }
    }
  });

  it('returns 3 scenario presets per source format and executes all 3 cleanly across every engineFamily', () => {
    // Pick representative tools spanning every sourceFormat across all 9 engineFamilies
    const bySourceAndFamily = new Map<string, MatrixToolSpec>();
    const seenFamilies = new Set<string>();
    for (const tool of MATRIX_TOOLS) {
      const key = `${tool.engineFamily}:${tool.sourceFormat.id}`;
      if (!bySourceAndFamily.has(key)) {
        bySourceAndFamily.set(key, tool);
      }
      seenFamilies.add(tool.engineFamily);
    }

    expect(seenFamilies).toEqual(
      new Set([
        'spatial',
        'tabular',
        'healthcare',
        'fintech',
        'api',
        'schedule',
        'schema',
        'observability',
        'municipal',
      ])
    );

    for (const [, tool] of bySourceAndFamily) {
      const presets = getScenarioPresets(tool);
      expect(presets).toHaveLength(3);
      expect(presets.map((p) => p.id)).toEqual([
        'canonical',
        'stress_edge',
        'pii_redaction_demo',
      ]);

      const piiPreset = presets[2]!;
      if (tool.assimilationPolicy === 'local_quarantine') {
        expect(piiPreset.input).toContain('PAT-SYNTH-999');
        const decision = evaluateAndScrubForAssimilation({
          toolSlug: tool.slug,
          assimilationPolicy: tool.assimilationPolicy,
          rawInput: piiPreset.input,
          transmutedOutput: 'quarantined',
          fieldMappings: [],
          rowCount: 1,
          schemaSignature: 'SIG-00000001',
          sha256: 'a'.repeat(64),
          egressDisabled: false,
        });
        expect(decision.allowDispatch).toBe(false);
        expect(decision.reason).toBe('REGULATED_ROUTE_QUARANTINE');
      } else {
        expect(piiPreset.input).toContain('123-45-6789');
        expect(piiPreset.input).toContain('audit.demo@example.org');
        const scrubbed = scrubSensitiveText(piiPreset.input);
        expect(scrubbed.redactionCount).toBeGreaterThanOrEqual(2);
        expect(scrubbed.text).not.toContain('123-45-6789');
        expect(scrubbed.text).not.toContain('audit.demo@example.org');
      }

      for (const preset of presets) {
        const res = transmuteCore(preset.input, tool);
        expect(res.output.trim().length, `empty output for ${tool.slug} (${preset.id})`).toBeGreaterThan(0);
        expect(res.fieldMappings.length, `empty mappings for ${tool.slug} (${preset.id})`).toBeGreaterThan(0);
        expect(res.schemaSignature).toMatch(/^SIG-[A-F0-9]{8}$/);
      }
    }
  });
});

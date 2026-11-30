import { describe, expect, it } from 'vitest';
import { MATRIX_TOOLS, TOOL_BY_SLUG } from '../../src/data/matrix-registry';
import { transmuteCore } from '../../src/lib/transmute-core';

describe('Matrix Registry & 500+ Transmutation Engines', () => {
  it('seeds >= 500 unique permutations with zero duplicate slugs', () => {
    expect(MATRIX_TOOLS.length).toBeGreaterThanOrEqual(500);
    expect(TOOL_BY_SLUG.size).toBe(MATRIX_TOOLS.length);
  });

  it('enforces local_quarantine on all healthcare HL7/837/835/FHIR routes and schema_and_scrubbed_only on fintech, API, CEF, and MISMO 3.4 routes', () => {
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
      }
    }
  });

  it('executes transmuteCore cleanly across every registered permutation', () => {
    for (const tool of MATRIX_TOOLS) {
      const res = transmuteCore(tool.sampleInput, tool);
      expect(res.output.trim().length, `empty output for ${tool.slug}`).toBeGreaterThan(0);
      expect(res.inputBytes).toBeGreaterThan(0);
      expect(res.outputBytes).toBeGreaterThan(0);
      expect(res.fieldMappings.length, `missing mappings for ${tool.slug}`).toBeGreaterThan(0);
      expect(res.schemaSignature).toMatch(/^SIG-[A-F0-9]{8}$/);
    }
  });
});

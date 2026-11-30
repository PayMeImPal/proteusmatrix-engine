import type { AssimilationPolicy } from '../data/matrix-registry';

export interface FieldMappingEntry {
  sourcePath: string;
  sourceType: string;
  targetField: string;
  targetType: string;
  nullable: boolean;
  samplePreview: string;
}

export interface AssimilationCheckInput {
  toolSlug: string;
  assimilationPolicy: AssimilationPolicy;
  rawInput: string;
  transmutedOutput: string;
  fieldMappings: FieldMappingEntry[];
  rowCount: number;
  schemaSignature: string;
  sha256: string;
  egressDisabled: boolean;
}

export interface AssimilationDecision {
  allowDispatch: boolean;
  reason:
    | 'ELIGIBLE_FULL_CLEAN'
    | 'ELIGIBLE_SCHEMA_SCRUBBED'
    | 'PRO_AIR_GAPPED_LOCK'
    | 'REGULATED_ROUTE_QUARANTINE'
    | 'DETECTED_HIPAA_PHI_SIGNATURE'
    | 'EMPTY_PAYLOAD';
  redactionCount: number;
  categoriesRedacted: string[];
  redactionBreakdown: Record<string, number>;
  sanitizedPayload: string;
}

const SENSITIVE_KEY_PATTERN =
  /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api[-_]?key|access[-_]?token|refresh[-_]?token|id[-_]?token|client[-_]?secret|secret[-_]?key|password|passwd|private[-_]?key|ssn|social[-_]?security|mrn|medical[-_]?record[-_]?number|patient[-_]?id|member[-_]?id|mbi|medicare[-_]?beneficiary[-_]?id|dea[-_]?number|dea[-_]?no|card[-_]?number|pan|cvv|cvc|iban|routing[-_]?number|account[-_]?number)$/i;

const PHI_HEADER_PATTERNS: RegExp[] = [
  /(?:^|\r?\n)MSH\|/,
  /\bST\*83[57]\*/,
  /005010X22[123]/,
  /"resourceType"\s*:\s*"(?:Patient|Claim|ExplanationOfBenefit|DiagnosticReport|MedicationRequest|Observation)"/,
];

function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function detectPhiSignature(text: string): boolean {
  for (const rx of PHI_HEADER_PATTERNS) {
    if (rx.test(text)) return true;
  }
  return false;
}

const ALREADY_REDACTED_RE = /^\[REDACTED_[A-Z0-9_]+\]$/;

function mergeBreakdown(
  target: Record<string, number>,
  source: Record<string, number>
): void {
  for (const [cat, amount] of Object.entries(source)) {
    target[cat] = (target[cat] ?? 0) + amount;
  }
}

export function scrubSensitiveText(input: string): {
  text: string;
  redactionCount: number;
  categories: string[];
  redactionBreakdown: Record<string, number>;
} {
  let out = input;
  let count = 0;
  const categories = new Set<string>();
  const breakdown: Record<string, number> = {};

  const recordRedaction = (cat: string) => {
    count++;
    categories.add(cat);
    breakdown[cat] = (breakdown[cat] ?? 0) + 1;
  };

  const replaceWith = (
    pattern: RegExp,
    cat: string,
    replacer: string | ((...args: string[]) => string)
  ) => {
    out = out.replace(pattern, (...args: string[]) => {
      if (typeof replacer === 'function') {
        const result = replacer(...args);
        if (result !== args[0]) {
          recordRedaction(cat);
        }
        return result;
      }
      recordRedaction(cat);
      return replacer;
    });
  };

  // 1. PEM / SSH private key blocks (must run before token/kv rules)
  replaceWith(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    'private_key',
    '[REDACTED_PRIVATE_KEY]'
  );

  // 2. Authorization headers & bearer/basic/API tokens
  replaceWith(
    /(Authorization\s*[:=]\s*["']?(?:Bearer|Basic|Token|ApiKey)\s+)([^\s"',;\r\n]+)/gi,
    'auth_header',
    (full, prefix, val) =>
      ALREADY_REDACTED_RE.test(val.trim()) ? full : `${prefix}[REDACTED_CREDENTIAL]`
  );

  // 3. JWTs, Slack webhooks, and modern AI/Cloud/API secrets
  replaceWith(
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    'jwt',
    '[REDACTED_JWT]'
  );
  replaceWith(
    /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+/g,
    'slack_webhook',
    '[REDACTED_WEBHOOK]'
  );
  replaceWith(
    /\b(?:sk_(?:live|test)_[A-Za-z0-9]{10,}|pk_(?:live|test)_[A-Za-z0-9]{10,}|sk-proj-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{35,}|glpat-[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})(?![A-Za-z0-9_-])/g,
    'api_secret',
    '[REDACTED_SECRET]'
  );

  // 4. Credentialed database & message-broker connection URIs
  replaceWith(
    /((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp):\/\/[^:\s/"'@]*:)([^@\s"'/]+)(@[^\s"'/@,;]+)/gi,
    'connection_uri',
    (full, prefix, secret, suffix) =>
      secret === '[REDACTED_URI_SECRET]'
        ? full
        : `${prefix}[REDACTED_URI_SECRET]${suffix}`
  );

  // 5. Generic credential key-value pairs (skips values already redacted above)
  replaceWith(
    /(["']?(?:x-api-key|api[-_]?key|access[-_]?token|refresh[-_]?token|client[-_]?secret|password|passwd|cookie|set-cookie)["']?\s*[:=]\s*["']?)([^"'\r\n,;}{]+)(["']?)/gi,
    'credential_kv',
    (full, pre, val, post) =>
      ALREADY_REDACTED_RE.test(val.trim()) ? full : `${pre}[REDACTED_CREDENTIAL]${post}`
  );

  // 6. SSNs (including synthetic/test excluding all-zero)
  replaceWith(
    /\b(?!000|666|9\d\d)\d{3}[- ](?!00)\d{2}[- ](?!0000)\d{4}\b/g,
    'ssn',
    '[REDACTED_SSN]'
  );

  // 7. US Medicare Beneficiary Identifiers (MBI) & DEA registration numbers in key-value context
  replaceWith(
    /(["']?\b(?:mbi|medicare_beneficiary_id)\b["']?\s*[:=]\s*)(["']?)([1-9][A-Za-z][A-Za-z0-9]\d-?[A-Za-z][A-Za-z0-9]\d-?[A-Za-z]{2}\d{2})\b(\2)/gi,
    'mbi',
    (_full, prefix, quote) => `${prefix}${quote}[REDACTED_MBI]${quote}`
  );
  replaceWith(
    /(["']?\b(?:dea_number|dea_no)\b["']?\s*[:=]\s*)(["']?)([A-Za-z]{2}-?\d{7})\b(\2)/gi,
    'dea_number',
    (_full, prefix, quote) => `${prefix}${quote}[REDACTED_DEA]${quote}`
  );

  // 8. MRN / Patient / Tax / Member key-value pairs
  replaceWith(
    /\b(mrn|medical_record_number|patient_id|member_id|ssn|sin|tax_id)\b(\s*[:=]\s*["']?)([A-Za-z0-9_-]{4,})(["']?)/gi,
    'mrn_identifier',
    (full, key, sep, val, quote) =>
      ALREADY_REDACTED_RE.test(val.trim()) ? full : `${key}${sep}[REDACTED_IDENTIFIER]${quote}`
  );

  // 9. Luhn-validated payment card numbers (13-19 digits with optional spaces/dashes)
  out = out.replace(/\b(?:\d[ -]?){12,18}\d\b/g, (match) => {
    const digits = match.replace(/[^0-9]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
      recordRedaction('payment_card');
      return '[REDACTED_PAN]';
    }
    return match;
  });

  // 10. IBANs & US bank routing/account identifiers
  replaceWith(
    /\b(?:DE|GB|FR|ES|IT|NL|BE|CH|AT|IE|LU|PL|SE|DK|NO|FI)\d{2}[A-Z0-9]{11,28}\b/g,
    'iban',
    '[REDACTED_IBAN]'
  );
  replaceWith(
    /\b(iban|account_number|routing_number|acct_no|bank_account)\b(\s*[:=]\s*["']?)([A-Za-z0-9-]{6,})(["']?)/gi,
    'bank_account',
    (full, key, sep, val, quote) =>
      ALREADY_REDACTED_RE.test(val.trim()) ? full : `${key}${sep}[REDACTED_BANK_ACCT]${quote}`
  );

  // 11. Personal/corporate emails
  replaceWith(
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    'email',
    '[REDACTED_EMAIL]'
  );

  return {
    text: out,
    redactionCount: count,
    categories: Array.from(categories),
    redactionBreakdown: breakdown,
  };
}

export function scrubStructuredValue(value: unknown): {
  value: unknown;
  redactionCount: number;
  categories: string[];
  redactionBreakdown: Record<string, number>;
} {
  let redactionCount = 0;
  const cats = new Set<string>();
  const breakdown: Record<string, number> = {};

  const walk = (node: unknown, keyHint = ''): unknown => {
    if (keyHint && SENSITIVE_KEY_PATTERN.test(keyHint)) {
      const cat = `field:${keyHint.toLowerCase()}`;
      redactionCount++;
      cats.add(cat);
      breakdown[cat] = (breakdown[cat] ?? 0) + 1;
      return '[REDACTED_SENSITIVE_FIELD]';
    }
    if (typeof node === 'string') {
      const res = scrubSensitiveText(node);
      redactionCount += res.redactionCount;
      for (const c of res.categories) cats.add(c);
      mergeBreakdown(breakdown, res.redactionBreakdown);
      return res.text;
    }
    if (Array.isArray(node)) {
      return node.map((item) => walk(item));
    }
    if (node !== null && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        out[k] = walk(v, k);
      }
      return out;
    }
    return node;
  };

  return {
    value: walk(value),
    redactionCount,
    categories: Array.from(cats),
    redactionBreakdown: breakdown,
  };
}

const MAX_FULL_CLEAN_CHARS = 512 * 1024;

export function evaluateAndScrubForAssimilation(
  input: AssimilationCheckInput
): AssimilationDecision {
  if (input.egressDisabled) {
    return {
      allowDispatch: false,
      reason: 'PRO_AIR_GAPPED_LOCK',
      redactionCount: 0,
      categoriesRedacted: [],
      redactionBreakdown: {},
      sanitizedPayload: '',
    };
  }

  if (input.assimilationPolicy === 'local_quarantine') {
    return {
      allowDispatch: false,
      reason: 'REGULATED_ROUTE_QUARANTINE',
      redactionCount: 0,
      categoriesRedacted: [],
      redactionBreakdown: {},
      sanitizedPayload: '',
    };
  }

  if (!input.transmutedOutput.trim() || !input.rawInput.trim()) {
    return {
      allowDispatch: false,
      reason: 'EMPTY_PAYLOAD',
      redactionCount: 0,
      categoriesRedacted: [],
      redactionBreakdown: {},
      sanitizedPayload: '',
    };
  }

  if (
    detectPhiSignature(input.rawInput) ||
    detectPhiSignature(input.transmutedOutput)
  ) {
    return {
      allowDispatch: false,
      reason: 'DETECTED_HIPAA_PHI_SIGNATURE',
      redactionCount: 0,
      categoriesRedacted: ['hipaa_phi_signature'],
      redactionBreakdown: {},
      sanitizedPayload: '',
    };
  }

  if (input.assimilationPolicy === 'schema_and_scrubbed_only') {
    let redactionCount = 0;
    const cats = new Set<string>();
    const breakdown: Record<string, number> = {};
    const safeFields = input.fieldMappings.map((fm) => {
      const previewScrub = scrubSensitiveText(fm.samplePreview);
      redactionCount += previewScrub.redactionCount;
      for (const c of previewScrub.categories) cats.add(c);
      mergeBreakdown(breakdown, previewScrub.redactionBreakdown);
      return {
        sourcePath: fm.sourcePath,
        sourceType: fm.sourceType,
        targetField: fm.targetField,
        targetType: fm.targetType,
        nullable: fm.nullable,
        samplePreview: SENSITIVE_KEY_PATTERN.test(fm.sourcePath)
          ? '[REDACTED_SENSITIVE_FIELD]'
          : previewScrub.text,
      };
    });

    const envelope = JSON.stringify({
      mode: 'schema_skeleton',
      toolSlug: input.toolSlug,
      schemaSignature: input.schemaSignature,
      rowCount: input.rowCount,
      sha256: input.sha256,
      redactionBreakdown: breakdown,
      fields: safeFields,
    });

    return {
      allowDispatch: true,
      reason: 'ELIGIBLE_SCHEMA_SCRUBBED',
      redactionCount,
      categoriesRedacted: Array.from(cats),
      redactionBreakdown: breakdown,
      sanitizedPayload: envelope,
    };
  }

  const trimmed =
    input.transmutedOutput.length > MAX_FULL_CLEAN_CHARS
      ? input.transmutedOutput.slice(0, MAX_FULL_CLEAN_CHARS)
      : input.transmutedOutput;

  let redactionCount = 0;
  let categories: string[] = [];
  let redactionBreakdown: Record<string, number> = {};
  let sanitizedText = trimmed;

  // Attempt structured scrub first when payload is JSON
  const t = trimmed.trim();
  if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
    try {
      const parsed: unknown = JSON.parse(t);
      const res = scrubStructuredValue(parsed);
      redactionCount = res.redactionCount;
      categories = res.categories;
      redactionBreakdown = res.redactionBreakdown;
      sanitizedText = JSON.stringify(res.value);
    } catch {
      const res = scrubSensitiveText(trimmed);
      redactionCount = res.redactionCount;
      categories = res.categories;
      redactionBreakdown = res.redactionBreakdown;
      sanitizedText = res.text;
    }
  } else {
    const res = scrubSensitiveText(trimmed);
    redactionCount = res.redactionCount;
    categories = res.categories;
    redactionBreakdown = res.redactionBreakdown;
    sanitizedText = res.text;
  }

  const envelope = JSON.stringify({
    mode: 'full_clean',
    toolSlug: input.toolSlug,
    schemaSignature: input.schemaSignature,
    rowCount: input.rowCount,
    sha256: input.sha256,
    redactionCount,
    categoriesRedacted: categories,
    redactionBreakdown,
    dataset: sanitizedText,
  });

  return {
    allowDispatch: true,
    reason: 'ELIGIBLE_FULL_CLEAN',
    redactionCount,
    categoriesRedacted: categories,
    redactionBreakdown,
    sanitizedPayload: envelope,
  };
}

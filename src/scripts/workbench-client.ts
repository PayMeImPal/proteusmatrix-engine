import type { DialectConfig } from '../data/matrix-registry';
import type { WorkerInboundMessage, WorkerOutboundMessage, WorkerToolDescriptor } from '../workers/transmute.worker';
import {
  isEnginePinned,
  readProState,
  recordRecentEngine,
  togglePinnedEngine,
} from './shell-client';

interface ScenarioPresetLite {
  id: string;
  label: string;
  badge: string;
  description: string;
  input: string;
}

interface AnalyzePayloadResponse {
  ok?: boolean;
  rawBytes?: number;
  shannonEntropy?: number;
  theoreticalMinBytes?: number;
  printableAsciiPct?: number;
  gzipBytes?: number;
  deflateBytes?: number;
  gzipRatioPct?: number;
  deflateRatioPct?: number;
  detectedFormats?: Array<{
    formatId: string;
    label: string;
    confidencePct: number;
    reason: string;
  }>;
  anomalies?: Array<{
    severity: 'ok' | 'info' | 'warn';
    code: string;
    detail: string;
  }>;
  recommendedChains?: Array<{
    title: string;
    rationale: string;
    hops: Array<{ slug: string; shortTitle: string; policy: string }>;
  }>;
  error?: string;
}

const PIPED_STORAGE_KEY = 'proteus_piped_payload_v1';

const LINE_HEIGHT = 20;
const VIRTUAL_THRESHOLD_LINES = 2500;

interface VirtualBufferController {
  setLines(lines: string[]): void;
  getLineCount(): number;
}

function createVirtualViewport(
  container: HTMLElement,
  spacer: HTMLElement,
  sliceEl: HTMLElement
): VirtualBufferController {
  let lines: string[] = [];

  const render = () => {
    const height = container.clientHeight || 360;
    const scrollTop = container.scrollTop;
    const startIdx = Math.max(0, Math.floor(scrollTop / LINE_HEIGHT) - 8);
    const visibleRows = Math.ceil(height / LINE_HEIGHT) + 18;
    const endIdx = Math.min(lines.length, startIdx + visibleRows);

    spacer.style.height = `${Math.max(height, lines.length * LINE_HEIGHT)}px`;
    sliceEl.style.transform = `translateY(${startIdx * LINE_HEIGHT}px)`;

    const frag = document.createDocumentFragment();
    for (let i = startIdx; i < endIdx; i++) {
      const row = document.createElement('div');
      row.className = 'virtual-line';
      const gutter = document.createElement('span');
      gutter.className = 'virtual-gutter';
      gutter.textContent = String(i + 1);
      const code = document.createElement('span');
      code.textContent = lines[i] ?? '';
      row.appendChild(gutter);
      row.appendChild(code);
      frag.appendChild(row);
    }
    sliceEl.innerHTML = '';
    sliceEl.appendChild(frag);
  };

  let rafPending = false;
  container.addEventListener(
    'scroll',
    () => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        render();
      });
    },
    { passive: true }
  );

  return {
    setLines(nextLines: string[]) {
      lines = nextLines;
      container.scrollTop = 0;
      render();
    },
    getLineCount() {
      return lines.length;
    },
  };
}

function initWorkbench(): void {
  const root = document.getElementById('transmutation-workbench');
  if (!root) return;

  const toolRaw = root.getAttribute('data-tool');
  if (!toolRaw) return;
  const tool = JSON.parse(toolRaw) as WorkerToolDescriptor & {
    shortTitle?: string;
    sampleInput: string;
    initialOutput?: string;
  };
  const toolShortTitle = tool.shortTitle ?? tool.slug;

  const presetsRaw = root.getAttribute('data-presets');
  const presetsList: ScenarioPresetLite[] = presetsRaw
    ? (JSON.parse(presetsRaw) as ScenarioPresetLite[])
    : [];

  const textarea = document.getElementById('wb-source-textarea') as HTMLTextAreaElement | null;
  const srcVirtualEl = document.getElementById('wb-source-virtual');
  const srcSpacerEl = document.getElementById('wb-source-spacer');
  const srcSliceEl = document.getElementById('wb-source-slice');

  const outVirtualEl = document.getElementById('wb-output-virtual');
  const outSpacerEl = document.getElementById('wb-output-spacer');
  const outSliceEl = document.getElementById('wb-output-slice');

  const inputStatsEl = document.getElementById('wb-input-stats');
  const parseMsEl = document.getElementById('wb-parse-ms');
  const deltaPctEl = document.getElementById('wb-delta-pct');
  const rowCountEl = document.getElementById('wb-row-count');
  const shaEl = document.getElementById('wb-sha256');
  const computeEl = document.getElementById('wb-compute-state');
  const astSigEl = document.getElementById('wb-ast-sig');
  const astCountEl = document.getElementById('wb-ast-count');
  const astRedactEl = document.getElementById('wb-ast-redactions');
  const astTbodyEl = document.getElementById('wb-ast-tbody');
  const bulkStatusEl = document.getElementById('wb-bulk-status');

  const meterSrcValEl = document.getElementById('wb-meter-src-val');
  const meterSrcBarEl = document.getElementById('wb-meter-src-bar');
  const meterTgtValEl = document.getElementById('wb-meter-tgt-val');
  const meterTgtBarEl = document.getElementById('wb-meter-tgt-bar');
  const meterGzipValEl = document.getElementById('wb-meter-gzip-val');
  const meterGzipBarEl = document.getElementById('wb-meter-gzip-bar');
  const panelOutputEl = document.getElementById('panel-output');

  const dialectTableInput = document.getElementById('wb-dialect-table') as HTMLInputElement | null;
  const dialectSridSelect = document.getElementById('wb-dialect-srid') as HTMLSelectElement | null;
  const dialectDelimSelect = document.getElementById('wb-dialect-delim') as HTMLSelectElement | null;
  const dialectIndentSelect = document.getElementById('wb-dialect-indent') as HTMLSelectElement | null;
  const dialectStrictBtn = document.getElementById('wb-dialect-strict-nulls') as HTMLButtonElement | null;

  const auditPolicyEl = document.getElementById('wb-audit-policy');
  const auditReasonEl = document.getElementById('wb-audit-reason');
  const auditRedactionsEl = document.getElementById('wb-audit-redactions');
  const auditCategoriesEl = document.getElementById('wb-audit-categories');
  const auditPreviewEl = document.getElementById('wb-audit-preview') as HTMLTextAreaElement | null;

  const diagBtn = document.getElementById('wb-btn-edge-scan') as HTMLButtonElement | null;
  const diagStatusEl = document.getElementById('wb-diag-status');
  const diagEntropyEl = document.getElementById('wb-diag-entropy');
  const diagEntropyBarEl = document.getElementById('wb-diag-entropy-bar');
  const diagTheoMinEl = document.getElementById('wb-diag-theo-min');
  const diagAsciiEl = document.getElementById('wb-diag-ascii');
  const diagGzipEl = document.getElementById('wb-diag-gzip');
  const diagGzipBarEl = document.getElementById('wb-diag-gzip-bar');
  const diagDeflateEl = document.getElementById('wb-diag-deflate');
  const diagDeflateBarEl = document.getElementById('wb-diag-deflate-bar');
  const diagGrammarsEl = document.getElementById('wb-diag-grammars');
  const diagAnomaliesEl = document.getElementById('wb-diag-anomalies');
  const diagChainsEl = document.getElementById('wb-diag-chains');

  if (
    !textarea ||
    !srcVirtualEl ||
    !srcSpacerEl ||
    !srcSliceEl ||
    !outVirtualEl ||
    !outSpacerEl ||
    !outSliceEl
  ) {
    return;
  }

  const srcVirtual = createVirtualViewport(srcVirtualEl, srcSpacerEl, srcSliceEl);
  const outVirtual = createVirtualViewport(outVirtualEl, outSpacerEl, outSliceEl);

  let fullSourceText = textarea.value;
  let fullOutputText = tool.initialOutput ?? '';
  let jobCounter = 0;
  let worker: Worker | null = null;
  let animFrameId: number | null = null;
  let lastParseMs = parseFloat(parseMsEl?.textContent ?? '0') || 0;
  let lastDeltaPct = parseFloat(deltaPctEl?.textContent ?? '0') || 0;
  let lastRowCount = parseInt(rowCountEl?.textContent ?? '0', 10) || 0;

  // Record visit to recent history (localStorage)
  recordRecentEngine({
    slug: tool.slug,
    shortTitle: toolShortTitle,
    policy: tool.assimilationPolicy,
  });

  // Sync [★ PIN] button with RECENT / PINS menu
  const pinBtn = document.getElementById('wb-btn-pin');
  const syncPinButton = () => {
    if (!pinBtn) return;
    const pinned = isEnginePinned(tool.slug);
    pinBtn.setAttribute('aria-pressed', String(pinned));
    pinBtn.textContent = pinned ? '★ PINNED' : '★ PIN';
    pinBtn.style.borderColor = pinned ? 'var(--accent-amber)' : 'var(--border-grid)';
    pinBtn.style.color = pinned ? 'var(--accent-amber)' : 'var(--ink-primary)';
  };
  syncPinButton();
  pinBtn?.addEventListener('click', () => {
    togglePinnedEngine({
      slug: tool.slug,
      shortTitle: toolShortTitle,
      policy: tool.assimilationPolicy,
    });
    syncPinButton();
  });
  document.addEventListener('proteus:pins-changed', syncPinButton);

  const delimMap: Record<string, ',' | '\t' | '|'> = {
    comma: ',',
    tab: '\t',
    pipe: '|',
  };

  const readDialectOverrides = (): DialectConfig => {
    const rawTable = dialectTableInput?.value.trim();
    const sridNum = Number(dialectSridSelect?.value ?? tool.defaultDialect.srid ?? 4326);
    const delimVal = delimMap[dialectDelimSelect?.value ?? 'comma'] ?? ',';
    const indentNum = Number(dialectIndentSelect?.value ?? tool.defaultDialect.indent ?? 2);
    const strictNulls = dialectStrictBtn
      ? dialectStrictBtn.getAttribute('aria-checked') !== 'false'
      : tool.defaultDialect.strictNulls !== false;
    return {
      ...tool.defaultDialect,
      tableName: rawTable || tool.defaultDialect.tableName || 'proteus_records',
      srid: Number.isFinite(sridNum) ? sridNum : 4326,
      delimiter: delimVal,
      indent: Number.isFinite(indentNum) ? indentNum : 2,
      strictNulls,
    };
  };

  const updateComplianceAudit = (
    status: Extract<WorkerOutboundMessage, { type: 'TRANSMUTE_DONE' }>['assimilationStatus']
  ) => {
    const pro = readProState();
    let policyLabel = 'COMMUNITY INDEXED';
    let policyColor = 'var(--accent-amber)';

    if (pro.active || status.reason === 'PRO_AIR_GAPPED_LOCK') {
      policyLabel = 'PRO AIR-GAPPED';
      policyColor = 'var(--accent-emerald)';
    } else if (
      tool.assimilationPolicy === 'local_quarantine' ||
      status.reason === 'REGULATED_ROUTE_QUARANTINE' ||
      status.reason === 'DETECTED_HIPAA_PHI_SIGNATURE'
    ) {
      policyLabel = 'AUTO-QUARANTINED';
      policyColor = 'var(--accent-emerald)';
    } else if (tool.assimilationPolicy === 'schema_and_scrubbed_only') {
      policyLabel = 'SCHEMA-ONLY';
      policyColor = 'var(--accent-amber)';
    }

    if (auditPolicyEl) {
      auditPolicyEl.textContent = policyLabel;
      auditPolicyEl.style.color = policyColor;
    }
    if (auditReasonEl) {
      auditReasonEl.textContent = status.dispatched
        ? `${status.reason} · CLEAN SCHEMA VERIFIED`
        : `${status.reason} · LOCAL ONLY`;
    }
    if (auditRedactionsEl) {
      auditRedactionsEl.textContent = String(status.redactionCount);
    }
    if (auditCategoriesEl) {
      auditCategoriesEl.innerHTML = '';
      const cats = status.categoriesRedacted ?? [];
      if (cats.length === 0) {
        const badge = document.createElement('span');
        badge.className = 'px-1.5 py-0.5 border';
        badge.style.borderColor = 'var(--border-grid)';
        badge.style.color = 'var(--ink-muted)';
        badge.textContent = 'NONE DETECTED';
        auditCategoriesEl.appendChild(badge);
      } else {
        for (const cat of cats) {
          const badge = document.createElement('span');
          badge.className = 'px-1.5 py-0.5 border';
          badge.style.borderColor = 'var(--accent-amber)';
          badge.style.color = 'var(--accent-amber)';
          badge.textContent = cat.toUpperCase();
          auditCategoriesEl.appendChild(badge);
        }
      }
    }
    if (auditPreviewEl) {
      auditPreviewEl.value = status.sanitizedPreview;
    }
  };

  const syncAuditProState = (active: boolean) => {
    if (active) {
      updateComplianceAudit({
        dispatched: false,
        reason: 'PRO_AIR_GAPPED_LOCK',
        redactionCount: 0,
        categoriesRedacted: [],
        sanitizedPreview: '[ZERO EGRESS — QUARANTINE LOCKED]',
      });
    } else if (auditPolicyEl) {
      const basePolicy =
        tool.assimilationPolicy === 'local_quarantine'
          ? 'AUTO-QUARANTINED'
          : tool.assimilationPolicy === 'schema_and_scrubbed_only'
            ? 'SCHEMA-ONLY'
            : 'COMMUNITY INDEXED';
      auditPolicyEl.textContent = basePolicy;
      auditPolicyEl.style.color =
        basePolicy === 'AUTO-QUARANTINED' ? 'var(--accent-emerald)' : 'var(--accent-amber)';
      if (auditReasonEl) {
        auditReasonEl.textContent =
          tool.assimilationPolicy === 'local_quarantine'
            ? 'REGULATED_ROUTE_QUARANTINE · LOCAL ONLY'
            : 'FREE TIER READY · RUN TRANSMUTE TO REFRESH ENVELOPE';
      }
    }
  };

  if (readProState().active) {
    syncAuditProState(true);
  }
  document.addEventListener('proteus:pro-changed', (ev: Event) => {
    const detail = (ev as CustomEvent<{ active?: boolean }>).detail;
    syncAuditProState(Boolean(detail?.active));
  });

  const updateByteMeters = (inBytes: number, outBytes: number, gzipBytes: number) => {
    const maxB = Math.max(1, inBytes, outBytes, gzipBytes);
    const scaleStr = (v: number) => (v <= 0 ? '0' : Math.min(1, Math.max(0.02, v / maxB)).toFixed(3));
    if (meterSrcValEl) meterSrcValEl.textContent = `${inBytes.toLocaleString()} B`;
    if (meterTgtValEl) meterTgtValEl.textContent = `${outBytes.toLocaleString()} B`;
    if (meterGzipValEl) meterGzipValEl.textContent = `~${gzipBytes.toLocaleString()} B`;
    meterSrcBarEl?.style.setProperty('--meter-scale', scaleStr(inBytes));
    meterTgtBarEl?.style.setProperty('--meter-scale', scaleStr(outBytes));
    meterGzipBarEl?.style.setProperty('--meter-scale', scaleStr(gzipBytes));
  };

  const animateCounters = (targetMs: number, targetDelta: number, targetRows: number) => {
    if (animFrameId !== null) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      if (parseMsEl) parseMsEl.textContent = `${targetMs.toFixed(2)} ms`;
      if (deltaPctEl) deltaPctEl.textContent = `${targetDelta > 0 ? `+${targetDelta}` : targetDelta}%`;
      if (rowCountEl) rowCountEl.textContent = String(targetRows);
      lastParseMs = targetMs;
      lastDeltaPct = targetDelta;
      lastRowCount = targetRows;
      return;
    }

    const startMs = lastParseMs;
    const startDelta = lastDeltaPct;
    const startRows = lastRowCount;
    const tStart = performance.now();
    const duration = 220;

    const step = (now: number) => {
      const raw = Math.min(1, (now - tStart) / duration);
      const ease = 1 - Math.pow(1 - raw, 3);
      const curMs = startMs + (targetMs - startMs) * ease;
      const curDelta = Math.round(startDelta + (targetDelta - startDelta) * ease);
      const curRows = Math.round(startRows + (targetRows - startRows) * ease);

      if (parseMsEl) parseMsEl.textContent = `${curMs.toFixed(2)} ms`;
      if (deltaPctEl) deltaPctEl.textContent = `${curDelta > 0 ? `+${curDelta}` : curDelta}%`;
      if (rowCountEl) rowCountEl.textContent = String(curRows);

      if (raw < 1) {
        animFrameId = requestAnimationFrame(step);
      } else {
        animFrameId = null;
        lastParseMs = targetMs;
        lastDeltaPct = targetDelta;
        lastRowCount = targetRows;
      }
    };
    animFrameId = requestAnimationFrame(step);
  };

  const triggerScanlineSweep = () => {
    if (!panelOutputEl) return;
    panelOutputEl.classList.remove('scanline-sweep');
    void panelOutputEl.offsetWidth;
    panelOutputEl.classList.add('scanline-sweep');
  };

  const ensureWorker = (): Worker => {
    if (!worker) {
      worker = new Worker(new URL('../workers/transmute.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (ev: MessageEvent<WorkerOutboundMessage>) => {
        const msg = ev.data;
        if (msg.type === 'TRANSMUTE_DONE') {
          fullOutputText = msg.result.output;
          const outLines = fullOutputText.split('\n');
          outVirtual.setLines(outLines);
          triggerScanlineSweep();

          animateCounters(msg.result.parseTimeMs, msg.result.byteDeltaPct, msg.result.rowCount);
          updateByteMeters(
            msg.result.inputBytes,
            msg.result.outputBytes,
            msg.result.gzipEstimateBytes
          );

          if (shaEl) shaEl.textContent = `${msg.sha256.slice(0, 16)}…`;
          if (astSigEl) astSigEl.textContent = msg.result.schemaSignature;
          if (astCountEl) astCountEl.textContent = String(msg.result.fieldMappings.length);
          if (computeEl) {
            computeEl.textContent = 'COMPUTE: LOCAL WORKER';
          }
          if (astRedactEl) {
            astRedactEl.textContent = `SCRUBBER: ${msg.assimilationStatus.reason} (${msg.assimilationStatus.redactionCount} redacted)`;
          }
          updateComplianceAudit(msg.assimilationStatus);

          if (astTbodyEl) {
            astTbodyEl.innerHTML = '';
            const frag = document.createDocumentFragment();
            for (const fm of msg.result.fieldMappings) {
              const tr = document.createElement('tr');
              const cells = [
                { text: fm.sourcePath, color: 'var(--ink-primary)' },
                { text: fm.sourceType, color: 'var(--accent-amber)' },
                { text: fm.targetField, color: 'var(--ink-spec)' },
                { text: fm.targetType, color: 'var(--accent-emerald)' },
                { text: fm.samplePreview, color: 'var(--ink-muted)' },
              ];
              for (const c of cells) {
                const td = document.createElement('td');
                td.className = 'py-1.5 pr-2 truncate max-w-[150px]';
                td.style.color = c.color;
                td.textContent = c.text;
                tr.appendChild(td);
              }
              frag.appendChild(tr);
            }
            astTbodyEl.appendChild(frag);
          }
        } else if (msg.type === 'BATCH_ZIP_DONE') {
          const blob = new Blob([msg.zipBuffer], { type: 'application/zip' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${tool.slug}-batch.zip`;
          a.click();
          URL.revokeObjectURL(url);
          if (bulkStatusEl) {
            bulkStatusEl.style.color = 'var(--accent-emerald)';
            bulkStatusEl.textContent = `Exported ${msg.processedFiles} files in ${msg.parseTimeMs} ms (${msg.totalOutputBytes} bytes) -> ${tool.slug}-batch.zip`;
          }
        } else if (msg.type === 'ERROR') {
          if (computeEl) computeEl.textContent = `WORKER ERR: ${msg.error}`;
        }
      };
    }
    return worker;
  };

  const setSourceContent = (text: string) => {
    fullSourceText = text;
    const lines = text.split('\n');
    const bytes = new TextEncoder().encode(text).byteLength;
    if (inputStatsEl) {
      inputStatsEl.textContent = `${lines.length.toLocaleString()} lines · ${bytes.toLocaleString()} B`;
    }
    if (lines.length > VIRTUAL_THRESHOLD_LINES) {
      textarea.hidden = true;
      srcVirtualEl.hidden = false;
      srcVirtual.setLines(lines);
    } else {
      srcVirtualEl.hidden = true;
      textarea.hidden = false;
      textarea.value = text;
    }
  };

  const runTransmute = (skipAssimilation = false) => {
    const pro = readProState();
    const w = ensureWorker();
    const msg: WorkerInboundMessage = {
      type: 'TRANSMUTE',
      jobId: ++jobCounter,
      rawInput: fullSourceText,
      tool,
      dialect: readDialectOverrides(),
      egressDisabled: pro.active,
      skipAssimilation,
    };
    if (computeEl) computeEl.textContent = 'COMPUTE: RUNNING...';
    w.postMessage(msg);
  };

  // Tabs (including 5th Payload Diagnostics tab)
  const tabs = [
    { btn: document.getElementById('tab-output'), panel: document.getElementById('panel-output') },
    { btn: document.getElementById('tab-ast'), panel: document.getElementById('panel-ast') },
    { btn: document.getElementById('tab-bulk'), panel: document.getElementById('panel-bulk') },
    { btn: document.getElementById('tab-audit'), panel: document.getElementById('panel-audit') },
    { btn: document.getElementById('tab-diag'), panel: document.getElementById('panel-diag') },
  ];

  tabs.forEach(({ btn, panel }) => {
    btn?.addEventListener('click', () => {
      tabs.forEach((other) => {
        if (other.panel) other.panel.hidden = other.panel !== panel;
        if (other.btn) {
          const active = other.btn === btn;
          other.btn.setAttribute('aria-selected', String(active));
          other.btn.style.borderColor = active ? 'var(--accent-amber)' : 'var(--border-grid)';
          other.btn.style.color = active ? 'var(--ink-primary)' : 'var(--ink-spec)';
          other.btn.classList.toggle('font-bold', active);
        }
      });
    });
  });

  // Dialect Calibration immediate change listeners
  let tableDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  dialectTableInput?.addEventListener('change', () => {
    if (tableDebounceTimer) {
      clearTimeout(tableDebounceTimer);
      tableDebounceTimer = null;
    }
    runTransmute(false);
  });
  dialectTableInput?.addEventListener('input', () => {
    if (tableDebounceTimer) clearTimeout(tableDebounceTimer);
    tableDebounceTimer = setTimeout(() => {
      tableDebounceTimer = null;
      runTransmute(false);
    }, 250);
  });
  dialectSridSelect?.addEventListener('change', () => runTransmute(false));
  dialectDelimSelect?.addEventListener('change', () => runTransmute(false));
  dialectIndentSelect?.addEventListener('change', () => runTransmute(false));
  dialectStrictBtn?.addEventListener('click', () => {
    const next = dialectStrictBtn.getAttribute('aria-checked') === 'false';
    dialectStrictBtn.setAttribute('aria-checked', String(next));
    dialectStrictBtn.textContent = next ? 'ON' : 'OFF';
    dialectStrictBtn.style.color = next ? 'var(--accent-emerald)' : 'var(--ink-muted)';
    runTransmute(false);
  });

  // Input listeners
  textarea.addEventListener('input', () => {
    fullSourceText = textarea.value;
    const lines = fullSourceText.split('\n').length;
    const bytes = new TextEncoder().encode(fullSourceText).byteLength;
    if (inputStatsEl) {
      inputStatsEl.textContent = `${lines.toLocaleString()} lines · ${bytes.toLocaleString()} B`;
    }
  });

  document.getElementById('wb-btn-execute')?.addEventListener('click', () => runTransmute(false));
  document.getElementById('wb-btn-sample')?.addEventListener('click', () => {
    setSourceContent(tool.sampleInput);
    runTransmute(true);
  });

  document.getElementById('wb-btn-stress')?.addEventListener('click', () => {
    // Generate deterministic 100,000-line payload to demonstrate virtualized 60fps buffers
    const seedLines = tool.sampleInput.split('\n').filter(Boolean);
    const repeatBlock: string[] = [];
    if (tool.sourceFormat.id === 'jsonl' || tool.sourceFormat.id === 'ndjson') {
      const base = seedLines[0] ?? '{"id":1}';
      for (let i = 0; i < 100_000; i++) repeatBlock.push(base);
    } else if (
      tool.sourceFormat.id === 'relational-csv' ||
      tool.sourceFormat.id === 'csv-coords' ||
      tool.sourceFormat.id === 'tsv' ||
      tool.sourceFormat.id === 'psv-pipe'
    ) {
      repeatBlock.push(seedLines[0] ?? 'col_a,col_b');
      const row = seedLines[1] ?? seedLines[0] ?? 'val_a,val_b';
      for (let i = 1; i < 100_000; i++) repeatBlock.push(row);
    } else {
      for (let i = 0; i < 100_000; i++) {
        repeatBlock.push(seedLines[i % seedLines.length] ?? '');
      }
    }
    setSourceContent(repeatBlock.join('\n'));
    runTransmute(true);
  });

  // Drag-and-drop & File Upload (with native .gz decompression)
  const dropZone = document.getElementById('wb-drop-zone');
  const fileInput = document.getElementById('wb-file-input') as HTMLInputElement | null;

  const readMaybeGzippedFile = async (file: File): Promise<string> => {
    if (file.name.toLowerCase().endsWith('.gz') && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>;
      const decompressedStream = (file.stream() as unknown as ReadableStream<Uint8Array>).pipeThrough(ds);
      return await new Response(decompressedStream).text();
    }
    return await file.text();
  };

  const loadFile = async (file: File) => {
    try {
      const text = await readMaybeGzippedFile(file);
      setSourceContent(text);
      runTransmute(false);
    } catch (err) {
      if (computeEl) {
        computeEl.textContent = `FILE ERR: ${err instanceof Error ? err.message : 'Unable to decode file'}`;
      }
    }
  };

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void loadFile(file);
  });

  dropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.style.outline = '1px dashed var(--accent-orange)';
  });
  dropZone?.addEventListener('dragleave', () => {
    dropZone.style.outline = 'none';
  });
  dropZone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.style.outline = 'none';
    const file = e.dataTransfer?.files?.[0];
    if (file) void loadFile(file);
  });

  // Copy & Download
  const getOutputText = (): string => fullOutputText || outSliceEl.textContent || '';

  const downloadOutput = () => {
    const text = getOutputText();
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tool.slug}.${tool.targetFormat.fileExt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  document.getElementById('wb-btn-copy')?.addEventListener('click', async () => {
    const text = getOutputText();
    try {
      await navigator.clipboard.writeText(text);
      const btn = document.getElementById('wb-btn-copy');
      if (btn) {
        btn.textContent = 'COPIED ✓';
        setTimeout(() => (btn.textContent = 'COPY'), 1200);
      }
    } catch {}
  });

  document.getElementById('wb-btn-download')?.addEventListener('click', downloadOutput);

  // Pro Bulk ZIP Queue
  const bulkInput = document.getElementById('wb-bulk-files') as HTMLInputElement | null;
  bulkInput?.addEventListener('change', async () => {
    const pro = readProState();
    if (!pro.active) {
      document.dispatchEvent(new CustomEvent('proteus:open-pro'));
      if (bulkStatusEl) {
        bulkStatusEl.style.color = 'var(--accent-amber)';
        bulkStatusEl.textContent = 'Pro License Key required to execute 500-file Air-Gapped ZIP batch.';
      }
      return;
    }
    const files = Array.from(bulkInput.files ?? []).slice(0, 500);
    if (files.length === 0) return;
    if (bulkStatusEl) {
      bulkStatusEl.style.color = 'var(--accent-amber)';
      bulkStatusEl.textContent = `Processing ${files.length} files in local Web Worker...`;
    }
    const loaded = await Promise.all(
      files.map(async (f) => ({
        name: f.name.replace(/\.gz$/i, ''),
        content: await readMaybeGzippedFile(f),
      }))
    );
    const w = ensureWorker();
    w.postMessage({
      type: 'BATCH_TRANSMUTE_ZIP',
      jobId: ++jobCounter,
      files: loaded,
      tool,
      dialect: readDialectOverrides(),
    });
  });

  // Workbench Click-Menus (SOURCE, TARGET, PRESETS, PIPE OUTPUT TO)
  const wbMenus = [
    { btn: document.getElementById('btn-wb-source-menu'), panel: document.getElementById('menu-wb-source') },
    { btn: document.getElementById('btn-wb-target-menu'), panel: document.getElementById('menu-wb-target') },
    { btn: document.getElementById('btn-wb-presets'), panel: document.getElementById('menu-wb-presets') },
    { btn: document.getElementById('btn-wb-pipe'), panel: document.getElementById('menu-wb-pipe') },
  ];

  const closeAllWbMenus = (exceptPanel?: HTMLElement | null) => {
    for (const m of wbMenus) {
      if (!m.panel || !m.btn) continue;
      if (m.panel !== exceptPanel) {
        m.panel.hidden = true;
        m.btn.setAttribute('aria-expanded', 'false');
      }
    }
  };

  for (const m of wbMenus) {
    m.btn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!m.panel || !m.btn) return;
      const willOpen = m.panel.hidden;
      closeAllWbMenus(willOpen ? m.panel : null);
      m.panel.hidden = !willOpen;
      m.btn.setAttribute('aria-expanded', String(willOpen));
    });
  }

  document.addEventListener('click', (ev) => {
    const target = ev.target;
    if (!(target instanceof Element) || !target.closest('.wb-menu-wrap')) {
      closeAllWbMenus();
    }
  });

  // Scenario Presets loader
  const presetButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-preset-id]'));
  for (const pBtn of presetButtons) {
    pBtn.addEventListener('click', () => {
      const id = pBtn.dataset.presetId;
      const found = presetsList.find((p) => p.id === id);
      closeAllWbMenus();
      if (!found) return;
      setSourceContent(found.input);
      runTransmute(false);
    });
  }

  // Downstream Pipe Output To
  const pipeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-pipe-slug]'));
  for (const pipeBtn of pipeButtons) {
    pipeBtn.addEventListener('click', () => {
      const nextSlug = pipeBtn.dataset.pipeSlug;
      if (!nextSlug) return;
      try {
        sessionStorage.setItem(
          PIPED_STORAGE_KEY,
          JSON.stringify({
            fromSlug: tool.slug,
            payload: getOutputText(),
            ts: Date.now(),
          })
        );
      } catch {
        // ignore storage restrictions
      }
      window.location.assign(`/${nextSlug}`);
    });
  }

  // Consume fresh (<60s) piped payload on arrival
  const pipedBannerEl = document.getElementById('wb-piped-banner');
  const pipedTextEl = document.getElementById('wb-piped-text');
  document.getElementById('wb-piped-dismiss')?.addEventListener('click', () => {
    if (pipedBannerEl) pipedBannerEl.hidden = true;
  });
  try {
    const pipedRaw = sessionStorage.getItem(PIPED_STORAGE_KEY);
    if (pipedRaw) {
      sessionStorage.removeItem(PIPED_STORAGE_KEY);
      const parsed = JSON.parse(pipedRaw) as {
        fromSlug?: unknown;
        payload?: unknown;
        ts?: unknown;
      };
      if (
        typeof parsed.payload === 'string' &&
        parsed.payload.length > 0 &&
        typeof parsed.ts === 'number' &&
        Date.now() - parsed.ts < 60_000
      ) {
        setSourceContent(parsed.payload);
        runTransmute(false);
        if (pipedTextEl && typeof parsed.fromSlug === 'string') {
          pipedTextEl.textContent = `⚡ PIPED FROM /${parsed.fromSlug}`;
        }
        if (pipedBannerEl) pipedBannerEl.hidden = false;
      }
    }
  } catch {
    // ignore invalid sessionStorage payload
  }

  // Payload Diagnostics (/api/analyze-payload)
  const renderEdgeDiagnostics = (data: AnalyzePayloadResponse) => {
    const entropy = data.shannonEntropy ?? 0;
    const rawB = Math.max(1, data.rawBytes ?? 1);
    const gzipB = data.gzipBytes ?? 0;
    const deflB = data.deflateBytes ?? 0;

    if (diagEntropyEl) diagEntropyEl.textContent = `${entropy.toFixed(2)} / 8.00 b/B`;
    diagEntropyBarEl?.style.setProperty('--meter-scale', Math.min(1, Math.max(0.02, entropy / 8)).toFixed(3));
    if (diagTheoMinEl) diagTheoMinEl.textContent = `${(data.theoreticalMinBytes ?? 0).toLocaleString()} B`;
    if (diagAsciiEl) diagAsciiEl.textContent = `${(data.printableAsciiPct ?? 0).toFixed(1)}%`;

    if (diagGzipEl) {
      diagGzipEl.textContent = `${gzipB.toLocaleString()} B (${(data.gzipRatioPct ?? 0).toFixed(1)}%)`;
    }
    diagGzipBarEl?.style.setProperty(
      '--meter-scale',
      Math.min(1, Math.max(0.02, gzipB / rawB)).toFixed(3)
    );

    if (diagDeflateEl) {
      diagDeflateEl.textContent = `${deflB.toLocaleString()} B (${(data.deflateRatioPct ?? 0).toFixed(1)}%)`;
    }
    diagDeflateBarEl?.style.setProperty(
      '--meter-scale',
      Math.min(1, Math.max(0.02, deflB / rawB)).toFixed(3)
    );

    if (diagGrammarsEl) {
      diagGrammarsEl.innerHTML = '';
      const formats = data.detectedFormats ?? [];
      if (formats.length === 0) {
        diagGrammarsEl.textContent = 'No structured wire grammars exceeded confidence threshold.';
      } else {
        const frag = document.createDocumentFragment();
        for (const fmt of formats) {
          const row = document.createElement('div');
          row.className = 'p-2 border space-y-1';
          row.style.borderColor = 'var(--border-grid)';
          row.style.backgroundColor = 'var(--bg-chassis)';

          const top = document.createElement('div');
          top.className = 'flex items-center justify-between gap-2';
          const lbl = document.createElement('span');
          lbl.className = 'font-bold truncate';
          lbl.style.color = 'var(--ink-primary)';
          lbl.textContent = `${fmt.label} (${fmt.formatId})`;
          const pct = document.createElement('span');
          pct.className = 'tabular-nums shrink-0';
          pct.style.color = 'var(--accent-amber)';
          pct.textContent = `${fmt.confidencePct}%`;
          top.appendChild(lbl);
          top.appendChild(pct);

          const track = document.createElement('div');
          track.className = 'meter-track';
          const fill = document.createElement('span');
          fill.className = 'meter-fill';
          fill.style.backgroundColor = 'var(--accent-amber)';
          fill.style.setProperty(
            '--meter-scale',
            Math.min(1, Math.max(0.02, fmt.confidencePct / 100)).toFixed(3)
          );
          track.appendChild(fill);

          const reason = document.createElement('div');
          reason.className = 'text-xs';
          reason.style.color = 'var(--ink-muted)';
          reason.textContent = fmt.reason;

          row.appendChild(top);
          row.appendChild(track);
          row.appendChild(reason);
          frag.appendChild(row);
        }
        diagGrammarsEl.appendChild(frag);
      }
    }

    if (diagAnomaliesEl) {
      diagAnomaliesEl.innerHTML = '';
      const anomalies = data.anomalies ?? [];
      if (anomalies.length === 0) {
        diagAnomaliesEl.textContent = 'No structural anomalies detected.';
      } else {
        const frag = document.createDocumentFragment();
        for (const anom of anomalies) {
          const item = document.createElement('div');
          item.className = 'p-2 border flex flex-wrap items-center justify-between gap-2';
          item.style.borderColor = 'var(--border-grid)';
          item.style.backgroundColor = 'var(--bg-chassis)';

          const codeSpan = document.createElement('span');
          codeSpan.className = 'font-bold';
          codeSpan.style.color =
            anom.severity === 'ok'
              ? 'var(--accent-emerald)'
              : anom.severity === 'warn'
                ? 'var(--accent-amber)'
                : 'var(--ink-spec)';
          codeSpan.textContent = `[${anom.severity.toUpperCase()}] ${anom.code}`;

          const detailSpan = document.createElement('span');
          detailSpan.style.color = 'var(--ink-primary)';
          detailSpan.textContent = anom.detail;

          item.appendChild(codeSpan);
          item.appendChild(detailSpan);
          frag.appendChild(item);
        }
        diagAnomaliesEl.appendChild(frag);
      }
    }

    if (diagChainsEl) {
      diagChainsEl.innerHTML = '';
      const chains = data.recommendedChains ?? [];
      if (chains.length === 0) {
        diagChainsEl.textContent = 'No 2-hop chains suggested for this sample.';
      } else {
        const frag = document.createDocumentFragment();
        for (const chain of chains) {
          const box = document.createElement('div');
          box.className = 'p-2 border space-y-1.5';
          box.style.borderColor = 'var(--border-grid)';
          box.style.backgroundColor = 'var(--bg-chassis)';

          const t = document.createElement('div');
          t.className = 'font-bold';
          t.style.color = 'var(--ink-primary)';
          t.textContent = chain.title;

          const r = document.createElement('div');
          r.style.color = 'var(--ink-muted)';
          r.textContent = chain.rationale;

          const links = document.createElement('div');
          links.className = 'flex flex-wrap items-center gap-1.5';
          chain.hops.forEach((hop, idx) => {
            if (idx > 0) {
              const sep = document.createElement('span');
              sep.style.color = 'var(--ink-muted)';
              sep.textContent = '→';
              links.appendChild(sep);
            }
            const a = document.createElement('a');
            a.href = `/${hop.slug}`;
            a.className = 'btn-instrument px-2 py-1 text-xs no-underline inline-flex items-center';
            a.style.color =
              hop.policy === 'local_quarantine' ? 'var(--accent-emerald)' : 'var(--accent-amber)';
            a.textContent = hop.shortTitle;
            links.appendChild(a);
          });

          box.appendChild(t);
          box.appendChild(r);
          box.appendChild(links);
          frag.appendChild(box);
        }
        diagChainsEl.appendChild(frag);
      }
    }
  };

  diagBtn?.addEventListener('click', async () => {
    if (diagStatusEl) {
      diagStatusEl.style.color = 'var(--accent-amber)';
      diagStatusEl.textContent = 'ANALYZING ENTROPY & GRAMMAR...';
    }
    diagBtn.disabled = true;
    try {
      const resp = await fetch('/api/analyze-payload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sample: fullSourceText.slice(0, 32768),
          currentSlug: tool.slug,
        }),
      });
      const json = (await resp.json()) as AnalyzePayloadResponse;
      if (!resp.ok || !json.ok) {
        throw new Error(json.error ?? `HTTP ${resp.status}`);
      }
      renderEdgeDiagnostics(json);
      if (diagStatusEl) {
        diagStatusEl.style.color = 'var(--accent-emerald)';
        diagStatusEl.textContent = `SCANNED ${(json.rawBytes ?? 0).toLocaleString()} B · ${json.detectedFormats?.length ?? 0} GRAMMARS`;
      }
    } catch (err) {
      if (diagStatusEl) {
        diagStatusEl.style.color = 'var(--accent-amber)';
        diagStatusEl.textContent = `SCAN ERR: ${err instanceof Error ? err.message : 'Request failed'}`;
      }
    } finally {
      diagBtn.disabled = false;
    }
  });

  // Pro Modal triggers
  document.getElementById('wb-privacy-toggle')?.addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('proteus:open-pro'));
  });
  document.getElementById('wb-ad-unlock-btn')?.addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('proteus:open-pro'));
  });

  // Cmd/Ctrl + Enter execution shortcut, Cmd/Ctrl + S download shortcut, ESC closes workbench menus
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      closeAllWbMenus();
      runTransmute(false);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      downloadOutput();
    } else if (e.key === 'Escape') {
      closeAllWbMenus();
    }
  });
}

initWorkbench();

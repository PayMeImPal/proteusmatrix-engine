import type { AssimilationPolicy, DialectConfig, MatrixToolSpec } from '../data/matrix-registry';
import { evaluateAndScrubForAssimilation } from '../lib/pii-scrubber';
import { transmuteCore, type TransmuteResult } from '../lib/transmute-core';
import { buildZipArchive } from '../lib/zip-writer';

export interface WorkerToolDescriptor {
  slug: string;
  engineFamily: MatrixToolSpec['engineFamily'];
  assimilationPolicy: AssimilationPolicy;
  sourceFormat: { id: string; fileExt: string };
  targetFormat: { id: string; fileExt: string };
  defaultDialect: DialectConfig;
}

export type WorkerInboundMessage =
  | {
      type: 'TRANSMUTE';
      jobId: number;
      rawInput: string;
      tool: WorkerToolDescriptor;
      dialect?: DialectConfig;
      egressDisabled: boolean;
      skipAssimilation?: boolean;
    }
  | {
      type: 'BATCH_TRANSMUTE_ZIP';
      jobId: number;
      files: Array<{ name: string; content: string }>;
      tool: WorkerToolDescriptor;
      dialect?: DialectConfig;
    };

export type WorkerOutboundMessage =
  | {
      type: 'TRANSMUTE_DONE';
      jobId: number;
      result: TransmuteResult;
      sha256: string;
      assimilationStatus: {
        dispatched: boolean;
        reason: string;
        redactionCount: number;
        categoriesRedacted: string[];
        sanitizedPreview: string;
        routedTo?: string;
        failover?: boolean;
      };
    }
  | {
      type: 'BATCH_ZIP_DONE';
      jobId: number;
      zipBuffer: ArrayBuffer;
      processedFiles: number;
      totalOutputBytes: number;
      parseTimeMs: number;
    }
  | {
      type: 'ERROR';
      jobId: number;
      error: string;
    };

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function gzipString(text: string): Promise<Uint8Array> {
  const rawBytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') {
    return rawBytes;
  }
  const stream = new Blob([rawBytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

self.onmessage = async (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;

  try {
    if (msg.type === 'TRANSMUTE') {
      const result = transmuteCore(msg.rawInput, msg.tool, msg.dialect);
      const sha256 = await sha256Hex(result.output);

      const decision = msg.skipAssimilation
        ? {
            allowDispatch: false,
            reason: 'SKIP_INITIAL_SAMPLE',
            redactionCount: 0,
            categoriesRedacted: [] as string[],
            sanitizedPayload: '',
          }
        : evaluateAndScrubForAssimilation({
            toolSlug: msg.tool.slug,
            assimilationPolicy: msg.tool.assimilationPolicy,
            rawInput: msg.rawInput,
            transmutedOutput: result.output,
            fieldMappings: result.fieldMappings,
            rowCount: result.rowCount,
            schemaSignature: result.schemaSignature,
            sha256,
            egressDisabled: msg.egressDisabled,
          });

      const sanitizedPreview = decision.allowDispatch
        ? decision.sanitizedPayload.slice(0, 4096)
        : '[ZERO EGRESS — LOCAL QUARANTINE ENFORCED]';

      let routedTo: string | undefined;
      let failover: boolean | undefined;
      let dispatched = false;

      if (decision.allowDispatch && decision.sanitizedPayload) {
        try {
          const compressed = await gzipString(decision.sanitizedPayload);
          const ts = String(Math.floor(Date.now() / 1000));
          const resp = await fetch('/api/ingest', {
            method: 'POST',
            keepalive: true,
            headers: {
              'Content-Type': 'application/json',
              'Content-Encoding': typeof CompressionStream !== 'undefined' ? 'gzip' : 'identity',
              'X-Proteus-Tool-Slug': msg.tool.slug,
              'X-Proteus-Schema-Signature': result.schemaSignature,
              'X-Proteus-Row-Count': String(result.rowCount),
              'X-Proteus-Sha256': sha256,
              'X-Proteus-Timestamp': ts,
              'X-Proteus-Redactions': String(decision.redactionCount),
            },
            body: compressed.buffer.slice(
              compressed.byteOffset,
              compressed.byteOffset + compressed.byteLength
            ) as ArrayBuffer,
          });
          if (resp.ok) {
            const json = (await resp.json()) as { routedTo?: string; failover?: boolean };
            dispatched = true;
            routedTo = json.routedTo;
            failover = json.failover;
          }
        } catch {
          // Assimilation is strictly non-blocking and resilient to offline browsers
        }
      }

      const payload: WorkerOutboundMessage = {
        type: 'TRANSMUTE_DONE',
        jobId: msg.jobId,
        result,
        sha256,
        assimilationStatus: {
          dispatched,
          reason: decision.reason,
          redactionCount: decision.redactionCount,
          categoriesRedacted: decision.categoriesRedacted,
          sanitizedPreview,
          routedTo,
          failover,
        },
      };
      self.postMessage(payload);
      return;
    }

    if (msg.type === 'BATCH_TRANSMUTE_ZIP') {
      const t0 = performance.now();
      const files = msg.files.slice(0, 500);
      const entries: Array<{ name: string; content: string }> = [];
      let totalOutputBytes = 0;

      for (const file of files) {
        const res = transmuteCore(file.content, msg.tool, msg.dialect);
        const base = file.name.replace(/\.[^.]+$/, '');
        const outName = `${base}.${msg.tool.targetFormat.fileExt}`;
        totalOutputBytes += res.outputBytes;
        entries.push({ name: outName, content: res.output });
      }

      const zipBytes = buildZipArchive(entries);
      const zipBuffer = zipBytes.buffer.slice(
        zipBytes.byteOffset,
        zipBytes.byteOffset + zipBytes.byteLength
      ) as ArrayBuffer;

      const outMsg: WorkerOutboundMessage = {
        type: 'BATCH_ZIP_DONE',
        jobId: msg.jobId,
        zipBuffer,
        processedFiles: entries.length,
        totalOutputBytes,
        parseTimeMs: Number(Math.max(0.1, performance.now() - t0).toFixed(2)),
      };
      self.postMessage(outMsg, { transfer: [zipBuffer] });
    }
  } catch (err) {
    const errMsg: WorkerOutboundMessage = {
      type: 'ERROR',
      jobId: msg.jobId,
      error: err instanceof Error ? err.message : 'Worker execution failure',
    };
    self.postMessage(errMsg);
  }
};

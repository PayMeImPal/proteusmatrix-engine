export interface ZipInputEntry {
  name: string;
  content: Uint8Array | string;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface PreparedZipEntry {
  nameBytes: Uint8Array;
  payloadBytes: Uint8Array;
  rawLength: number;
  crc: number;
  method: 0 | 8;
}

function encodeEntryName(name: string, encoder: TextEncoder): Uint8Array {
  const safeName = name.replace(/^\/+/, '').replace(/\.\./g, '_');
  return encoder.encode(safeName);
}

function toBytes(content: Uint8Array | string, encoder: TextEncoder): Uint8Array {
  return typeof content === 'string' ? encoder.encode(content) : content;
}

function assembleZipArchive(prepared: PreparedZipEntry[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of prepared) {
    // Local File Header (30 bytes + name), bit 3 clear with precomputed sizes & CRC32
    const localHdr = new Uint8Array(30 + entry.nameBytes.length);
    const lv = new DataView(localHdr.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8, bit 3 clear
    lv.setUint16(8, entry.method, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, entry.crc, true);
    lv.setUint32(18, entry.payloadBytes.length, true);
    lv.setUint32(22, entry.rawLength, true);
    lv.setUint16(26, entry.nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHdr.set(entry.nameBytes, 30);

    localParts.push(localHdr, entry.payloadBytes);

    // Central Directory Header (46 bytes + name)
    const cdHdr = new Uint8Array(46 + entry.nameBytes.length);
    const cv = new DataView(cdHdr.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, entry.method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, entry.crc, true);
    cv.setUint32(20, entry.payloadBytes.length, true);
    cv.setUint32(24, entry.rawLength, true);
    cv.setUint16(28, entry.nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdHdr.set(entry.nameBytes, 46);
    centralParts.push(cdHdr);

    offset += localHdr.length + entry.payloadBytes.length;
  }

  let centralSize = 0;
  for (const cp of centralParts) centralSize += cp.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, prepared.length, true);
  ev.setUint16(10, prepared.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalBytes = offset + centralSize + eocd.length;
  const archive = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const part of localParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  archive.set(eocd, cursor);
  return archive;
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') {
    return null;
  }
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const reader = cs.readable.getReader();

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

    const chunk = new Uint8Array(new ArrayBuffer(bytes.byteLength));
    chunk.set(bytes);
    const [, compressed] = await Promise.all([
      writer.write(chunk).then(() => writer.close()),
      readAll(),
    ]);
    return compressed;
  } catch {
    return null;
  }
}

/** Build a synchronous PKZIP archive using uncompressed method 0 (STORE). */
export function buildZipArchive(entries: ZipInputEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const prepared: PreparedZipEntry[] = entries.map((entry) => {
    const rawBytes = toBytes(entry.content, encoder);
    return {
      nameBytes: encodeEntryName(entry.name, encoder),
      payloadBytes: rawBytes,
      rawLength: rawBytes.length,
      crc: crc32(rawBytes),
      method: 0,
    };
  });
  return assembleZipArchive(prepared);
}

/** Build an async PKZIP archive using method 8 (deflate-raw) with clean method 0 fallback. */
export async function buildZipArchiveDeflate(
  entries: ZipInputEntry[]
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const prepared: PreparedZipEntry[] = [];

  for (const entry of entries) {
    const rawBytes = toBytes(entry.content, encoder);
    const sum = crc32(rawBytes);
    const compressed = await deflateRaw(rawBytes);
    const useDeflate = compressed !== null && compressed.length < rawBytes.length;

    prepared.push({
      nameBytes: encodeEntryName(entry.name, encoder),
      payloadBytes: useDeflate ? compressed : rawBytes,
      rawLength: rawBytes.length,
      crc: sum,
      method: useDeflate ? 8 : 0,
    });
  }

  return assembleZipArchive(prepared);
}

import type { DialectConfig } from '../../data/matrix-registry';
import {
  parseXmlTree,
  xmlNodeToCleanObject,
  type XmlNode,
} from './infra-observability';
import {
  inferSchemaFromObject,
  serializeSchemaTarget,
  type SchemaFieldIR,
} from './ops-schema';
import {
  serializeSpatialTarget,
  type Coord,
  type GeoFeatureIR,
} from './spatial';
import {
  coerceScalar,
  flattenRecord,
  parseDelimited,
  serializeDelimited,
  serializeTabularTarget,
  type DataRow,
} from './tabular';

export interface MunicipalParsed {
  sourceId: string;
  modelName: string;
  rows: DataRow[];
  features: GeoFeatureIR[];
  schemaFields: SchemaFieldIR[];
}

const WGS84_A = 6378137.0;
const WGS84_E2 = 0.0066943799901413165;

function round7(n: number): number {
  return Number(n.toFixed(7));
}

function metersPerDegreeAtLat(latDeg: number): { mLat: number; mLon: number } {
  const phi = (latDeg * Math.PI) / 180;
  const sinPhi = Math.sin(phi);
  const denom = 1 - WGS84_E2 * sinPhi * sinPhi;
  const mLat = (Math.PI / 180) * ((WGS84_A * (1 - WGS84_E2)) / Math.pow(denom, 1.5));
  const mLon = (Math.PI / 180) * ((WGS84_A * Math.cos(phi)) / Math.sqrt(denom));
  return { mLat, mLon };
}

function unitToMeters(dist: number, unitRaw: string): { meters: number; feet: number } {
  const u = (unitRaw || 'FT').toUpperCase();
  if (u === 'M' || u === 'METER' || u === 'METERS') {
    return { meters: dist, feet: dist / 0.3048 };
  }
  if (u === 'CH' || u === 'CHAIN' || u === 'CHAINS') {
    return { meters: dist * 20.1168, feet: dist * 66 };
  }
  if (u === 'ROD' || u === 'RODS' || u === 'POLE' || u === 'POLES') {
    return { meters: dist * 5.0292, feet: dist * 16.5 };
  }
  if (u === 'YD' || u === 'YARD' || u === 'YARDS') {
    return { meters: dist * 0.9144, feet: dist * 3 };
  }
  return { meters: dist * 0.3048, feet: dist };
}

interface ParsedBearingCall {
  bearingLabel: string;
  nsSign: 1 | -1;
  ewSign: 1 | -1;
  angleRad: number;
  distanceMeters: number;
  distanceFeet: number;
  unit: string;
}

function parseSurveyorCall(segment: string): ParsedBearingCall | null {
  const dueRx = /\bDUE\s+(NORTH|SOUTH|EAST|WEST)\b[\s,;]*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(FEET|FOOT|FT|METERS|METER|M|CHAINS|CHAIN|CH|RODS|ROD|POLES|POLE|YARDS|YARD|YD)?/i;
  const dueM = dueRx.exec(segment);
  if (dueM) {
    const dir = dueM[1]!.toUpperCase();
    const dist = Number(dueM[2]!.replace(/,/g, ''));
    const unit = (dueM[3] ?? 'FT').toUpperCase();
    const { meters, feet } = unitToMeters(dist, unit);
    const nsSign: 1 | -1 = dir === 'SOUTH' ? -1 : 1;
    const ewSign: 1 | -1 = dir === 'WEST' ? -1 : 1;
    const angleDeg = dir === 'EAST' || dir === 'WEST' ? 90 : 0;
    return {
      bearingLabel: `DUE ${dir}`,
      nsSign,
      ewSign,
      angleRad: (angleDeg * Math.PI) / 180,
      distanceMeters: meters,
      distanceFeet: feet,
      unit,
    };
  }

  const bearRx =
    /\b([NS])\s+(\d+(?:\.\d+)?)(?:\s*(?:[°d]\s*|\s+)(\d+(?:\.\d+)?)(?:\s*(?:['′m]\s*|\s+)(\d+(?:\.\d+)?)(?:\s*["″s])?)?)?(?:\s*[°d])?\s*([EW])\b[\s,;:-]*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(FEET|FOOT|FT|METERS|METER|M|CHAINS|CHAIN|CH|RODS|ROD|POLES|POLE|YARDS|YARD|YD)?/i;
  const m = bearRx.exec(segment);
  if (!m) return null;

  const ns = m[1]!.toUpperCase() as 'N' | 'S';
  const deg = Number(m[2] ?? 0);
  const min = Number(m[3] ?? 0);
  const sec = Number(m[4] ?? 0);
  const ew = m[5]!.toUpperCase() as 'E' | 'W';
  const dist = Number(m[6]!.replace(/,/g, ''));
  const unit = (m[7] ?? 'FT').toUpperCase();

  const totalDeg = deg + min / 60 + sec / 3600;
  const { meters, feet } = unitToMeters(dist, unit);
  const bearingLabel = `${ns} ${String(deg).padStart(2, '0')}°${String(min).padStart(2, '0')}'${String(sec).padStart(2, '0')}" ${ew}`;

  return {
    bearingLabel,
    nsSign: ns === 'N' ? 1 : -1,
    ewSign: ew === 'E' ? 1 : -1,
    angleRad: (totalDeg * Math.PI) / 180,
    distanceMeters: meters,
    distanceFeet: feet,
    unit,
  };
}

function parseMetesBoundsLegal(raw: string, warnings: string[]): MunicipalParsed {
  const blocks = raw
    .split(/\n\s*\n+(?=(?:PARCEL|TRACT|LOT|BEGINNING|POINT OF BEGINNING|POB)\b)/i)
    .map((b) => b.trim())
    .filter(Boolean);

  const features: GeoFeatureIR[] = [];
  const rows: DataRow[] = [];

  blocks.forEach((block, blockIdx) => {
    const parcelM = /\b(?:PARCEL|TRACT|LOT)\s*(?:ID|#|:)?\s*([A-Z0-9-]+)/i.exec(block);
    const parcelId = parcelM?.[1] ?? `TRACT-${blockIdx + 1}`;

    const pobRx =
      /(?:POINT\s+OF\s+BEGINNING|BEGINNING\s+AT|POB(?:\s+AT)?)\s*[:=]?\s*([-+]?\d+(?:\.\d+)?)\s*[,\s]\s*([-+]?\d+(?:\.\d+)?)/i;
    const pobM = pobRx.exec(block);
    if (!pobM) {
      warnings.push(`Tract ${parcelId} missing BEGINNING AT <lat>, <lon> anchor.`);
      return;
    }

    const rawA = Number(pobM[1]);
    const rawB = Number(pobM[2]);
    let lat0 = rawA;
    let lon0 = rawB;
    if (Math.abs(rawA) > 90 && Math.abs(rawB) <= 90) {
      lon0 = rawA;
      lat0 = rawB;
    }

    const afterPob = block.slice(pobM.index + pobM[0].length);
    const segments = afterPob
      .split(/;|\r?\n|(?=\bTHENCE\b)/i)
      .map((s) => s.trim())
      .filter(Boolean);

    let curLat = lat0;
    let curLon = lon0;
    let eastM = 0;
    let northM = 0;
    let perimeterFt = 0;
    const pobCoord: Coord = [round7(lon0), round7(lat0)];
    const ring: Coord[] = [pobCoord];
    const localPts: Array<[number, number]> = [[0, 0]];
    const blockRows: DataRow[] = [];

    segments.forEach((seg) => {
      const call = parseSurveyorCall(seg);
      if (!call) return;

      const dNorthM = call.nsSign * call.distanceMeters * Math.cos(call.angleRad);
      const dEastM = call.ewSign * call.distanceMeters * Math.sin(call.angleRad);

      const { mLat: mLat0 } = metersPerDegreeAtLat(curLat);
      const midLat = curLat + 0.5 * (dNorthM / mLat0);
      const { mLat, mLon } = metersPerDegreeAtLat(midLat);

      const nextLat = curLat + dNorthM / mLat;
      const nextLon = curLon + dEastM / mLon;

      eastM += dEastM;
      northM += dNorthM;
      perimeterFt += call.distanceFeet;

      const nextCoord: Coord = [round7(nextLon), round7(nextLat)];
      ring.push(nextCoord);
      localPts.push([eastM, northM]);

      blockRows.push({
        parcel_id: parcelId,
        call_no: blockRows.length + 1,
        bearing: call.bearingLabel,
        distance_ft: Number(call.distanceFeet.toFixed(2)),
        start_lat: round7(curLat),
        start_lon: round7(curLon),
        end_lat: nextCoord[1],
        end_lon: nextCoord[0],
      });

      curLat = nextLat;
      curLon = nextLon;
    });

    const closureErrorM = Math.hypot(eastM, northM);
    const closureErrorFt = Number((closureErrorM / 0.3048).toFixed(3));

    // Close polygon ring strictly to POB
    if (ring.length >= 2) {
      const last = ring[ring.length - 1]!;
      const distDeg = Math.hypot(last[0] - pobCoord[0], last[1] - pobCoord[1]);
      if (distDeg < 0.00015 && ring.length >= 4) {
        ring[ring.length - 1] = [pobCoord[0], pobCoord[1]];
      } else {
        ring.push([pobCoord[0], pobCoord[1]]);
        localPts.push([0, 0]);
      }
    }

    // Shoelace area in square meters -> sq ft & acres
    let doubleAreaM2 = 0;
    for (let i = 0; i < localPts.length - 1; i++) {
      const [x1, y1] = localPts[i]!;
      const [x2, y2] = localPts[i + 1]!;
      doubleAreaM2 += x1 * y2 - x2 * y1;
    }
    const areaSqM = Math.abs(doubleAreaM2) / 2;
    const areaSqFt = Number((areaSqM / (0.3048 * 0.3048)).toFixed(1));
    const areaAcres = Number((areaSqFt / 43560).toFixed(4));

    for (const r of blockRows) {
      r.tract_area_sqft = areaSqFt;
      r.tract_area_acres = areaAcres;
      r.closure_error_ft = closureErrorFt;
      rows.push(r);
    }

    if (ring.length >= 4) {
      features.push({
        type: 'Polygon',
        coordinates: [ring],
        properties: {
          parcel_id: parcelId,
          call_count: blockRows.length,
          perimeter_ft: Number(perimeterFt.toFixed(2)),
          area_sqft: areaSqFt,
          area_acres: areaAcres,
          closure_error_ft: closureErrorFt,
        },
      });
    } else if (ring.length >= 2) {
      warnings.push(`Tract ${parcelId} has < 2 closing legs; emitted LineString.`);
      features.push({
        type: 'LineString',
        coordinates: ring,
        properties: { parcel_id: parcelId, call_count: blockRows.length },
      });
    } else {
      features.push({
        type: 'Point',
        coordinates: pobCoord,
        properties: { parcel_id: parcelId, call_count: 0 },
      });
    }
  });

  if (rows.length === 0) {
    rows.push({
      parcel_id: 'TRACT-1',
      call_no: 0,
      bearing: 'UNPARSED',
      distance_ft: 0,
    });
  }

  return {
    sourceId: 'metes-bounds-legal',
    modelName: 'MetesBoundsCall',
    rows,
    features,
    schemaFields: inferSchemaFromObject(rows[0] ?? {}),
  };
}

function parseResoPropertyJson(raw: string, warnings: string[]): MunicipalParsed {
  try {
    const parsed: unknown = JSON.parse(raw);
    let items: Array<Record<string, unknown>> = [];
    if (Array.isArray(parsed)) {
      items = parsed.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
    } else if (parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>;
      if (Array.isArray(rec.value)) {
        items = rec.value.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
      } else {
        items = [rec];
      }
    }

    const rows: DataRow[] = [];
    const features: GeoFeatureIR[] = [];

    for (const item of items) {
      const flat = flattenRecord(item);
      rows.push(flat);
      const lat = Number(item.Latitude ?? item.latitude ?? item.lat);
      const lon = Number(item.Longitude ?? item.longitude ?? item.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        features.push({
          type: 'Point',
          coordinates: [round7(lon), round7(lat)],
          properties: flat,
        });
      } else {
        warnings.push('RESO property missing Latitude/Longitude; defaulted Point(0, 0).');
        features.push({
          type: 'Point',
          coordinates: [0, 0],
          properties: flat,
        });
      }
    }

    return {
      sourceId: 'reso-property-json',
      modelName: 'ResoProperty',
      rows,
      features,
      schemaFields: inferSchemaFromObject(rows[0] ?? {}),
    };
  } catch {
    warnings.push('Invalid RESO JSON input; returned empty record.');
    return {
      sourceId: 'reso-property-json',
      modelName: 'ResoProperty',
      rows: [{ error: 'invalid_reso_json' }],
      features: [{ type: 'Point', coordinates: [0, 0], properties: { error: 'invalid_reso_json' } }],
      schemaFields: [{ name: 'error', type: 'string', nullable: false, sampleValue: 'invalid_reso_json' }],
    };
  }
}

function findXmlNodesByTag(node: XmlNode, targetTag: string, acc: XmlNode[] = []): XmlNode[] {
  if (node.tag === targetTag || node.tag.endsWith(`:${targetTag}`)) {
    acc.push(node);
  }
  for (const child of node.children) {
    findXmlNodesByTag(child, targetTag, acc);
  }
  return acc;
}

function findFirstXmlText(node: XmlNode, tags: string[]): string {
  for (const t of tags) {
    const found = findXmlNodesByTag(node, t);
    const val = found.find((n) => n.text.trim().length > 0)?.text.trim();
    if (val) return val;
  }
  return '';
}

function parseMismo34Xml(raw: string, warnings: string[]): MunicipalParsed {
  const root = parseXmlTree(raw);
  if (!root) {
    warnings.push('No valid MISMO v3.4 XML root element found.');
    return {
      sourceId: 'mismo-34-xml',
      modelName: 'MismoLoanDeal',
      rows: [{ status: 'unparsed_xml' }],
      features: [{ type: 'Point', coordinates: [0, 0], properties: { status: 'unparsed_xml' } }],
      schemaFields: [{ name: 'status', type: 'string', nullable: false, sampleValue: 'unparsed_xml' }],
    };
  }

  const deals = findXmlNodesByTag(root, 'DEAL');
  const nodes = deals.length > 0 ? deals : [root];
  const rows: DataRow[] = [];
  const features: GeoFeatureIR[] = [];

  nodes.forEach((deal, idx) => {
    const dealId =
      deal.attributes['xlink:label'] ||
      deal.attributes.SequenceNumber ||
      findFirstXmlText(deal, ['DealIdentifier', 'LoanIdentifier']) ||
      `DEAL-${idx + 1}`;
    const loanIdentifier = findFirstXmlText(deal, ['LoanIdentifier']) || `LN-SYNTH-${idx + 1}`;
    const parcelId =
      findFirstXmlText(deal, ['ParcelIdentifier', 'AssessorParcelIdentifier']) || `PARCEL-${idx + 1}`;
    const addressLine = findFirstXmlText(deal, ['AddressLineText', 'StreetAddressText']);
    const city = findFirstXmlText(deal, ['CityName']);
    const state = findFirstXmlText(deal, ['StateCode']);
    const postalCode = findFirstXmlText(deal, ['PostalCode']);
    const county = findFirstXmlText(deal, ['CountyName']);
    const noteAmount = Number(findFirstXmlText(deal, ['NoteAmount', 'BaseLoanAmount'])) || 0;
    const noteRatePct = Number(findFirstXmlText(deal, ['NoteRatePercent'])) || 0;
    const ltvRatioPct = Number(findFirstXmlText(deal, ['LTVRatioPercent'])) || 0;
    const estValueUsd =
      Number(findFirstXmlText(deal, ['PropertyEstimatedValueAmount', 'PropertyValuationAmount'])) || 0;
    const loanPurpose = findFirstXmlText(deal, ['LoanPurposeType']) || 'Purchase';
    const propertyUsage = findFirstXmlText(deal, ['PropertyUsageType']) || 'PrimaryResidence';

    const latRaw = Number(findFirstXmlText(deal, ['LatitudeNumber', 'Latitude']));
    const lonRaw = Number(findFirstXmlText(deal, ['LongitudeNumber', 'Longitude']));

    const row: DataRow = {
      mismo_version: root.attributes.MISMOVersionID ?? '3.4.0',
      deal_id: dealId,
      loan_identifier: loanIdentifier,
      parcel_id: parcelId,
      address_line: addressLine,
      city,
      state,
      postal_code: postalCode,
      county,
      loan_purpose: loanPurpose,
      property_usage: propertyUsage,
      note_amount_usd: noteAmount,
      note_rate_pct: noteRatePct,
      ltv_ratio_pct: ltvRatioPct,
      estimated_value_usd: estValueUsd,
      ...(Number.isFinite(latRaw) && Number.isFinite(lonRaw) && (latRaw !== 0 || lonRaw !== 0)
        ? { latitude: round7(latRaw), longitude: round7(lonRaw) }
        : {}),
    };
    rows.push(row);

    if (Number.isFinite(latRaw) && Number.isFinite(lonRaw) && (latRaw !== 0 || lonRaw !== 0)) {
      features.push({
        type: 'Point',
        coordinates: [round7(lonRaw), round7(latRaw)],
        properties: row,
      });
    } else {
      warnings.push(`MISMO deal ${dealId} missing LatitudeNumber/LongitudeNumber; defaulted Point(0, 0).`);
      features.push({
        type: 'Point',
        coordinates: [0, 0],
        properties: row,
      });
    }
  });

  if (rows.length === 0) {
    rows.push(flattenRecord(xmlNodeToCleanObject(root)));
  }

  return {
    sourceId: 'mismo-34-xml',
    modelName: 'MismoLoanDeal',
    rows,
    features,
    schemaFields: inferSchemaFromObject(rows[0] ?? {}),
  };
}

function parseNumericSlice(slice: string): number {
  const cleaned = slice.replace(/[$,\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseCountyTaxFixedWidth(raw: string, warnings: string[]): MunicipalParsed {
  const lines = raw
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0 && !l.trim().startsWith('#'));
  const rows: DataRow[] = [];
  const features: GeoFeatureIR[] = [];

  for (const line of lines) {
    if (/^PARCEL_ID\s+TAX_YEAR/i.test(line.trim())) continue;
    if (line.length < 40) {
      warnings.push(`Short fixed-width record (${line.length} chars) padded to layout.`);
    }
    const parcel_id = line.slice(0, 12).trim() || 'UNKNOWN';
    const tax_year = Number(line.slice(12, 16).trim()) || 2026;
    const situs_address = line.slice(16, 42).trim();
    const owner_entity = line.slice(42, 64).trim();
    const zoning_code = line.slice(64, 72).trim();
    const assessed_value_usd = parseNumericSlice(line.slice(72, 84));
    const tax_due_usd = parseNumericSlice(line.slice(84, 94));
    const lat = Number(line.slice(94, 104).trim());
    const lon = Number(line.slice(104, 115).trim());
    const delinquency_status = line.slice(115).trim() || 'UNKNOWN';

    const row: DataRow = {
      parcel_id,
      tax_year,
      situs_address,
      owner_entity,
      zoning_code,
      assessed_value_usd,
      tax_due_usd,
      ...(Number.isFinite(lat) && Number.isFinite(lon) ? { latitude: lat, longitude: lon } : {}),
      delinquency_status,
    };
    rows.push(row);

    if (Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)) {
      features.push({
        type: 'Point',
        coordinates: [round7(lon), round7(lat)],
        properties: row,
      });
    } else {
      features.push({
        type: 'Point',
        coordinates: [0, 0],
        properties: row,
      });
    }
  }

  return {
    sourceId: 'county-tax-fixedwidth',
    modelName: 'CountyTaxAssessment',
    rows,
    features,
    schemaFields: inferSchemaFromObject(rows[0] ?? {}),
  };
}

function normalizeCurrency(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  if (/^\$?-?\d{1,3}(?:,\d{3})*(?:\.\d+)?$/.test(v.trim())) {
    return Number(v.replace(/[$,]/g, ''));
  }
  return coerceScalar(v);
}

function parseAltaSettlementCsv(raw: string, warnings: string[]): MunicipalParsed {
  const parsedRows = parseDelimited(raw, ',');
  const rows: DataRow[] = [];
  const features: GeoFeatureIR[] = [];

  for (const r of parsedRows) {
    const clean: DataRow = {};
    for (const [k, v] of Object.entries(r)) {
      clean[k] = normalizeCurrency(v);
    }
    const bDeb = Number(clean.buyer_debit_usd ?? 0) || 0;
    const bCred = Number(clean.buyer_credit_usd ?? 0) || 0;
    const sDeb = Number(clean.seller_debit_usd ?? 0) || 0;
    const sCred = Number(clean.seller_credit_usd ?? 0) || 0;
    if (
      'buyer_debit_usd' in clean ||
      'buyer_credit_usd' in clean ||
      'seller_debit_usd' in clean ||
      'seller_credit_usd' in clean
    ) {
      clean.net_settlement_impact_usd = Number((bCred - bDeb + (sCred - sDeb)).toFixed(2));
    }
    rows.push(clean);

    const lat = Number(clean.latitude ?? clean.lat);
    const lon = Number(clean.longitude ?? clean.lon ?? clean.lng);
    if (Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)) {
      features.push({
        type: 'Point',
        coordinates: [round7(lon), round7(lat)],
        properties: clean,
      });
    } else {
      features.push({
        type: 'Point',
        coordinates: [0, 0],
        properties: clean,
      });
    }
  }

  if (rows.length === 0) {
    warnings.push('No ALTA settlement rows parsed.');
  }

  return {
    sourceId: 'alta-settlement-csv',
    modelName: 'AltaSettlementEntry',
    rows,
    features,
    schemaFields: inferSchemaFromObject(rows[0] ?? {}),
  };
}

export function parseMunicipalSource(
  sourceId: string,
  raw: string,
  warnings: string[]
): MunicipalParsed {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      sourceId,
      modelName: 'MunicipalRecord',
      rows: [],
      features: [],
      schemaFields: [],
    };
  }

  if (sourceId === 'metes-bounds-legal') return parseMetesBoundsLegal(trimmed, warnings);
  if (sourceId === 'reso-property-json') return parseResoPropertyJson(trimmed, warnings);
  if (sourceId === 'mismo-34-xml') return parseMismo34Xml(trimmed, warnings);
  if (sourceId === 'county-tax-fixedwidth') return parseCountyTaxFixedWidth(trimmed, warnings);
  if (sourceId === 'alta-settlement-csv') return parseAltaSettlementCsv(trimmed, warnings);

  const fallback = parseDelimited(trimmed, ',');
  return {
    sourceId,
    modelName: 'MunicipalRecord',
    rows: fallback,
    features: fallback.map((r) => ({ type: 'Point', coordinates: [0, 0], properties: r })),
    schemaFields: inferSchemaFromObject(fallback[0] ?? {}),
  };
}

const SPATIAL_TARGET_IDS = new Set([
  'geojson',
  'wkt',
  'ewkt-postgis',
  'topojson',
  'kml',
  'gpx',
  'csv-coords',
  'sql-postgis-insert',
  'duckdb-spatial-ddl',
]);

const SCHEMA_TARGET_IDS = new Set([
  'typescript-interfaces',
  'zod-schema',
  'valibot-schema',
  'typebox-schema',
  'pydantic-v2',
  'json-schema-2020',
  'prisma-model',
  'drizzle-pg-table',
  'avro-record-schema',
  'protobuf-proto3',
  'graphql-sdl',
  'rust-serde-struct',
  'go-json-struct',
]);

export function serializeMunicipalTarget(
  targetId: string,
  parsed: MunicipalParsed,
  dialect: DialectConfig
): string {
  const strictNulls = dialect.strictNulls ?? true;
  const indent = dialect.indent;

  if (SPATIAL_TARGET_IDS.has(targetId)) {
    if (targetId === 'csv-coords') {
      const delim = dialect.delimiter ?? ',';
      const csvRows: DataRow[] = parsed.features.map((f) => {
        const pt =
          f.type === 'Point'
            ? (f.coordinates as Coord)
            : f.type === 'LineString'
              ? ((f.coordinates as Coord[])[0] ?? [0, 0])
              : ((f.coordinates as Coord[][])[0]?.[0] ?? [0, 0]);
        return {
          ...f.properties,
          geom_type: f.type,
          lat: pt[1],
          lon: pt[0],
        };
      });
      return serializeDelimited(csvRows, delim);
    }

    const out = serializeSpatialTarget(targetId, parsed.features, dialect);
    if ((targetId === 'geojson' || targetId === 'topojson') && indent !== undefined) {
      try {
        const obj: unknown = JSON.parse(out);
        return indent === 0 ? JSON.stringify(obj) : JSON.stringify(obj, null, indent);
      } catch {
        return out;
      }
    }
    return out;
  }

  if (SCHEMA_TARGET_IDS.has(targetId)) {
    const fields =
      parsed.schemaFields.length > 0
        ? parsed.schemaFields
        : inferSchemaFromObject(parsed.rows[0] ?? {});
    const adjusted = strictNulls
      ? fields
      : fields.map((f) => ({ ...f, nullable: false }));
    const modelName =
      dialect.tableName && dialect.tableName !== 'proteus_records'
        ? dialect.tableName
        : parsed.modelName;
    return serializeSchemaTarget(targetId, modelName, adjusted, dialect);
  }

  return serializeTabularTarget(targetId, parsed.rows, dialect);
}

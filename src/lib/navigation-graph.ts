import {
  MATRIX_CATEGORIES,
  MATRIX_TOOLS,
  TOOLS_BY_CATEGORY,
  type MatrixCategoryId,
  type MatrixToolSpec,
} from '../data/matrix-registry';

export interface NavLinkItem {
  slug: string;
  shortTitle: string;
  sourceLabel: string;
  targetLabel: string;
  policy: MatrixToolSpec['assimilationPolicy'];
}

export interface MegaMenuSubcategory {
  name: string;
  count: number;
  tools: NavLinkItem[];
}

export interface MegaMenuDomain {
  id: MatrixCategoryId;
  code: string;
  label: string;
  totalCount: number;
  subcategories: MegaMenuSubcategory[];
}

export interface CompatibleSwitchers {
  alternativeSources: NavLinkItem[];
  alternativeTargets: NavLinkItem[];
  downstreamPipes: NavLinkItem[];
}

export interface ScenarioPreset {
  id: 'canonical' | 'stress_edge' | 'pii_redaction_demo';
  label: string;
  badge: string;
  description: string;
  input: string;
}

function toNavLinkItem(t: MatrixToolSpec): NavLinkItem {
  return {
    slug: t.slug,
    shortTitle: t.shortTitle,
    sourceLabel: t.sourceFormat.shortLabel,
    targetLabel: t.targetFormat.shortLabel,
    policy: t.assimilationPolicy,
  };
}

function selectDiverseTools(tools: MatrixToolSpec[], maxCount: number): NavLinkItem[] {
  if (maxCount <= 0 || tools.length === 0) return [];
  const buckets = new Map<string, MatrixToolSpec[]>();
  for (const t of tools) {
    const arr = buckets.get(t.sourceFormat.id) ?? [];
    arr.push(t);
    buckets.set(t.sourceFormat.id, arr);
  }
  const queues = Array.from(buckets.values());
  const picked: NavLinkItem[] = [];
  let depth = 0;
  while (picked.length < maxCount) {
    let added = false;
    for (const q of queues) {
      const item = q[depth];
      if (item) {
        picked.push(toNavLinkItem(item));
        added = true;
        if (picked.length >= maxCount) break;
      }
    }
    if (!added) break;
    depth += 1;
  }
  return picked;
}

export function getMegaMenuTree(maxToolsPerSubcat = 8): MegaMenuDomain[] {
  const domainOrder: MatrixCategoryId[] = [
    'geospatial-tabular',
    'regulated-fintech-sec',
    'ops-schema-codegen',
  ];

  return domainOrder.map((catId) => {
    const meta = MATRIX_CATEGORIES[catId];
    const domainTools = TOOLS_BY_CATEGORY[catId];
    const bySubcat = new Map<string, MatrixToolSpec[]>();
    for (const t of domainTools) {
      const list = bySubcat.get(t.subcategory) ?? [];
      list.push(t);
      bySubcat.set(t.subcategory, list);
    }

    const subcategories: MegaMenuSubcategory[] = Array.from(bySubcat.entries()).map(
      ([name, list]) => ({
        name,
        count: list.length,
        tools: selectDiverseTools(list, maxToolsPerSubcat),
      })
    );

    return {
      id: catId,
      code: meta.code,
      label: meta.label,
      totalCount: domainTools.length,
      subcategories,
    };
  });
}

export function getCompatibleSwitchers(
  tool: MatrixToolSpec,
  limit = 14
): CompatibleSwitchers {
  const sortWithPriority = (candidates: MatrixToolSpec[]): MatrixToolSpec[] => {
    return [...candidates].sort((a, b) => {
      const aRev = a.slug === tool.reverseSlug ? 0 : 1;
      const bRev = b.slug === tool.reverseSlug ? 0 : 1;
      if (aRev !== bRev) return aRev - bRev;
      const aFam = a.engineFamily === tool.engineFamily ? 0 : 1;
      const bFam = b.engineFamily === tool.engineFamily ? 0 : 1;
      if (aFam !== bFam) return aFam - bFam;
      const aCat = a.category === tool.category ? 0 : 1;
      const bCat = b.category === tool.category ? 0 : 1;
      return aCat - bCat;
    });
  };

  const altSourceCandidates = MATRIX_TOOLS.filter(
    (t) => t.targetFormat.id === tool.targetFormat.id && t.slug !== tool.slug
  );
  const altTargetCandidates = MATRIX_TOOLS.filter(
    (t) => t.sourceFormat.id === tool.sourceFormat.id && t.slug !== tool.slug
  );
  const downstreamCandidates = MATRIX_TOOLS.filter(
    (t) => t.sourceFormat.id === tool.targetFormat.id && t.slug !== tool.slug
  );

  return {
    alternativeSources: sortWithPriority(altSourceCandidates)
      .slice(0, limit)
      .map(toNavLinkItem),
    alternativeTargets: sortWithPriority(altTargetCandidates)
      .slice(0, limit)
      .map(toNavLinkItem),
    downstreamPipes: sortWithPriority(downstreamCandidates)
      .slice(0, limit)
      .map(toNavLinkItem),
  };
}

const STRESS_PRESETS: Record<string, string> = {
  geojson: JSON.stringify(
    {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { parcel_id: '040A-05-028', zoning: 'RS-1D', assessed_usd: 184500, delinquent: true },
          geometry: {
            type: 'Polygon',
            coordinates: [[[-86.44381, 36.98512], [-86.44315, 36.98512], [-86.44315, 36.98468], [-86.44381, 36.98468], [-86.44381, 36.98512]]],
          },
        },
        {
          type: 'Feature',
          properties: { parcel_id: '039B-08-017', zoning: 'RM-3', assessed_usd: 491160, delinquent: true },
          geometry: {
            type: 'Polygon',
            coordinates: [[[-86.4561, 36.9922], [-86.4552, 36.9922], [-86.4552, 36.9915], [-86.4561, 36.9915], [-86.4561, 36.9922]]],
          },
        },
        {
          type: 'Feature',
          properties: { parcel_id: 'CORRIDOR-31W', zoning: 'HB', assessed_usd: 0, delinquent: false },
          geometry: {
            type: 'LineString',
            coordinates: [[-86.4491, 36.9812], [-86.4455, 36.9838], [-86.4418, 36.9869]],
          },
        },
        {
          type: 'Feature',
          properties: { parcel_id: '051A-37-049', zoning: 'LI', assessed_usd: 312000, delinquent: false },
          geometry: { type: 'Point', coordinates: [-86.46125, 36.97442] },
        },
      ],
    },
    null,
    2
  ),
  wkt: [
    'POLYGON ((-86.44381 36.98512, -86.44315 36.98512, -86.44315 36.98468, -86.44381 36.98468, -86.44381 36.98512))',
    'POLYGON ((-86.4561 36.9922, -86.4552 36.9922, -86.4552 36.9915, -86.4561 36.9915, -86.4561 36.9922))',
    'LINESTRING (-86.4491 36.9812, -86.4455 36.9838, -86.4418 36.9869)',
    'POINT (-86.45521 36.99104)',
    'POINT (-86.46125 36.97442)',
  ].join('\n'),
  'ewkt-postgis': [
    'SRID=4326;POLYGON((-86.44381 36.98512, -86.44315 36.98512, -86.44315 36.98468, -86.44381 36.98468, -86.44381 36.98512))',
    'SRID=4326;LINESTRING(-86.4491 36.9812, -86.4455 36.9838, -86.4418 36.9869)',
    'SRID=4326;POINT(-86.45521 36.99104)',
    'SRID=4326;POINT(-86.46125 36.97442)',
  ].join('\n'),
  topojson: JSON.stringify(
    {
      type: 'Topology',
      transform: { scale: [0.0001, 0.0001], translate: [-86.46, 36.98] },
      objects: {
        parcels: {
          type: 'GeometryCollection',
          geometries: [
            { type: 'Polygon', arcs: [[0]], properties: { parcel_id: '040A-05-028', assessed_usd: 184500 } },
            { type: 'Polygon', arcs: [[1]], properties: { parcel_id: '039B-08-017', assessed_usd: 292000 } },
            { type: 'Point', coordinates: [-86.45521, 36.99104], properties: { parcel_id: '039A-03-178', assessed_usd: 142000 } },
          ],
        },
      },
      arcs: [
        [[162, 51], [7, 0], [0, -4], [-7, 0], [0, 4]],
        [[40, 120], [9, 0], [0, -7], [-9, 0], [0, 7]],
      ],
    },
    null,
    2
  ),
  kml: `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n  <Document>\n    <Placemark><name>Parcel 040A-05-028</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-86.44381,36.98512,0 -86.44315,36.98512,0 -86.44315,36.98468,0 -86.44381,36.98468,0 -86.44381,36.98512,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>\n    <Placemark><name>Corridor Segment</name><LineString><coordinates>-86.4491,36.9812,0 -86.4455,36.9838,0 -86.4418,36.9869,0</coordinates></LineString></Placemark>\n    <Placemark><name>Parcel 039A-03-178</name><Point><coordinates>-86.45521,36.99104,0</coordinates></Point></Placemark>\n  </Document>\n</kml>`,
  gpx: `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="ProteusStressBench">\n  <wpt lat="36.98512" lon="-86.44381"><name>040A-05-028</name></wpt>\n  <wpt lat="36.99104" lon="-86.45521"><name>039A-03-178</name></wpt>\n  <wpt lat="36.97442" lon="-86.46125"><name>051A-37-049</name></wpt>\n  <trk><name>SurveyTraverse</name><trkseg><trkpt lat="36.9812" lon="-86.4491"></trkpt><trkpt lat="36.9838" lon="-86.4455"></trkpt><trkpt lat="36.9869" lon="-86.4418"></trkpt></trkseg></trk>\n</gpx>`,
  'csv-coords': `parcel_id,zoning,assessed_usd,lat,lon\n040A-05-028,RS-1D,184500,36.98512,-86.44381\n039A-03-178,RM-3,142000,36.99104,-86.45521\n039B-08-017,RM-3,292000,36.99220,-86.45610\n051A-37-049,LI,312000,36.97442,-86.46125`,
  'esri-feature-json': JSON.stringify(
    {
      geometryType: 'esriGeometryPolygon',
      spatialReference: { wkid: 4326 },
      features: [
        { attributes: { parcel_id: '040A-05-028', zoning: 'RS-1D', assessed_usd: 184500 }, geometry: { rings: [[[-86.44381, 36.98512], [-86.44315, 36.98512], [-86.44315, 36.98468], [-86.44381, 36.98468], [-86.44381, 36.98512]]] } },
        { attributes: { parcel_id: '039B-08-017', zoning: 'RM-3', assessed_usd: 292000 }, geometry: { rings: [[[-86.4561, 36.9922], [-86.4552, 36.9922], [-86.4552, 36.9915], [-86.4561, 36.9915], [-86.4561, 36.9922]]] } },
      ],
    },
    null,
    2
  ),
  'parquet-rowgroup-json': JSON.stringify(
    {
      schema: [
        { name: 'parcel_id', type: 'BYTE_ARRAY', logicalType: 'STRING' },
        { name: 'tax_year', type: 'INT32' },
        { name: 'delinquent_usd', type: 'DOUBLE' },
        { name: 'is_active', type: 'BOOLEAN' },
      ],
      rowGroups: [
        {
          rows: [
            { parcel_id: '040A-05-028', tax_year: 2025, delinquent_usd: 2841.5, is_active: true },
            { parcel_id: '039A-03-178', tax_year: 2025, delinquent_usd: 4190.25, is_active: true },
          ],
        },
        {
          rows: [
            { parcel_id: '039B-08-017', tax_year: 2024, delinquent_usd: 0.0, is_active: false },
            { parcel_id: '051A-37-049', tax_year: 2026, delinquent_usd: 8140.75, is_active: true },
          ],
        },
      ],
    },
    null,
    2
  ),
  'arrow-ipc-json': JSON.stringify(
    {
      schema: {
        fields: [
          { name: 'sku', type: { name: 'utf8' } },
          { name: 'warehouse_code', type: { name: 'utf8' } },
          { name: 'qty_on_hand', type: { name: 'int', bitWidth: 32 } },
          { name: 'unit_cost_usd', type: { name: 'floatingpoint', precision: 'DOUBLE' } },
        ],
      },
      batches: [
        {
          count: 4,
          columns: [
            { name: 'sku', DATA: ['IND-VALVE-400', 'PUMP-SEAL-92', 'FLANGE-12MM', 'GAUGE-PSI-50'] },
            { name: 'warehouse_code', DATA: ['SDF-01', 'BNA-04', 'BWG-02', 'LEX-03'] },
            { name: 'qty_on_hand', DATA: [142, 68, 0, 512] },
            { name: 'unit_cost_usd', DATA: [84.5, 29.95, 14.0, 118.25] },
          ],
        },
      ],
    },
    null,
    2
  ),
  jsonl: [
    `{"record_id":"ORD-9001","vendor":"APEX INDUSTRIAL","amount_usd":4820.50,"tax_exempt":true,"region":"US-KY"}`,
    `{"record_id":"ORD-9002","vendor":"VALLEY STEEL","amount_usd":1290.00,"tax_exempt":false,"region":"US-TN"}`,
    `{"record_id":"ORD-9003","vendor":"BARREN RIVER FOUNDRY","amount_usd":19450.75,"tax_exempt":false,"region":"US-KY"}`,
    `{"record_id":"ORD-9004","vendor":"CUMBERLAND LOGISTICS","amount_usd":null,"tax_exempt":true,"region":"US-IN"}`,
  ].join('\n'),
  ndjson: [
    `{"event_id":"EVT-101","node":"us-east-gw-01","status":"HEALTHY","latency_ms":14.2}`,
    `{"event_id":"EVT-102","node":"us-west-edge-02","status":"STANDBY","latency_ms":21.8}`,
    `{"event_id":"EVT-103","node":"edge-ord","status":"DEGRADED","latency_ms":2490.5}`,
    `{"event_id":"EVT-104","node":"us-east-gw-01","status":"HEALTHY","latency_ms":9.4}`,
  ].join('\n'),
  'relational-csv': [
    `vendor_id,company_name,category,annual_spend_usd,verified,updated_at`,
    `VND-101,"Bluegrass Aggregates, LLC",Materials,184250.00,true,2026-11-18T14:22:00Z`,
    `VND-102,Cumberland Civil Corp,Engineering,92400.50,true,2026-11-19T09:10:00Z`,
    `VND-103,"Ohio Valley Supply, Inc.",Logistics,412000.75,false,2026-11-24T17:45:00Z`,
    `VND-104,Mammoth Quarry Group,Materials,0.00,true,2026-11-26T08:00:00Z`,
  ].join('\n'),
  tsv: [
    `sku\tdescription\tunit_price_usd\tstock_qty`,
    `BRG-2204\tIndustrial Bearing Assembly\t48.75\t310`,
    `GKT-8810\tHigh-Temp Flange Gasket\t12.40\t1250`,
    `VLV-9910\t316SS Check Valve 2in\t189.00\t44`,
    `MTR-5501\tVariable Frequency Drive 5HP\t1420.50\t9`,
  ].join('\n'),
  'psv-pipe': [
    `parcel_id|county|tax_year|principal_due|penalty_due|status`,
    `040A-05-028|WARREN|2025|2140.00|321.00|DELINQUENT`,
    `051A-37-049|WARREN|2025|1680.50|0.00|CURRENT`,
    `039B-08-017|WARREN|2024|4810.25|962.05|DELINQUENT`,
    `028C-12-004|DAVIESS|2026|980.00|147.00|DELINQUENT`,
  ].join('\n'),
  'nested-json-catalog': JSON.stringify(
    {
      catalog_id: 'B2B-MRO-2026-STRESS',
      suppliers: [
        { supplier_code: 'SUP-401', company: 'Ohio Valley Hydraulics', hq: { city: 'Louisville', state: 'KY', zip: '40202' }, terms: { net_days: 30, freight_fob: 'ORIGIN' } },
        { supplier_code: 'SUP-402', company: 'MidSouth Fasteners Inc', hq: { city: 'Nashville', state: 'TN', zip: '37201' }, terms: { net_days: 45, freight_fob: 'DESTINATION' } },
        { supplier_code: 'SUP-403', company: 'Bluegrass Controls LLC', hq: { city: 'Bowling Green', state: 'KY', zip: '42101' }, terms: { net_days: 60, freight_fob: 'ORIGIN' } },
      ],
    },
    null,
    2
  ),
  'dynamodb-item-json': JSON.stringify(
    [
      { pk: { S: 'ASSET#040A-05-028' }, valuation_usd: { N: '184500' }, inspected: { BOOL: true }, tags: { SS: ['commercial', 'zoned-rs1d'] } },
      { pk: { S: 'ASSET#039A-03-178' }, valuation_usd: { N: '142000' }, inspected: { BOOL: false }, tags: { SS: ['multi-family', 'watchlist'] } },
      { pk: { S: 'ASSET#039B-08-017' }, valuation_usd: { N: '491160' }, inspected: { BOOL: true }, tags: { SS: ['industrial', 'priority'] } },
      { pk: { S: 'ASSET#051A-37-049' }, valuation_usd: { N: '312000' }, inspected: { BOOL: false }, tags: { SS: ['vacant', 'delinquent'] } },
    ],
    null,
    2
  ),
  'x12-850-po': `ISA*00*          *00*          *ZZ*BUYERORG01     *ZZ*SUPPLIER99     *261126*1200*U*00401*000000101*0*P*>~\nGS*PO*BUYERORG01*SUPPLIER99*20261126*1200*101*X*004010~\nST*850*0001~\nBEG*00*NE*STRESS-PO-88410**20261126~\nN1*ST*CENTRAL RECEIVING DOCK*92*WH-04~\nPO1*001*120*EA*42.50*PE*BP*VALVE-884-SS~\nPO1*002*50*BX*18.00*PE*BP*SEAL-KIT-10~\nPO1*003*200*FT*6.75*PE*BP*TUBE-316L-12~\nPO1*004*12*UN*340.00*PE*BP*ACTUATOR-24V~\nCTT*4*382~\nSE*9*0001~\nGE*1*101~\nIEA*1*000000101~`,
  'x12-810-invoice': `ISA*00*          *00*          *ZZ*SUPPLIER99     *ZZ*BUYERORG01     *261126*1430*U*00401*000000202*0*P*>~\nGS*IN*SUPPLIER99*BUYERORG01*20261126*1430*202*X*004010~\nST*810*0002~\nBIG*20261126*INV-77320*20261120*STRESS-PO-88410~\nN1*BT*ACCOUNTS PAYABLE DEPT*92*AP-01~\nIT1*001*120*EA*42.50**BP*VALVE-884-SS~\nIT1*002*50*BX*18.00**BP*SEAL-KIT-10~\nIT1*003*200*FT*6.75**BP*TUBE-316L-12~\nTDS*735000~\nSE*8*0002~\nGE*1*202~\nIEA*1*000000202~`,
  'edifact-orders': `UNB+UNOA:3+BUYERCO:14+SELLERCO:14+261126:1200+1001'\nUNH+1+ORDERS:D:96A:UN'\nBGM+220+ORD-STRESS-550+9'\nDTM+137:20261126:102'\nLIN+1++PN-90210:BP'\nQTY+21:40:PCE'\nPRI+AAA:125.50'\nLIN+2++PN-90211:BP'\nQTY+21:120:KGM'\nPRI+AAA:18.25'\nLIN+3++PN-90212:BP'\nQTY+21:8:SET'\nPRI+AAA:940.00'\nUNT+13+1'\nUNZ+1+1001'`,

  // Healthcare (synthetic test fixtures strictly)
  'hl7-v2-adt': `MSH|^~\\&|EHR_TEST|FACILITY_SYNTH|INTERFACE|DEST|202611261200||ADT^A01|MSG0001|P|2.5.1\nEVN|A01|202611261200\nPID|1||PAT-SYNTH-001^^^TESTMRN||TESTPATIENT^JANE^A||19800101|F|||100 TEST BLVD^^ANYTOWN^KY^42101\nPV1|1|I|WARD3^301^A||||12345^SYNTHDOC^ROBERT|||MED\nOBX|1|NM|8480-6^SYSTOLIC BP^LN||118|mmHg|90-120|N|||F\nOBX|2|NM|8462-4^DIASTOLIC BP^LN||76|mmHg|60-80|N|||F`,
  'hl7-v2-oru': `MSH|^~\\&|LAB_SIM|FACILITY_SYNTH|EHR|DEST|202611261215||ORU^R01|MSG0002|P|2.5.1\nPID|1||PAT-SYNTH-002^^^TESTMRN||TESTPATIENT^ALEX^M||19750505|M\nOBR|1|ORD-100|LAB-200|24323-8^CMP PANEL^LN|||202611261200\nOBX|1|NM|2345-7^GLUCOSE^LN||94|mg/dL|70-99|N|||F\nOBX|2|NM|2160-0^CREATININE^LN||1.02|mg/dL|0.7-1.3|N|||F\nOBX|3|NM|2951-2^SODIUM^LN||140|mmol/L|136-145|N|||F`,
  'hl7-v2-orm': `MSH|^~\\&|CPOE_SIM|FACILITY_SYNTH|RAD|DEST|202611261300||ORM^O01|MSG0003|P|2.5.1\nPID|1||PAT-SYNTH-003^^^TESTMRN||TESTPATIENT^SAM||19900202|U\nORC|NW|ORD-SYNTH-771\nOBR|1|ORD-SYNTH-771||71046^CHEST XRAY 2V^CPT|||202611261300\nOBX|1|TX|71046^INDICATION^CPT||ROUTINE PREOP SCREENING||||||F`,
  'x12-837p-claim': `ISA*00*          *00*          *ZZ*SUBMITTERTEST  *ZZ*CLEARINGTEST   *261126*1000*^*00501*000000010*0*T*:~\nGS*HC*SUBMITTERTEST*CLEARINGTEST*20261126*1000*10*X*005010X222A1~\nST*837*0001*005010X222A1~\nNM1*85*2*SYNTHETIC CLINIC LLC*****XX*1999999992~\nNM1*IL*1*TESTSUBSCRIBER*PATRICIA****MI*SYNTHID0001~\nCLM*CLAIM-SYNTH-01*545.00***11:B:1*Y*A*Y*Y~\nSV1*HC:99214*185.00*UN*1***1~\nSV1*HC:93000*100.00*UN*1***1~\nSV1*HC:80053*140.00*UN*1***1~\nSV1*HC:36415*120.00*UN*1***1~\nSE*10*0001~\nGE*1*10~\nIEA*1*000000010~`,
  'x12-837i-institutional': `ISA*00*          *00*          *ZZ*HOSPITALSIM    *ZZ*CLEARINGTEST   *261126*1030*^*00501*000000011*0*T*:~\nGS*HC*HOSPITALSIM*CLEARINGTEST*20261126*1030*11*X*005010X223A2~\nST*837*0001*005010X223A2~\nNM1*85*2*REGIONAL TEST HOSPITAL*****XX*1888888884~\nCLM*INST-SYNTH-09*6400.00***11:A:1*Y*A*Y*Y~\nSV2*0450*HC:99284*2200.00*UN*1~\nSV2*0250**2000.00*UN*1~\nSV2*0300*HC:85025*1200.00*UN*1~\nSV2*0320*HC:71046*1000.00*UN*1~\nSE*9*0001~\nGE*1*11~\nIEA*1*000000011~`,
  'x12-835-era': `ISA*00*          *00*          *ZZ*PAYERSIM       *ZZ*PROVIDERTEST   *261126*1100*^*00501*000000012*0*T*:~\nGS*HP*PAYERSIM*PROVIDERTEST*20261126*1100*12*X*005010X221A1~\nST*835*0001~\nBPR*I*410.00*C*ACH*CTX*01*000000000*DA*0000000000*1999999999**01*000000000*DA*0000000000*20261126~\nCLP*CLAIM-SYNTH-01*1*545.00*410.00*35.00*12*PAYERREF100~\nCAS*CO*45*100.00~\nSVC*HC:99214*185.00*160.00**1~\nSVC*HC:93000*100.00*80.00**1~\nSVC*HC:80053*260.00*170.00**1~\nSE*9*0001~\nGE*1*12~\nIEA*1*000000012~`,
  'fhir-r4-bundle': JSON.stringify(
    {
      resourceType: 'Bundle',
      type: 'collection',
      entry: [
        { resource: { resourceType: 'Patient', id: 'PAT-SYNTH-001', gender: 'female', birthDate: '1980-01-01', name: [{ family: 'Testpatient', given: ['Jane'] }] } },
        { resource: { resourceType: 'Observation', id: 'OBS-SYNTH-01', status: 'final', code: { coding: [{ system: 'http://loinc.org', code: '2345-7', display: 'Glucose' }] }, valueQuantity: { value: 94, unit: 'mg/dL' } } },
        { resource: { resourceType: 'Observation', id: 'OBS-SYNTH-02', status: 'final', code: { coding: [{ system: 'http://loinc.org', code: '2160-0', display: 'Creatinine' }] }, valueQuantity: { value: 1.02, unit: 'mg/dL' } } },
      ],
    },
    null,
    2
  ),

  // Fintech
  'swift-mt103': `{1:F01EXAMPBANKXXX0000000000}{2:I103DESTBANKXXXXN}{4:\n:20:REF-STRESS-20261126\n:23B:CRED\n:32A:261126USD842500,50\n:50K:/0000000001\nACME MANUFACTURING CORP\nLOUISVILLE KY US\n:59:/0000000002\nMIDWEST LOGISTICS LLC\nCHICAGO IL US\n:70:INV-88210 MULTI-BATCH SETTLEMENT\n:71A:SHA\n:72:/ACC/PRIORITY TREASURY ROUTING\n-}`,
  'swift-mt940': `{1:F01EXAMPBANKXXX0000000000}{2:I940DESTBANKXXXXN}{4:\n:20:STMT-STRESS-20261126\n:25:EXAMPBANK/0000000001\n:28C:00124/002\n:60F:C261125USD500000,00\n:61:2611261126D12500,00NTRFWIREREF001\n:86:VENDOR SETTLEMENT TEST-PO-88410\n:61:2611261126C48000,00NTRFWIREREF002\n:86:INBOUND RECEIPT INV-77320\n:62F:C261126USD535500,00\n-}`,
  'iso20022-pain001': `<?xml version="1.0" encoding="UTF-8"?>\n<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09">\n  <CstmrCdtTrfInitn>\n    <GrpHdr><MsgId>MSG-STRESS-9902</MsgId><CreDtTm>2026-11-26T14:00:00Z</CreDtTm><NbOfTxs>2</NbOfTxs></GrpHdr>\n    <PmtInf>\n      <PmtInfId>PMT-STRESS-01</PmtInfId>\n      <CdtTrfTxInf>\n        <PmtId><EndToEndId>E2E-SYNTH-401</EndToEndId></PmtId>\n        <Amt><InstdAmt Ccy="USD">142500.75</InstdAmt></Amt>\n        <Cdtr><Nm>SYNTHETIC VENDOR CORP</Nm></Cdtr>\n      </CdtTrfTxInf>\n    </PmtInf>\n  </CstmrCdtTrfInitn>\n</Document>`,
  'iso20022-camt053': `<?xml version="1.0" encoding="UTF-8"?>\n<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">\n  <BkToCstmrStmt>\n    <GrpHdr><MsgId>CAMT-STRESS-02</MsgId><CreDtTm>2026-11-26T18:00:00Z</CreDtTm></GrpHdr>\n    <Stmt>\n      <Id>STMT-002</Id>\n      <Ntry><Amt Ccy="USD">218950.25</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-11-26</Dt></BookgDt><AddtlNtryInf>TREASURY SWEEP BATCH 02</AddtlNtryInf></Ntry>\n    </Stmt>\n  </BkToCstmrStmt>\n</Document>`,
  'nacha-ach-batch': `101 000000000 0000000002611261200A094101EXAMPLE TREASURY BANK  ACME PAYROLL CORP            \n5200ACME PAYROLL CORP                   PPDPAYROLL   261126261126   1000000000000001\n622000000000000000000001000000000125000SYNTH001       SYNTHETIC PAYEE A       0000000010000001\n622000000000000000000002000000000248500SYNTH002       SYNTHETIC PAYEE B       0000000010000002\n627000000000000000000003000000000050000SYNTH003       SYNTHETIC DEBIT C       0000000010000003\n8200000003000000000000000000000500000000003735000000000000000000000000000000000000000001\n90000010000010000000300000000000000000500000000373500                                       `,
  'fix-44-execution': `8=FIX.4.4|9=188|35=8|49=VENUE_SIM|56=DESK_SIM|34=99|52=20261126-15:30:00.120|37=ORD-9910|17=EXEC-4402|150=F|39=1|55=NVDA|54=1|32=450|31=138.75|151=550|14=450|58=PARTIAL FILL EDGE|10=142|`,

  // API
  'har-12-archive': JSON.stringify(
    {
      log: {
        version: '1.2',
        entries: [
          { request: { method: 'POST', url: 'https://api.example.com/v1/parcels/lookup?county=warren', headers: [{ name: 'Content-Type', value: 'application/json' }], postData: { mimeType: 'application/json', text: '{"parcelId":"040A-05-028","includeDelinquency":true}' } }, response: { status: 200 } },
          { request: { method: 'GET', url: 'https://api.example.com/v1/parcels/039A-03-178/tax-history', headers: [{ name: 'Accept', value: 'application/json' }] }, response: { status: 200 } },
          { request: { method: 'PUT', url: 'https://api.example.com/v1/watchlists/warren', headers: [{ name: 'Content-Type', value: 'application/json' }], postData: { mimeType: 'application/json', text: '{"active":true,"thresholdUsd":1500}' } }, response: { status: 204 } },
        ],
      },
    },
    null,
    2
  ),
  'curl-command': `curl -X PUT 'https://api.example.com/v1/orders/quote?expedited=true' \\\n  -H 'Content-Type: application/json' \\\n  -H 'X-Trace-Id: trace-stress-001' \\\n  -d '{"sku":"VALVE-884-SS","quantity":250,"rush":true,"warehouses":["SDF-01","BNA-04"]}'`,
  'openapi-31-json': JSON.stringify(
    {
      openapi: '3.1.0',
      info: { title: 'Logistics Telemetry API', version: '2.0.0' },
      servers: [{ url: 'https://api.example.com/v2' }],
      paths: {
        '/shipments/{id}': { get: { operationId: 'getShipmentStatus', responses: { '200': { description: 'OK' } } } },
        '/shipments': { post: { operationId: 'createShipment', responses: { '201': { description: 'Created' } } } },
        '/shipments/{id}/cancel': { delete: { operationId: 'cancelShipment', responses: { '204': { description: 'Deleted' } } } },
      },
    },
    null,
    2
  ),
  'openapi-31-yaml': `openapi: 3.1.0\ninfo:\n  title: Logistics Telemetry API\n  version: 2.0.0\nservers:\n  - url: https://api.example.com/v2\npaths:\n  /shipments/bulk:\n    post:\n      operationId: createBulkShipment\n      responses:\n        '202':\n          description: Accepted`,
  'postman-v21': JSON.stringify(
    {
      info: { name: 'Warehouse Dispatch API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [
        { name: 'Create Dispatch', request: { method: 'POST', url: { raw: 'https://api.example.com/v1/dispatches' }, body: { mode: 'raw', raw: '{"dock":"WH-04","pallets":14}' } } },
        { name: 'List Dispatches', request: { method: 'GET', url: { raw: 'https://api.example.com/v1/dispatches?status=open' } } },
        { name: 'Close Dispatch', request: { method: 'PATCH', url: { raw: 'https://api.example.com/v1/dispatches/991' }, body: { mode: 'raw', raw: '{"closed":true}' } } },
      ],
    },
    null,
    2
  ),
  'graphql-sdl': `type ParcelAsset {\n  id: ID!\n  parcelNumber: String!\n  assessedValueUsd: Float!\n  taxDelinquent: Boolean!\n  delinquentYears: Int!\n  zoningCode: String\n  updatedAt: String!\n}\n\ntype Query {\n  parcelAsset(id: ID!): ParcelAsset\n}`,

  // Schedule
  'posix-cron': `*/5,17 0-23 * 1-12 1,3,5`,
  'quartz-cron': `0 0/5 0-23 ? * MON,WED,FRI *`,
  'aws-eventbridge-cron': `cron(0/5 0-23 ? * MON,WED,FRI *)`,
  'systemd-calendar': `Mon..Fri *-*-* 00..23:00/5:00`,
  'k8s-cronjob-yaml': `apiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: proteus-highfreq-reconcile\nspec:\n  schedule: "*/5 0-23 * * 1,3,5"\n  jobTemplate:\n    spec:\n      template:\n        spec:\n          containers:\n            - name: worker\n              image: ghcr.io/proteus/etl:2026.11\n          restartPolicy: OnFailure`,
  'github-actions-cron': `on:\n  schedule:\n    - cron: '*/5 0-23 * * 1,3,5'`,
  'airflow-schedule': `with DAG("proteus_highfreq_reconcile", schedule="*/5 0-23 * * 1,3,5", catchup=False) as dag:\n    pass`,

  // Schema
  'json-payload': JSON.stringify(
    {
      batch_id: '550e8400-e29b-41d4-a716-446655440000',
      parcel_number: '040A-05-028',
      assessed_usd: 184500.5,
      delinquent_years: 3,
      tax_rate_pct: 1.14,
      delinquent: true,
      notes: null,
      inspected_at: '2026-11-26T16:45:00Z',
      tags: ['commercial', 'verified', 'priority'],
      owner: { entity_name: 'BLUEGRASS HOLDINGS LLC', state: 'KY', active: true },
    },
    null,
    2
  ),
  'yaml-manifest': `service_name: catalog-sync-worker\nport: 8080\nmax_payload_mb: 5.0\nfailover_enabled: true\nprimary_node: us-east-gw-01\nfailover_node: us-west-edge-02\nretry_limit: 3\ntags:\n  - edge\n  - telemetry\n  - failover`,
  'toml-config': `service_name = "catalog-sync-worker"\nport = 8080\ntimeout_ms = 2500\nmax_payload_mb = 5.0\nfailover_enabled = true\ncompression = "gzip"`,
  'sql-create-table': `CREATE TABLE distressed_parcels (\n  id INTEGER PRIMARY KEY,\n  parcel_id VARCHAR(32) NOT NULL,\n  assessed_usd NUMERIC(12,2) NOT NULL,\n  delinquent_usd DOUBLE PRECISION,\n  delinquent_years INT DEFAULT 0,\n  verified BOOLEAN NOT NULL,\n  record_uuid UUID NOT NULL,\n  updated_at TIMESTAMP\n);`,
  'dotenv-schema': `PORT=8080\nINGEST_TIMEOUT_MS=2500\nENABLE_FAILOVER=true\nMAX_RATE_RATIO=0.95\nSITE_ORIGIN=https://proteusmatrix.com\nMAX_BATCH_FILES=500`,

  // Observability
  'nginx-access-log': [
    `198.51.100.14 - - [26/Nov/2026:14:22:08 +0000] "POST /api/v1/ingest HTTP/1.1" 202 512 "https://matrix.example.com/" "ProteusProbe/2.1"`,
    `203.0.113.42 - - [26/Nov/2026:14:22:11 +0000] "GET /api/v1/parcels/040A-05-028 HTTP/1.1" 200 1840 "-" "Mozilla/5.0"`,
    `192.0.2.88 - - [26/Nov/2026:14:22:15 +0000] "GET /api/v1/export/bulk HTTP/1.1" 502 256 "-" "curl/8.5.0"`,
    `198.51.100.99 - - [26/Nov/2026:14:22:19 +0000] "PUT /api/v1/rules HTTP/1.1" 404 128 "-" "Go-http-client/2.0"`,
    `203.0.113.7 - - [26/Nov/2026:14:22:22 +0000] "DELETE /api/v1/cache/stale HTTP/1.1" 204 0 "-" "ProteusCLI/1.0"`,
  ].join('\n'),
  'syslog-rfc5424': [
    `<165>1 2026-11-26T14:22:10.000Z us-east-gw-01 catalog-sync-worker 4821 ID47 [meta sequenceId="1"] Accepted compressed batch sha256=deadbeef`,
    `<131>1 2026-11-26T14:22:14.250Z us-west-edge-02 ha-gateway 1094 ID48 [meta failover="true"] Primary upstream timeout 2500ms; spooled locally`,
    `<128>1 2026-11-26T14:22:18.900Z us-east-gw-01 kernel 1 ID49 - Emergency disk pressure threshold reached on /var/lib/proteus`,
    `<134>1 2026-11-26T14:22:20.100Z us-west-edge-02 replay-worker 2210 ID50 [replay count="12"] Replayed spooled batch successfully`,
  ].join('\n'),
  'cef-security-log': [
    `CEF:0|ProteusSec|EdgeGateway|2.4.1|1004|RateLimitExceeded|6|src=198.51.100.77 dst=203.0.113.10 spt=54122 dpt=443 proto=TCP act=blocked suser=svc_probe_test rt=1700000000`,
    `CEF:0|ProteusSec|EdgeGateway|2.4.1|2009|HmacSignatureInvalid|9|src=192.0.2.91 dst=203.0.113.10 spt=49810 dpt=8080 proto=TCP act=dropped request=/v1/ingest rt=1700000015`,
    `CEF:0|ProteusSec|WAF\\|Core|3.0|3012|SqlInjectionAttempt|10|src=198.51.100.201 dst=203.0.113.10 spt=61200 dpt=443 proto=HTTPS act=quarantined msg=Blocked suspicious payload rt=1700000042`,
  ].join('\n'),
  'prometheus-openmetrics': [
    `# HELP http_requests_total Total HTTP requests handled by edge worker`,
    `# TYPE http_requests_total counter`,
    `http_requests_total{method="POST",status="202",node="us-east-gw-01"} 42.5 1700000000`,
    `http_requests_total{method="GET",status="200",node="us-west-edge-02"} 184 1700000000`,
    `http_requests_total{method="POST",status="502",node="us-east-gw-01"} 3 1700000010`,
    `# HELP worker_queue_depth Current spooled payload depth`,
    `# TYPE worker_queue_depth gauge`,
    `worker_queue_depth{queue="ingest",node="us-west-edge-02"} 7 1700000015`,
    `http_request_duration_seconds_bucket{le="0.05",node="us-east-gw-01"} 41 1700000020`,
  ].join('\n'),
  'docker-compose-yaml': [
    `services:`,
    `  ingest-api:`,
    `    image: ghcr.io/proteus/ingest-daemon:2026.11`,
    `    restart: unless-stopped`,
    `    ports:`,
    `      - "8080:8080"`,
    `    environment:`,
    `      PORT: "8080"`,
    `      ROLE: "primary-gateway"`,
    `    deploy:`,
    `      replicas: 3`,
    `  replay-worker:`,
    `    image: ghcr.io/proteus/replay-worker:2026.11`,
    `    restart: always`,
    `    ports:`,
    `      - "8081:8081"`,
    `    depends_on:`,
    `      - ingest-api`,
    `  metrics-exporter:`,
    `    image: prom/node-exporter:v1.8.2`,
    `    ports:`,
    `      - "9100:9100"`,
  ].join('\n'),
  'terraform-hcl-vars': [
    `variable "cluster_name" {`,
    `  type        = string`,
    `  description = "Primary ingestion cluster identifier"`,
    `  default     = "prod-cluster-east"`,
    `}`,
    `variable "worker_replicas" {`,
    `  type        = number`,
    `  default     = 6`,
    `}`,
    `variable "max_timeout_sec" {`,
    `  type        = number`,
    `  default     = 2.5`,
    `}`,
    `variable "enable_airgap_lock" {`,
    `  type        = bool`,
    `  default     = true`,
    `}`,
    `variable "allowed_cidrs" {`,
    `  type        = list(string)`,
    `  default     = ["10.100.10.0/24", "192.0.2.0/24", "198.51.100.0/24"]`,
    `}`,
    `variable "node_labels" {`,
    `  type        = map(string)`,
    `  default     = { tier = "edge", region = "us-central" }`,
    `}`,
  ].join('\n'),
  'xml-document': [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<EventBatch environment="production" cluster="prod-cluster-east">`,
    `  <Event id="EVT-101" severity="INFO"><Node>us-east-gw-01</Node><LatencyMs>14.2</LatencyMs><Accepted>true</Accepted></Event>`,
    `  <Event id="EVT-102" severity="WARN"><Node>us-west-edge-02</Node><LatencyMs>48.7</LatencyMs><Accepted>true</Accepted></Event>`,
    `  <Event id="EVT-103" severity="ERROR"><Node>edge-dfw</Node><LatencyMs>2501.0</LatencyMs><Accepted>false</Accepted></Event>`,
    `</EventBatch>`,
  ].join('\n'),

  // Municipal
  'reso-property-json': JSON.stringify(
    {
      value: [
        { ListingKey: 'RESO-SYNTH-1001', ParcelNumber: '040A-05-028', StandardStatus: 'Active', ListPrice: 289000, City: 'Bowling Green', StateOrProvince: 'KY', Latitude: 36.98512, Longitude: -86.44381, LivingArea: 1840, YearBuilt: 1998 },
        { ListingKey: 'RESO-SYNTH-1002', ParcelNumber: '039A-03-178', StandardStatus: 'Pending', ListPrice: 215000, City: 'Bowling Green', StateOrProvince: 'KY', Latitude: 36.99104, Longitude: -86.45521, LivingArea: 1520, YearBuilt: 1986 },
        { ListingKey: 'RESO-SYNTH-1003', ParcelNumber: '039B-08-017', StandardStatus: 'Active', ListPrice: 491000, City: 'Bowling Green', StateOrProvince: 'KY', Latitude: 36.9922, Longitude: -86.4561, LivingArea: 3200, YearBuilt: null },
      ],
    },
    null,
    2
  ),
  'mismo-34-xml': `<?xml version="1.0" encoding="UTF-8"?>\n<MESSAGE MISMOVersionID="3.4.0">\n  <DEAL_SETS><DEAL_SET><DEALS>\n    <DEAL xlink:label="DEAL-SYNTH-01"><COLLATERALS><COLLATERAL><SUBJECT_PROPERTY><ADDRESS><AddressLineText>100 SYNTHETIC OAK AVE</AddressLineText><CityName>Bowling Green</CityName><StateCode>KY</StateCode><PostalCode>42101</PostalCode></ADDRESS><LOCATION_IDENTIFIER><ParcelIdentifier>040A-05-028</ParcelIdentifier><LatitudeNumber>36.98512</LatitudeNumber><LongitudeNumber>-86.44381</LongitudeNumber></LOCATION_IDENTIFIER><PROPERTY_DETAIL><PropertyEstimatedValueAmount>289000.00</PropertyEstimatedValueAmount></PROPERTY_DETAIL></SUBJECT_PROPERTY></COLLATERAL></COLLATERALS><LOANS><LOAN><LOAN_IDENTIFIERS><LOAN_IDENTIFIER><LoanIdentifier>LN-SYNTH-4401</LoanIdentifier></LOAN_IDENTIFIER></LOAN_IDENTIFIERS><TERMS_OF_LOAN><NoteAmount>216750.00</NoteAmount><NoteRatePercent>6.375</NoteRatePercent></TERMS_OF_LOAN></LOAN></LOANS></DEAL>\n    <DEAL xlink:label="DEAL-SYNTH-02"><COLLATERALS><COLLATERAL><SUBJECT_PROPERTY><ADDRESS><AddressLineText>240 DEMO PINE BLVD</AddressLineText><CityName>Bowling Green</CityName><StateCode>KY</StateCode><PostalCode>42101</PostalCode></ADDRESS><LOCATION_IDENTIFIER><ParcelIdentifier>039A-03-178</ParcelIdentifier><LatitudeNumber>36.99104</LatitudeNumber><LongitudeNumber>-86.45521</LongitudeNumber></LOCATION_IDENTIFIER><PROPERTY_DETAIL><PropertyEstimatedValueAmount>215000.00</PropertyEstimatedValueAmount></PROPERTY_DETAIL></SUBJECT_PROPERTY></COLLATERAL></COLLATERALS><LOANS><LOAN><LOAN_IDENTIFIERS><LOAN_IDENTIFIER><LoanIdentifier>LN-SYNTH-4402</LoanIdentifier></LOAN_IDENTIFIER></LOAN_IDENTIFIERS><TERMS_OF_LOAN><NoteAmount>172000.00</NoteAmount><NoteRatePercent>6.125</NoteRatePercent></TERMS_OF_LOAN></LOAN></LOANS></DEAL>\n  </DEALS></DEAL_SET></DEAL_SETS>\n</MESSAGE>`,
  'county-tax-fixedwidth': [
    `040A-05-028 2026100 SYNTHETIC OAK AVE     BLUEGRASS HOLDINGS LLC        RS-1D   000184500.000002140.50+36.985120-086.443810DELINQUENT`,
    `039A-03-178 2026240 DEMO PINE BLVD        CUMBERLAND TRUST TEST         RM-3    000142000.000000000.00+36.991040-086.455210CURRENT`,
    `039B-08-017 2026821 WENONA SYNTHETIC AVE  WARREN COUNTY DEMO LP         RM-3    000491160.000004663.70+36.992200-086.456100DELINQUENT`,
    `051A-37-049 2026500 INDUSTRIAL WAY TEST   BARREN VALLEY CORP            LI      000312000.000008140.25+36.974420-086.461250BANKRUPTCY`,
  ].join('\n'),
  'metes-bounds-legal': [
    `PARCEL 040A-05-028`,
    `BEGINNING AT 36.98512, -86.44381;`,
    `THENCE N 89°30'00" E 180.0 FT;`,
    `THENCE S 00°30'00" E 120.0 FT;`,
    `THENCE S 89°30'00" W 180.0 FT;`,
    `THENCE N 00°30'00" W 120.0 FT TO THE POINT OF BEGINNING.`,
    ``,
    `PARCEL 039B-08-017`,
    `BEGINNING AT 36.99220, -86.45610;`,
    `THENCE N 45°00'00" E 2.5 CHAINS;`,
    `THENCE DUE SOUTH 140.0 FT;`,
    `THENCE S 72°15'00" W 110.0 FT;`,
  ].join('\n'),
  'alta-settlement-csv': [
    `line_no,section,category,description,payee_or_payor,buyer_debit_usd,buyer_credit_usd,seller_debit_usd,seller_credit_usd,parcel_id,latitude,longitude,closing_date`,
    `101,Consideration,SalePrice,Contract Sales Price,Synthetic Escrow Co,"$289,000.00",0.00,0.00,"$289,000.00",040A-05-028,36.98512,-86.44381,2026-11-26`,
    `202,LoanFunds,NewLoan,First Mortgage Principal,Demo Lending Corp,0.00,"$216,750.00",0.00,0.00,040A-05-028,36.98512,-86.44381,2026-11-26`,
    `504,Prorations,Taxes,Warren County Tax Proration,County Sheriff Tax Office,0.00,"$1,920.50","$1,920.50",0.00,040A-05-028,36.98512,-86.44381,2026-11-26`,
    `1101,TitleCharges,SettlementFee,Title Examination Fee,Bluegrass Title Test LLC,"$1,250.00",0.00,0.00,0.00,040A-05-028,36.98512,-86.44381,2026-11-26`,
    `1302,Payoffs,MunicipalLien,Code Enforcement Lien Release,City Code Board Test,0.00,0.00,"$3,450.00",0.00,040A-05-028,36.98512,-86.44381,2026-11-26`,
  ].join('\n'),
};

function buildPiiRedactionDemoInput(tool: MatrixToolSpec): string {
  const src = tool.sourceFormat.id;

  // Hard Local Quarantine healthcare tools use synthetic PAT-SYNTH-999
  if (tool.assimilationPolicy === 'local_quarantine') {
    switch (src) {
      case 'hl7-v2-adt':
        return `MSH|^~\\&|EHR_TEST|FACILITY_SYNTH|INTERFACE|DEST|202611261200||ADT^A01|MSG999|P|2.5.1\nEVN|A01|202611261200\nPID|1||PAT-SYNTH-999^^^TESTMRN||QUARANTINE^PATIENT^Q||19820412|F|||999 QUARANTINE LN^^ANYTOWN^KY^42101\nPV1|1|I|ICU^999^A||||99999^SYNTHDOC^TEST|||MED`;
      case 'hl7-v2-oru':
        return `MSH|^~\\&|LAB_SIM|FACILITY_SYNTH|EHR|DEST|202611261215||ORU^R01|MSG999|P|2.5.1\nPID|1||PAT-SYNTH-999^^^TESTMRN||QUARANTINE^PATIENT^Q||19820412|F\nOBR|1|ORD-999|LAB-999|24323-8^CMP PANEL^LN|||202611261200\nOBX|1|NM|2345-7^GLUCOSE^LN||101|mg/dL|70-99|H|||F`;
      case 'hl7-v2-orm':
        return `MSH|^~\\&|CPOE_SIM|FACILITY_SYNTH|RAD|DEST|202611261300||ORM^O01|MSG999|P|2.5.1\nPID|1||PAT-SYNTH-999^^^TESTMRN||QUARANTINE^PATIENT^Q||19820412|F\nORC|NW|ORD-SYNTH-999\nOBR|1|ORD-SYNTH-999||71046^CHEST XRAY 2V^CPT|||202611261300`;
      case 'x12-837p-claim':
        return `ISA*00*          *00*          *ZZ*SUBMITTERTEST  *ZZ*CLEARINGTEST   *261126*1000*^*00501*000000999*0*T*:~\nGS*HC*SUBMITTERTEST*CLEARINGTEST*20261126*1000*999*X*005010X222A1~\nST*837*0001*005010X222A1~\nNM1*85*2*SYNTHETIC CLINIC LLC*****XX*1999999992~\nNM1*IL*1*TESTSUBSCRIBER*QUARANTINE****MI*PAT-SYNTH-999~\nCLM*PAT-SYNTH-999*285.00***11:B:1*Y*A*Y*Y~\nSV1*HC:99214*185.00*UN*1***1~\nSV1*HC:93000*100.00*UN*1***1~\nSE*8*0001~\nGE*1*999~\nIEA*1*000000999~`;
      case 'x12-837i-institutional':
        return `ISA*00*          *00*          *ZZ*HOSPITALSIM    *ZZ*CLEARINGTEST   *261126*1030*^*00501*000000999*0*T*:~\nGS*HC*HOSPITALSIM*CLEARINGTEST*20261126*1030*999*X*005010X223A2~\nST*837*0001*005010X223A2~\nNM1*85*2*REGIONAL TEST HOSPITAL*****XX*1888888884~\nCLM*PAT-SYNTH-999*4200.00***11:A:1*Y*A*Y*Y~\nSV2*0450*HC:99284*2200.00*UN*1~\nSV2*0250**2000.00*UN*1~\nSE*7*0001~\nGE*1*999~\nIEA*1*000000999~`;
      case 'x12-835-era':
        return `ISA*00*          *00*          *ZZ*PAYERSIM       *ZZ*PROVIDERTEST   *261126*1100*^*00501*000000999*0*T*:~\nGS*HP*PAYERSIM*PROVIDERTEST*20261126*1100*999*X*005010X221A1~\nST*835*0001~\nBPR*I*240.00*C*ACH*CTX*01*000000000*DA*0000000000*1999999999**01*000000000*DA*0000000000*20261126~\nCLP*PAT-SYNTH-999*1*285.00*240.00*0.00*12*PAYERREF999~\nCAS*CO*45*45.00~\nSVC*HC:99214*185.00*160.00**1~\nSE*7*0001~\nGE*1*999~\nIEA*1*000000999~`;
      default:
        return JSON.stringify(
          {
            resourceType: 'Bundle',
            type: 'collection',
            entry: [
              { resource: { resourceType: 'Patient', id: 'PAT-SYNTH-999', gender: 'female', birthDate: '1982-04-12', name: [{ family: 'Quarantine', given: ['Synthetic'] }] } },
              { resource: { resourceType: 'Observation', id: 'OBS-SYNTH-999', status: 'final', code: { coding: [{ system: 'http://loinc.org', code: '2345-7', display: 'Glucose' }] }, valueQuantity: { value: 101, unit: 'mg/dL' } } },
            ],
          },
          null,
          2
        );
    }
  }

  // Standard synthetic PII redaction demo (123-45-6789 + audit.demo@example.org)
  switch (src) {
    case 'geojson':
      return JSON.stringify(
        {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {
                parcel_id: '040A-05-028',
                owner_ssn_demo: '123-45-6789',
                contact_email: 'audit.demo@example.org',
                assessed_usd: 184500,
              },
              geometry: {
                type: 'Polygon',
                coordinates: [[[-86.44381, 36.98512], [-86.44315, 36.98512], [-86.44315, 36.98468], [-86.44381, 36.98468], [-86.44381, 36.98512]]],
              },
            },
          ],
        },
        null,
        2
      );
    case 'wkt':
      return `# synthetic_ssn=123-45-6789 contact=audit.demo@example.org\nPOLYGON ((-86.44381 36.98512, -86.44315 36.98512, -86.44315 36.98468, -86.44381 36.98468, -86.44381 36.98512))\nPOINT (-86.45521 36.99104)`;
    case 'ewkt-postgis':
      return `# synthetic_ssn=123-45-6789 contact=audit.demo@example.org\nSRID=4326;POLYGON((-86.44381 36.98512, -86.44315 36.98512, -86.44315 36.98468, -86.44381 36.98468, -86.44381 36.98512))`;
    case 'topojson':
      return JSON.stringify(
        {
          type: 'Topology',
          transform: { scale: [0.0001, 0.0001], translate: [-86.46, 36.98] },
          objects: {
            parcels: {
              type: 'GeometryCollection',
              geometries: [
                { type: 'Polygon', arcs: [[0]], properties: { parcel_id: '040A-05-028', ssn_demo: '123-45-6789', contact_email: 'audit.demo@example.org' } },
              ],
            },
          },
          arcs: [[[162, 51], [7, 0], [0, -4], [-7, 0], [0, 4]]],
        },
        null,
        2
      );
    case 'kml':
      return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n  <Document>\n    <Placemark>\n      <name>Parcel 040A-05-028 (audit.demo@example.org)</name>\n      <description>SYNTH_TAX_ID 123-45-6789</description>\n      <Polygon><outerBoundaryIs><LinearRing><coordinates>-86.44381,36.98512,0 -86.44315,36.98512,0 -86.44315,36.98468,0 -86.44381,36.98468,0 -86.44381,36.98512,0</coordinates></LinearRing></outerBoundaryIs></Polygon>\n    </Placemark>\n  </Document>\n</kml>`;
    case 'gpx':
      return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="ProteusAuditDemo">\n  <wpt lat="36.98512" lon="-86.44381"><name>040A-05-028 123-45-6789 audit.demo@example.org</name></wpt>\n</gpx>`;
    case 'csv-coords':
      return `parcel_id,owner_ssn_demo,contact_email,lat,lon\n040A-05-028,123-45-6789,audit.demo@example.org,36.98512,-86.44381`;
    case 'esri-feature-json':
      return JSON.stringify(
        {
          geometryType: 'esriGeometryPolygon',
          spatialReference: { wkid: 4326 },
          features: [
            {
              attributes: { parcel_id: '040A-05-028', ssn_demo: '123-45-6789', contact_email: 'audit.demo@example.org' },
              geometry: { rings: [[[-86.44381, 36.98512], [-86.44315, 36.98512], [-86.44315, 36.98468], [-86.44381, 36.98468], [-86.44381, 36.98512]]] },
            },
          ],
        },
        null,
        2
      );
    case 'parquet-rowgroup-json':
      return JSON.stringify(
        {
          schema: [
            { name: 'parcel_id', type: 'BYTE_ARRAY' },
            { name: 'ssn_demo', type: 'BYTE_ARRAY' },
            { name: 'contact_email', type: 'BYTE_ARRAY' },
          ],
          rowGroups: [{ rows: [{ parcel_id: '040A-05-028', ssn_demo: '123-45-6789', contact_email: 'audit.demo@example.org' }] }],
        },
        null,
        2
      );
    case 'arrow-ipc-json':
      return JSON.stringify(
        {
          schema: { fields: [{ name: 'sku', type: { name: 'utf8' } }, { name: 'ssn_demo', type: { name: 'utf8' } }, { name: 'contact_email', type: { name: 'utf8' } }] },
          batches: [{ count: 1, columns: [{ name: 'sku', DATA: ['IND-VALVE-400'] }, { name: 'ssn_demo', DATA: ['123-45-6789'] }, { name: 'contact_email', DATA: ['audit.demo@example.org'] }] }],
        },
        null,
        2
      );
    case 'jsonl':
    case 'ndjson':
      return `{"record_id":"ORD-9001","ssn_demo":"123-45-6789","contact_email":"audit.demo@example.org","amount_usd":4820.50}`;
    case 'relational-csv':
      return `vendor_id,contact_email,ssn_demo,annual_spend_usd\nVND-101,audit.demo@example.org,123-45-6789,184250.00`;
    case 'tsv':
      return `sku\tcontact_email\tssn_demo\tstock_qty\nBRG-2204\taudit.demo@example.org\t123-45-6789\t310`;
    case 'psv-pipe':
      return `parcel_id|contact_email|ssn_demo|status\n040A-05-028|audit.demo@example.org|123-45-6789|DELINQUENT`;
    case 'nested-json-catalog':
      return JSON.stringify(
        { catalog_id: 'B2B-AUDIT-2026', suppliers: [{ supplier_code: 'SUP-401', contact_email: 'audit.demo@example.org', tax_id_demo: '123-45-6789' }] },
        null,
        2
      );
    case 'dynamodb-item-json':
      return JSON.stringify(
        [{ pk: { S: 'ASSET#040A-05-028' }, ssn_demo: { S: '123-45-6789' }, contact_email: { S: 'audit.demo@example.org' } }],
        null,
        2
      );
    case 'x12-850-po':
      return `ISA*00*          *00*          *ZZ*BUYERORG01     *ZZ*SUPPLIER99     *261126*1200*U*00401*000000101*0*P*>~\nGS*PO*BUYERORG01*SUPPLIER99*20261126*1200*101*X*004010~\nST*850*0001~\nBEG*00*NE*AUDIT-PO-88410**20261126~\nN1*ST*audit.demo@example.org*92*123-45-6789~\nPO1*001*120*EA*42.50*PE*BP*VALVE-884-SS~\nCTT*1*120~\nSE*6*0001~\nGE*1*101~\nIEA*1*000000101~`;
    case 'x12-810-invoice':
      return `ISA*00*          *00*          *ZZ*SUPPLIER99     *ZZ*BUYERORG01     *261126*1430*U*00401*000000202*0*P*>~\nGS*IN*SUPPLIER99*BUYERORG01*20261126*1430*202*X*004010~\nST*810*0002~\nBIG*20261126*INV-77320*20261120*AUDIT-PO-88410~\nN1*BT*audit.demo@example.org*92*123-45-6789~\nIT1*001*120*EA*42.50**BP*VALVE-884-SS~\nTDS*510000~\nSE*6*0002~\nGE*1*202~\nIEA*1*000000202~`;
    case 'edifact-orders':
      return `UNB+UNOA:3+BUYERCO:14+SELLERCO:14+261126:1200+1001'\nUNH+1+ORDERS:D:96A:UN'\nBGM+220+ORD-AUDIT-550+9'\nDTM+137:20261126:102'\nCOM+audit.demo@example.org:EM'\nFTX+AAI+++SYNTH 123-45-6789'\nLIN+1++PN-90210:BP'\nQTY+21:40:PCE'\nPRI+AAA:125.50'\nUNT+9+1'\nUNZ+1+1001'`;
    case 'swift-mt103':
      return `{1:F01EXAMPBANKXXX0000000000}{2:I103DESTBANKXXXXN}{4:\n:20:REF-AUDIT-20261126\n:23B:CRED\n:32A:261126USD125000,00\n:50K:/0000000001\nACME CORP 123-45-6789\n:59:/0000000002\nMIDWEST LOGISTICS\n:70:CONTACT audit.demo@example.org\n:71A:SHA\n-}`;
    case 'swift-mt940':
      return `{1:F01EXAMPBANKXXX0000000000}{2:I940DESTBANKXXXXN}{4:\n:20:STMT-AUDIT-2026\n:25:EXAMPBANK/0000000001\n:28C:00124/001\n:60F:C261125USD500000,00\n:61:2611261126D12500,00NTRFWIREREF001\n:86:AUDIT 123-45-6789 audit.demo@example.org\n:62F:C261126USD487500,00\n-}`;
    case 'iso20022-pain001':
      return `<?xml version="1.0" encoding="UTF-8"?>\n<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09">\n  <CstmrCdtTrfInitn>\n    <GrpHdr><MsgId>MSG-AUDIT-9901</MsgId><CreDtTm>2026-11-26T14:00:00Z</CreDtTm><NbOfTxs>1</NbOfTxs></GrpHdr>\n    <PmtInf><PmtInfId>PMT-001</PmtInfId><CdtTrfTxInf><PmtId><EndToEndId>E2E-123-45-6789</EndToEndId></PmtId><Amt><InstdAmt Ccy="USD">42500.00</InstdAmt></Amt><Cdtr><Nm>audit.demo@example.org</Nm></Cdtr></CdtTrfTxInf></PmtInf>\n  </CstmrCdtTrfInitn>\n</Document>`;
    case 'iso20022-camt053':
      return `<?xml version="1.0" encoding="UTF-8"?>\n<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">\n  <BkToCstmrStmt>\n    <GrpHdr><MsgId>CAMT-AUDIT-01</MsgId><CreDtTm>2026-11-26T18:00:00Z</CreDtTm></GrpHdr>\n    <Stmt><Id>STMT-001</Id><Ntry><Amt Ccy="USD">18950.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-11-26</Dt></BookgDt><AddtlNtryInf>REF 123-45-6789 audit.demo@example.org</AddtlNtryInf></Ntry></Stmt>\n  </BkToCstmrStmt>\n</Document>`;
    case 'nacha-ach-batch':
      return `101 000000000 0000000002611261200A094101EXAMPLE TREASURY BANK  ACME PAYROLL CORP            \n5200ACME PAYROLL CORP                   PPDPAYROLL   261126261126   1000000000000001\n622000000000000000000001000000000125000SYNTH001       SYNTHETIC PAYEE A       0000000010000001\n705AUDIT 123-45-6789 audit.demo@example.org                                 00010000001\n8200000001000000000000000000000000000125000000000000000000000000000000000000000000000001\n900000100000100000001000000000000000000000000000125000                                       `;
    case 'fix-44-execution':
      return `8=FIX.4.4|9=168|35=8|49=VENUE_SIM|56=DESK_SIM|34=42|52=20261126-15:30:00.120|37=ORD-9910|17=EXEC-4401|55=MSFT|54=1|32=100|31=418.25|58=123-45-6789 audit.demo@example.org|10=128|`;
    case 'har-12-archive':
      return JSON.stringify(
        {
          log: {
            version: '1.2',
            entries: [
              {
                request: {
                  method: 'POST',
                  url: 'https://api.example.com/v1/audit',
                  headers: [{ name: 'Authorization', value: 'Bearer sk_live_demo_redacted_000111' }],
                  postData: { mimeType: 'application/json', text: '{"ssn_demo":"123-45-6789","email":"audit.demo@example.org"}' },
                },
                response: { status: 200 },
              },
            ],
          },
        },
        null,
        2
      );
    case 'curl-command':
      return `curl -X POST 'https://api.example.com/v1/audit' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer tok_audit_demo_9911' \\\n  -d '{"ssn_demo":"123-45-6789","contact_email":"audit.demo@example.org"}'`;
    case 'openapi-31-json':
      return JSON.stringify(
        {
          openapi: '3.1.0',
          info: { title: 'Audit API', version: '1.0.0', contact: { email: 'audit.demo@example.org' } },
          servers: [{ url: 'https://api.example.com/v1' }],
          paths: { '/audit/{id}': { post: { operationId: 'submitAudit', description: 'Ref 123-45-6789', responses: { '200': { description: 'OK' } } } } },
        },
        null,
        2
      );
    case 'openapi-31-yaml':
      return `openapi: 3.1.0\ninfo:\n  title: Audit API\n  version: 1.0.0\n  contact: audit.demo@example.org\nservers:\n  - url: https://api.example.com/v1\npaths:\n  /audit:\n    post:\n      operationId: submitAudit\n      description: Ref 123-45-6789\n      responses:\n        '200':\n          description: OK`;
    case 'postman-v21':
      return JSON.stringify(
        {
          info: { name: 'Audit Collection', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
          item: [{ name: 'SubmitAudit', request: { method: 'POST', url: { raw: 'https://api.example.com/v1/audit' }, body: { mode: 'raw', raw: '{"ssn_demo":"123-45-6789","email":"audit.demo@example.org"}' } } }],
        },
        null,
        2
      );
    case 'graphql-sdl':
      return `# owner: audit.demo@example.org ref: 123-45-6789\ntype AuditSubject {\n  id: ID!\n  ssnDemo: String!\n  contactEmail: String!\n}`;
    case 'posix-cron':
      return `*/15 6-22 * * 1-5 # owner=audit.demo@example.org ref=123-45-6789`;
    case 'quartz-cron':
      return `0 0/15 6-22 ? * MON-FRI * # owner=audit.demo@example.org ref=123-45-6789`;
    case 'aws-eventbridge-cron':
      return `cron(0/15 6-22 ? * MON-FRI *) # owner=audit.demo@example.org ref=123-45-6789`;
    case 'systemd-calendar':
      return `Mon..Fri *-*-* 06..22:00/15:00 # owner=audit.demo@example.org ref=123-45-6789`;
    case 'k8s-cronjob-yaml':
      return `# owner: audit.demo@example.org ref: 123-45-6789\napiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: proteus-audit-sync\nspec:\n  schedule: "*/15 6-22 * * 1-5"`;
    case 'github-actions-cron':
      return `# notify: audit.demo@example.org ref: 123-45-6789\non:\n  schedule:\n    - cron: '*/15 6-22 * * 1-5'`;
    case 'airflow-schedule':
      return `# owner: audit.demo@example.org ref: 123-45-6789\nwith DAG("proteus_audit_sync", schedule="*/15 6-22 * * 1-5", catchup=False) as dag:\n    pass`;
    case 'yaml-manifest':
      return `service_name: proteus-audit\ncontact_email: audit.demo@example.org\nssn_demo: 123-45-6789\nport: 8080`;
    case 'toml-config':
      return `service_name = "proteus-audit"\ncontact_email = "audit.demo@example.org"\nssn_demo = "123-45-6789"\nport = 8080`;
    case 'sql-create-table':
      return `-- contact: audit.demo@example.org ref: 123-45-6789\nCREATE TABLE audit_subjects (\n  id INTEGER PRIMARY KEY,\n  ssn_demo VARCHAR(11) NOT NULL,\n  contact_email TEXT NOT NULL\n);`;
    case 'dotenv-schema':
      return `PORT=8080\nADMIN_EMAIL=audit.demo@example.org\nDEMO_TAX_ID=123-45-6789`;
    case 'nginx-access-log':
      return `198.51.100.14 - - [26/Nov/2026:14:22:08 +0000] "GET /api/v1/lookup?email=audit.demo@example.org&tax_id=123-45-6789 HTTP/1.1" 200 512 "-" "ProteusProbe/2.1"`;
    case 'syslog-rfc5424':
      return `<165>1 2026-11-26T14:22:10.000Z us-east-gw-01 proteus-audit 4821 ID47 - Actor audit.demo@example.org submitted ssn_demo=123-45-6789`;
    case 'cef-security-log':
      return `CEF:0|ProteusSec|EdgeGateway|2.4.1|1004|PiiAttemptBlocked|8|src=198.51.100.77 dst=203.0.113.10 suser=audit.demo@example.org cs1=123-45-6789 act=blocked rt=1700000000`;
    case 'prometheus-openmetrics':
      return `audit_pii_scrub_events_total{contact="audit.demo@example.org",tax_ref="123-45-6789"} 12 1700000000`;
    case 'docker-compose-yaml':
      return `services:\n  audit-worker:\n    image: ghcr.io/proteus/worker:2026.11\n    ports:\n      - "8080:8080"\n    environment:\n      AUDIT_EMAIL: "audit.demo@example.org"\n      DEMO_SSN: "123-45-6789"`;
    case 'terraform-hcl-vars':
      return `variable "audit_contact_email" {\n  type    = string\n  default = "audit.demo@example.org"\n}\nvariable "demo_ssn" {\n  type    = string\n  default = "123-45-6789"\n}`;
    case 'xml-document':
      return `<?xml version="1.0" encoding="UTF-8"?>\n<AuditBatch>\n  <Record id="1"><ContactEmail>audit.demo@example.org</ContactEmail><TaxRef>123-45-6789</TaxRef></Record>\n</AuditBatch>`;
    case 'reso-property-json':
      return JSON.stringify(
        { value: [{ ListingKey: 'RESO-AUDIT-1', ParcelNumber: '040A-05-028', AgentEmail: 'audit.demo@example.org', TaxRefDemo: '123-45-6789', Latitude: 36.98512, Longitude: -86.44381 }] },
        null,
        2
      );
    case 'mismo-34-xml':
      return `<?xml version="1.0" encoding="UTF-8"?>\n<MESSAGE MISMOVersionID="3.4.0">\n  <DEAL_SETS><DEAL_SET><DEALS><DEAL xlink:label="DEAL-AUDIT-01"><COLLATERALS><COLLATERAL><SUBJECT_PROPERTY><ADDRESS><AddressLineText>100 SYNTHETIC OAK AVE</AddressLineText><CityName>Bowling Green</CityName><StateCode>KY</StateCode><PostalCode>42101</PostalCode></ADDRESS><LOCATION_IDENTIFIER><ParcelIdentifier>040A-05-028</ParcelIdentifier><LatitudeNumber>36.98512</LatitudeNumber><LongitudeNumber>-86.44381</LongitudeNumber></LOCATION_IDENTIFIER></SUBJECT_PROPERTY></COLLATERAL></COLLATERALS><BORROWER_AUDIT><ContactEmail>audit.demo@example.org</ContactEmail><TaxIdDemo>123-45-6789</TaxIdDemo></BORROWER_AUDIT><LOANS><LOAN><TERMS_OF_LOAN><NoteAmount>216750.00</NoteAmount><NoteRatePercent>6.375</NoteRatePercent></TERMS_OF_LOAN></LOAN></LOANS></DEAL></DEALS></DEAL_SET></DEAL_SETS>\n</MESSAGE>`;
    case 'county-tax-fixedwidth':
      return `# AUDIT_CONTACT audit.demo@example.org TAX_ID_DEMO 123-45-6789\n040A-05-028 2026100 SYNTHETIC OAK AVE     BLUEGRASS HOLDINGS LLC        RS-1D   000184500.000002140.50+36.985120-086.443810DELINQUENT`;
    case 'metes-bounds-legal':
      return `GRANTOR REF: 123-45-6789 (audit.demo@example.org)\nPARCEL 040A-05-028\nBEGINNING AT 36.98512, -86.44381;\nTHENCE N 89°30'00" E 180.0 FT;\nTHENCE S 00°30'00" E 120.0 FT;\nTHENCE S 89°30'00" W 180.0 FT;\nTHENCE N 00°30'00" W 120.0 FT TO THE POINT OF BEGINNING.`;
    case 'alta-settlement-csv':
      return `line_no,section,payee_or_payor,tax_id_demo,buyer_debit_usd,parcel_id,latitude,longitude\n101,Consideration,audit.demo@example.org,123-45-6789,289000.00,040A-05-028,36.98512,-86.44381`;
    default:
      return JSON.stringify(
        { parcel_number: '040A-05-028', ssn_demo: '123-45-6789', contact_email: 'audit.demo@example.org', active: true },
        null,
        2
      );
  }
}

export function getScenarioPresets(tool: MatrixToolSpec): ScenarioPreset[] {
  const srcId = tool.sourceFormat.id;
  const stressInput = STRESS_PRESETS[srcId] ?? `${tool.sampleInput}\n`;
  const piiInput = buildPiiRedactionDemoInput(tool);
  const isQuarantine = tool.assimilationPolicy === 'local_quarantine';

  return [
    {
      id: 'canonical',
      label: 'Canonical Spec Fixture',
      badge: 'CANONICAL',
      description: `Standard ${tool.sourceFormat.shortLabel} specification payload.`,
      input: tool.sampleInput,
    },
    {
      id: 'stress_edge',
      label: 'Multi-Record Edge Stress',
      badge: 'EDGE STRESS',
      description: `Multi-record ${tool.sourceFormat.shortLabel} batch with edge values, nulls, and multi-line structures.`,
      input: stressInput,
    },
    {
      id: 'pii_redaction_demo',
      label: isQuarantine ? 'HIPAA Quarantine Lock Demo' : 'PII Scrubber Redaction Demo',
      badge: isQuarantine ? 'QUARANTINE' : 'PII SCRUB',
      description: isQuarantine
        ? 'Demonstrates hard local quarantine lock on synthetic PAT-SYNTH-999 clinical/claims identifiers.'
        : 'Demonstrates client-side scrubbing of synthetic SSN (123-45-6789) and email (audit.demo@example.org) before dispatch.',
      input: piiInput,
    },
  ];
}

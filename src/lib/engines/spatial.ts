import type { DialectConfig } from '../../data/matrix-registry';
import { parseDelimited, serializeDelimited, type DataRow } from './tabular';

export type Coord = [number, number];

export interface GeoFeatureIR {
  type: 'Point' | 'LineString' | 'Polygon';
  coordinates: Coord | Coord[] | Coord[][];
  properties: DataRow;
}

function parseCoordPairs(text: string): Coord[] {
  return text
    .trim()
    .split(',')
    .map((pair) => {
      const nums = pair
        .trim()
        .split(/\s+/)
        .map((n) => Number(n));
      return [nums[0] ?? 0, nums[1] ?? 0] as Coord;
    })
    .filter((c) => Number.isFinite(c[0]) && Number.isFinite(c[1]));
}

function parseWktLines(raw: string): GeoFeatureIR[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const features: GeoFeatureIR[] = [];

  lines.forEach((line, idx) => {
    const noSrid = line.replace(/^SRID=\d+;/i, '').trim();
    const polyMatch = /^POLYGON\s*\(\((.+)\)\)$/i.exec(noSrid);
    if (polyMatch?.[1]) {
      const ring = parseCoordPairs(polyMatch[1].split('),(')[0] ?? polyMatch[1]);
      features.push({
        type: 'Polygon',
        coordinates: [ring],
        properties: { feature_idx: idx + 1 },
      });
      return;
    }
    const lineMatch = /^LINESTRING\s*\((.+)\)$/i.exec(noSrid);
    if (lineMatch?.[1]) {
      features.push({
        type: 'LineString',
        coordinates: parseCoordPairs(lineMatch[1]),
        properties: { feature_idx: idx + 1 },
      });
      return;
    }
    const ptMatch = /^POINT\s*\(([^)]+)\)$/i.exec(noSrid);
    if (ptMatch?.[1]) {
      const nums = ptMatch[1].trim().split(/\s+/).map(Number);
      features.push({
        type: 'Point',
        coordinates: [nums[0] ?? 0, nums[1] ?? 0],
        properties: { feature_idx: idx + 1 },
      });
    }
  });
  return features;
}

function geoJsonGeometryToIR(
  geom: Record<string, unknown>,
  properties: DataRow
): GeoFeatureIR | null {
  const gType = String(geom.type ?? '');
  if (gType === 'Point' && Array.isArray(geom.coordinates)) {
    const c = geom.coordinates as number[];
    return {
      type: 'Point',
      coordinates: [Number(c[0] ?? 0), Number(c[1] ?? 0)],
      properties,
    };
  }
  if (gType === 'LineString' && Array.isArray(geom.coordinates)) {
    return {
      type: 'LineString',
      coordinates: (geom.coordinates as number[][]).map(
        (c): Coord => [Number(c[0] ?? 0), Number(c[1] ?? 0)]
      ),
      properties,
    };
  }
  if (gType === 'Polygon' && Array.isArray(geom.coordinates)) {
    return {
      type: 'Polygon',
      coordinates: (geom.coordinates as number[][][]).map((ring) =>
        ring.map((c): Coord => [Number(c[0] ?? 0), Number(c[1] ?? 0)])
      ),
      properties,
    };
  }
  return null;
}

export function parseSpatialSource(
  sourceId: string,
  raw: string,
  warnings: string[]
): GeoFeatureIR[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (sourceId === 'wkt' || sourceId === 'ewkt-postgis') {
    const out = parseWktLines(trimmed);
    if (out.length === 0) warnings.push('No valid WKT geometries matched.');
    return out;
  }

  if (sourceId === 'csv-coords') {
    const rows = parseDelimited(trimmed, ',');
    return rows.map((r) => {
      if (typeof r.wkt === 'string' && r.wkt.trim()) {
        const parsed = parseWktLines(r.wkt.trim());
        if (parsed[0]) {
          parsed[0].properties = r;
          return parsed[0];
        }
      }
      const lat = Number(r.lat ?? r.latitude ?? 0);
      const lon = Number(r.lon ?? r.lng ?? r.longitude ?? 0);
      return {
        type: 'Point',
        coordinates: [lon, lat],
        properties: r,
      };
    });
  }

  if (sourceId === 'kml') {
    const placemarks = trimmed.match(/<Placemark[\s\S]*?<\/Placemark>/gi) ?? [];
    const features: GeoFeatureIR[] = [];
    placemarks.forEach((pm, idx) => {
      const nameM = /<name>([^<]+)<\/name>/i.exec(pm);
      const coordsM = /<coordinates>([^<]+)<\/coordinates>/i.exec(pm);
      if (!coordsM?.[1]) return;
      const pts = coordsM[1]
        .trim()
        .split(/\s+/)
        .map((tuple) => {
          const [lon, lat] = tuple.split(',').map(Number);
          return [lon ?? 0, lat ?? 0] as Coord;
        });
      const isPoly = /<Polygon/i.test(pm);
      features.push({
        type: isPoly ? 'Polygon' : pts.length > 1 ? 'LineString' : 'Point',
        coordinates: isPoly ? [pts] : pts.length > 1 ? pts : pts[0] ?? [0, 0],
        properties: { name: nameM?.[1] ?? `Placemark_${idx + 1}` },
      });
    });
    return features;
  }

  if (sourceId === 'gpx') {
    const features: GeoFeatureIR[] = [];
    const wptRegex = /<wpt\s+lat="([^"]+)"\s+lon="([^"]+)"[^>]*>([\s\S]*?)<\/wpt>/gi;
    let m: RegExpExecArray | null;
    while ((m = wptRegex.exec(trimmed)) !== null) {
      const lat = Number(m[1] ?? 0);
      const lon = Number(m[2] ?? 0);
      const nameM = /<name>([^<]+)<\/name>/i.exec(m[3] ?? '');
      features.push({
        type: 'Point',
        coordinates: [lon, lat],
        properties: { name: nameM?.[1] ?? 'WPT' },
      });
    }
    const trkPts: Coord[] = [];
    const trkRegex = /<trkpt\s+lat="([^"]+)"\s+lon="([^"]+)"/gi;
    while ((m = trkRegex.exec(trimmed)) !== null) {
      trkPts.push([Number(m[2] ?? 0), Number(m[1] ?? 0)]);
    }
    if (trkPts.length > 1) {
      features.push({
        type: 'LineString',
        coordinates: trkPts,
        properties: { name: 'GPX_Track' },
      });
    }
    return features;
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (sourceId === 'topojson' && parsed && typeof parsed === 'object') {
      const topo = parsed as {
        transform?: { scale: [number, number]; translate: [number, number] };
        arcs?: number[][][];
        objects?: Record<
          string,
          { geometries?: Array<{ type: string; arcs?: number[][]; properties?: DataRow; coordinates?: number[] }> }
        >;
      };
      const scale = topo.transform?.scale ?? [1, 1];
      const translate = topo.transform?.translate ?? [0, 0];
      const decodedArcs: Coord[][] = (topo.arcs ?? []).map((arc) => {
        let x = 0;
        let y = 0;
        return arc.map((pt) => {
          x += pt[0] ?? 0;
          y += pt[1] ?? 0;
          return [
            Number((x * scale[0] + translate[0]).toFixed(6)),
            Number((y * scale[1] + translate[1]).toFixed(6)),
          ] as Coord;
        });
      });

      const out: GeoFeatureIR[] = [];
      for (const obj of Object.values(topo.objects ?? {})) {
        for (const g of obj.geometries ?? []) {
          if (g.type === 'Polygon' && Array.isArray(g.arcs)) {
            const rings = g.arcs.map((ringIdxs) => {
              const pts: Coord[] = [];
              for (const arcIdx of ringIdxs) {
                const realIdx = arcIdx < 0 ? ~arcIdx : arcIdx;
                const arcPts = decodedArcs[realIdx] ?? [];
                const ordered = arcIdx < 0 ? [...arcPts].reverse() : arcPts;
                pts.push(...ordered);
              }
              return pts;
            });
            out.push({
              type: 'Polygon',
              coordinates: rings,
              properties: g.properties ?? {},
            });
          } else if (g.type === 'Point' && Array.isArray(g.coordinates)) {
            out.push({
              type: 'Point',
              coordinates: [g.coordinates[0] ?? 0, g.coordinates[1] ?? 0],
              properties: g.properties ?? {},
            });
          }
        }
      }
      return out;
    }

    if (sourceId === 'esri-feature-json' && parsed && typeof parsed === 'object') {
      const esri = parsed as {
        features?: Array<{
          attributes?: DataRow;
          geometry?: { rings?: number[][][]; paths?: number[][][]; x?: number; y?: number };
        }>;
      };
      const out: GeoFeatureIR[] = [];
      for (const f of esri.features ?? []) {
        const g = f.geometry ?? {};
        if (Array.isArray(g.rings)) {
          out.push({
            type: 'Polygon',
            coordinates: g.rings.map((r) => r.map((c): Coord => [c[0] ?? 0, c[1] ?? 0])),
            properties: f.attributes ?? {},
          });
        } else if (Array.isArray(g.paths)) {
          out.push({
            type: 'LineString',
            coordinates: (g.paths[0] ?? []).map((c): Coord => [c[0] ?? 0, c[1] ?? 0]),
            properties: f.attributes ?? {},
          });
        } else if (typeof g.x === 'number' && typeof g.y === 'number') {
          out.push({
            type: 'Point',
            coordinates: [g.x, g.y],
            properties: f.attributes ?? {},
          });
        }
      }
      return out;
    }

    // GeoJSON default
    if (parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>;
      if (rec.type === 'FeatureCollection' && Array.isArray(rec.features)) {
        const out: GeoFeatureIR[] = [];
        for (const f of rec.features as Array<Record<string, unknown>>) {
          const ir = geoJsonGeometryToIR(
            (f.geometry as Record<string, unknown>) ?? {},
            ((f.properties as DataRow) ?? {})
          );
          if (ir) out.push(ir);
        }
        return out;
      }
      if (rec.type === 'Feature') {
        const ir = geoJsonGeometryToIR(
          (rec.geometry as Record<string, unknown>) ?? {},
          ((rec.properties as DataRow) ?? {})
        );
        return ir ? [ir] : [];
      }
      const ir = geoJsonGeometryToIR(rec, {});
      return ir ? [ir] : [];
    }
  } catch {
    warnings.push('Spatial JSON parse failure; returned empty feature collection.');
  }
  return [];
}

export function featureToWkt(f: GeoFeatureIR): string {
  if (f.type === 'Point') {
    const c = f.coordinates as Coord;
    return `POINT (${c[0]} ${c[1]})`;
  }
  if (f.type === 'LineString') {
    const pts = (f.coordinates as Coord[]).map((c) => `${c[0]} ${c[1]}`).join(', ');
    return `LINESTRING (${pts})`;
  }
  const rings = (f.coordinates as Coord[][])
    .map((ring) => `(${ring.map((c) => `${c[0]} ${c[1]}`).join(', ')})`)
    .join(', ');
  return `POLYGON (${rings})`;
}

function centroidOfFeature(f: GeoFeatureIR): Coord {
  if (f.type === 'Point') return f.coordinates as Coord;
  const pts =
    f.type === 'LineString'
      ? (f.coordinates as Coord[])
      : (f.coordinates as Coord[][])[0] ?? [];
  if (pts.length === 0) return [0, 0];
  let sx = 0;
  let sy = 0;
  for (const p of pts) {
    sx += p[0];
    sy += p[1];
  }
  return [
    Number((sx / pts.length).toFixed(6)),
    Number((sy / pts.length).toFixed(6)),
  ];
}

export function serializeSpatialTarget(
  targetId: string,
  features: GeoFeatureIR[],
  dialect: DialectConfig
): string {
  const srid = dialect.srid ?? 4326;
  const tableName = (dialect.tableName || 'spatial_features').replace(/[^a-zA-Z0-9_]/g, '_');

  if (targetId === 'wkt') {
    return features.map(featureToWkt).join('\n');
  }
  if (targetId === 'ewkt-postgis') {
    return features.map((f) => `SRID=${srid};${featureToWkt(f)}`).join('\n');
  }
  if (targetId === 'geojson') {
    return JSON.stringify(
      {
        type: 'FeatureCollection',
        features: features.map((f) => ({
          type: 'Feature',
          properties: f.properties,
          geometry: { type: f.type, coordinates: f.coordinates },
        })),
      },
      null,
      2
    );
  }
  if (targetId === 'topojson') {
    const arcs: number[][][] = [];
    const scale = [0.00001, 0.00001];
    const translate = [-90, 30];
    const geometries = features.map((f) => {
      if (f.type === 'Point') {
        return { type: 'Point', coordinates: f.coordinates, properties: f.properties };
      }
      const ring =
        f.type === 'Polygon'
          ? (f.coordinates as Coord[][])[0] ?? []
          : (f.coordinates as Coord[]);
      let prevX = 0;
      let prevY = 0;
      const deltaArc = ring.map(([lon, lat]) => {
        const qx = Math.round((lon - translate[0]!) / scale[0]!);
        const qy = Math.round((lat - translate[1]!) / scale[1]!);
        const dx = qx - prevX;
        const dy = qy - prevY;
        prevX = qx;
        prevY = qy;
        return [dx, dy];
      });
      const arcIdx = arcs.length;
      arcs.push(deltaArc);
      return {
        type: f.type,
        arcs: f.type === 'Polygon' ? [[arcIdx]] : [arcIdx],
        properties: f.properties,
      };
    });
    return JSON.stringify(
      {
        type: 'Topology',
        transform: { scale, translate },
        objects: { features: { type: 'GeometryCollection', geometries } },
        arcs,
      },
      null,
      2
    );
  }
  if (targetId === 'kml') {
    const placemarks = features.map((f, idx) => {
      const name = String(f.properties.parcel_id ?? f.properties.name ?? `Feature_${idx + 1}`);
      if (f.type === 'Point') {
        const [lon, lat] = f.coordinates as Coord;
        return `    <Placemark><name>${name}</name><Point><coordinates>${lon},${lat},0</coordinates></Point></Placemark>`;
      }
      const pts =
        f.type === 'Polygon'
          ? (f.coordinates as Coord[][])[0] ?? []
          : (f.coordinates as Coord[]);
      const coordStr = pts.map((c) => `${c[0]},${c[1]},0`).join(' ');
      if (f.type === 'Polygon') {
        return `    <Placemark><name>${name}</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${coordStr}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
      }
      return `    <Placemark><name>${name}</name><LineString><coordinates>${coordStr}</coordinates></LineString></Placemark>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n  <Document>\n${placemarks.join('\n')}\n  </Document>\n</kml>`;
  }
  if (targetId === 'gpx') {
    const wpts = features.map((f, idx) => {
      const [lon, lat] = centroidOfFeature(f);
      const name = String(f.properties.parcel_id ?? f.properties.name ?? `WPT_${idx + 1}`);
      return `  <wpt lat="${lat}" lon="${lon}"><name>${name}</name></wpt>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="ProteusMatrix">\n${wpts.join('\n')}\n</gpx>`;
  }
  if (targetId === 'csv-coords' || targetId === 'relational-csv') {
    const rows: DataRow[] = features.map((f) => {
      const [lon, lat] = centroidOfFeature(f);
      return {
        ...f.properties,
        geom_type: f.type,
        lat,
        lon,
        wkt: featureToWkt(f),
      };
    });
    return serializeDelimited(rows, ',');
  }
  if (targetId === 'jsonl') {
    return features
      .map((f) =>
        JSON.stringify({
          ...f.properties,
          geom_type: f.type,
          wkt: featureToWkt(f),
        })
      )
      .join('\n');
  }
  if (targetId === 'sql-postgis-insert') {
    const ddl = `CREATE TABLE IF NOT EXISTS "${tableName}" (\n  "id" SERIAL PRIMARY KEY,\n  "properties" JSONB NOT NULL,\n  "geom" GEOMETRY(Geometry, ${srid}) NOT NULL\n);`;
    const inserts = features.map((f) => {
      const props = JSON.stringify(f.properties).replace(/'/g, "''");
      const wkt = featureToWkt(f);
      return `INSERT INTO "${tableName}" ("properties", "geom") VALUES ('${props}'::jsonb, ST_GeomFromText('${wkt}', ${srid}));`;
    });
    return [ddl, '', ...inserts].join('\n');
  }
  if (targetId === 'duckdb-spatial-ddl') {
    const ddl = `INSTALL spatial;\nLOAD spatial;\nCREATE TABLE IF NOT EXISTS "${tableName}" (\n  "properties_json" VARCHAR,\n  "geom" GEOMETRY\n);`;
    const inserts = features.map((f) => {
      const props = JSON.stringify(f.properties).replace(/'/g, "''");
      const wkt = featureToWkt(f);
      return `INSERT INTO "${tableName}" VALUES ('${props}', ST_GeomFromText('${wkt}'));`;
    });
    return [ddl, '', ...inserts].join('\n');
  }

  return JSON.stringify(features, null, 2);
}

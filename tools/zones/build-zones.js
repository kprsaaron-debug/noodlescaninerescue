#!/usr/bin/env node
// Builds the "Add walk" zones for one search from its area outline.
//
//   node tools/zones/build-zones.js <slug> [--res N]
//
// Reads  public/searches/<slug>/area.geojson   (Polygon or MultiPolygon, the search area)
// Writes public/searches/<slug>/zones.geojson  (one feature per zone, ready for Leaflet)
//
// Method (item 12 of the website to-do list):
//   1. Cover the area with H3 hexagon cells (h3-js). Any cell whose centre is inside
//      the area, plus every cell touching one of those, so the edges are covered.
//   2. Clip each cell to the area with Turf.js intersect.
//   3. Merge any clipped piece smaller than a third of a full cell into the
//      neighbouring zone it shares the longest border with.
//   4. The resolution is picked automatically to give roughly 15 to 80 zones
//      (default 9, finer for small areas, coarser for large ones), unless --res is given.
//   5. Label zones row by row from the north: A1, A2 ... B1, B2 ...
// Run from the repo root after: cd tools/zones && npm install
const fs = require('fs');
const path = require('path');
const h3 = require('h3-js');
const turf = require('@turf/turf');

const MIN_ZONES = 15, MAX_ZONES = 80, DEFAULT_RES = 9;
const SCRAP_FRACTION = 1 / 3;

function loadArea(file) {
  const gj = JSON.parse(fs.readFileSync(file, 'utf8'));
  const feats = gj.type === 'FeatureCollection' ? gj.features : gj.type === 'Feature' ? [gj] : [{ type: 'Feature', properties: {}, geometry: gj }];
  const polys = [];
  for (const f of feats) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === 'Polygon') polys.push(g.coordinates);
    else if (g.type === 'MultiPolygon') polys.push(...g.coordinates);
    else throw new Error('Unsupported geometry ' + g.type + ' in ' + file);
  }
  if (!polys.length) throw new Error('No polygon in ' + file);
  return turf.multiPolygon(polys);
}

// H3 wants [lat, lng]; GeoJSON is [lng, lat].
const toLatLng = ring => ring.map(([lng, lat]) => [lat, lng]);

function candidateCells(area, res) {
  const cells = new Set();
  for (const poly of area.geometry.coordinates) {
    const loops = poly.map(toLatLng);
    let inside = [];
    try { inside = h3.polygonToCells(loops, res, false); } catch (e) { inside = []; }
    for (const c of inside) cells.add(c);
  }
  // One-cell buffer so cells that overlap the edge but whose centre is outside are included.
  for (const c of [...cells]) for (const n of h3.gridDisk(c, 1)) cells.add(n);
  if (!cells.size) {
    // Very small area: no cell centre inside it. Start from the cell holding the centroid.
    const [lng, lat] = turf.centroid(area).geometry.coordinates;
    for (const n of h3.gridDisk(h3.latLngToCell(lat, lng, res), 1)) cells.add(n);
  }
  return [...cells];
}

function cellPolygon(cell) {
  const b = h3.cellToBoundary(cell, true); // [lng, lat], closed ring not included
  const ring = b.map(p => [p[0], p[1]]);
  ring.push(ring[0]);
  return turf.polygon([ring]);
}

function polysOf(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  if (geom.type === 'GeometryCollection') return geom.geometries.flatMap(polysOf);
  return [];
}

function sharedBorderLength(a, b) {
  // Length of the boundary the two pieces share (0 if they only touch at a point).
  try {
    const la = turf.polygonToLine(a), lb = turf.polygonToLine(b);
    const linesA = la.type === 'FeatureCollection' ? la.features : [la];
    const linesB = lb.type === 'FeatureCollection' ? lb.features : [lb];
    let len = 0;
    for (const x of linesA) for (const y of linesB) {
      const ov = turf.lineOverlap(x, y, { tolerance: 0.0005 });
      for (const f of ov.features) len += turf.length(f, { units: 'metres' });
    }
    return len;
  } catch (e) { return 0; }
}

function buildAt(area, res) {
  const cellArea = h3.getHexagonAreaAvg(res, h3.UNITS.m2);
  const pieces = [];
  for (const cell of candidateCells(area, res)) {
    const cp = cellPolygon(cell);
    let inter;
    try { inter = turf.intersect(turf.featureCollection([cp, area])); } catch (e) { inter = null; }
    const parts = polysOf(inter && inter.geometry).filter(p => turf.area(turf.polygon(p)) > 1);
    if (!parts.length) continue;
    // A cell clipped into separate parts by a concave edge: keep the largest part as the
    // cell's piece and treat the others as scraps to be merged.
    parts.sort((p, q) => turf.area(turf.polygon(q)) - turf.area(turf.polygon(p)));
    parts.forEach((p, i) => pieces.push({ cells: [cell], geom: turf.polygon(p), stray: i > 0 }));
  }
  return { pieces, cellArea };
}

function mergeScraps(pieces, cellArea) {
  let merged = 0, guard = 0;
  while (guard++ < 1000) {
    const idx = pieces.findIndex(p => p.stray || turf.area(p.geom) < SCRAP_FRACTION * cellArea);
    if (idx < 0) break;
    if (pieces.length === 1) break;
    const scrap = pieces[idx];
    let best = -1, bestLen = 0, bestDist = Infinity;
    const sc = turf.centroid(scrap.geom);
    pieces.forEach((p, j) => {
      if (j === idx) return;
      const len = sharedBorderLength(scrap.geom, p.geom);
      const dist = turf.distance(sc, turf.centroid(p.geom));
      if (len > bestLen + 0.01 || (Math.abs(len - bestLen) <= 0.01 && (bestLen === 0 ? dist < bestDist : false))) {
        best = j; bestLen = len; bestDist = dist;
      }
    });
    if (best < 0) { scrap.stray = false; scrap.keep = true; pieces.push(pieces.splice(idx, 1)[0]); if (pieces.every(p => p.keep || !(p.stray || turf.area(p.geom) < SCRAP_FRACTION * cellArea))) break; continue; }
    const target = pieces[best];
    let union = null;
    try { union = turf.union(turf.featureCollection([target.geom, scrap.geom])); } catch (e) { union = null; }
    const up = polysOf(union && union.geometry);
    if (up.length === 1) target.geom = turf.polygon(up[0]);
    else target.geom = turf.multiPolygon(up.length ? up : [target.geom.geometry.coordinates, scrap.geom.geometry.coordinates]);
    target.cells.push(...scrap.cells);
    pieces.splice(idx, 1);
    merged++;
  }
  return merged;
}

function label(pieces) {
  // Rows from north to south, each row west to east.
  const withC = pieces.map(p => { const c = turf.centroid(p.geom).geometry.coordinates; return { p, lng: c[0], lat: c[1] }; });
  withC.sort((a, b) => b.lat - a.lat);
  const rows = [];
  for (const z of withC) {
    const row = rows.find(r => Math.abs(r.lat - z.lat) < r.tol);
    if (row) { row.items.push(z); row.lat = row.items.reduce((s, i) => s + i.lat, 0) / row.items.length; }
    else rows.push({ lat: z.lat, tol: z.p.rowTol, items: [z] });
  }
  const out = [];
  rows.forEach((r, ri) => {
    r.items.sort((a, b) => a.lng - b.lng);
    const letter = ri < 26 ? String.fromCharCode(65 + ri) : 'Z' + (ri - 24);
    r.items.forEach((z, ci) => out.push({ label: letter + (ci + 1), piece: z.p, lng: z.lng, lat: z.lat }));
  });
  return out;
}

function round(coords) {
  if (typeof coords[0] === 'number') return [Math.round(coords[0] * 1e6) / 1e6, Math.round(coords[1] * 1e6) / 1e6];
  return coords.map(round);
}

function run(area, res) {
  const { pieces, cellArea } = buildAt(area, res);
  const merged = mergeScraps(pieces, cellArea);
  return { pieces, cellArea, merged };
}

function main() {
  const args = process.argv.slice(2);
  const slug = args.find(a => !a.startsWith('--'));
  if (!slug) { console.error('Usage: node tools/zones/build-zones.js <slug> [--res N]'); process.exit(1); }
  const resArg = args.indexOf('--res') >= 0 ? Number(args[args.indexOf('--res') + 1]) : null;
  const dir = path.join(__dirname, '..', '..', 'public', 'searches', slug);
  const area = loadArea(path.join(dir, 'area.geojson'));
  const areaM2 = turf.area(area);

  const tried = [];
  let chosen = null;
  if (resArg !== null) {
    chosen = { res: resArg, ...run(area, resArg) };
  } else {
    const results = {};
    for (const res of [DEFAULT_RES, DEFAULT_RES + 1, DEFAULT_RES - 1, DEFAULT_RES + 2, DEFAULT_RES - 2]) {
      results[res] = run(area, res);
      tried.push({ res, zones: results[res].pieces.length });
    }
    const ok = r => results[r].pieces.length >= MIN_ZONES && results[r].pieces.length <= MAX_ZONES;
    let res;
    if (ok(DEFAULT_RES)) res = DEFAULT_RES;
    else if (results[DEFAULT_RES].pieces.length < MIN_ZONES) res = ok(DEFAULT_RES + 1) ? DEFAULT_RES + 1 : DEFAULT_RES + 2;
    else res = ok(DEFAULT_RES - 1) ? DEFAULT_RES - 1 : DEFAULT_RES - 2;
    chosen = { res, ...results[res] };
  }

  const rowSpacingDeg = Math.sqrt(chosen.cellArea) * 0.55 / 111320;
  chosen.pieces.forEach(p => { p.rowTol = rowSpacingDeg; });
  const labelled = label(chosen.pieces);
  const features = labelled.map(z => {
    const g = JSON.parse(JSON.stringify(z.piece.geom.geometry));
    g.coordinates = round(g.coordinates);
    const lp = turf.pointOnFeature(z.piece.geom).geometry.coordinates;
    return {
      type: 'Feature',
      properties: {
        zone: z.label,
        h3: z.piece.cells.slice().sort(),
        area_m2: Math.round(turf.area(z.piece.geom)),
        label_lng: Math.round(lp[0] * 1e6) / 1e6,
        label_lat: Math.round(lp[1] * 1e6) / 1e6
      },
      geometry: g
    };
  });
  const out = {
    type: 'FeatureCollection',
    properties: { search: slug, h3_resolution: chosen.res, zones: features.length, area_m2: Math.round(areaM2), generated: new Date().toISOString().slice(0, 10) },
    features
  };
  fs.writeFileSync(path.join(dir, 'zones.geojson'), JSON.stringify(out));
  console.log(JSON.stringify({ slug, area_ha: +(areaM2 / 1e4).toFixed(1), tried, resolution: chosen.res, zones: features.length, scraps_merged: chosen.merged, labels: features.map(f => f.properties.zone).join(' '), bytes: fs.statSync(path.join(dir, 'zones.geojson')).size }, null, 1));
}
main();

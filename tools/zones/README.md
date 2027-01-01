# Add a walk: zone builder

Splits a search area into labelled zones for the public "Add a walk" page.

1. Save the search area outline as `public/searches/<slug>/area.geojson` (Polygon or MultiPolygon).
2. From the repo root:

       cd tools/zones && npm install && cd ../..
       node tools/zones/build-zones.js <slug>

   Use `--res N` to force an H3 resolution instead of picking one automatically.
3. This writes `public/searches/<slug>/zones.geojson`, which the search page draws.
4. Add or update the search in `public/searches/searches.json` (set `"active": true` while it runs).

Method: H3 hexagon cells cover the area, edge cells are clipped to the outline with Turf.js,
and clipped pieces smaller than a third of a cell are merged into the neighbour they share the
longest border with. The resolution is chosen to give roughly 15 to 80 zones (9 by default,
10 for small areas, 8 for large ones). Zones are labelled A1, A2, B1 and so on, row by row from
the north. The `node_modules` folder is not committed, and Netlify does not run this script.

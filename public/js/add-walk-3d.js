// Add a walk: optional 3D cinematic view of the search area (MapLibre GL JS 5.24.2, vendored).
// Review build. The zone selection, the form and its checks all stay in add-walk.js:
// this file only draws the zones and calls the shared toggle, so both maps use the same
// zone labels and the same H3 zones from zones.geojson.
(function () {
  'use strict';

  var MAPLIBRE_JS = '/vendor/maplibre-gl/maplibre-gl.js';
  var MAPLIBRE_CSS = '/vendor/maplibre-gl/maplibre-gl.css';
  var SESSION_KEY = 'ncr-add-walk-flyover-played';
  var FLYOVER_MS = 6500;
  var END_PITCH = 48;
  var END_BEARING = 20;
  var MAX_PITCH = 60;

  var api = null;
  var map = null;
  var mode = null;            // '3d' or '2d'
  var areaData = null;
  var labelEls = {};
  var fly = null;             // flyover state
  var onScreen = true;
  var userChose3D = false;
  var fallbackReason = '';
  var loadPromise = null;

  var controls = document.getElementById('map-controls');
  var skipBtn = document.getElementById('map-skip');
  var replayBtn = document.getElementById('map-replay');
  var modeBtn = document.getElementById('map-mode');
  var note = document.getElementById('map-mode-note');
  var legendArea = document.getElementById('legend-area');
  var frame = document.getElementById('map-frame');

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function sessionPlayed() {
    try { return sessionStorage.getItem(SESSION_KEY) === '1'; } catch (e) { return false; }
  }
  function markPlayed() {
    try { sessionStorage.setItem(SESSION_KEY, '1'); } catch (e) { /* private mode */ }
  }

  // ---------- Capability checks ----------
  function hasWebGL2() {
    try {
      var c = document.createElement('canvas');
      var gl = c.getContext('webgl2');
      if (!gl) return false;
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return true;
    } catch (e) { return false; }
  }

  function autoFallbackReason() {
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && conn.saveData) return 'data saver is on';
    if (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory < 4) return 'this device has limited memory';
    if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency < 4) return 'this device has limited processing power';
    if (!hasWebGL2()) return '3D graphics are not available in this browser';
    return '';
  }

  // ---------- Loading MapLibre on demand ----------
  function loadMapLibre() {
    if (window.maplibregl) return Promise.resolve();
    if (loadPromise) return loadPromise;
    loadPromise = new Promise(function (resolve, reject) {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = MAPLIBRE_CSS;
      document.head.appendChild(css);
      var js = document.createElement('script');
      js.src = MAPLIBRE_JS;
      js.onload = function () { window.maplibregl ? resolve() : reject(new Error('MapLibre missing')); };
      js.onerror = function () { reject(new Error('MapLibre failed to load')); };
      document.head.appendChild(js);
    });
    return loadPromise;
  }

  function whenNearViewport(el, cb) {
    if (!('IntersectionObserver' in window)) { cb(); return; }
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); cb(); }
    }, { rootMargin: '300px 0px' });
    io.observe(el);
  }

  // ---------- Geometry helpers ----------
  function boundsOf(fc) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    function walk(c) {
      if (typeof c[0] === 'number') {
        b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]);
        b[2] = Math.max(b[2], c[0]); b[3] = Math.max(b[3], c[1]);
      } else c.forEach(walk);
    }
    fc.features.forEach(function (f) { walk(f.geometry.coordinates); });
    return [[b[0], b[1]], [b[2], b[3]]];
  }

  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }

  // ---------- Style ----------
  function style() {
    return {
      version: 8,
      sources: {
        satellite: {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 19,
          attribution: 'Imagery: Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community'
        },
        terrain: {
          type: 'raster-dem',
          tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
          encoding: 'terrarium',
          tileSize: 256,
          maxzoom: 15,
          attribution: 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles</a> hosted on AWS (Mapzen)'
        },
        hillshadeDem: {
          type: 'raster-dem',
          tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
          encoding: 'terrarium',
          tileSize: 256,
          maxzoom: 15
        },
        zones: { type: 'geojson', data: api.zones, promoteId: 'zone' },
        area: { type: 'geojson', data: areaData }
      },
      layers: [
        { id: 'satellite', type: 'raster', source: 'satellite' },
        { id: 'hillshade', type: 'hillshade', source: 'hillshadeDem', paint: {
          'hillshade-exaggeration': 0.35,
          'hillshade-shadow-color': '#1A1A2E',
          'hillshade-highlight-color': '#FFFFFF',
          'hillshade-accent-color': '#1A1A2E'
        } },
        { id: 'zone-fill', type: 'fill', source: 'zones', paint: {
          'fill-color': ['case', ['boolean', ['feature-state', 'selected'], false], '#C62828', '#FFFFFF'],
          'fill-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.55, 0.06]
        } },
        { id: 'zone-outline', type: 'line', source: 'zones', layout: { 'line-join': 'round' }, paint: {
          'line-color': ['case', ['boolean', ['feature-state', 'selected'], false], '#C62828', '#F8F5F2'],
          'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 4.5, 2.5],
          'line-opacity': 0.95
        } },
        { id: 'area-outline-halo', type: 'line', source: 'area', layout: { 'line-join': 'round' }, paint: {
          'line-color': '#4A1C6B', 'line-width': 8, 'line-opacity': 0.85
        } },
        { id: 'area-outline', type: 'line', source: 'area', layout: { 'line-join': 'round' }, paint: {
          'line-color': '#FFFFFF', 'line-width': 4
        } }
      ],
      terrain: { source: 'terrain', exaggeration: 1.5 },
      sky: {
        'sky-color': '#6FA8DC',
        'horizon-color': '#EAF2FA',
        'fog-color': '#F8F5F2',
        'sky-horizon-blend': 0.6,
        'horizon-fog-blend': 0.6,
        'fog-ground-blend': 0.4,
        'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 6, 1, 12, 0.6]
      }
    };
  }

  // ---------- Camera ----------
  var areaBounds = null;

  function endCamera() {
    var mobile = frame.clientWidth < 640;
    var cam = map.cameraForBounds(areaBounds, { padding: mobile ? 28 : 48, bearing: END_BEARING, pitch: END_PITCH });
    var c = cam.center;
    var center = Array.isArray(c) ? [c[0], c[1]] : [c.lng, c.lat];
    return { center: center, zoom: cam.zoom, pitch: END_PITCH, bearing: END_BEARING };
  }

  function startCamera() {
    // High oblique view over the middle of the Isle of Man, looking towards the plantation.
    return { center: [-4.52, 54.25], zoom: 8.3, pitch: 58, bearing: -28 };
  }

  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function applyCam(c) {
    map.jumpTo({ center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing });
  }

  function stopFlyover(jumpToEnd) {
    if (!fly) return;
    if (fly.raf) cancelAnimationFrame(fly.raf);
    fly = null;
    skipBtn.hidden = true;
    frame.classList.remove('is-flying');
    if (jumpToEnd && map) applyCam(endCamera());
  }

  function flyoverFrame(now) {
    if (!fly || !map) return;
    if (fly.last !== null) fly.elapsed += now - fly.last;
    fly.last = now;
    var t = Math.min(1, fly.elapsed / FLYOVER_MS);
    var e = easeInOut(t);
    var s = fly.from, f = fly.to;
    // Zoom dips out a little in the middle so the descent feels like a swoop.
    var z = lerp(s.zoom, f.zoom, e) - Math.sin(Math.PI * e) * 0.4;
    applyCam({
      center: [lerp(s.center[0], f.center[0], e), lerp(s.center[1], f.center[1], e)],
      zoom: z,
      pitch: lerp(s.pitch, f.pitch, e),
      bearing: lerp(s.bearing, f.bearing, e)
    });
    fly.progress = t;
    if (t >= 1) { stopFlyover(true); return; }
    fly.raf = requestAnimationFrame(flyoverFrame);
  }

  function pauseFlyover() {
    if (fly && fly.raf) { cancelAnimationFrame(fly.raf); fly.raf = null; fly.last = null; }
  }

  function resumeFlyover() {
    if (fly && !fly.raf && onScreen && !document.hidden) { fly.last = null; fly.raf = requestAnimationFrame(flyoverFrame); }
  }

  function startFlyover() {
    if (!map || mode !== '3d') return;
    if (reducedMotion()) { applyCam(endCamera()); return; }
    stopFlyover(false);
    markPlayed();
    fly = { from: startCamera(), to: endCamera(), elapsed: 0, last: null, raf: null, progress: 0 };
    applyCam(fly.from);
    skipBtn.hidden = false;
    frame.classList.add('is-flying');
    resumeFlyover();
  }

  function skipFlyover() {
    if (fly) stopFlyover(true);
  }

  // Any tap or touch during the flyover skips it.
  function onAnyPointer(ev) {
    if (!fly) return;
    if (ev.target && ev.target.closest && ev.target.closest('#map-replay')) return;
    skipFlyover();
  }

  // ---------- Zones ----------
  function paint(zone, on) {
    if (!map || mode !== '3d' || !map.getSource('zones')) return;
    try { map.setFeatureState({ source: 'zones', id: zone }, { selected: on }); } catch (e) { /* style not ready */ }
    var el = labelEls[zone];
    if (el) el.classList.toggle('zone-label-selected', on);
  }

  function repaintAll() {
    api.zones.features.forEach(function (f) {
      var z = f.properties.zone;
      paint(z, api.isSelected(z));
    });
  }

  // Zone labels are HTML elements placed with map.project(), which accounts for terrain
  // height. MapLibre's own markers ignore terrain height and drift off their zones when pitched.
  var labelBox = null;
  function addLabels() {
    if (labelBox && labelBox.parentNode) labelBox.parentNode.removeChild(labelBox);
    labelEls = {};
    labelBox = document.createElement('div');
    labelBox.className = 'zone-labels-3d';
    labelBox.setAttribute('aria-hidden', 'true');
    api.zones.features.forEach(function (f) {
      var el = document.createElement('div');
      el.className = 'zone-label zone-label-3d';
      el.textContent = f.properties.zone;
      labelBox.appendChild(el);
      labelEls[f.properties.zone] = el;
    });
    map.getContainer().appendChild(labelBox);
    map.on('render', placeLabels);
    placeLabels();
    repaintAll();
  }

  function placeLabels() {
    if (!map || !labelBox) return;
    api.zones.features.forEach(function (f) {
      var el = labelEls[f.properties.zone];
      if (!el) return;
      var pt = map.project([f.properties.label_lng, f.properties.label_lat]);
      el.style.transform = 'translate(-50%, -50%) translate(' + pt.x.toFixed(1) + 'px, ' + pt.y.toFixed(1) + 'px)';
    });
  }

  function zoneAt(point) {
    var layers = ['zone-fill'];
    var hits = map.queryRenderedFeatures(point, { layers: layers });
    if (hits.length) return hits[0].properties.zone;
    // Generous hit area: look in a box around the tap, pick the nearest zone.
    var r = 16;
    hits = map.queryRenderedFeatures([[point.x - r, point.y - r], [point.x + r, point.y + r]], { layers: layers });
    if (!hits.length) return null;
    var best = null, bestD = Infinity;
    hits.forEach(function (h) {
      var f = api.zones.features.filter(function (x) { return x.properties.zone === h.properties.zone; })[0];
      if (!f) return;
      var c = map.project([f.properties.label_lng, f.properties.label_lat]);
      var d = Math.hypot(c.x - point.x, c.y - point.y);
      if (d < bestD) { bestD = d; best = h.properties.zone; }
    });
    return best;
  }

  function onMapClick(e) {
    if (fly) { skipFlyover(); return; }
    var zone = zoneAt(e.point);
    if (!zone) return;
    api.toggle(zone);
    var f = api.zones.features.filter(function (x) { return x.properties.zone === zone; })[0];
    if (f && !reducedMotion()) {
      map.easeTo({ center: [f.properties.label_lng, f.properties.label_lat], duration: 700 });
    } else if (f) {
      map.jumpTo({ center: [f.properties.label_lng, f.properties.label_lat] });
    }
  }

  // ---------- Frame rate check ----------
  function checkFps(done) {
    var frames = 0, start = performance.now();
    function tick(now) {
      frames++;
      if (now - start < 2000) { requestAnimationFrame(tick); return; }
      var fps = frames * 1000 / (now - start);
      window.__ncrWalk3DFps = fps;
      done(fps);
    }
    requestAnimationFrame(tick);
  }

  // ---------- Mode switching ----------
  function setControls() {
    if (!controls) return;
    controls.hidden = false;
    var is3d = mode === '3d';
    replayBtn.hidden = !is3d || reducedMotion();
    if (!is3d) skipBtn.hidden = true;
    modeBtn.textContent = is3d ? 'View in 2D' : 'View in 3D';
    modeBtn.setAttribute('aria-pressed', is3d ? 'true' : 'false');
    if (legendArea) legendArea.hidden = !is3d;
    if (note) {
      note.textContent = is3d
        ? 'On a touch screen, use two fingers to move the map. One finger scrolls the page.'
        : (fallbackReason ? 'Showing the 2D map because ' + fallbackReason + '.' : 'Showing the 2D map.');
    }
  }

  function destroy3D() {
    stopFlyover(false);
    labelBox = null;
    labelEls = {};
    if (map) { map.remove(); map = null; }
    var el = document.getElementById('walk-map');
    if (el) { el.innerHTML = ''; el.className = ''; }
  }

  function show2D(reason) {
    // If the automatic fallback cuts the first flyover short, let the next 3D view play it.
    if (fly && reason) { try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ } }
    destroy3D();
    mode = '2d';
    fallbackReason = reason || '';
    api.show2D();
    setControls();
    window.__ncrWalk3D = state();
  }

  function state() {
    return {
      mode: mode,
      fallbackReason: fallbackReason,
      map: map,
      flying: function () { return !!fly; },
      flyProgress: function () { return fly ? fly.progress : null; },
      canvases: document.querySelectorAll('#walk-map canvas').length
    };
  }

  function show3D() {
    var loading = document.getElementById('map-loading');
    loading.classList.remove('hidden');
    loading.textContent = 'Loading the 3D map...';
    return Promise.all([
      loadMapLibre(),
      areaData ? Promise.resolve(areaData) : getJSON('/searches/' + encodeURIComponent(api.search.slug) + '/area.geojson')
    ]).then(function (res) {
      areaData = res[1];
      if (!hasWebGL2()) throw new Error('No WebGL2');
      // Clear any Leaflet map left in the container.
      var hook = window.__ncrWalkMap;
      if (hook && hook.map && document.getElementById('walk-map')._leaflet_id) {
        try { hook.map.remove(); } catch (e) { /* already gone */ }
      }
      var el = document.getElementById('walk-map');
      var fresh = el.cloneNode(false);
      el.parentNode.replaceChild(fresh, el);

      areaBounds = boundsOf(areaData);
      var reduced = reducedMotion();
      var playIntro = !reduced && !sessionPlayed();
      map = new maplibregl.Map({
        container: 'walk-map',
        style: style(),
        center: [-4.6047, 54.1755],
        zoom: 13,
        pitch: END_PITCH,
        bearing: END_BEARING,
        maxPitch: MAX_PITCH,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
        cooperativeGestures: true,
        attributionControl: { compact: true },
        fadeDuration: 150
      });
      mode = '3d';
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

      var failed = false;
      map.on('error', function (e) {
        // Tile errors are not fatal; a missing WebGL context or style failure is.
        var msg = e && e.error && e.error.message ? e.error.message : '';
        if (/webgl|context/i.test(msg) && !failed) { failed = true; show2D('3D graphics failed to start'); }
      });
      map.on('webglcontextlost', function () { if (!failed) { failed = true; show2D('3D graphics stopped'); } });

      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () { reject(new Error('3D map timed out')); }, 20000);
        map.once('style.load', function () {
          clearTimeout(timer);
          if (failed) { resolve(); return; }
          try {
            map.setTerrain({ source: 'terrain', exaggeration: 1.5 });
            map.setSky(style().sky);
          } catch (err) { /* terrain optional */ }
          addLabels();
          repaintAll();
          // Start with the attribution collapsed to its small "i" button so it does not cover the zones.
          var collapseAttrib = function () {
            var attrib = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
            if (attrib) {
              attrib.classList.remove('maplibregl-compact-show');
              attrib.removeAttribute('open');
            }
          };
          collapseAttrib();
          // MapLibre expands it again as sources load, so collapse once more when the map settles.
          map.once('idle', collapseAttrib);
          if (playIntro) startFlyover();
          else applyCam(endCamera());
          loading.classList.add('hidden');
          setControls();
          map.on('click', onMapClick);
          window.__ncrWalk3D = state();
          resolve();
        });
      }).then(function () {
        if (failed || mode !== '3d') return;
        checkFps(function (fps) {
          if (mode === '3d' && fps < 25 && !userChose3D && !document.hidden) show2D('this device is running slowly');
        });
      });
    }).catch(function () {
      show2D('the 3D map could not be loaded');
    });
  }

  // ---------- Wiring ----------
  function attach(a) {
    api = a;
    var reason = autoFallbackReason();
    whenNearViewport(frame, function () {
      if (reason) show2D(reason);
      else show3D();
    });
    if (reason) {
      // Show the 2D map straight away on devices that will not use 3D.
      show2D(reason);
      if (modeBtn) modeBtn.hidden = /not available|failed/.test(reason);
    }
  }

  if (skipBtn) skipBtn.addEventListener('click', skipFlyover);
  if (replayBtn) replayBtn.addEventListener('click', function () { startFlyover(); });
  if (modeBtn) modeBtn.addEventListener('click', function () {
    if (mode === '3d') { userChose3D = false; show2D(''); }
    else {
      userChose3D = true;
      if (!hasWebGL2()) { fallbackReason = '3D graphics are not available in this browser'; setControls(); return; }
      show3D();
    }
  });
  document.addEventListener('pointerdown', onAnyPointer, true);
  document.addEventListener('keydown', function (e) { if (fly && (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter')) skipFlyover(); });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pauseFlyover(); else resumeFlyover();
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      onScreen = entries[0].isIntersecting;
      if (!onScreen) pauseFlyover(); else resumeFlyover();
    }, { threshold: 0.05 }).observe(frame);
  }

  window.NCRWalk3D = { attach: attach, paint: paint, state: state };
})();

// Add a walk: loads the active search, draws its pre-built zones on one Leaflet map,
// lets the walker tap zones, and checks the form before it is sent to Netlify Forms.
(function () {
  'use strict';

  var content = document.getElementById('search-content');
  var unavailable = document.getElementById('search-unavailable');
  var selected = [];   // zone labels, in the order they were picked
  var layers = {};     // zone label -> Leaflet layer
  var labelMarkers = {};

  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }
  function showUnavailable() { hide(content); show(unavailable); }

  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }

  var params = new URLSearchParams(location.search);
  var slug = params.get('search');

  getJSON('/searches/searches.json').then(function (data) {
    var list = data.searches || [];
    var search;
    if (slug) search = list.filter(function (s) { return s.slug === slug; })[0];
    else {
      var active = list.filter(function (s) { return s.active === true; });
      if (active.length === 1) search = active[0];
    }
    if (!search || search.active !== true) { showUnavailable(); return; }
    start(search);
  }).catch(showUnavailable);

  function start(search) {
    document.getElementById('field-search').value = search.slug;
    document.getElementById('field-search-title').value = search.title || search.slug;
    document.getElementById('dog-name').textContent = search.dog_name || 'Not given';
    document.getElementById('area-name').textContent = search.area_name || 'Not given';
    document.getElementById('last-seen').textContent = search.last_seen || 'Not given';
    document.getElementById('dog-description').textContent = search.dog_description || '';
    if (search.demo === true) show(document.getElementById('demo-banner'));
    else document.getElementById('robots-meta').setAttribute('content', 'index, follow');
    if (search.dog_name && search.demo !== true) document.title = 'Add a walk: ' + search.dog_name + " | Noodle's Canine Rescue IOM";
    show(content);
    setupForm();
    loadMap(search);
  }

  // ---------- Map ----------
  var STYLE = {
    normal:   { color: '#4A1C6B', weight: 2, opacity: 0.9, fillColor: '#4A1C6B', fillOpacity: 0.12 },
    selected: { color: '#C62828', weight: 3, opacity: 1,   fillColor: '#C62828', fillOpacity: 0.5 }
  };

  // Leaflet is only loaded when the 2D map is needed (the 3D view loads MapLibre instead).
  var leafletPromise = null;
  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise(function (resolve, reject) {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = '/vendor/leaflet/leaflet.css';
      document.head.appendChild(css);
      var js = document.createElement('script');
      js.src = '/vendor/leaflet/leaflet.js';
      js.onload = function () { window.L ? resolve() : reject(new Error('Leaflet missing')); };
      js.onerror = function () { reject(new Error('Leaflet failed to load')); };
      document.head.appendChild(js);
    });
    return leafletPromise;
  }

  var zonesData = null;
  var leafletMap = null;

  function loadMap(search) {
    getJSON('/searches/' + encodeURIComponent(search.slug) + '/zones.geojson').then(function (zones) {
      zonesData = zones;
      // The 3D view (add-walk-3d.js) decides which map to show. Without it, use the 2D map.
      if (window.NCRWalk3D && typeof window.NCRWalk3D.attach === 'function') {
        window.NCRWalk3D.attach({
          search: search,
          zones: zones,
          show2D: show2D,
          toggle: toggle,
          isSelected: function (zone) { return selected.indexOf(zone) >= 0; },
          selectedZones: sortedZones
        });
        return;
      }
      show2D();
    }).catch(mapFailed);
  }

  function mapFailed() {
    document.getElementById('map-loading').textContent = 'The map could not be loaded. Please reload the page.';
  }

  // Draws the original flat Leaflet map. Safe to call again after the 3D view was shown.
  function show2D() {
    show(document.getElementById('map-loading'));
    document.getElementById('map-loading').textContent = 'Loading the map...';
    loadLeaflet().then(function () { drawMap(zonesData); }).catch(mapFailed);
  }

  function drawMap(zones) {
    {
      if (leafletMap) { leafletMap.remove(); leafletMap = null; }
      layers = {};
      labelMarkers = {};
      var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      var map = L.map('walk-map', {
        scrollWheelZoom: false,   // so scrolling the page does not zoom the map
        dragging: !coarse,        // on touch screens one finger scrolls the page past the map
        tap: false
      });
      if (coarse) {
        map.dragging.disable();
        // Two fingers can still move and zoom the map.
        map.on('touchstart', function (e) { if (e.touches && e.touches.length > 1) map.dragging.enable(); });
      }
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
      }).addTo(map);

      var group = L.geoJSON(zones, {
        style: function () { return STYLE.normal; },
        onEachFeature: function (feature, layer) {
          var zone = feature.properties.zone;
          layers[zone] = layer;
          var p = feature.properties;
          var marker = L.marker([p.label_lat, p.label_lng], {
            interactive: false,
            keyboard: false,
            icon: L.divIcon({ className: 'zone-label', html: zone, iconSize: [36, 18], iconAnchor: [18, 9] })
          }).addTo(map);
          labelMarkers[zone] = marker;
          layer.on('click', function () { toggle(zone); });
          layer.on('add', function () {
            var el = layer.getElement && layer.getElement();
            if (el) {
              el.setAttribute('role', 'button');
              el.setAttribute('aria-label', 'Zone ' + zone);
              el.setAttribute('aria-pressed', 'false');
            }
          });
        }
      }).addTo(map);

      map.fitBounds(group.getBounds(), { padding: [12, 12] });
      map.setMaxBounds(group.getBounds().pad(0.5));
      hide(document.getElementById('map-loading'));
      leafletMap = map;
      // Re-apply any zones picked while the 3D view was showing.
      selected.forEach(function (zone) { if (layers[zone]) paintLeaflet(zone, true); });
      window.__ncrWalkMap = { map: map, layers: layers };  // used for checks only
    }
  }

  function paintLeaflet(zone, on) {
    layers[zone].setStyle(on ? STYLE.selected : STYLE.normal);
    if (on) layers[zone].bringToFront();
    var el = layers[zone].getElement && layers[zone].getElement();
    if (el) el.setAttribute('aria-pressed', on ? 'true' : 'false');
    var lm = labelMarkers[zone] && labelMarkers[zone].getElement && labelMarkers[zone].getElement();
    if (lm) lm.classList.toggle('zone-label-selected', on);
  }

  // Single source of truth for zone selection, shared by the 2D and 3D maps.
  function toggle(zone) {
    var i = selected.indexOf(zone);
    var on = i < 0;
    if (on) selected.push(zone); else selected.splice(i, 1);
    if (leafletMap && layers[zone]) paintLeaflet(zone, on);
    if (window.NCRWalk3D && typeof window.NCRWalk3D.paint === 'function') window.NCRWalk3D.paint(zone, on);
    updateSummary();
  }

  function sortedZones() {
    return selected.slice().sort(function (a, b) {
      return a.localeCompare(b, 'en', { numeric: true });
    });
  }

  function updateSummary() {
    var summary = document.getElementById('zone-summary');
    var z = sortedZones();
    summary.textContent = z.length ? 'Selected zones: ' + z.join(', ') : 'No zones selected yet.';
    document.getElementById('field-zones').value = z.join(', ');
    if (z.length) hide(document.getElementById('zone-error'));
  }

  // ---------- Form ----------
  function ukOrManxNumber(value) {
    var n = String(value || '').replace(/[\s\-().]/g, '');
    if (/^0044/.test(n)) n = '+44' + n.slice(4);
    if (/^\+440/.test(n)) n = '+44' + n.slice(4);
    // National format: 11 digits starting 01, 02, 03, 07 or 08 (Isle of Man uses 01624 and 07624).
    if (/^0[12378]\d{9}$/.test(n)) return true;
    // International format: +44 then the same 10 digits.
    if (/^\+44[12378]\d{9}$/.test(n)) return true;
    return false;
  }

  function todayLocal() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function setupForm() {
    var form = document.getElementById('add-walk-form');
    var date = document.getElementById('walk-date');
    var time = document.getElementById('walk-time');
    var notes = document.getElementById('notes');
    var firstName = document.getElementById('first-name');
    var phone = document.getElementById('contact-number');
    var consent = document.getElementById('consent');

    date.value = todayLocal();
    date.max = todayLocal();
    var now = new Date();
    time.value = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');

    notes.addEventListener('input', function () {
      document.getElementById('notes-count').textContent = String(notes.value.length);
    });

    function setError(input, errorId, bad) {
      var e = document.getElementById(errorId);
      if (bad) { show(e); input.setAttribute('aria-invalid', 'true'); }
      else { hide(e); input.removeAttribute('aria-invalid'); }
      return !bad;
    }

    form.addEventListener('submit', function (ev) {
      var ok = true, firstBad = null;
      if (!selected.length) {
        show(document.getElementById('zone-error'));
        ok = false; firstBad = document.getElementById('walk-map');
      }
      if (!setError(firstName, 'first-name-error', !firstName.value.trim())) { ok = false; firstBad = firstBad || firstName; }
      if (!setError(phone, 'contact-number-error', !ukOrManxNumber(phone.value))) { ok = false; firstBad = firstBad || phone; }
      if (!setError(consent, 'consent-error', !consent.checked)) { ok = false; firstBad = firstBad || consent; }
      if (!date.value) { ok = false; firstBad = firstBad || date; }
      updateSummary();
      if (!ok) {
        ev.preventDefault();
        if (firstBad && firstBad.scrollIntoView) firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (firstBad && firstBad.focus && firstBad !== document.getElementById('walk-map')) firstBad.focus({ preventScroll: true });
        return;
      }
      form.querySelector('button[type="submit"]').disabled = true;
    });

    phone.addEventListener('blur', function () { if (phone.value) setError(phone, 'contact-number-error', !ukOrManxNumber(phone.value)); });
  }
})();

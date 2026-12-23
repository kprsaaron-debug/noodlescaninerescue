// Shows the "Add a walk" banner on the home page and News page only while a search is active.
// The list of searches lives in /searches/searches.json. Change "active" there, no code change needed.
(function () {
  var slot = document.getElementById('active-search-banner');
  if (!slot) return;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  fetch('/searches/searches.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('searches'); return r.json(); })
    .then(function (data) {
      var active = (data.searches || []).filter(function (s) { return s.active === true && s.slug; });
      if (!active.length) return;
      var html = active.map(function (s) {
        var demo = s.demo === true;
        var heading = demo ? 'Demo search, not a real missing dog' : 'Search under way' + (s.dog_name ? ': ' + esc(s.dog_name) : '');
        var where = s.area_name ? ' in and around ' + esc(s.area_name) : '';
        return '<div class="max-w-6xl mx-auto px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">' +
          '<div class="flex-1 min-w-0">' +
            '<div class="flex flex-wrap items-center gap-2">' +
              (demo ? '<span class="inline-block px-2.5 py-0.5 rounded-full bg-white text-[#C62828] text-xs font-bold tracking-wide">DEMO</span>' : '') +
              '<span class="font-semibold text-lg leading-snug">' + heading + '</span>' +
            '</div>' +
            '<p class="text-sm text-white/90 mt-1">Out walking' + where + '? Tap the zones you walked to tell us where you have been and saw nothing. It helps the team build the bigger picture.</p>' +
          '</div>' +
          '<a href="/add-walk?search=' + encodeURIComponent(s.slug) + '" class="inline-flex items-center justify-center min-h-[44px] px-6 py-3 bg-white text-[#C62828] font-semibold rounded-2xl whitespace-nowrap hover:bg-gray-100 transition-colors">Add a walk</a>' +
        '</div>';
      }).join('');
      slot.innerHTML = html;
      slot.hidden = false;
      slot.classList.remove('hidden');
    })
    .catch(function () { /* leave the banner hidden */ });
})();

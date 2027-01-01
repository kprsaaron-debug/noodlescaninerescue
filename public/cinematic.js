/* Noodle's Canine Rescue IOM - Shared cinematic interactions & lazy 3D hero loader */
(function () {
  'use strict';

  var reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  var saveData = Boolean(conn && conn.saveData);

  // 1. Mobile navigation menu (never cancels link navigation)
  var burgerBtn = document.getElementById('burger-btn');
  var mobileMenu = document.getElementById('mobile-menu');

  function setMenuOpen(open) {
    if (!burgerBtn || !mobileMenu) return;
    mobileMenu.classList.toggle('hidden', !open);
    burgerBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    var icon = burgerBtn.querySelector('i');
    if (icon) {
      icon.classList.toggle('fa-bars', !open);
      icon.classList.toggle('fa-times', open);
    }
  }

  if (burgerBtn && mobileMenu) {
    burgerBtn.setAttribute('aria-expanded', 'false');
    burgerBtn.addEventListener('click', function () {
      setMenuOpen(mobileMenu.classList.contains('hidden'));
    });
    var menuLinks = mobileMenu.querySelectorAll('a');
    for (var i = 0; i < menuLinks.length; i++) {
      menuLinks[i].addEventListener('click', function () {
        setMenuOpen(false);
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !mobileMenu.classList.contains('hidden')) {
        setMenuOpen(false);
      }
    });
  }

  // 2. CSS-only scroll fade-ups via IntersectionObserver
  var reveals = document.querySelectorAll('.ncr-reveal');
  if (reveals.length > 0) {
    if (reducedMotion || !('IntersectionObserver' in window)) {
      for (var r = 0; r < reveals.length; r++) {
        reveals[r].classList.add('is-visible');
      }
    } else {
      var revealObs = new IntersectionObserver(
        function (entries) {
          for (var e = 0; e < entries.length; e++) {
            if (entries[e].isIntersecting) {
              entries[e].target.classList.add('is-visible');
              revealObs.unobserve(entries[e].target);
            }
          }
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.05 }
      );
      for (var j = 0; j < reveals.length; j++) {
        revealObs.observe(reveals[j]);
      }
    }
  }

  // 3. Subtle 2.5D parallax on real NCR photos (passive scroll, rAF-throttled, IO-gated)
  var parallaxWraps = document.querySelectorAll('.ncr-parallax-wrap');
  if (parallaxWraps.length > 0 && !reducedMotion && !saveData && 'IntersectionObserver' in window) {
    var activeWraps = new Set();
    var ticking = false;

    function updateParallax() {
      ticking = false;
      var vh = window.innerHeight || 800;
      activeWraps.forEach(function (wrap) {
        var img = wrap.querySelector('.ncr-parallax-img');
        if (!img) return;
        var rect = wrap.getBoundingClientRect();
        var center = rect.top + rect.height * 0.5;
        var norm = (center - vh * 0.5) / (vh * 0.65);
        if (norm > 1) norm = 1;
        if (norm < -1) norm = -1;
        var shift = Math.round(norm * -14 * 10) / 10;
        img.style.setProperty('--px-y', shift + 'px');
      });
    }

    function requestTick() {
      if (!ticking && activeWraps.size > 0) {
        ticking = true;
        window.requestAnimationFrame(updateParallax);
      }
    }

    var pxObs = new IntersectionObserver(
      function (entries) {
        for (var k = 0; k < entries.length; k++) {
          if (entries[k].isIntersecting) {
            activeWraps.add(entries[k].target);
          } else {
            activeWraps.delete(entries[k].target);
          }
        }
        requestTick();
      },
      { rootMargin: '80px 0px 80px 0px' }
    );

    for (var p = 0; p < parallaxWraps.length; p++) {
      pxObs.observe(parallaxWraps[p]);
    }

    window.addEventListener('scroll', requestTick, { passive: true });
    window.addEventListener('resize', requestTick, { passive: true });
  }

  // 4. Lazy-init 3D WebGL hero on the home page only
  var heroStage = document.getElementById('hero-3d-stage');
  if (!heroStage) return;

  var params = new URLSearchParams(window.location.search);
  var force3d = params.get('force3d') === '1';

  function hasWebGL() {
    try {
      var c = document.createElement('canvas');
      var gl = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl');
      return Boolean(gl);
    } catch (e) {
      return false;
    }
  }

  function setFallbackReason(reason) {
    heroStage.setAttribute('data-hero-mode', 'poster-' + reason);
    window.__ncrHeroMetrics = { mode: 'poster-' + reason, fps: 0, frames: 0, paused: true };
  }

  if (!force3d) {
    if (reducedMotion) return setFallbackReason('reduced-motion');
    if (saveData) return setFallbackReason('save-data');
    if (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 2) {
      return setFallbackReason('low-memory');
    }
    if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2) {
      return setFallbackReason('low-cores');
    }
  }
  if (!hasWebGL()) return setFallbackReason('no-webgl');

  function loadScript(src, onload, onerror) {
    var s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = onload;
    s.onerror = onerror;
    document.head.appendChild(s);
  }

  function bootHero3D() {
    loadScript(
      '/vendor/three/three.min.js',
      function () {
        loadScript(
          '/hero-scene.js',
          function () {
            if (typeof window.NCRInitHeroScene === 'function') {
              window.NCRInitHeroScene(heroStage, { force3d: force3d });
            }
          },
          function () {
            setFallbackReason('scene-load-error');
          }
        );
      },
      function () {
        setFallbackReason('three-load-error');
      }
    );
  }

  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(bootHero3D, { timeout: 350 });
  } else {
    window.setTimeout(bootHero3D, 120);
  }
})();

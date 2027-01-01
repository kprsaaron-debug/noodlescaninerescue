/* Noodle's Canine Rescue IOM - Warm golden-hour Manx landscape 3D hero (Three.js r128) */
(function () {
  'use strict';

  window.NCRInitHeroScene = function (stageEl, options) {
    options = options || {};
    var THREE = window.THREE;
    if (!THREE || !stageEl) return;

    var canvasWrap = stageEl.querySelector('.ncr-hero-canvas-wrap');
    var posterEl = stageEl.querySelector('.ncr-hero-poster');
    var toggleBtn = stageEl.querySelector('.ncr-motion-toggle');
    if (!canvasWrap) return;

    var width = stageEl.clientWidth || window.innerWidth;
    var height = stageEl.clientHeight || window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: Boolean(options.force3d)
      });
    } catch (e) {
      stageEl.setAttribute('data-hero-mode', 'poster-webgl-init-error');
      return;
    }

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    renderer.setClearColor(0x28143c, 1);
    renderer.outputEncoding = THREE.sRGBEncoding;
    canvasWrap.appendChild(renderer.domElement);

    var scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x4d2a58, 0.0082);

    var camera = new THREE.PerspectiveCamera(42, width / Math.max(height, 1), 0.5, 280);

    // 1. Warm dusk-to-golden-hour sky dome
    var skyGeo = new THREE.SphereGeometry(210, 28, 18);
    var skyPos = skyGeo.attributes.position;
    var skyColors = new Float32Array(skyPos.count * 3);
    var colZenith = new THREE.Color(0x1f1035);
    var colMid = new THREE.Color(0x52256b);
    var colHorizon = new THREE.Color(0xe69853);
    var colSunGlow = new THREE.Color(0xf9d89c);
    var sunDir = new THREE.Vector3(0.34, 0.11, -0.93).normalize();
    var vTmp = new THREE.Vector3();
    var cTmp = new THREE.Color();

    for (var i = 0; i < skyPos.count; i++) {
      vTmp.fromBufferAttribute(skyPos, i).normalize();
      var h = Math.max(0, vTmp.y);
      if (h < 0.22) {
        cTmp.copy(colHorizon).lerp(colMid, h / 0.22);
      } else {
        cTmp.copy(colMid).lerp(colZenith, Math.min(1, (h - 0.22) / 0.55));
      }
      var sunAmt = Math.max(0, vTmp.dot(sunDir));
      var sunHalo = Math.pow(sunAmt, 8) * 0.55 + Math.pow(sunAmt, 42) * 0.65;
      cTmp.lerp(colSunGlow, Math.min(1, sunHalo));
      skyColors[i * 3] = cTmp.r;
      skyColors[i * 3 + 1] = cTmp.g;
      skyColors[i * 3 + 2] = cTmp.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
    var skyMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Soft low sun disc over the Irish Sea
    var sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(9, 28),
      new THREE.MeshBasicMaterial({ color: 0xfde6b6, fog: false, transparent: true, opacity: 0.85 })
    );
    sunDisc.position.copy(sunDir).multiplyScalar(175);
    sunDisc.lookAt(0, 8, 0);
    scene.add(sunDisc);

    // 2. Warm golden-hour lighting
    scene.add(new THREE.HemisphereLight(0xf2b980, 0x2b193d, 0.92));
    var sunLight = new THREE.DirectionalLight(0xffcb8c, 1.15);
    sunLight.position.set(45, 22, -80);
    scene.add(sunLight);

    var fillLight = new THREE.DirectionalLight(0x7c4a9c, 0.42);
    fillLight.position.set(-40, 28, 35);
    scene.add(fillLight);

    // 3. Soft rolling Manx landscape (heather hills, valley, coastal drop toward sea)
    function terrainHeight(x, z) {
      // Drop toward the Irish Sea in the distance (z < -38)
      var seaFade = 1.0;
      if (z < -30) {
        seaFade = Math.max(0, 1 - (-30 - z) / 42);
        seaFade = seaFade * seaFade * (3 - 2 * seaFade);
      }
      var h =
        Math.sin(x * 0.048 + 0.4) * Math.cos(z * 0.042 - 0.3) * 6.2 +
        Math.sin(x * 0.095 - z * 0.065) * 2.4 +
        Math.cos(x * 0.025 + z * 0.03) * 4.0 +
        Math.sin(x * 0.16 + z * 0.14) * 0.55;

      // Gentle valley running near x = -4, rising to a plantation ridge on the right (x > 8)
      var ridgeRight = Math.exp(-Math.pow((x - 26) / 22, 2)) * 5.2;
      var ridgeLeft = Math.exp(-Math.pow((x + 34) / 26, 2)) * 6.4;
      var valleyDip = -Math.exp(-Math.pow((x + 4) / 18, 2)) * 2.6;

      return (h * 0.72 + ridgeRight + ridgeLeft + valleyDip + 2.4) * seaFade - 1.2;
    }

    var tGeo = new THREE.PlaneGeometry(170, 155, 68, 62);
    tGeo.rotateX(-Math.PI / 2);
    var tPos = tGeo.attributes.position;
    var tColors = new Float32Array(tPos.count * 3);

    var colValley = new THREE.Color(0x2d3a34); // deep Manx moss/plantation green
    var colHeather = new THREE.Color(0x4b2f58); // upland heather purple
    var colBracken = new THREE.Color(0x6e4b3a); // warm dusk bracken
    var colRidge = new THREE.Color(0x9a6b4f); // golden-hour lit crest
    var colCoast = new THREE.Color(0x3a3245);

    for (var j = 0; j < tPos.count; j++) {
      var tx = tPos.getX(j);
      var tz = tPos.getZ(j) - 10;
      tPos.setZ(j, tz);
      var ty = terrainHeight(tx, tz);
      tPos.setY(j, ty);

      var elev = Math.max(0, Math.min(1, (ty + 1.5) / 14.5));
      var heatherNoise = 0.5 + 0.5 * Math.sin(tx * 0.11 + tz * 0.09);

      if (ty < 0.25) {
        cTmp.copy(colCoast);
      } else if (elev < 0.42) {
        cTmp.copy(colValley).lerp(colBracken, heatherNoise * 0.48);
      } else if (elev < 0.72) {
        cTmp.copy(colBracken).lerp(colHeather, 0.35 + heatherNoise * 0.45);
      } else {
        cTmp.copy(colHeather).lerp(colRidge, (elev - 0.72) / 0.28);
      }

      tColors[j * 3] = cTmp.r;
      tColors[j * 3 + 1] = cTmp.g;
      tColors[j * 3 + 2] = cTmp.b;
    }
    tGeo.setAttribute('color', new THREE.BufferAttribute(tColors, 3));
    tGeo.computeVertexNormals();

    var terrainMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: false
    });
    scene.add(new THREE.Mesh(tGeo, terrainMat));

    // 4. Irish Sea horizon plane with warm golden dusk reflection
    var seaGeo = new THREE.PlaneGeometry(360, 180, 1, 1);
    seaGeo.rotateX(-Math.PI / 2);
    var seaMat = new THREE.MeshPhongMaterial({
      color: 0x2a2444,
      emissive: 0x3a203e,
      emissiveIntensity: 0.42,
      specular: 0xf4b976,
      shininess: 38,
      transparent: true,
      opacity: 0.94
    });
    var seaMesh = new THREE.Mesh(seaGeo, seaMat);
    seaMesh.position.set(0, -0.35, -110);
    scene.add(seaMesh);

    // 5. Plantation edge (Archallagan-inspired conifer clusters, single InstancedMesh pair)
    var treeCoords = [];
    // Deterministic pseudo-random generator for stable composition
    var seed = 1387;
    function rand() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }

    for (var t = 0; t < 135; t++) {
      // Cluster mostly along the right-hand slope and a smaller copse on the left
      var onRight = t < 110;
      var x = onRight ? 6 + rand() * 36 : -40 + rand() * 20;
      var z = -38 + rand() * 54;
      var y = terrainHeight(x, z);
      if (y < 0.4) continue;
      var scale = 0.55 + rand() * 0.58;
      treeCoords.push({ x: x, y: y, z: z, s: scale, rot: rand() * Math.PI * 2 });
    }

    var trunkGeo = new THREE.CylinderGeometry(0.11, 0.17, 1.0, 5);
    trunkGeo.translate(0, 0.5, 0);
    var trunkMat = new THREE.MeshLambertMaterial({ color: 0x2e2124 });
    var trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);

    var foliageGeo = new THREE.ConeGeometry(0.95, 3.1, 6);
    foliageGeo.translate(0, 2.25, 0);
    var foliageMat = new THREE.MeshLambertMaterial({ color: 0x1e332c });
    var foliages = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCoords.length);

    var dummy = new THREE.Object3D();
    for (var k = 0; k < treeCoords.length; k++) {
      var tc = treeCoords[k];
      dummy.position.set(tc.x, tc.y - 0.15, tc.z);
      dummy.rotation.set(0, tc.rot, 0);
      dummy.scale.set(tc.s, tc.s * (0.9 + (k % 5) * 0.08), tc.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(k, dummy.matrix);
      foliages.setMatrixAt(k, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    foliages.instanceMatrix.needsUpdate = true;
    scene.add(trunks);
    scene.add(foliages);

    // 6. Subtle search drone silhouette with soft warm searchlight cone
    var droneGroup = new THREE.Group();
    var droneMat = new THREE.MeshBasicMaterial({ color: 0x181326 });

    var body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.42), droneMat);
    droneGroup.add(body);

    var armGeo = new THREE.BoxGeometry(1.48, 0.05, 0.06);
    var arm1 = new THREE.Mesh(armGeo, droneMat);
    arm1.rotation.y = Math.PI / 4;
    droneGroup.add(arm1);
    var arm2 = new THREE.Mesh(armGeo, droneMat);
    arm2.rotation.y = -Math.PI / 4;
    droneGroup.add(arm2);

    var rotorGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.02, 10);
    var rotorMat = new THREE.MeshBasicMaterial({ color: 0x2b223d, transparent: true, opacity: 0.72 });
    var offsets = [
      [0.52, 0.07, 0.52],
      [-0.52, 0.07, 0.52],
      [0.52, 0.07, -0.52],
      [-0.52, 0.07, -0.52]
    ];
    for (var o = 0; o < offsets.length; o++) {
      var rotor = new THREE.Mesh(rotorGeo, rotorMat);
      rotor.position.set(offsets[o][0], offsets[o][1], offsets[o][2]);
      droneGroup.add(rotor);
    }

    // Tiny warm amber navigation beacon
    var beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xf7b96b })
    );
    beacon.position.set(0, -0.05, 0.22);
    droneGroup.add(beacon);

    // Very soft downward warm searchlight / thermal-tint cone
    var beamGeo = new THREE.ConeGeometry(3.4, 12.5, 18, 1, true);
    beamGeo.translate(0, -6.25, 0);
    var beamMat = new THREE.MeshBasicMaterial({
      color: 0xf5c47a,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    var beam = new THREE.Mesh(beamGeo, beamMat);
    beam.rotation.z = 0.12;
    beam.rotation.x = -0.18;
    droneGroup.add(beam);

    scene.add(droneGroup);

    // 7. Animation state, camera glide, pause controls & FPS watchdog
    var isVisible = true;
    var isTabVisible = !document.hidden;
    var userPaused = false;
    var disposed = false;
    var rafId = null;
    var lastNow = performance.now();
    var simTime = 0;

    // Watchdog stats (first 2 seconds of active rendering)
    var watchdogStart = null;
    var watchdogFrames = 0;
    var watchdogChecked = false;
    var totalFrames = 0;
    var measuredFps = 60;

    function updateSceneAt(t) {
      // Gentle looping drone-style glide over the Manx valley toward the Irish Sea horizon
      var camX = -6.0 + Math.sin(t * 0.16) * 4.5;
      var camZ = 34.0 - Math.sin(t * 0.11) * 5.5;
      var camY = 18.0 + Math.sin(t * 0.21) * 0.8;
      camera.position.set(camX, camY, camZ);

      var lookX = 8.5 + Math.cos(t * 0.14) * 2.8;
      var lookY = 4.6 + Math.sin(t * 0.17) * 0.35;
      var lookZ = -48.0;
      camera.lookAt(lookX, lookY, lookZ);

      // Search drone gliding softly above the plantation edge ahead
      var dx = 11.0 + Math.sin(t * 0.28) * 5.0;
      var dz = -2.0 + Math.cos(t * 0.22) * 5.0;
      var groundY = terrainHeight(dx, dz);
      droneGroup.position.set(dx, Math.max(groundY + 6.8, 12.0) + Math.sin(t * 0.7) * 0.25, dz);
      droneGroup.rotation.y = Math.atan2(Math.cos(t * 0.28) * 5.5 * 0.28, -Math.sin(t * 0.22) * 4.8 * 0.22);
      droneGroup.rotation.z = Math.sin(t * 0.28) * 0.05;
    }

    function disposeToPoster(reason) {
      if (disposed) return;
      disposed = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      canvasWrap.classList.remove('is-ready');
      if (posterEl) posterEl.style.opacity = '1';
      if (toggleBtn) toggleBtn.classList.add('hidden');
      try {
        renderer.dispose();
        if (renderer.domElement && renderer.domElement.parentNode) {
          renderer.domElement.parentNode.removeChild(renderer.domElement);
        }
      } catch (e) {}
      stageEl.setAttribute('data-hero-mode', 'poster-' + reason);
      window.__ncrHeroMetrics = {
        mode: 'poster-' + reason,
        fps: Math.round(measuredFps * 10) / 10,
        frames: totalFrames,
        pixelRatio: dpr,
        paused: true
      };
    }

    function shouldRun() {
      return !disposed && isVisible && isTabVisible && !userPaused;
    }

    function tick(now) {
      rafId = null;
      if (!shouldRun()) return;

      var dt = Math.min((now - lastNow) / 1000, 0.1);
      lastNow = now;
      simTime += dt;

      updateSceneAt(simTime);
      renderer.render(scene, camera);
      totalFrames++;

      if (totalFrames === 1) {
        canvasWrap.classList.add('is-ready');
        stageEl.setAttribute('data-hero-mode', 'webgl-active');
        if (toggleBtn) toggleBtn.classList.remove('hidden');
      }

      if (!watchdogChecked) {
        if (watchdogStart === null) {
          watchdogStart = now;
        } else {
          watchdogFrames++;
          var elapsed = now - watchdogStart;
          if (elapsed >= 2000) {
            watchdogChecked = true;
            measuredFps = (watchdogFrames * 1000) / elapsed;
            window.__ncrHeroMetrics = {
              mode: 'webgl-active',
              fps: Math.round(measuredFps * 10) / 10,
              frames: totalFrames,
              elapsedMs: Math.round(elapsed),
              pixelRatio: dpr,
              paused: false
            };
            if (!options.force3d && measuredFps < 12) {
              disposeToPoster('low-fps');
              return;
            }
          }
        }
      } else if (totalFrames % 30 === 0 && window.__ncrHeroMetrics) {
        window.__ncrHeroMetrics.frames = totalFrames;
      }

      rafId = requestAnimationFrame(tick);
    }

    function startLoop() {
      if (shouldRun() && rafId === null) {
        lastNow = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    }

    function stopLoop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    // Initial frame immediately
    updateSceneAt(0);
    renderer.render(scene, camera);
    canvasWrap.classList.add('is-ready');
    stageEl.setAttribute('data-hero-mode', 'webgl-active');
    if (toggleBtn) toggleBtn.classList.remove('hidden');
    window.__ncrHeroMetrics = {
      mode: 'webgl-active',
      fps: 0,
      frames: 1,
      pixelRatio: dpr,
      paused: false
    };
    startLoop();

    // Pause when off screen
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(
        function (entries) {
          isVisible = Boolean(entries[0] && entries[0].isIntersecting);
          if (isVisible) startLoop();
          else stopLoop();
        },
        { threshold: 0.02 }
      );
      io.observe(stageEl);
    }

    // Pause when tab hidden
    document.addEventListener('visibilitychange', function () {
      isTabVisible = !document.hidden;
      if (isTabVisible) startLoop();
      else stopLoop();
    });

    // User Pause / Play button
    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        userPaused = !userPaused;
        toggleBtn.setAttribute('aria-pressed', userPaused ? 'true' : 'false');
        var label = toggleBtn.querySelector('[data-motion-label]');
        var icon = toggleBtn.querySelector('i');
        if (label) label.textContent = userPaused ? 'Resume backdrop' : 'Pause backdrop';
        if (icon) {
          icon.classList.toggle('fa-pause', !userPaused);
          icon.classList.toggle('fa-play', userPaused);
        }
        if (window.__ncrHeroMetrics) window.__ncrHeroMetrics.paused = userPaused;
        if (userPaused) stopLoop();
        else startLoop();
      });
    }

    // Passive debounced resize
    var resizeTimer = null;
    window.addEventListener(
      'resize',
      function () {
        if (disposed) return;
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
          var w = stageEl.clientWidth || window.innerWidth;
          var h = stageEl.clientHeight || window.innerHeight;
          camera.aspect = w / Math.max(h, 1);
          camera.updateProjectionMatrix();
          renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
          renderer.setSize(w, h, false);
          if (userPaused) renderer.render(scene, camera);
        }, 120);
      },
      { passive: true }
    );
  };
})();

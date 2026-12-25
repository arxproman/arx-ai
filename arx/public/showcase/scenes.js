/* Background 3D scenes (three.js r128, global THREE).
 *   light theme -> ringed planet on blue
 *   dark theme  -> live globe and a lit block core on black
 * One renderer is shared; changing theme disposes the old scene first. */
(function () {
  "use strict";

  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);

  /* ---------- helpers ---------- */
  function canvasTexture(w, h, draw) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d"), w, h);
    return new THREE.CanvasTexture(c);
  }

  function dotTexture() {
    return canvasTexture(64, 64, (g) => {
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, "rgba(255,255,255,1)");
      r.addColorStop(0.35, "rgba(255,255,255,0.75)");
      r.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    });
  }

  function starField(count, near, far, palette, size, opacity, map) {
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1), r = rand(near, far);
      pos.set([Math.sin(ph) * Math.cos(th) * r, Math.cos(ph) * r, Math.sin(ph) * Math.sin(th) * r], i * 3);
      c.set(palette[(Math.random() * palette.length) | 0]).multiplyScalar(rand(0.35, 1));
      col.set([c.r, c.g, c.b], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return new THREE.Points(geo, new THREE.PointsMaterial({
      size, map, vertexColors: true, transparent: true, opacity,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
  }

  // Soft limb light: bright at the edge of the sphere, clear in the middle.
  function atmosphere(radius, color, power, strength) {
    return new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 64), new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uPower: { value: power }, uStrength: { value: strength } },
      vertexShader: "varying vec3 vN; varying vec3 vV; void main(){ vec4 p = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }",
      fragmentShader: "uniform vec3 uColor; uniform float uPower; uniform float uStrength; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(clamp(1.0 + dot(normalize(vN), normalize(vV)), 0.0, 1.0), uPower); float fade = smoothstep(0.0, 0.35, -dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uColor, f * fade * uStrength); }",
      side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
  }

  /* ---------- light theme / sky theme: ringed planet ---------- */
  function planetScene(q, sky) {
    const P = sky
      ? { deep: "vec3(0.36,0.14,0.56)", sand: "vec3(0.96,0.48,0.26)", cream: "vec3(1.0,0.84,0.62)",
          polar: "vec3(0.65,0.34,1.0)", rim: "vec3(1.0,0.46,0.82)", ringA: "vec3(0.98,0.56,0.28)",
          ringB: "vec3(1.0,0.88,0.66)", ringC: "vec3(0.74,0.46,1.0)", air: 0xff9d5c,
          grain: 0xd9a4ff, grain2: 0xffb570, stars: [0xffffff, 0xffc799, 0xd9a8ff, 0xff9e7a],
          sun: 0xffd9b8, amb: 0x4c2c7a }
      : { deep: "vec3(0.60,0.36,0.20)", sand: "vec3(0.88,0.66,0.40)", cream: "vec3(1.0,0.90,0.70)",
          polar: "vec3(0.45,0.62,0.78)", rim: "vec3(0.30,0.62,1.0)", ringA: "vec3(0.80,0.60,0.40)",
          ringB: "vec3(1.0,0.90,0.74)", ringC: "vec3(0.62,0.82,1.0)", air: 0x5bb4ff,
          grain: 0x8fc9ff, grain2: 0xffdca6, stars: [0xffffff, 0xbfe0ff, 0xffe2b8, 0xd5c8ff],
          sun: 0xfff1dc, amb: 0x36507a };
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
    camera.position.set(0, 0, 11);
    const dot = dotTexture();
    const SUN = new THREE.Vector3(-0.62, 0.5, 0.6).normalize();
    const INNER = 1.62, OUTER = 3.05;

    // `system` holds the axial tilt and never spins, so rings and moons stay in
    // one plane. Only the planet and the ring grains turn, about that axis.
    const system = new THREE.Group();
    system.rotation.set(0.42, 0, -0.38);
    scene.add(system);

    const planet = new THREE.Mesh(new THREE.SphereGeometry(1.3, 96, 96), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uSun: { value: SUN }, uPole: { value: new THREE.Vector3(0, 1, 0) }, uIn: { value: INNER / 1.3 }, uOut: { value: OUTER / 1.3 } },
      vertexShader: "varying vec3 vP; varying vec3 vW; varying vec3 vV; void main(){ vP = normalize(position); vW = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.0); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `
        uniform float uTime; uniform vec3 uSun; uniform vec3 uPole; uniform float uIn; uniform float uOut;
        varying vec3 vP; varying vec3 vW; varying vec3 vV;
        float h(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
        float n(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
        float fbm(vec3 p){ return 0.55*n(p)+0.28*n(p*2.1+3.1)+0.17*n(p*4.3+7.7); }
        void main(){
          float warp = fbm(vP * vec3(3.0, 9.0, 3.0) + vec3(uTime * 0.02, 0.0, 0.0)) - 0.5;
          float lat = vP.y + warp * 0.085;
          float bands = 0.5 + 0.28*sin(lat*19.0) + 0.16*sin(lat*41.0+1.3) + 0.09*sin(lat*83.0);
          vec3 deep = ${P.deep}, sand = ${P.sand}, cream = ${P.cream};
          vec3 c = mix(deep, sand, smoothstep(0.12,0.5,bands));
          c = mix(c, cream, smoothstep(0.52,0.9,bands));
          c = mix(c, ${P.polar}, smoothstep(0.72,1.0,abs(vP.y)) * 0.65);
          c *= 0.9 + 0.2 * fbm(vP * vec3(10.0, 34.0, 10.0));
          vec3 N = normalize(vW);
          float d = dot(N, uSun);
          float light = smoothstep(-0.18, 0.9, d);
          // shadow of the rings: walk from the surface to the ring plane along the sun
          float k = -dot(N, uPole) / dot(uSun, uPole);
          float r = length(N + uSun * k);
          float sh = step(0.0, k) * smoothstep(uIn-0.03, uIn+0.03, r) * (1.0 - smoothstep(uOut-0.05, uOut, r));
          light *= 1.0 - 0.55 * sh;
          float rim = pow(1.0 - max(dot(N, normalize(vV)), 0.0), 3.0);
          vec3 col = c * (0.075 + 1.12 * light) + ${P.rim} * rim * (0.12 + 0.6 * max(d, 0.0));
          gl_FragColor = vec4(col, 1.0);
        }`
    }));
    system.add(planet);
    scene.updateMatrixWorld(true);
    const pole = new THREE.Vector3(0, 1, 0).transformDirection(system.matrixWorld);
    planet.material.uniforms.uPole.value.copy(pole);

    const air = atmosphere(1.385, P.air, 1.6, 0.8);
    system.add(air);

    // Rings: radius drives colour and gaps, and the planet throws its shadow on them.
    const rings = new THREE.Mesh(new THREE.RingGeometry(INNER, OUTER, 200, 1), new THREE.ShaderMaterial({
      uniforms: { uSun: { value: SUN }, uIn: { value: INNER }, uOut: { value: OUTER }, uCenter: { value: new THREE.Vector3() }, uR: { value: 1.3 } },
      vertexShader: "varying vec2 vXY; varying vec3 vWorld; void main(){ vXY = position.xy; vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `
        uniform vec3 uSun; uniform float uIn; uniform float uOut; uniform vec3 uCenter; uniform float uR;
        varying vec2 vXY; varying vec3 vWorld;
        float h(float x){ return fract(sin(x * 91.345) * 47453.5453); }
        float n(float x){ float i=floor(x), f=fract(x); return mix(h(i),h(i+1.0),f*f*(3.0-2.0*f)); }
        void main(){
          float t = (length(vXY) - uIn) / (uOut - uIn);
          float grain = 0.45*n(t*34.0) + 0.33*n(t*92.0+5.0) + 0.22*n(t*230.0+9.0);
          float a = smoothstep(0.0,0.05,t) * (1.0 - smoothstep(0.95,1.0,t));
          a *= mix(0.35, 0.95, smoothstep(0.08,0.34,t));
          a *= 1.0 - 0.93 * smoothstep(0.620,0.635,t) * (1.0 - smoothstep(0.685,0.700,t));
          a *= 1.0 - 0.80 * smoothstep(0.880,0.885,t) * (1.0 - smoothstep(0.896,0.902,t));
          a *= 0.42 + 0.72 * grain;
          vec3 c = mix(${P.ringA}, ${P.ringB}, smoothstep(0.05,0.5,t));
          c = mix(c, ${P.ringC}, smoothstep(0.55,1.0,t) * 0.8);
          vec3 p = vWorld - uCenter;
          float along = dot(p, uSun);
          float off = length(p - uSun * along);
          float shadow = step(along, 0.0) * (1.0 - smoothstep(uR*0.93, uR*1.03, off));
          gl_FragColor = vec4(c * (0.72 + 0.5*grain) * (1.0 - 0.88*shadow), a * (1.0 - 0.35*shadow));
        }`,
      side: THREE.DoubleSide, transparent: true, depthWrite: false
    }));
    rings.rotation.x = -Math.PI / 2;
    system.add(rings);

    // Grains orbit at Kepler speed: the inner ones lap the outer ones.
    const gN = q.low ? 1400 : 5200;
    const gp = new Float32Array(gN * 3), gc = new Float32Array(gN * 3), gs = [], tint = new THREE.Color();
    for (let i = 0; i < gN; i++) {
      const r = rand(INNER, OUTER + 0.7);
      gs.push([r, Math.random() * TAU, 0.42 / Math.pow(r, 1.5), rand(-0.018, 0.018)]);
      tint.set(r > 2.5 ? P.grain : P.grain2).multiplyScalar(rand(0.4, 1));
      gc.set([tint.r, tint.g, tint.b], i * 3);
    }
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute("position", new THREE.BufferAttribute(gp, 3));
    gGeo.setAttribute("color", new THREE.BufferAttribute(gc, 3));
    const grains = new THREE.Points(gGeo, new THREE.PointsMaterial({ size: 0.034, map: dot, vertexColors: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    grains.frustumCulled = false;
    system.add(grains);

    // Moons share the ring plane, each with a faint orbit line.
    const moons = [[3.55, 0.075, 0xd9d2c4], [4.15, 0.12, 0xe2a86a], [4.9, 0.09, 0x8fb8dd], [5.7, 0.15, 0xc9b8e8]].map(([r, s, color], i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(s, 24, 24), new THREE.MeshStandardMaterial({ color, roughness: 0.95 }));
      const pts = [];
      for (let k = 0; k <= 160; k++) pts.push(new THREE.Vector3(Math.cos(k / 160 * TAU) * r, 0, Math.sin(k / 160 * TAU) * r));
      system.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x7fc4ff, transparent: true, opacity: 0.13 })));
      system.add(m);
      return { m, r, a: i * 1.9, w: 0.42 / Math.pow(r, 1.5) * 2.2 };
    });

    const stars = starField(q.low ? 900 : 2600, 24, 80, P.stars, 0.17, 0.85, dot);
    scene.add(stars);
    const sun = new THREE.DirectionalLight(P.sun, 1.5);
    sun.position.copy(SUN).multiplyScalar(20);
    scene.add(sun, new THREE.AmbientLight(P.amb, 0.55));

    return {
      render(renderer, w, h, dt, t, view) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        const wide = Math.min(1, w / 1100), s = view.scroll;
        // Sits low in the hero, then drifts aside so text stays readable.
        system.position.set((view.rtl ? -1 : 1) * (0.2 + s * 3.6) * wide, -2.35 + s * 2.9, -s * 2.2);
        system.scale.setScalar(0.62 + 0.38 * wide);
        planet.rotation.y += dt * 0.16;
        planet.material.uniforms.uTime.value = t;
        rings.material.uniforms.uCenter.value.copy(system.position);
        rings.material.uniforms.uR.value = 1.3 * system.scale.x;
        for (let i = 0; i < gN; i++) {
          const g = gs[i], a = g[1] - t * g[2];
          gp[i * 3] = Math.cos(a) * g[0]; gp[i * 3 + 1] = g[3]; gp[i * 3 + 2] = Math.sin(a) * g[0];
        }
        gGeo.attributes.position.needsUpdate = true;
        moons.forEach((o) => { const a = o.a - t * o.w; o.m.position.set(Math.cos(a) * o.r, 0, Math.sin(a) * o.r); });
        stars.rotation.y = t * 0.004;
        camera.position.x += (view.mx * 0.55 - camera.position.x) * 0.04;
        camera.position.y += (view.my * 0.35 - camera.position.y) * 0.04;
        camera.lookAt(0, 0, 0);
        renderer.render(scene, camera);
      },
      scenes: [scene]
    };
  }

  /* ---------- dark theme, left: live globe ---------- */
  const CITIES = [[35.7, 51.4], [52.5, 13.4], [-22.9, -43.2], [40.7, -74], [51.5, -0.1], [25.2, 55.3], [35.7, 139.7], [1.35, 103.8], [-33.9, 18.4], [37.8, -122.4], [41, 29], [-33.9, 151.2]];
  function onSphere(lat, lon, r) {
    const p = (90 - lat) * Math.PI / 180, t = (lon + 180) * Math.PI / 180;
    return new THREE.Vector3(-r * Math.sin(p) * Math.cos(t), r * Math.cos(p), r * Math.sin(p) * Math.sin(t));
  }

  function globeScene(q, dot) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    const R = 2;
    const tilt = new THREE.Group(); tilt.rotation.set(0.32, 0, 0.18); scene.add(tilt);
    const globe = new THREE.Group(); globe.rotation.y = -2.35; tilt.add(globe);
    globe.add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.985, 64, 64), new THREE.MeshBasicMaterial({ color: 0x05070c })));
    tilt.add(atmosphere(R * 1.075, 0x5a86ff, 1.7, 0.75));

    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
      const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      const N = q.low ? 16000 : 26000, pos = [], col = [], color = new THREE.Color();
      for (let i = 0; i < N; i++) {
        const y = 1 - (i + 0.5) / N * 2, lat = Math.asin(y) * 180 / Math.PI;
        const lon = ((i * 137.50776405) % 360) - 180;
        const X = Math.min(c.width - 1, ((lon + 180) / 360 * c.width) | 0), Y = Math.min(c.height - 1, ((90 - lat) / 180 * c.height) | 0);
        if (px[(Y * c.width + X) * 4] < 128) continue;
        const v = onSphere(lat, lon, R); pos.push(v.x, v.y, v.z);
        color.set(Math.random() < 0.06 ? 0xffffff : 0x9db8ff).multiplyScalar(rand(0.75, 1));
        col.push(color.r, color.g, color.b);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      globe.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.052, map: dot, vertexColors: true, transparent: true, depthWrite: false })));
    };
    img.src = "images/land-mask.png";

    // Routes leave Tehran; a bright packet runs along each one.
    const home = onSphere(CITIES[0][0], CITIES[0][1], R);
    const routes = CITIES.slice(1).map((c, i) => {
      const end = onSphere(c[0], c[1], R);
      const mid = home.clone().add(end).normalize().multiplyScalar(R + home.distanceTo(end) * 0.42);
      const curve = new THREE.QuadraticBezierCurve3(home, mid, end);
      globe.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(60)), new THREE.LineBasicMaterial({ color: 0x46d8e6, transparent: true, opacity: 0.3 })));
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xc8fbff, blending: THREE.AdditiveBlending, depthWrite: false }));
      s.scale.setScalar(0.13); globe.add(s);
      const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0x46d8e6, blending: THREE.AdditiveBlending, depthWrite: false }));
      pin.position.copy(end); globe.add(pin);
      return { curve, s, pin, o: i * 0.37, v: rand(0.09, 0.16) };
    });

    const sats = [0, 1, 2].map((i) => {
      const g = new THREE.Group(); g.rotation.set(0.5 + i * 0.9, i * 1.1, i * 0.6);
      const r = 2.55 + i * 0.22, pts = [];
      for (let k = 0; k <= 160; k++) pts.push(new THREE.Vector3(Math.cos(k / 160 * TAU) * r, 0, Math.sin(k / 160 * TAU) * r));
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x7d8fbf, transparent: true, opacity: 0.2 })));
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false }));
      s.scale.setScalar(0.12); g.add(s); tilt.add(g);
      return { s, r, w: 0.28 - i * 0.05 };
    });
    const stars = starField(q.low ? 500 : 1500, 20, 70, [0xffffff, 0xb8c8ff], 0.13, 0.7, dot);
    scene.add(stars);

    return {
      scene, camera,
      update(dt, t, w, h, view, panel) {
        camera.aspect = w / h; camera.updateProjectionMatrix();
        const fit = Math.max(1, 0.92 / camera.aspect);
        const s = panel ? 0 : view.scroll;
        tilt.position.set(panel ? 0 : (view.rtl ? -1 : 1) * 2.7 * Math.min(1, w / 1100), panel ? 0.75 : -0.3, 0);
        camera.position.set(view.mx * 0.3, view.my * 0.2, 7.4 * (panel ? fit : 1.05) + s * 0.6);
        camera.lookAt(0, 0, 0);
        globe.rotation.y += dt * 0.07;
        stars.rotation.y = t * 0.003;
        routes.forEach((r) => {
          const k = (t * r.v + r.o) % 1;
          r.s.position.copy(r.curve.getPoint(k)); r.s.material.opacity = Math.sin(k * Math.PI);
          r.pin.scale.setScalar(0.12 + 0.07 * (0.5 + 0.5 * Math.sin(t * 2.4 + r.o * 9)));
        });
        sats.forEach((o, i) => o.s.position.set(Math.cos(t * o.w + i * 2) * o.r, 0, Math.sin(t * o.w + i * 2) * o.r));
      }
    };
  }

  /* ---------- dark theme, right: lit block core ---------- */
  function coreScene(q, dot) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x08090d, 11, 27);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const root = new THREE.Group(); scene.add(root);
    const dummy = new THREE.Object3D();

    // Each block is a stack of thin plates with blue light showing through the gaps.
    const n = q.low ? 5 : 6, PL = 5, gap = 0.78, half = (n - 1) / 2, blocks = [];
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) {
      const edge = Math.max(Math.abs(x - half), Math.abs(y - half), Math.abs(z - half));
      if (edge < half - 0.6 || Math.random() < 0.2) continue; // the hidden middle is not drawn
      const p = new THREE.Vector3(x - half, y - half, z - half).multiplyScalar(gap);
      blocks.push({ p, d: p.clone().normalize(), o: Math.random() * TAU, k: rand(0.05, 0.42), s: rand(0.8, 1) });
    }
    const plates = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.68, 0.68), new THREE.MeshStandardMaterial({ color: 0x767b88, metalness: 0.35, roughness: 0.42 }), blocks.length * PL);
    const cores = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 0.56, 0.56), new THREE.MeshBasicMaterial({ color: 0x4a5cff }), blocks.length);
    plates.frustumCulled = cores.frustumCulled = false;
    root.add(plates, cores);
    const heart = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0x4d63ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    heart.scale.setScalar(8.5); root.add(heart);

    // Satellite clusters joined by beams.
    const S = 8, sat = [], spots = [];
    for (let i = 0; i < S; i++) {
      const a = i / S * TAU + 0.2; spots.push(new THREE.Vector3(Math.cos(a) * 6.6, -0.6 + Math.sin(i * 2.1) * 0.5, Math.sin(a) * 6.6));
      for (let k = 0; k < (q.low ? 26 : 60); k++) sat.push({ c: i, p: new THREE.Vector3(rand(-0.75, 0.75), rand(-0.75, 0.75), rand(-0.75, 0.75)), s: rand(0.16, 0.36), o: Math.random() * TAU });
    }
    const bits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x6d7480, metalness: 0.3, roughness: 0.5 }), sat.length);
    bits.frustumCulled = false; root.add(bits);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0x3fd6d9, transparent: true, opacity: 0.55 });
    const packets = [];
    const beam = (a, b) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, a.distanceTo(b)), beamMat);
      m.position.copy(a).add(b).multiplyScalar(0.5); m.lookAt(b); root.add(m);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xd4ffff, blending: THREE.AdditiveBlending, depthWrite: false }));
      s.scale.setScalar(0.34); root.add(s); packets.push({ a, b, s, o: Math.random(), v: rand(0.16, 0.3) });
    };
    spots.forEach((p, i) => { beam(p, spots[(i + 1) % S]); if (i % 2 === 0) beam(new THREE.Vector3(0, -0.4, 0), p); });

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), new THREE.MeshStandardMaterial({ color: 0x23252c, roughness: 0.85, metalness: 0.1 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -3.4; root.add(floor);
    const key = new THREE.DirectionalLight(0xdfe6ff, 1.05); key.position.set(-5, 9, 6);
    const inner = new THREE.PointLight(0x4a5cff, 2.4, 9, 1.6);
    const under = new THREE.PointLight(0x5a6bff, 2.2, 14, 1.8); under.position.set(0, -2.4, 0);
    root.add(key, inner, under, new THREE.AmbientLight(0x3a4058, 0.75));

    return {
      scene, camera,
      update(dt, t, w, h, view) {
        camera.aspect = w / h; camera.updateProjectionMatrix();
        const dist = 12.2 * Math.max(1, 0.8 / camera.aspect);
        camera.position.set(dist * 0.62 + view.mx * 0.7, dist * 0.5 + view.my * 0.5, dist * 0.62);
        camera.lookAt(0, -0.9, 0);
        root.rotation.y = t * 0.09;
        blocks.forEach((b, i) => {
          const push = b.k * (0.5 + 0.5 * Math.sin(t * 0.8 + b.o));
          const x = b.p.x + b.d.x * push, y = b.p.y + b.d.y * push, z = b.p.z + b.d.z * push;
          dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(b.s);
          dummy.position.set(x, y, z); dummy.updateMatrix(); cores.setMatrixAt(i, dummy.matrix);
          for (let k = 0; k < PL; k++) { dummy.position.x = x + (k - (PL - 1) / 2) * 0.135 * b.s; dummy.updateMatrix(); plates.setMatrixAt(i * PL + k, dummy.matrix); }
        });
        plates.instanceMatrix.needsUpdate = cores.instanceMatrix.needsUpdate = true;
        sat.forEach((b, i) => {
          const c = spots[b.c], e = 1 + 0.12 * Math.sin(t * 0.9 + b.o);
          dummy.position.set(c.x + b.p.x * e, c.y + b.p.y * e, c.z + b.p.z * e);
          dummy.scale.setScalar(b.s); dummy.updateMatrix(); bits.setMatrixAt(i, dummy.matrix);
        });
        bits.instanceMatrix.needsUpdate = true;
        packets.forEach((p) => { const k = (t * p.v + p.o) % 1; p.s.position.lerpVectors(p.a, p.b, k); p.s.material.opacity = Math.sin(k * Math.PI); });
        const pulse = 0.5 + 0.5 * Math.sin(t * 1.1);
        inner.intensity = 1.9 + pulse * 0.9; heart.material.opacity = 0.2 + pulse * 0.14;
      }
    };
  }

  function darkScene(q) {
    const dot = dotTexture();
    const globe = globeScene(q, dot), core = coreScene(q, dot);
    const left = document.getElementById("gateWork"), right = document.getElementById("gateArx");

    // Draw one scene inside the on-screen box of a hero panel.
    function drawPanel(renderer, el, part, W, H, dt, t, view) {
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) return;
      part.update(dt, t, r.width, r.height, view, true);
      renderer.setViewport(r.left, H - r.bottom, r.width, r.height);
      renderer.setScissor(r.left, H - r.bottom, r.width, r.height);
      renderer.render(part.scene, part.camera);
    }
    return {
      render(renderer, w, h, dt, t, view) {
        const gate = left ? left.parentElement.getBoundingClientRect() : { bottom: 0 };
        renderer.setScissorTest(true);
        if (gate.bottom < h) { // page below the split hero
          renderer.setViewport(0, 0, w, h); renderer.setScissor(0, 0, w, h);
          globe.update(gate.bottom <= 0 ? dt : 0, t, w, h, view, false);
          renderer.render(globe.scene, globe.camera);
        }
        if (gate.bottom > 0) {
          renderer.autoClear = true;
          drawPanel(renderer, left, globe, w, h, dt, t, view);
          drawPanel(renderer, right, core, w, h, dt, t, view);
        }
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, w, h);
      },
      scenes: [globe.scene, core.scene]
    };
  }

  /* ---------- sky theme: the ARXPROMAN cosmic language — nebula, galaxies, one luminous core, many rivers of light ---------- */
  function skyViewScene(q, dot) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, 1, .1, 400);
    const root = new THREE.Group(); scene.add(root);
    const flow = new THREE.Group(); scene.add(flow);

    function galaxyTex() {
      return canvasTexture(512, 512, (g) => {
        g.clearRect(0, 0, 512, 512);
        const cx = 256, cy = 256;
        const h = g.createRadialGradient(cx, cy, 8, cx, cy, 220);
        h.addColorStop(0, "rgba(255,225,175,.75)");
        h.addColorStop(.18, "rgba(170,130,255,.4)");
        h.addColorStop(.5, "rgba(55,95,210,.14)");
        h.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = h; g.fillRect(0, 0, 512, 512);
        g.globalCompositeOperation = "lighter";
        for (let a = 0; a < 2; a++) {
          for (let i = 0; i < (q.low ? 600 : 1500); i++) {
            const t = Math.random(), r = 14 + Math.pow(t, .72) * 200;
            const th = a * Math.PI + r * .026 + (Math.random() - .5) * .4;
            const x = cx + Math.cos(th) * r, y = cy + Math.sin(th) * r * .62;
            g.fillStyle = t < .22 ? "rgba(255,220,165,.5)" : (t < .6 ? "rgba(170,140,255,.32)" : "rgba(110,190,255,.22)");
            g.beginPath(); g.arc(x, y, .6 + Math.random() * 1.9, 0, TAU); g.fill();
          }
        }
        const c = g.createRadialGradient(cx, cy, 0, cx, cy, 54);
        c.addColorStop(0, "rgba(255,250,235,1)");
        c.addColorStop(.28, "rgba(255,195,125,.8)");
        c.addColorStop(1, "rgba(255,150,90,0)");
        g.fillStyle = c; g.fillRect(cx - 60, cy - 60, 120, 120);
      });
    }

    function nebulaTex() {
      return canvasTexture(256, 256, (g) => {
        g.clearRect(0, 0, 256, 256);
        for (let i = 0; i < 34; i++) {
          const x = rand(46, 210), y = rand(46, 210), r = rand(28, 92);
          const gr = g.createRadialGradient(x, y, 0, x, y, r);
          gr.addColorStop(0, i % 2 ? "rgba(96,62,205,.13)" : "rgba(34,132,225,.11)");
          gr.addColorStop(1, "rgba(0,0,0,0)");
          g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
        }
      });
    }

    // Deep field: nebula clouds, galaxies, planets, stars.
    const neb = nebulaTex(), gal = galaxyTex();
    const clouds = [];
    for (let i = 0; i < (q.low ? 9 : 18); i++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({
        map: neb, transparent: true, opacity: rand(.3, .65),
        blending: THREE.AdditiveBlending, depthWrite: false }));
      m.position.set(rand(-34, 34), rand(-18, 20), rand(-75, -25));
      m.scale.setScalar(rand(26, 56)); m.material.rotation = rand(0, TAU);
      root.add(m); clouds.push(m);
    }
    const galaxies = [];
    [[-9.5, 4.6, -32, 17, .35], [12, 5.2, -42, 13, -.5], [-15, -4.5, -56, 16, .8], [16, -5, -64, 12, -.2]].forEach((d, i) => {
      if (q.low && i > 1) return;
      const m = new THREE.Sprite(new THREE.SpriteMaterial({
        map: gal, transparent: true, opacity: 1,
        blending: THREE.AdditiveBlending, depthWrite: false }));
      m.position.set(d[0], d[1], d[2]); m.scale.set(d[3], d[3] * .72, 1);
      m.material.rotation = d[4]; root.add(m); galaxies.push(m);
    });

    const rimShader = (col, power) => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { c: { value: new THREE.Color(col) } },
      vertexShader: "varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: "uniform vec3 c; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - max(dot(normalize(vN),normalize(vV)),0.0), " + power + "); gl_FragColor = vec4(c, f * 1.15); }"
    });
    const planets = [];
    [[-13.5, -3.2, -30, 1.8, 0x63b8ff], [-15.5, 2.4, -44, 1.2, 0xc79bff]].forEach((d) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.SphereGeometry(d[3], 40, 28),
        new THREE.MeshPhongMaterial({ color: 0x101a33, emissive: 0x080f22, shininess: 12 })));
      g.add(new THREE.Mesh(new THREE.SphereGeometry(d[3] * 1.035, 40, 28), rimShader(d[4], 2.6)));
      g.position.set(d[0], d[1], d[2]); root.add(g); planets.push(g);
    });
    // One ringed world, quiet on the far right.
    {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.SphereGeometry(1.2, 40, 28),
        new THREE.MeshPhongMaterial({ color: 0x18142c, emissive: 0x0b0a1c, shininess: 10 })));
      g.add(new THREE.Mesh(new THREE.SphereGeometry(1.24, 40, 28), rimShader(0xffc98a, 2.4)));
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.75, 72),
        new THREE.MeshBasicMaterial({ color: 0xb7a2e8, transparent: true, opacity: .28,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.rotation.set(1.2, .3, .2); g.add(ring);
      g.position.set(15, 6.2, -48); root.add(g); planets.push(g);
    }

    // Faint grid horizon: the field where intelligences register.
    const gridMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uStrength: { value: .2 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "uniform float uTime; uniform float uStrength; varying vec2 vUv; void main(){ vec2 g = abs(fract(vUv * vec2(26.0, 34.0) + vec2(0.0, uTime * .03)) - .5); float l = max(smoothstep(.47,.5,g.x), smoothstep(.47,.5,g.y)); float fade = smoothstep(.0,.35,vUv.y) * (1.0 - smoothstep(.6,1.0,vUv.y)); gl_FragColor = vec4(.22,.68,1.0, l * fade * uStrength); }"
    });
    const grid = new THREE.Mesh(new THREE.PlaneGeometry(90, 120), gridMat);
    grid.rotation.x = -Math.PI / 2; grid.position.set(0, -6.2, -42); root.add(grid);

    // The single luminous core: glass shell, wireframe, rings, bright heart.
    const core = new THREE.Group(); flow.add(core);
    core.add(new THREE.Mesh(new THREE.SphereGeometry(1.3, 48, 32), rimShader(0x8ad8ff, 2.2)));
    core.add(new THREE.Mesh(new THREE.SphereGeometry(1.33, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x7fd8ff, wireframe: true, transparent: true, opacity: .1,
        blending: THREE.AdditiveBlending, depthWrite: false })));
    const coreLight = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xffd7b0,
      transparent: true, opacity: .85, blending: THREE.AdditiveBlending, depthWrite: false }));
    coreLight.scale.setScalar(1.25); core.add(coreLight);
    const coreHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0x6aa8ff,
      transparent: true, opacity: .38, blending: THREE.AdditiveBlending, depthWrite: false }));
    coreHalo.scale.setScalar(5.6); core.add(coreHalo);
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.62, .012, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0xffd39a, transparent: true, opacity: .55,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    ringA.rotation.set(1.1, .3, 0); core.add(ringA);
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(1.78, .008, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: .4,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    ringB.rotation.set(.5, -1.1, .4); core.add(ringB);

    // Many rivers of light flowing into the one core.
    const streams = [], PER = 24, SN = q.low ? 3 : 7;
    const orbN = SN * PER;
    const orbPos = new Float32Array(orbN * 3), orbCol = new Float32Array(orbN * 3);
    const c = new THREE.Color();
    for (let i = 0; i < SN; i++) {
      const a = (i / SN) * TAU + .3;
      const from = new THREE.Vector3(Math.cos(a) * rand(13, 21), Math.sin(a) * rand(6, 11), rand(-26, -8));
      const ctrl = new THREE.Vector3(from.x * .42, from.y * .38 + rand(-1.5, 1.5), -4);
      const curve = new THREE.QuadraticBezierCurve3(from, ctrl, new THREE.Vector3(0, 0, 0));
      const pts = curve.getPoints(64);
      const col = i % 2 ? 0x4fc8ff : 0xa886ff;
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: .22,
          blending: THREE.AdditiveBlending, depthWrite: false }));
      flow.add(line);
      for (let j = 0; j < PER; j++) {
        const k = i * PER + j;
        c.set(j % 5 === 0 ? 0xffe0b8 : col).multiplyScalar(rand(.65, 1));
        orbCol.set([c.r, c.g, c.b], k * 3);
      }
      streams.push({ pts, speed: rand(.045, .095), offset: rand(0, 1) });
    }
    const orbGeo = new THREE.BufferGeometry();
    orbGeo.setAttribute("position", new THREE.BufferAttribute(orbPos, 3));
    orbGeo.setAttribute("color", new THREE.BufferAttribute(orbCol, 3));
    const orbs = new THREE.Points(orbGeo, new THREE.PointsMaterial({
      size: .16, map: dot, vertexColors: true, transparent: true, opacity: .9,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    flow.add(orbs);

    scene.add(new THREE.DirectionalLight(0x9ec4ff, .65), new THREE.AmbientLight(0x223055, .45));

    const stars = starField(q.low ? 700 : 1800, 60, 190,
      [0xffffff, 0xbcd8ff, 0xffd9b8, 0xc9b6ff], .34, .82, dot);
    scene.add(stars);

    return {
      scene, camera,
      update(dt, t, w, h, view) {
        camera.aspect = w / h; camera.updateProjectionMatrix();
        const s = view.scroll, wide = Math.min(1, w / 1100);
        camera.position.set(view.mx * .9 + Math.sin(t * .04) * .35,
          .3 + view.my * .5 + Math.sin(t * .03) * .2 - s * 1.3, 14 - s * 6.5);
        camera.lookAt(0, -.3 - s * .6, -12);
        flow.position.set((view.rtl ? -1 : 1) * (.9 + 2.3 * wide) * (1 - s * .55), -.2 + s * .45, 0);
        flow.scale.setScalar((.78 + .22 * wide) * (1 + s * .45));
        core.rotation.y = t * .12; core.rotation.x = Math.sin(t * .08) * .12;
        ringA.rotation.z = t * .18; ringB.rotation.z = -t * .13;
        coreLight.material.opacity = .75 + .15 * Math.sin(t * 1.1);
        coreHalo.material.opacity = .3 + s * .22 + .06 * Math.sin(t * .7);
        gridMat.uniforms.uTime.value = t;
        gridMat.uniforms.uStrength.value = .2 + s * .45;
        if (bloomPass) bloomPass.strength = .52 + s * .32;
        stars.rotation.y = t * .004;
        galaxies.forEach((g, i) => { g.material.rotation += dt * (i % 2 ? .004 : -.003); });
        planets.forEach((p, i) => { p.rotation.y += dt * (.02 + i * .006); });
        clouds.forEach((m, i) => { m.position.x += Math.sin(t * .04 + i) * dt * .06; });
        streams.forEach((st, i) => {
          for (let j = 0; j < PER; j++) {
            const u = (t * st.speed + st.offset + j / PER) % 1;
            const p = st.pts[(u * 64) | 0], k = (i * PER + j) * 3;
            orbPos[k] = p.x; orbPos[k + 1] = p.y; orbPos[k + 2] = p.z;
          }
        });
        orbGeo.attributes.position.needsUpdate = true;
      }
    };
  }

  /* ---------- one full-screen scene per theme ---------- */
  function fullScreen(part) {
    return {
      render(renderer, w, h, dt, t, view) {
        renderer.setViewport(0, 0, w, h);
        part.update(dt, t, w, h, view, false);
        if (part.bloom && composer && renderPass) {
          renderPass.scene = part.scene; renderPass.camera = part.camera;
          if (composer._w !== w || composer._h !== h) { composer.setSize(w, h); composer._w = w; composer._h = h; }
          composer.render();
        } else {
          renderer.render(part.scene, part.camera);
        }
      },
      scenes: [part.scene]
    };
  }
  function globeTheme(q) { return fullScreen(globeScene(q, dotTexture())); }
  function cubeTheme(q) {
    const core = coreScene(q, dotTexture());
    if (core.scene.fog) core.scene.fog.color.set(0xf6f7fc);
    return fullScreen(core);
  }

  /* ---------- eye theme: an iris of light on pure black ---------- */
  function eyeScene(q) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(0, 0, 9);
    const root = new THREE.Group(); scene.add(root);
    const dot = dotTexture();
    const rings = [];
    const layers = q.low ? 26 : 46;
    for (let i = 0; i < layers; i++) {
      const r = 1.05 + (i / layers) * 2.6;
      const count = Math.floor(90 + r * 120);
      const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
      const c = new THREE.Color();
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + Math.random() * 0.04;
        const rr = r + (Math.random() - 0.5) * 0.05;
        pos[k * 3] = Math.cos(a) * rr; pos[k * 3 + 1] = Math.sin(a) * rr; pos[k * 3 + 2] = (Math.random() - 0.5) * 0.12;
        const f = i / layers;
        c.setHSL(0.52 - f * 0.45, 0.9, 0.55 + 0.3 * (1 - f) * Math.random());
        col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const m = new THREE.PointsMaterial({ size: 0.075 + (i / layers) * 0.04, map: dot, vertexColors: true, transparent: true,
        opacity: 1 - (i / layers) * 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
      const pts = new THREE.Points(g, m);
      pts.userData.speed = (i % 2 ? 1 : -1) * (0.02 + Math.random() * 0.05);
      root.add(pts); rings.push(pts);
    }
    // Radial fibres from the pupil outward.
    const fibres = q.low ? 140 : 260, fp = new Float32Array(fibres * 6);
    for (let k = 0; k < fibres; k++) {
      const a = Math.random() * Math.PI * 2, r0 = 1.0 + Math.random() * 0.3, r1 = 2.4 + Math.random() * 1.3;
      fp.set([Math.cos(a) * r0, Math.sin(a) * r0, 0, Math.cos(a) * r1, Math.sin(a) * r1, 0], k * 6);
    }
    const fg = new THREE.BufferGeometry(); fg.setAttribute("position", new THREE.BufferAttribute(fp, 3));
    const fibre = new THREE.LineSegments(fg, new THREE.LineBasicMaterial({ color: 0x46d8e6, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    root.add(fibre);
    const stars = starField(q.low ? 500 : 1100, 12, 40, [0xffffff, 0x9fb4ff], 0.06, 0.5, dot);
    scene.add(stars);
    return {
      scene, camera,
      update(dt, t, w, h, view) {
        camera.aspect = w / h; camera.updateProjectionMatrix();
        const side = w > 900 ? 2.3 : 0;
        root.position.x += ((view.rtl ? -side : side) - root.position.x) * 0.05;
        rings.forEach((r) => { r.rotation.z += r.userData.speed * dt; });
        fibre.rotation.z += 0.01 * dt;
        const pulse = 1 + Math.sin(t * 0.8) * 0.015;
        root.scale.setScalar(pulse);
        root.rotation.x += ((view.my || 0) * 0.25 - root.rotation.x) * 0.05;
        root.rotation.y += ((view.mx || 0) * 0.35 - root.rotation.y) * 0.05;
        stars.rotation.y += 0.004 * dt;
      }
    };
  }

  /* ---------- lifecycle ---------- */
  let renderer = null, current = null, raf = 0, last = 0, time = 0, still = false, low = false, themeName = "arx";
  let composer = null, bloomPass = null, renderPass = null;
  function ensureComposer() {
    if (composer || !THREE.EffectComposer || !THREE.UnrealBloomPass || !THREE.RenderPass) return;
    composer = new THREE.EffectComposer(renderer);
    renderPass = new THREE.RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    composer.addPass(renderPass);
    bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(1280, 800), .58, .62, .52);
    composer.addPass(bloomPass);
  }
  const view = { mx: 0, my: 0, scroll: 0, rtl: false };

  function dispose(scenes) {
    scenes.forEach((s) => s.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m) { if (m.map) m.map.dispose(); m.dispose(); } });
      if (o.isInstancedMesh) o.dispose();
    }));
  }

  function draw(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; time += dt;
    const host = renderer.domElement.parentElement;
    view.scroll = Math.min(1, Math.max(0, (window.scrollY || 0) / Math.max(1, document.body.scrollHeight - window.innerHeight)));
    view.rtl = document.documentElement.dir === "rtl";
    if (themeName === "sky" && window.SKY_FILM_ON) { renderer.clear(); return; }
    if (!current) { renderer.clear(); return; }
    current.render(renderer, host.clientWidth, host.clientHeight, dt, time, view);
  }
  // Slow machine: step the resolution down until frames are smooth again.
  let frames = 0, spent = 0;
  function adapt(ms) {
    if (ms > 250) return; // tab was asleep
    spent += ms;
    if (++frames < 45) return;
    const ratio = renderer.getPixelRatio();
    if (spent / frames > 27 && ratio > 1) renderer.setPixelRatio(Math.max(1, ratio - 0.25));
    frames = spent = 0;
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (low && now - last < 30) return; // about 30 fps is enough on small machines
    if (themeName === "sky" && window.SKY_FILM_ON) return;
    if (!low) adapt(now - last);
    draw(now);
  }
  function play() { cancelAnimationFrame(raf); last = performance.now(); if (!still && !document.hidden) raf = requestAnimationFrame(loop); }
  function resize() {
    const host = renderer.domElement.parentElement;
    renderer.setSize(host.clientWidth, host.clientHeight);
    if (still && current) draw(performance.now());
  }

  function setTheme(theme) {
    if (!renderer) return;
    themeName = theme;
    if (current) dispose(current.scenes);
    renderer.setClearColor(0x000000, 0);
    const q = { low };
    if (theme === "sky" && window.SKY_FILM_ON) {
      current = null; return;
    }
    if (theme === "sky") {
      if (!low && !still) ensureComposer();
      current = fullScreen(skyViewScene(q, dotTexture()));
      if (!low && !still && composer) current.bloom = true;
    } else {
      current = theme === "arx" ? fullScreen(coreScene(q, dotTexture())) : theme === "godseye" ? null : theme === "light" ? globeTheme(q) : theme === "galaxy" ? planetScene(q) : theme === "eye" ? fullScreen(eyeScene(q)) : globeTheme(q);
    }
    if (still) { time = 6; draw(performance.now()); setTimeout(() => draw(performance.now()), 900); }
  }

  window.ArxScenes = {
    init(host, opts) {
      if (!window.THREE || !host || renderer) return;
      low = !!opts.low; still = !!opts.still;
      try { renderer = new THREE.WebGLRenderer({ antialias: !low, alpha: true, powerPreference: "high-performance" }); }
      catch (e) { document.body.classList.add("no-webgl"); return; }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1 : 1.75));
      host.appendChild(renderer.domElement);
      resize();
      setTheme(opts.theme);
      window.addEventListener("resize", resize);
      window.addEventListener("pointermove", (e) => { view.mx = e.clientX / window.innerWidth * 2 - 1; view.my = 1 - e.clientY / window.innerHeight * 2; }, { passive: true });
      if (still) window.addEventListener("scroll", () => requestAnimationFrame(draw), { passive: true });
      document.addEventListener("visibilitychange", play);
      play();
    },
    setTheme,
    setQuality(nextLow) {
      low = !!nextLow;
      if (!renderer) return;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1 : 1.75));
      setTheme(themeName);
      draw(performance.now());
    },
    isLow: function () { return low; }
  };
})();

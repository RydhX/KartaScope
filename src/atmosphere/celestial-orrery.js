/* ============================================================================
   CELESTIAL ORRERY ARC — True 360° opposing Sun & Moon orbit around Jakarta
   - Exact 180° opposition: Sun sets West as Moon rises East (and vice versa)
   - Elliptical diorama arc keeps Sun & Moon framed cleanly without flying off-screen
   - Crisp tight solar corona & silver lunar halo (zero murky sky/city washout!)
   ============================================================================ */

export function createCelestialOrrery({ THREE, scene, SX0, SX1, SZ0, SZ1, U }) {
  const cx = (SX0 + SX1) * 0.5;
  const cz = (SZ0 + SZ1) * 0.5;
  const rx = (SX1 - SX0) * 0.58;
  const rz = (SZ1 - SZ0) * 0.42;
  const ry = 460;

  const root = new THREE.Group();
  root.position.set(cx, 20, cz);
  root.frustumCulled = false;

  const posOnOrbit = (dir, out) => {
    /* Selalu dorong (x, z) ke luar perimeter slab (normalized horizontal ellipse) agar Matahari & Bulan TIDAK PERNAH melayang di atas tengah kota saat siang/tengah malam! */
    const hLen = Math.hypot(dir.x, dir.z);
    const hx = hLen > 1e-4 ? dir.x / hLen : 0;
    const hz = hLen > 1e-4 ? dir.z / hLen : 1;
    const posY = 0.5 * (dir.y + Math.hypot(dir.y, 0.15));
    const y = 68 + dir.y * 170 + posY * (ry - 170);
    return out.set(hx * rx * 1.14, y, hz * rz * 1.18);
  };

  /* Garis orbit dihapus bersih sesuai request — hanya bola Matahari & Bulan murni tanpa wireframe! */

  /* 2) SUN ORB + TIGHT SOLAR CORONA (animated plasma + crisp golden flare rays, ZERO city wash!) */
  const sunGroup = new THREE.Group();
  sunGroup.frustumCulled = false;

  const sunCoreMat = new THREE.ShaderMaterial({
    fog: false,
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: U.uTime, uVis: { value: 1 }, uWarm: { value: 0 } },
    vertexShader: `
      varying vec3 vN, vV, vP;
      void main() {
        vP = position;
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uTime, uVis, uWarm;
      varying vec3 vN, vV, vP;
      float h3(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
      void main() {
        if (uVis < 0.01) discard;
        float ndv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
        vec3 p = normalize(vP) * 5.0 + vec3(uTime * 0.22, -uTime * 0.14, uTime * 0.11);
        float gran = vn3(p) * 0.55 + vn3(p * 2.5 - uTime * 0.18) * 0.30 + vn3(p * 5.2) * 0.15;
        vec3 core = mix(vec3(1.0, 0.98, 0.86), vec3(1.0, 0.72, 0.28), uWarm);
        vec3 limb = mix(vec3(1.0, 0.68, 0.18), vec3(1.0, 0.28, 0.06), uWarm);
        /* Hot HDR core (>2.2) triggers tight selective bloom ONLY on the sun orb itself! */
        vec3 col = mix(limb, core, pow(ndv, 0.48)) * (2.25 + 0.95 * gran);
        gl_FragColor = vec4(col, uVis);
      }`
  });
  const sunCore = new THREE.Mesh(new THREE.SphereGeometry(52, 28, 20), sunCoreMat);
  sunCore.layers.set(1);
  sunCore.frustumCulled = false;

  const sunCoronaMat = new THREE.ShaderMaterial({
    fog: false,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: U.uTime, uVis: { value: 1 }, uWarm: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uTime, uVis, uWarm;
      varying vec2 vUv;
      void main() {
        if (uVis < 0.01) discard;
        vec2 q = vUv * 2.0 - 1.0;
        float r = length(q);
        if (r > 1.0) discard;
        float ang = atan(q.y, q.x);
        /* Delicate animated solar rays + tight golden corona strictly bounded inside r < 1.0 */
        float rays1 = 0.5 + 0.5 * sin(ang * 10.0 + uTime * 0.55);
        float rays2 = 0.5 + 0.5 * cos(ang * 16.0 - uTime * 0.38);
        float rayF = 0.78 + 0.22 * (rays1 * 0.6 + rays2 * 0.4);
        float edge = smoothstep(1.0, 0.18, r);
        float inner = exp(-r * 5.2) * 1.15;
        float outer = pow(edge, 3.0) * 0.42 * rayF;
        vec3 col = mix(vec3(1.0, 0.86, 0.44), vec3(1.0, 0.46, 0.14), uWarm);
        gl_FragColor = vec4(col * (inner + outer) * uVis, 1.0);
      }`
  });
  const sunCorona = new THREE.Mesh(new THREE.PlaneGeometry(290, 290), sunCoronaMat);
  sunCorona.layers.set(1);
  sunCorona.frustumCulled = false;
  sunCorona.renderOrder = 2;

  sunGroup.add(sunCorona, sunCore);
  root.add(sunGroup);

  /* 3) CRATERED 3D MOON ORB + CRISP SILVER-BLUE LUNAR AURA (hollowed center so craters stay razor sharp!) */
  const moonGroup = new THREE.Group();
  moonGroup.frustumCulled = false;

  const moonCoreMat = new THREE.ShaderMaterial({
    fog: false,
    transparent: true,
    depthWrite: false,
    uniforms: { uVis: { value: 1 }, uSunDir: { value: new THREE.Vector3(-0.58, 0.38, 0.72).normalize() } },
    vertexShader: `
      varying vec3 vN, vV, vP;
      void main() {
        vP = position;
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uVis;
      uniform vec3 uSunDir;
      varying vec3 vN, vV, vP;
      float h3(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
      float crater(vec3 p, float sc){
        vec3 q = p * sc, fl = floor(q), fr = fract(q) - 0.5;
        float r = length(fr - (vec3(h3(fl), h3(fl + 17.3), h3(fl + 41.7)) - 0.5) * 0.42);
        return mix(0.62, 1.0, smoothstep(0.10, 0.34, r)) + smoothstep(0.24, 0.34, r) * (1.0 - smoothstep(0.34, 0.44, r)) * 0.32;
      }
      void main() {
        if (uVis < 0.01) discard;
        vec3 N = normalize(vN), V = normalize(vV), p = normalize(vP);
        float maria = vn3(p * 2.4 + vec3(1.1, 0.5, -0.7)) * 0.65 + vn3(p * 5.6 - vec3(2.0, 1.2, 0.4)) * 0.35;
        float cr = crater(p, 5.5) * 0.65 + crater(p + 2.7, 11.5) * 0.35;
        vec3 alb = mix(vec3(0.34, 0.39, 0.48), vec3(0.92, 0.94, 0.98), smoothstep(0.42, 0.64, maria)) * cr;
        vec3 sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        vec3 moonKeyV = normalize(mix(V, -sunV, 0.42) + vec3(0.0, 0.25, 0.0));
        float lit = smoothstep(-0.26, 0.36, dot(N, moonKeyV));
        float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.5) * 0.38;
        vec3 col = alb * mix(vec3(0.24, 0.32, 0.50), vec3(1.32, 1.38, 1.50), lit) + vec3(0.55, 0.74, 1.0) * rim * lit;
        gl_FragColor = vec4(col, uVis);
      }`
  });
  const moonCore = new THREE.Mesh(new THREE.SphereGeometry(48, 28, 20), moonCoreMat);
  moonCore.layers.set(1);
  moonCore.frustumCulled = false;

  const moonHaloMat = new THREE.ShaderMaterial({
    fog: false,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uVis: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uVis;
      varying vec2 vUv;
      void main() {
        if (uVis < 0.01) discard;
        float r = length(vUv * 2.0 - 1.0);
        if (r > 1.0) discard;
        /* Hollow center inside moon disc so craters stay razor-sharp, crisp moonlight halo around rim! */
        float outside = smoothstep(0.26, 0.40, r);
        float glow = exp(-r * 4.2) * 0.95 * outside * smoothstep(1.0, 0.32, r);
        gl_FragColor = vec4(vec3(0.54, 0.74, 1.0) * glow * uVis, 1.0);
      }`
  });
  const moonHalo = new THREE.Mesh(new THREE.PlaneGeometry(250, 250), moonHaloMat);
  moonHalo.layers.set(1);
  moonHalo.frustumCulled = false;
  moonHalo.renderOrder = 2;

  moonGroup.add(moonHalo, moonCore);
  root.add(moonGroup);

  scene.add(root);

  return {
    root,
    sunGroup,
    moonGroup,
    update({ sunDir, moonDir, warm, night, proj, zoom, cam }) {
      /* Auto fade-out halus saat zoom in (zoom > 0.58 -> hilang penuh di >= 0.88) agar TIDAK PERNAH mendekat/mengganggu gedung!
         Di Perspektif, langsung hand-off ke infinite skybox Sun/Moon (depth = 1.0, ukuran sudut konstan). */
      const orthoK = 1.0 - THREE.MathUtils.smoothstep(proj, 0.18, 0.65);
      const zoomMacroK = 1.0 - THREE.MathUtils.smoothstep(zoom, 0.58, 0.88);
      const visK = orthoK * zoomMacroK;
      root.visible = visK > 0.01;
      if (!root.visible) return;

      const orbScale = THREE.MathUtils.clamp(1.05 / Math.sqrt(Math.max(zoom, 0.28)), 0.72, 1.45);

      posOnOrbit(sunDir, sunGroup.position);
      sunGroup.scale.setScalar(orbScale);
      sunCorona.quaternion.copy(cam.quaternion);

      posOnOrbit(moonDir, moonGroup.position);
      moonGroup.scale.setScalar(orbScale);
      moonHalo.quaternion.copy(cam.quaternion);

      /* True 360° opposing hand-off: Sun fades gently as it dips below slab, Moon rises on the opposite side! */
      const sVis = THREE.MathUtils.smoothstep(sunDir.y, -0.26, 0.04) * visK;
      const mVis = THREE.MathUtils.smoothstep(moonDir.y, -0.26, 0.04) * visK;

      sunCoreMat.uniforms.uVis.value = sVis;
      sunCoreMat.uniforms.uWarm.value = warm;
      sunCoronaMat.uniforms.uVis.value = sVis;
      sunCoronaMat.uniforms.uWarm.value = warm;
      sunGroup.visible = sVis > 0.01;

      moonCoreMat.uniforms.uVis.value = mVis;
      moonCoreMat.uniforms.uSunDir.value.copy(sunDir);
      moonHaloMat.uniforms.uVis.value = mVis;
      moonGroup.visible = mVis > 0.01;
    }
  };
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ================================================================
   AVIATION MODULE v3:
   1. 5 Maskapai Komersial Indonesia Otentik (Garuda Indonesia, Batik Air,
      Citilink, AirAsia, Lion Air) + model 737-800/A320neo sculpted detail
      + lampu landing/strobo/beacon volumetrik KHUSUS MALAM!
   2. Helikopter Twin-Turbine Modern (kelas Airbus H145 / Bell 429):
      fuselage aerodinamis multi-station, kaca kokpit panoramik, cowling mesin
      ganda + exhaust, tail boom tirus + stabilizer + endplate + Fenestron
      tail rotor berputar, skid terlas 4-strut, rotor utama 4-bilah airfoil +
      piringan motion-blur GLSL, dan lampu sorot volumetrik KHUSUS MALAM!
   ================================================================ */
export function initAviation(ctx, { cloudU, CLOUD_OVL_U }) {
  const {
    GLSL_COMMON, MOBILE, SLAB_CLIP, SX0, SX1, SZ0, SZ1, U,
    _pedY, _xA, beamGeo, colorize, patch, rainAtSafe, scene, toXZ
  } = ctx;

  const _zA = new THREE.Vector3(0, 0, 1);
  const _avQs = new URLSearchParams(location.search);
  const _avCam = _avQs.get('avcam');
  const _avZoom = +(_avQs.get('avz') || 0);

  /* -------------------- HELPER GEOMETRI -------------------- */
  const slab = (c, off) => {
    const pos = [];
    const q = (a, b, cc, d) => pos.push(...a, ...b, ...cc, ...a, ...cc, ...d);
    const lo = c.map(v => [v[0] - off[0], v[1] - off[1], v[2] - off[2]]);
    const hi = c.map(v => [v[0] + off[0], v[1] + off[1], v[2] + off[2]]);
    q(hi[0], hi[1], hi[2], hi[3]);
    q(lo[3], lo[2], lo[1], lo[0]);
    for (let k = 0; k < 4; k++) {
      const a = k, b = (k + 1) % 4;
      q(lo[a], lo[b], hi[b], hi[a]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  };

  /* True NACA-profile multi-station airfoil wing/fin/blade loft (curved leading edge, cambered upper surface, razor trailing edge — ZERO flat prism slabs!) */
  const airfoilLoft = (stations, axis = 'z', nProf = 12) => {
    const prof = [];
    for (let i = 0; i < nProf; i++) {
      const th = (i / nProf) * Math.PI * 2;
      const u = 0.5 * (1 - Math.cos(th));
      const sgn = Math.sin(th) >= 0 ? 1 : -1;
      const yt = 5.0 * (0.2969 * Math.sqrt(Math.max(0, u)) - 0.1260 * u - 0.3516 * u * u + 0.2843 * u * u * u - 0.1015 * u * u * u * u);
      const yc = 4.0 * u * (1 - u);
      prof.push([u, sgn * yt, yc]);
    }
    const pos = [];
    const evalPt = (st, [u, yt, yc]) => {
      const [xLE, xTE, y0, z0, thick, camb = 0] = st;
      const chord = xLE - xTE;
      const x = xLE - u * chord;
      const off = yt * thick + yc * camb * thick;
      if (axis === 'z') return [x, y0 + off, z0];
      return [x, y0, z0 + off];
    };
    const spanDir = stations[stations.length - 1][axis === 'y' ? 2 : 3] - stations[0][axis === 'y' ? 2 : 3];
    const flipW = (axis === 'y') ? (spanDir >= 0) : (spanDir < 0);
    const pushQuad = (a, b, c, d) => flipW
      ? pos.push(...a, ...d, ...c, ...a, ...c, ...b)
      : pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let s = 0; s < stations.length - 1; s++) {
      const A = stations[s], B = stations[s + 1];
      for (let i = 0; i < nProf; i++) {
        const p0 = prof[i], p1 = prof[(i + 1) % nProf];
        pushQuad(evalPt(A, p0), evalPt(A, p1), evalPt(B, p1), evalPt(B, p0));
      }
    }
    for (const [si, flip] of [[0, !flipW], [stations.length - 1, flipW]]) {
      const st = stations[si];
      const cx = (st[0] + st[1]) * 0.5, cy = st[2], cz = st[3];
      for (let i = 0; i < nProf; i++) {
        const a = evalPt(st, prof[i]), b = evalPt(st, prof[(i + 1) % nProf]);
        if (flip) pos.push(cx, cy, cz, ...b, ...a);
        else pos.push(cx, cy, cz, ...a, ...b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  };

  /* Multi-station aerodynamic lofted hull along +X (outward normals guaranteed!) */
  const loftHull = (stations, segs = 24) => {
    const pos = [];
    const pt = (st, a) => {
      const [x, yc, hTop, hBot, hw, flatB = 0] = st;
      const ca = Math.cos(a), sa = Math.sin(a);
      let y = yc + (ca >= 0 ? ca * hTop : ca * hBot);
      if (ca < 0 && flatB > 0) {
        const sq = Math.pow(Math.abs(ca), 0.72);
        y = yc - THREE.MathUtils.lerp(Math.abs(ca), sq, flatB) * hBot;
      }
      const z = sa * hw;
      return [x, y, z];
    };
    for (let i = 0; i < stations.length - 1; i++) {
      const s0 = stations[i], s1 = stations[i + 1];
      for (let j = 0; j < segs; j++) {
        const a0 = (j / segs) * Math.PI * 2;
        const a1 = ((j + 1) / segs) * Math.PI * 2;
        const p00 = pt(s0, a0), p01 = pt(s0, a1);
        const p10 = pt(s1, a0), p11 = pt(s1, a1);
        pos.push(...p00, ...p01, ...p11, ...p00, ...p11, ...p10);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  };

  /* Helper membuat tabung penghubung 3D presisi antara dua titik p0 -> p1 */
  const _yUp = new THREE.Vector3(0, 1, 0), _stQ = new THREE.Quaternion(), _stM = new THREE.Matrix4();
  const strutBetween = (p0, p1, r0, r1 = r0, segs = 8) => {
    const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1);
    const dir = b.clone().sub(a), len = dir.length();
    const g = new THREE.CylinderGeometry(r1, r0, len, segs);
    _stQ.setFromUnitVectors(_yUp, dir.normalize());
    g.applyMatrix4(_stM.makeRotationFromQuaternion(_stQ));
    g.translate((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
    return g;
  };

  /* Helper shared volumetric Fresnel light-cone shader (100% OFF siang & sore -> STRICTLY NIGHT!) */
  const mkVolBeamMat = ({ tint, strength, noiseScale = 4.5, edgePow = 1.85 }) => new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    clipping: true,
    clippingPlanes: SLAB_CLIP,
    uniforms: {
      uTime: U.uTime,
      uNight: U.uNight,
      uOvercast: U.uOvercast,
      uRainOn: U.uRainOn,
      uCamBack: U.uCamBack,
      uTint: { value: new THREE.Vector3(...tint) },
      uStr: { value: strength },
      uNoiseS: { value: noiseScale },
      uEdgeP: { value: edgePow }
    },
    vertexShader: `
      #include <clipping_planes_pars_vertex>
      varying vec2 vUv;
      varying vec3 vWPos;
      varying vec3 vNormalW;
      void main(){
        vUv = uv;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vec4 mvPosition = viewMatrix * wp;
        #include <clipping_planes_vertex>
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      #include <clipping_planes_pars_fragment>
      uniform float uTime, uNight, uOvercast, uRainOn, uStr, uNoiseS, uEdgeP;
      uniform vec3 uCamBack, uTint;
      varying vec2 vUv;
      varying vec3 vWPos;
      varying vec3 vNormalW;
      float _bh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float _bn(vec2 p){
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(_bh(i), _bh(i + vec2(1.0, 0.0)), f.x), mix(_bh(i + vec2(0.0, 1.0)), _bh(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main(){
        #include <clipping_planes_fragment>
        /* KHUSUS MALAM/SENJA: 0.0 mutlak di siang & sore hari, meski cuaca hujan/mendung! */
        float nightVis = smoothstep(0.24, 0.72, uNight);
        if (nightVis < 0.004) discard;
        vec3 viewDir = isOrthographic ? normalize(uCamBack) : normalize(cameraPosition - vWPos);
        float ndv = clamp(abs(dot(normalize(vNormalW), viewDir)), 0.0, 1.0);
        /* Fresnel edge dissolve -> tepi kerucut larut halus seperti kabut udara, nol garis poligon tajam! */
        float edgeSoft = pow(ndv, uEdgeP);
        float coreHot = pow(ndv, 3.6) * 0.45;
        /* vUv.y = 1.0 di sumber lensa -> 0.0 di ujung jauh kerucut */
        float along = pow(clamp(vUv.y, 0.0, 1.0), 1.68) * smoothstep(1.0, 0.93, vUv.y);
        float mist = 0.82 + 0.18 * _bn(vec2(vUv.x * uNoiseS * 2.0, vUv.y * uNoiseS - uTime * 0.35));
        float atmBoost = 1.0 + 0.28 * uOvercast + 0.24 * clamp(uRainOn, 0.0, 1.0);
        float a = (edgeSoft + coreHot) * along * mist * nightVis * uStr * atmBoost;
        if (a < 0.003) discard;
        vec3 col = uTint * (1.2 + 0.85 * pow(clamp(vUv.y, 0.0, 1.0), 3.2));
        gl_FragColor = vec4(col * a, a);
      }
    `
  });

  /* ================================================================
     1. PESAWAT KOMERSIAL (6 MASKAPAI INDONESIA OTENTIK + REAL WIKIMEDIA LOGOS!)
     ================================================================ */
  const JET_LIV = [
    { name: 'Garuda Indonesia', wing: '#bcc4ce', eng: '#eceff4', acc: '#00a0b0', stab: '#cfd6de', belly: '#b8c1cc', lip: '#b6c0ca' },
    { name: 'Batik Air',        wing: '#c2c5cc', eng: '#eef0f4', acc: '#8c1438', stab: '#d3d6dd', belly: '#c6c9d1', lip: '#b4a890' },
    { name: 'Citilink',         wing: '#bdc8bf', eng: '#6eb82c', acc: '#00843d', stab: '#cedbd0', belly: '#c0cec2', lip: '#a6b4aa' },
    { name: 'AirAsia',          wing: '#c0c4cb', eng: '#dc1422', acc: '#dc1422', stab: '#d4d7dc', belly: '#d8dce2', lip: '#adb3bc' },
    { name: 'Lion Air',         wing: '#c0c5cc', eng: '#edf0f4', acc: '#c8102e', stab: '#d2d6dc', belly: '#c4cad2', lip: '#a6aeb8' },
    { name: 'Super Air Jet',    wing: '#c5c7ce', eng: '#b9936c', acc: '#b9936c', stab: '#d5d8de', belly: '#c8ccd4', lip: '#b0b5be' }
  ];
  const JET_LIV_N = JET_LIV.length;

  const _avBase = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) ? import.meta.env.BASE_URL : './';
  let _avBrandImg = null;
  const _avBrandCbs = [];
  {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => { _avBrandImg = im; for (const fn of _avBrandCbs) fn(im); _avBrandCbs.length = 0; };
    im.src = `${_avBase.replace(/\/?$/, '/')}logos/aviation-brand-atlas.png`;
  }
  const drawAvCell = (ctx, im, col, row, dx, dy, dw, dh, mir = false) => {
    if (!im) return;
    ctx.save();
    ctx.translate(dx + dw * 0.5, dy + dh * 0.5);
    if (mir) ctx.scale(-1, 1);
    ctx.drawImage(im, col * 512, row * 256, 512, 256, -dw * 0.5, -dh * 0.5, dw, dh);
    ctx.restore();
  };

  const JET_TEX = (() => {
    const W = 1024, BH = 512, SC = MOBILE ? 0.5 : 1.0;
    const cv = document.createElement('canvas'), ce = document.createElement('canvas');
    cv.width = ce.width = W * SC;
    cv.height = ce.height = BH * JET_LIV_N * SC;
    const g = cv.getContext('2d'), e = ce.getContext('2d');
    const tailTmp = document.createElement('canvas');
    tailTmp.width = 512 * SC; tailTmp.height = 160 * SC;
    const tg = tailTmp.getContext('2d');

    const paintAllJets = (brandIm) => {
      g.setTransform(SC, 0, 0, SC, 0, 0);
      e.setTransform(SC, 0, 0, SC, 0, 0);
      g.fillStyle = '#f6f8fa';
      g.fillRect(0, 0, W, BH * JET_LIV_N);
      e.fillStyle = '#000';
      e.fillRect(0, 0, W, BH * JET_LIV_N);

    const FY = (side, th) => side * 160 + 4 + th * 152;
    const drawText = (c, s, x, y, font, col, mir, align = 'center') => {
      c.save();
      c.translate(x, y);
      if (mir) c.scale(-1, 1);
      c.font = font;
      c.fillStyle = col;
      c.textAlign = align;
      c.textBaseline = 'middle';
      c.fillText(s, 0, 0);
      c.restore();
    };
    const drawIDFlag = (c, x, y) => {
      c.fillStyle = '#d81e28'; c.fillRect(x - 10, y - 5, 20, 5);
      c.fillStyle = '#ffffff'; c.fillRect(x - 10, y, 20, 5);
      c.strokeStyle = 'rgba(40,50,60,0.35)'; c.lineWidth = 0.8; c.strokeRect(x - 10, y - 5, 20, 10);
    };
    /* Vector logo Garuda Indonesia: 5 helai sayap melengkung elegan + leher & paruh burung Garuda */
    const drawGarudaBird = (c, scale = 1.0, col = '#ffffff', accent = '#7ee8f2') => {
      c.save();
      c.scale(scale, scale);
      const feathers = [
        [-78, 52, -16, 16, 56, -42, 11.5],
        [-70, 38, -10,  4, 62, -48, 10.0],
        [-60, 24,  -2, -7, 65, -52,  8.5],
        [-48, 11,   6,-16, 62, -52,  7.0],
        [-34,  0,  14,-22, 54, -46,  5.5]
      ];
      feathers.forEach(([x0, y0, cx1, cy1, x1, y1, w], idx) => {
        c.fillStyle = idx < 3 ? col : accent;
        c.beginPath();
        c.moveTo(x0, y0);
        c.quadraticCurveTo(cx1, cy1 - w * 0.55, x1, y1);
        c.quadraticCurveTo(cx1 + 8, cy1 + w * 0.65, x0 + 6, y0 + w * 0.35);
        c.closePath();
        c.fill();
      });
      /* Leher melengkung & kepala Garuda mengarah maju (+X) */
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(10, 18);
      c.quadraticCurveTo(44, 6, 58, -12);
      c.quadraticCurveTo(72, -24, 86, -15);
      c.quadraticCurveTo(74, -8, 66, -1);
      c.quadraticCurveTo(50, 18, 16, 30);
      c.closePath();
      c.fill();
      c.restore();
    };
    /* Vector motif Batik Air: parang & kuntum emas-merah-ungu pada sirip ekor */
    const drawBatikTail = (c, ox) => {
      const gg = c.createLinearGradient(ox, 320, ox + 512, 480);
      gg.addColorStop(0, '#5a0b26');
      gg.addColorStop(0.55, '#8c1438');
      gg.addColorStop(1, '#a91c43');
      c.fillStyle = gg;
      c.fillRect(ox, 320, 512, 160);
      c.save();
      c.beginPath(); c.rect(ox, 320, 512, 160); c.clip();
      /* Gelombang ungu-emas khas ekor Batik Air */
      c.strokeStyle = '#e5b94c';
      c.lineWidth = 4.5;
      for (let k = -1; k < 7; k++) {
        const sx = ox + k * 74;
        c.beginPath();
        c.moveTo(sx, 484);
        c.bezierCurveTo(sx + 28, 430, sx + 52, 385, sx + 96, 316);
        c.stroke();
        /* Kelopak bunga batik emas (Kawung/Truntum) */
        const fx = sx + 48, fy = 400 + (k % 2 ? -24 : 20);
        c.fillStyle = '#f0c95e';
        for (let p = 0; p < 6; p++) {
          const pa = (p / 6) * Math.PI * 2;
          c.beginPath();
          c.ellipse(fx + Math.cos(pa) * 14, fy + Math.sin(pa) * 14, 10, 5, pa, 0, Math.PI * 2);
          c.fill();
        }
        c.fillStyle = '#6e185a';
        c.beginPath(); c.arc(fx, fy, 6.5, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#fff1c1';
        c.beginPath(); c.arc(fx, fy, 2.5, 0, Math.PI * 2); c.fill();
      }
      /* Garis aksen emas tipis diagonal */
      c.strokeStyle = 'rgba(255, 224, 145, 0.55)';
      c.lineWidth = 2;
      for (let k = 0; k < 9; k++) {
        c.beginPath();
        c.moveTo(ox + k * 64 - 20, 482);
        c.quadraticCurveTo(ox + k * 64 + 34, 405, ox + k * 64 + 72, 318);
        c.stroke();
      }
      c.restore();
    };
    /* Vector logo Citilink: pita sayap lengkung hijau-putih-limau saling mengunci */
    const drawCitilinkTail = (c, ox, mir) => {
      const gg = c.createLinearGradient(ox, 320, ox, 480);
      gg.addColorStop(0, '#007a3d');
      gg.addColorStop(0.55, '#2da63a');
      gg.addColorStop(1, '#84bd00');
      c.fillStyle = gg;
      c.fillRect(ox, 320, 512, 160);
      c.save();
      c.translate(ox + 225, 402);
      if (mir) c.scale(-1, 1);
      /* Pita putih melengkung atas */
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.moveTo(-90, 44);
      c.bezierCurveTo(-45, -18, 30, -48, 92, -30);
      c.bezierCurveTo(38, -22, -16, 12, -52, 54);
      c.closePath();
      c.fill();
      /* Pita limau-kuning melengkung bawah */
      c.fillStyle = '#d4ef2f';
      c.beginPath();
      c.moveTo(-72, 58);
      c.bezierCurveTo(-15, 6, 48, -16, 98, 4);
      c.bezierCurveTo(44, 10, -2, 34, -36, 66);
      c.closePath();
      c.fill();
      c.restore();
    };
    /* Vector crest Singa Bersayap Lion Air (heraldry tegas, bukan bunga matahari!) */
    const drawLionCrest = (c, scale = 1.0) => {
      c.save();
      c.scale(scale, scale);
      /* Sayap emas menyapu ke belakang (-X) */
      c.fillStyle = '#f6c21a';
      for (let k = 0; k < 4; k++) {
        c.beginPath();
        c.moveTo(-4, -18 + k * 14);
        c.quadraticCurveTo(-56 + k * 6, -38 + k * 18, -88 + k * 12, -10 + k * 16);
        c.quadraticCurveTo(-50 + k * 6, -12 + k * 16, -2, -2 + k * 12);
        c.closePath();
        c.fill();
      }
      /* Surai api singa melengkung tegas */
      c.fillStyle = '#ffcb2b';
      c.beginPath();
      c.moveTo(-14, -42);
      c.quadraticCurveTo(22, -52, 46, -26);
      c.quadraticCurveTo(56, -4, 42, 26);
      c.quadraticCurveTo(18, 46, -16, 36);
      c.quadraticCurveTo(-32, 6, -14, -42);
      c.closePath();
      c.fill();
      /* Profil kepala singa mengaum putih tegas menghadap depan (+X) */
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.moveTo(-6, -28);
      c.quadraticCurveTo(22, -32, 38, -14);
      c.lineTo(54, -8);
      c.lineTo(44, 2);
      c.lineTo(52, 12);
      c.quadraticCurveTo(32, 26, 8, 22);
      c.quadraticCurveTo(-12, 10, -6, -28);
      c.closePath();
      c.fill();
      /* Mata, alis tajam, & mulut merah */
      c.fillStyle = '#c8102e';
      c.beginPath();
      c.moveTo(14, -16); c.lineTo(30, -12); c.lineTo(20, -7); c.closePath();
      c.fill();
      c.beginPath();
      c.moveTo(28, 2); c.lineTo(46, 0); c.lineTo(36, 9); c.closePath();
      c.fill();
      c.restore();
    };

    JET_LIV.forEach((L, li) => {
      g.save(); e.save();
      g.translate(0, li * BH);
      e.translate(0, li * BH);

      /* 1) FUSELAGE KIRI (side 0 = +Z) & KANAN (side 1 = -Z) */
      for (const side of [0, 1]) {
        const mir = side === 1;
        g.fillStyle = '#f6f8fa';
        g.fillRect(0, side * 160, W, 160);
        /* Shading perut aerodinamis halus */
        const bg = g.createLinearGradient(0, FY(side, 0.56), 0, FY(side, 0.92));
        bg.addColorStop(0, '#f6f8fa');
        bg.addColorStop(1, L.belly);
        g.fillStyle = bg;
        g.fillRect(0, FY(side, 0.56), W, FY(side, 1) - FY(side, 0.56) + 4);

        /* Desain sapuan ekor + cheatline per maskapai */
        if (li === 0) {
          /* Garuda Indonesia: sapuan gelombang biru navy -> biru laut -> turquoise dari ekor ke perut */
          const gg = g.createLinearGradient(0, FY(side, 0), 310, FY(side, 0.72));
          gg.addColorStop(0, '#002054');
          gg.addColorStop(0.55, '#005792');
          gg.addColorStop(1, '#00a2b2');
          g.fillStyle = gg;
          g.beginPath();
          g.moveTo(0, FY(side, 0));
          g.lineTo(295, FY(side, 0));
          g.bezierCurveTo(210, FY(side, 0.34), 140, FY(side, 0.56), 0, FY(side, 0.74));
          g.closePath();
          g.fill();
          /* Garis bulu putih tipis di sapuan biru */
          g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 3;
          g.beginPath(); g.moveTo(0, FY(side, 0.30)); g.quadraticCurveTo(135, FY(side, 0.26), 248, FY(side, 0)); g.stroke();
        } else if (li === 1) {
          /* Batik Air: pita ungu-magenta & emas mengalir dari ekor ke tengah bodi + cheatline */
          g.fillStyle = '#8c1438';
          g.beginPath();
          g.moveTo(0, FY(side, 0)); g.lineTo(260, FY(side, 0));
          g.bezierCurveTo(190, FY(side, 0.42), 110, FY(side, 0.64), 0, FY(side, 0.78));
          g.closePath(); g.fill();
          g.fillStyle = '#6e185a';
          g.beginPath();
          g.moveTo(0, FY(side, 0.44)); g.quadraticCurveTo(160, FY(side, 0.50), 340, FY(side, 0.62));
          g.lineTo(310, FY(side, 0.70)); g.quadraticCurveTo(140, FY(side, 0.60), 0, FY(side, 0.68));
          g.closePath(); g.fill();
          g.fillStyle = '#dfb242';
          g.fillRect(0, FY(side, 0.52), W * 0.88, 3.5);
        } else if (li === 2) {
          /* Citilink: sapuan hijau zamrud & limau dinamis */
          g.fillStyle = '#007a3d';
          g.beginPath();
          g.moveTo(0, FY(side, 0)); g.lineTo(245, FY(side, 0));
          g.bezierCurveTo(175, FY(side, 0.40), 95, FY(side, 0.68), 0, FY(side, 0.80));
          g.closePath(); g.fill();
          g.fillStyle = '#84bd00';
          g.beginPath();
          g.moveTo(245, FY(side, 0)); g.lineTo(315, FY(side, 0));
          g.bezierCurveTo(225, FY(side, 0.46), 135, FY(side, 0.72), 0, FY(side, 0.88));
          g.lineTo(0, FY(side, 0.76));
          g.bezierCurveTo(115, FY(side, 0.64), 195, FY(side, 0.36), 245, FY(side, 0));
          g.closePath(); g.fill();
        } else if (li === 3) {
          /* AirAsia: badan belakang merah menyala menyapu melengkung besar */
          g.fillStyle = '#dc1422';
          g.beginPath();
          g.moveTo(0, FY(side, 0)); g.lineTo(320, FY(side, 0));
          g.bezierCurveTo(240, FY(side, 0.42), 185, FY(side, 0.78), 85, FY(side, 1.0));
          g.lineTo(0, FY(side, 1.0));
          g.closePath(); g.fill();
        } else if (li === 4) {
          /* Lion Air: tiga pita kecepatan merah-oranye-emas menyapu diagonal ke ekor */
          const stripes = [
            ['#c8102e', 0.00, 260, 0.46],
            ['#f06a14', 0.14, 305, 0.58],
            ['#f5be18', 0.26, 345, 0.68]
          ];
          stripes.forEach(([col, yTop, xEnd, yLeft]) => {
            g.fillStyle = col;
            g.beginPath();
            g.moveTo(0, FY(side, yTop));
            g.lineTo(xEnd, FY(side, 0));
            g.lineTo(xEnd + 24, FY(side, 0));
            g.lineTo(0, FY(side, yLeft));
            g.closePath();
            g.fill();
          });
        } else {
          const sg = g.createLinearGradient(0, FY(side, 0), 290, FY(side, 0.80));
          sg.addColorStop(0, '#8f6c47'); sg.addColorStop(0.6, '#b9936c'); sg.addColorStop(1, '#d8be9e');
          g.fillStyle = sg;
          g.beginPath();
          g.moveTo(0, FY(side, 0)); g.lineTo(280, FY(side, 0));
          g.bezierCurveTo(210, FY(side, 0.36), 130, FY(side, 0.68), 0, FY(side, 0.84));
          g.closePath(); g.fill();
        }

        /* Panel seams halus & pintu darurat / kabin */
        g.strokeStyle = 'rgba(70,82,96,0.38)';
        g.lineWidth = 1.4;
        for (const a of [0.165, 0.485, 0.525, 0.855]) {
          g.strokeRect(a * W - 6.5, FY(side, 0.29), 13, FY(side, 0.59) - FY(side, 0.29));
        }

        /* Baris jendela penumpang + cahaya hangat kabin malam di emissiveMap */
        for (let a = 0.205; a < 0.835; a += 0.0128) {
          if (Math.abs(a - 0.505) < 0.026) continue;
          const wx = a * W - 3.2, wy = FY(side, 0.365);
          g.fillStyle = '#18222e';
          g.beginPath();
          g.roundRect ? g.roundRect(wx, wy, 6.2, 8.6, 2.5) : g.rect(wx, wy, 6.2, 8.6);
          g.fill();
          e.fillStyle = '#ffe0a3';
          e.fillRect(wx + 0.5, wy + 0.6, 5.2, 7.4);
        }

        /* Kaca kokpit wrap-around (6-panel Boeing/Airbus brow!) + glow instrumen malam */
        g.fillStyle = '#101822';
        g.beginPath();
        g.moveTo(0.922 * W, FY(side, 0.28));
        g.lineTo(0.968 * W, FY(side, 0.30));
        g.lineTo(0.976 * W, FY(side, 0.41));
        g.lineTo(0.928 * W, FY(side, 0.42));
        g.closePath();
        g.fill();
        g.strokeStyle = '#d0d8e0'; g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(0.946 * W, FY(side, 0.285)); g.lineTo(0.948 * W, FY(side, 0.415));
        g.moveTo(0.962 * W, FY(side, 0.295)); g.lineTo(0.965 * W, FY(side, 0.412));
        g.stroke();
        e.fillStyle = '#8db8e8';
        e.fillRect(0.926 * W, FY(side, 0.30), 0.042 * W, FY(side, 0.405) - FY(side, 0.30));

        /* Bendera merah putih registrasi Indonesia */
        drawIDFlag(g, 0.80 * W, FY(side, 0.24));

        /* Official Wikimedia Vector Airline Wordmarks & Emblems on Fuselage! */
        if (brandIm) {
          if (li === 0) drawAvCell(g, brandIm, 0, 0, 0.36 * W, FY(side, 0.08), 0.42 * W, 46, mir);
          else if (li === 1) drawAvCell(g, brandIm, 2, 0, 0.42 * W, FY(side, 0.08), 0.34 * W, 46, mir);
          else if (li === 2) drawAvCell(g, brandIm, 3, 0, 0.42 * W, FY(side, 0.09), 0.34 * W, 44, mir);
          else if (li === 3) drawAvCell(g, brandIm, 0, 1, 0.46 * W, FY(side, 0.08), 0.20 * W, 56, mir);
          else if (li === 4) drawAvCell(g, brandIm, 2, 1, 0.40 * W, FY(side, 0.08), 0.38 * W, 48, mir);
          else drawAvCell(g, brandIm, 0, 2, 0.40 * W, FY(side, 0.10), 0.38 * W, 42, mir);
        } else if (li === 0) {
          drawText(g, 'Garuda Indonesia', 0.56 * W, FY(side, 0.22), 'italic 700 44px Georgia, "Times New Roman", serif', '#002258', mir);
          g.save(); g.translate(0.755 * W, FY(side, 0.22)); if (mir) g.scale(-1, 1); drawGarudaBird(g, 0.30, '#005792', '#00a2b2'); g.restore();
        } else if (li === 1) {
          drawText(g, 'Batik Air', 0.58 * W, FY(side, 0.22), 'italic 800 48px Georgia, "Times New Roman", serif', '#8c1438', mir);
        } else if (li === 2) {
          drawText(g, 'Citilink', 0.58 * W, FY(side, 0.22), 'italic 900 50px "Helvetica Neue", Arial, sans-serif', '#007a3d', mir);
        } else if (li === 3) {
          drawText(g, 'AirAsia', 0.56 * W, FY(side, 0.34), 'italic 900 68px "Arial Black", "Helvetica Neue", Arial, sans-serif', '#dc1422', mir);
        } else if (li === 4) {
          drawText(g, 'LION AIR', 0.57 * W, FY(side, 0.22), '900 46px "Arial Black", Arial, sans-serif', '#c8102e', mir);
        } else {
          drawText(g, 'SUPER AIR JET', 0.57 * W, FY(side, 0.22), 'italic 900 40px "Arial Black", Arial, sans-serif', '#a47d54', mir);
        }
      }

      /* 2) SIRIP TEGAK (TAIL FIN) + LOGO MASKAPAI OTENTIK + LAMPU SOROT LOGO MALAM (TAIL FLOODLIGHT!) */
      for (const side of [0, 1]) {
        const ox = side * 512, mir = side === 1;
        const cx = ox + (mir ? 0.56 : 0.44) * 512, cy = 320 + 0.52 * 160;
        if (li === 0) {
          const gg = g.createLinearGradient(0, 320, 0, 480);
          gg.addColorStop(0, '#001e4d'); gg.addColorStop(0.50, '#00568f'); gg.addColorStop(1, '#00a4b4');
          g.fillStyle = gg; g.fillRect(ox, 320, 512, 160);
          if (brandIm) drawAvCell(g, brandIm, 1, 0, cx - 135, cy - 60, 270, 120, mir);
          else { g.save(); g.translate(cx, cy); if (mir) g.scale(-1, 1); drawGarudaBird(g, 1.32, '#ffffff', '#a8f4fa'); g.restore(); }
        } else if (li === 1) {
          drawBatikTail(g, ox);
        } else if (li === 2) {
          drawCitilinkTail(g, ox, mir);
          if (brandIm) drawAvCell(g, brandIm, 0, 3, cx - 125, cy - 36, 250, 72, mir);
        } else if (li === 3) {
          const gg = g.createLinearGradient(ox, 320, ox + 512, 480);
          gg.addColorStop(0, '#b90d1a'); gg.addColorStop(0.55, '#dc1422'); gg.addColorStop(1, '#ef2330');
          g.fillStyle = gg; g.fillRect(ox, 320, 512, 160);
          if (brandIm) drawAvCell(g, brandIm, 1, 1, cx - 120, cy - 64, 240, 128, mir);
          else { g.save(); g.translate(cx, cy); if (mir) g.scale(-1, 1); g.rotate(-0.10); drawText(g, 'AirAsia', 0, 0, 'italic 900 70px "Arial Black", Arial, sans-serif', '#ffffff', false); g.restore(); }
        } else if (li === 4) {
          const gg = g.createLinearGradient(0, 320, 0, 480);
          gg.addColorStop(0, '#a80c24'); gg.addColorStop(0.55, '#c8102e'); gg.addColorStop(1, '#de1a38');
          g.fillStyle = gg; g.fillRect(ox, 320, 512, 160);
          if (brandIm) drawAvCell(g, brandIm, 3, 1, cx - 135, cy - 48, 270, 96, mir);
          else { g.save(); g.translate(cx, cy); if (mir) g.scale(-1, 1); drawLionCrest(g, 1.30); g.restore(); }
        } else {
          const gg = g.createLinearGradient(0, 320, 0, 480);
          gg.addColorStop(0, '#d8c29e'); gg.addColorStop(0.55, '#c6a779'); gg.addColorStop(1, '#e8d7bc');
          g.fillStyle = gg; g.fillRect(ox, 320, 512, 160);
          if (brandIm) drawAvCell(g, brandIm, 0, 2, cx - 140, cy - 42, 280, 84, mir);
          else {
            g.fillStyle = '#2a221b'; g.font = 'italic 900 84px "Arial Black", Arial, sans-serif';
            g.save(); g.translate(cx, cy + 4); if (mir) g.scale(-1, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SAJ', 0, 0); g.restore();
          }
        }

        /* Tail Logo Floodlight malam: salin warna & logo asli ekor lalu masker dengan kerucut sorot dari stabilizer -> logo maskapai terbaca terang malam hari! */
        tg.save();
        tg.globalCompositeOperation = 'source-over';
        tg.clearRect(0, 0, tailTmp.width, tailTmp.height);
        tg.drawImage(cv, ox * SC, (li * BH + 320) * SC, 512 * SC, 160 * SC, 0, 0, tailTmp.width, tailTmp.height);
        tg.globalCompositeOperation = 'destination-in';
        const fGrad = tg.createRadialGradient((cx - ox) * SC, 162 * SC, 14 * SC, (cx - ox) * SC, 86 * SC, 210 * SC);
        fGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
        fGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.56)');
        fGrad.addColorStop(1, 'rgba(255, 255, 255, 0.14)');
        tg.fillStyle = fGrad;
        tg.fillRect(0, 0, tailTmp.width, tailTmp.height);
        tg.restore();
        e.save();
        e.setTransform(1, 0, 0, 1, 0, 0);
        e.drawImage(tailTmp, ox * SC, (li * BH + 320) * SC);
        e.restore();
      }

      /* 3) SWATCH WARNA SOLID: 0 sayap, 1 nacelle, 2 aksen/winglet, 3 stabilizer, 4 inlet fan gelap, 5 perut, 6 lip metalik, 7 exhaust core */
      [L.wing, L.eng, L.acc, L.stab, '#1a2028', L.belly, L.lip, '#3b4048'].forEach((c, k) => {
        g.fillStyle = c;
        g.fillRect(k * 128, 484, 128, 28);
      });
      g.restore(); e.restore();
    });
    };

    paintAllJets(_avBrandImg);
    const mk = (c, srgb) => {
      const t = new THREE.CanvasTexture(c);
      t.flipY = false;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      t.needsUpdate = true;
      return t;
    };
    const outTex = { map: mk(cv, true), emi: mk(ce, true) };
    _avBrandCbs.push(im => { paintAllJets(im); outTex.map.needsUpdate = true; outTex.emi.needsUpdate = true; });
    return outTex;
  })();

  /* Model Pesawat Komersial Boeing 737-800 / A320neo Detailed Sculpted Geometry */
  const jetGeo = (() => {
    const parts = [];
    const fin = (geo, uvFn) => {
      const n = geo.index ? geo.toNonIndexed() : geo;
      n.deleteAttribute('uv');
      const P = n.attributes.position, uv = new Float32Array(P.count * 2);
      for (let t = 0; t < P.count; t += 3) {
        const cz = (P.getZ(t) + P.getZ(t + 1) + P.getZ(t + 2)) / 3;
        for (let k = 0; k < 3; k++) {
          const r = uvFn(P.getX(t + k), P.getY(t + k), P.getZ(t + k), cz);
          uv[(t + k) * 2] = r[0];
          uv[(t + k) * 2 + 1] = r[1];
        }
      }
      n.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      n.computeVertexNormals();
      parts.push(n);
    };
    const SW = k => () => [(k * 128 + 64) / 1024, 498 / 512];

    /* 1) FUSELAGE (28 segmen halus + nose radome + upswept APU tailcone) */
    const prof = [
      [-19.2, 0.16], [-18.2, 0.56], [-16.6, 1.05], [-14.2, 1.56], [-10.8, 1.92],
      [-9.5, 1.98], [11.8, 1.98], [14.2, 1.88], [16.2, 1.60], [17.7, 1.14], [18.7, 0.56], [19.18, 0.0]
    ];
    const lat = new THREE.LatheGeometry(prof.map(([x, r]) => new THREE.Vector2(r, x)), 28).rotateZ(-Math.PI / 2);
    const tailOff = x => (x < -10 ? Math.pow((-10 - x) / 9.2, 1.45) * 1.02 : 0) - (x > 13.8 ? Math.pow((x - 13.8) / 5.4, 2.0) * 0.34 : 0);
    {
      const P = lat.attributes.position;
      for (let k = 0; k < P.count; k++) {
        const x = P.getX(k);
        P.setY(k, P.getY(k) + tailOff(x));
      }
    }
    fin(lat, (x, y, z, cz) => {
      const th = Math.atan2(Math.abs(z), y - tailOff(x)) / Math.PI;
      const side = cz >= 0 ? 0 : 1;
      return [Math.min(0.999, Math.max(0.001, (x + 19.2) / 38.4)), (side * 160 + 4 + th * 152) / 512];
    });

    /* Wing-body aerodynamic belly fairing + dorsal Wi-Fi Satcom radome hump */
    fin(new THREE.CapsuleGeometry(1.15, 7.2, 4, 12).rotateZ(Math.PI / 2).scale(1, 0.58, 1.52).translate(-1.2, -1.62, 0), SW(5));
    fin(new THREE.CapsuleGeometry(0.45, 2.1, 3, 10).rotateZ(Math.PI / 2).scale(1, 0.55, 0.72).translate(1.8, 2.08, 0), SW(5));

    /* 2) SAYAP NACA SUPERCRITICAL AIRFOIL + BLENDED SPLIT-SCIMITAR SHARKLETS + FLAP-TRACK CANOES + SCULPTED TURBOFANS! */
    for (const sd of [-1, 1]) {
      const wingStations = [
        [3.15, -5.75, -0.96, sd * 1.50, 0.92, 0.22],
        [-1.10, -6.85, -0.34, sd * 7.80, 0.62, 0.20],
        [-7.05, -8.85,  0.42, sd * 17.45, 0.28, 0.16]
      ];
      fin(airfoilLoft(sd > 0 ? wingStations : wingStations.slice().reverse(), 'z', 14), SW(0));
      fin(airfoilLoft([
        [-7.05, -8.85, 0.42, sd * 17.42, 0.22, 0],
        [-8.15, -9.45, 1.65, sd * 17.64, 0.17, 0],
        [-8.90, -9.92, 2.92, sd * 17.82, 0.11, 0]
      ], 'y', 10), SW(2));
      fin(airfoilLoft([
        [-7.45, -8.62,  0.34, sd * 17.36, 0.14, 0],
        [-8.55, -9.24, -0.60, sd * 17.58, 0.08, 0]
      ], 'y', 8), SW(2));
      for (const [fx, fy, fz, fl] of [[-5.6, -0.94, 5.2, 2.6], [-6.8, -0.46, 9.6, 2.2], [-7.9, 0.02, 13.6, 1.8]]) {
        fin(new THREE.CapsuleGeometry(0.18, fl, 3, 8).rotateZ(Math.PI / 2).translate(fx, fy, sd * fz), SW(0));
      }
      const stabStations = [
        [-13.40, -17.60, 1.00, sd * 0.92, 0.44, 0],
        [-17.80, -19.25, 1.40, sd * 6.85, 0.18, 0]
      ];
      fin(airfoilLoft(sd > 0 ? stabStations : stabStations.slice().reverse(), 'z', 10), SW(3));

      const ex = 0.90, ey = -1.86, ez = sd * 5.75;
      const nacProf = [
        [2.28, 0.94], [2.15, 1.08], [1.60, 1.15], [0.40, 1.14],
        [-0.95, 1.02], [-2.05, 0.84], [-2.18, 0.78]
      ];
      fin(new THREE.LatheGeometry(nacProf.map(([x, r]) => new THREE.Vector2(r, x)), 20).rotateZ(-Math.PI / 2).translate(ex, ey, ez), SW(1));
      fin(new THREE.TorusGeometry(0.99, 0.115, 8, 20).rotateY(Math.PI / 2).translate(ex + 2.20, ey, ez), SW(6));
      fin(new THREE.CircleGeometry(0.95, 18).rotateY(Math.PI / 2).translate(ex + 1.88, ey, ez), SW(4));
      for (let fb = 0; fb < 10; fb++) {
        const fa = (fb / 10) * Math.PI * 2;
        fin(new THREE.BoxGeometry(0.08, 0.84, 0.15).rotateY(0.45).translate(0, 0.44, 0).rotateX(fa).translate(ex + 1.96, ey, ez), SW(7));
      }
      fin(new THREE.ConeGeometry(0.28, 0.72, 12).rotateZ(-Math.PI / 2).translate(ex + 2.18, ey, ez), SW(6));
      fin(new THREE.CylinderGeometry(0.60, 0.38, 1.55, 16).rotateZ(Math.PI / 2).translate(ex - 2.68, ey, ez), SW(7));
      fin(new THREE.ConeGeometry(0.35, 0.96, 12).rotateZ(Math.PI / 2).translate(ex - 3.68, ey, ez), SW(7));
      fin(airfoilLoft([
        [1.75, -2.05, -0.80, ez, 0.34, 0],
        [1.35, -1.75, -1.68, ez, 0.28, 0]
      ], 'y', 8), SW(0));
    }

    /* 3) SIRIP TEGAK (TRUE NACA AIRFOIL VERTICAL STABILIZER) + DORSAL FIN FILLET + VHF BLADE ANTENNAS */
    fin(airfoilLoft([
      [-11.40, -18.45,  1.42, 0, 0.56, 0],
      [-14.60, -18.92,  5.85, 0, 0.40, 0],
      [-16.65, -19.35, 10.28, 0, 0.22, 0]
    ], 'y', 12), (x, y, z, cz) => {
      const u = Math.min(0.995, Math.max(0.005, (x + 19.4) / 8.0));
      const v = Math.min(1, Math.max(0, (y - 1.42) / 8.86));
      const side = cz >= 0 ? 0 : 1;
      return [(side * 512 + u * 512) / 1024, (320 + 3 + (1 - v) * 154) / 512];
    });
    fin(airfoilLoft([[-9.2, -12.4, 1.80, 0, 0.30, 0], [-11.5, -12.6, 2.85, 0, 0.22, 0]], 'y', 8), SW(5));
    fin(airfoilLoft([[8.8, 7.6, 1.96, 0, 0.08, 0], [8.3, 7.7, 2.52, 0, 0.04, 0]], 'y', 6), SW(5));
    fin(airfoilLoft([[-4.2, -5.2, -1.96, 0, 0.08, 0], [-4.6, -5.1, -2.44, 0, 0.04, 0]], 'y', 6), SW(5));

    return mergeGeometries(parts);
  })();

  /* Lensa lampu navigasi & beacon fisik pesawat (pakai shader khusus aviasi, BUKAN vehMat mobil!) */
  const jetLightGeo = (() => {
    const gs = [];
    const addG = (gg, col) => {
      gg.deleteAttribute('uv');
      const n = gg.index ? gg.toNonIndexed() : gg;
      if (!n.attributes.normal) n.computeVertexNormals();
      colorize(n, () => col);
      gs.push(n);
    };
    addG(new THREE.SphereGeometry(0.38, 6, 5).translate(-8.2, 0.42, -17.45), [1.0, 0.14, 0.10]); /* Port Red */
    addG(new THREE.SphereGeometry(0.38, 6, 5).translate(-8.2, 0.42,  17.45), [0.10, 1.0, 0.36]); /* Starboard Green (ASLI HIJAU!) */
    addG(new THREE.SphereGeometry(0.32, 6, 5).translate(-1.5, 2.12, 0), [1.0, 0.10, 0.08]); /* Dorsal Beacon */
    addG(new THREE.SphereGeometry(0.32, 6, 5).translate(-1.5, -2.05, 0), [1.0, 0.10, 0.08]); /* Ventral Beacon */
    addG(new THREE.SphereGeometry(0.30, 6, 5).translate(-19.25, 1.48, 0), [0.98, 0.99, 1.0]); /* Tail White Strobe */
    return mergeGeometries(gs);
  })();

  const jetLightMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    clipping: true,
    clippingPlanes: SLAB_CLIP,
    uniforms: { uNight: U.uNight },
    vertexShader: `
      #include <clipping_planes_pars_vertex>
      attribute float aFade;
      varying vec3 vCol;
      varying float vJF;
      void main(){
        vCol = color;
        vJF = aFade;
        vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
        #include <clipping_planes_vertex>
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      #include <clipping_planes_pars_fragment>
      uniform float uNight;
      varying vec3 vCol;
      varying float vJF;
      void main(){
        #include <clipping_planes_fragment>
        if (vJF < 0.02) discard;
        float nightVis = smoothstep(0.22, 0.72, uNight);
        /* Siang hari: lensa kaca redup alami; Malam hari: menyala HDR warna aviasi asli! */
        vec3 c = vCol * mix(0.45, 5.2, nightVis);
        gl_FragColor = vec4(c, vJF);
      }
    `,
    vertexColors: true
  });

  /* 6 Pesawat Komersial: 6 maskapai nyata Indonesia tersebar di seluruh langit Jakarta Pusat -> SCBD -> Senayan! */
  const AIR_JETS = [
    { x: -650,  z:  420, y: 312, ang:  0.42, baseAng:  0.42, bank: 0, v: 50, phase: 0.0, liv: 0 }, /* Garuda Indonesia (JakPus) */
    { x:  520,  z: -380, y: 328, ang: -2.52, baseAng: -2.52, bank: 0, v: 54, phase: 1.4, liv: 1 }, /* Batik Air (JakPus Timur) */
    { x: -1620, z: 3880, y: 338, ang: -0.62, baseAng: -0.62, bank: 0, v: 49, phase: 2.9, liv: 2 }, /* Citilink (Semanggi · SCBD) */
    { x: -1480, z: -260, y: 320, ang:  0.18, baseAng:  0.18, bank: 0, v: 52, phase: 4.1, liv: 3 }, /* AirAsia (JakBar · Slipi) */
    { x: -2420, z: 5620, y: 330, ang: -2.28, baseAng: -2.28, bank: 0, v: 50, phase: 5.3, liv: 4 }, /* Lion Air (GBK · Senayan · Blok M) */
    { x: -220,  z: 1950, y: 318, ang:  2.72, baseAng:  2.72, bank: 0, v: 51, phase: 0.8, liv: 5 }  /* Super Air Jet (Thamrin · Dukuh Atas) */
  ];
  for (const j of AIR_JETS) { j.fade = 1; j.visFade = 1; j.cl = 620; }

  /* Material pesawat 100% OPAQUE PBR (identik heliMat -> nol bug tembus pandang/depth-sort!):
     saat vJF < 0.995 (hanya di tepi batas slab atau micro-zoom > 7.5x), larut halus pakai IGN stochastic dissolve + TAA! */
  const jetMat = patch(new THREE.MeshStandardMaterial({
    map: JET_TEX.map, emissiveMap: JET_TEX.emi, emissive: 0xffffff, emissiveIntensity: 0,
    roughness: 0.30, metalness: 0.22, transparent: false, depthWrite: true, clippingPlanes: SLAB_CLIP
  }), 'jet', sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLiv; attribute float aFade; varying float vJF;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n vMapUv.y = (vMapUv.y + aLiv) / ${JET_LIV_N.toFixed(1)}; vEmissiveMapUv.y = (vEmissiveMapUv.y + aLiv) / ${JET_LIV_N.toFixed(1)}; vJF = aFade;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vJF;')
      .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\n if (vJF < 0.02) discard; if (vJF < 0.995) { float _jIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy + vec2(uTime * 19.0, uTime * 31.0), vec2(0.06711056, 0.00583715)))); if (_jIgn > vJF) discard; } float _jR = rainAt(vWPos.xz); diffuseColor.rgb = mix(diffuseColor.rgb, uSkyHorCol * 0.62, clamp(_jR * 0.45, 0.0, 0.50)); diffuseColor.rgb = mix(diffuseColor.rgb, uSkyHorCol, (1.0 - vJF) * 0.42); diffuseColor.a = 1.0;');
  });
  jetMat.userData.hasArchPBR = true;

  const airJetMesh = new THREE.InstancedMesh(jetGeo, jetMat, AIR_JETS.length);
  const airJetLiv = new THREE.InstancedBufferAttribute(new Float32Array(AIR_JETS.map(j => j.liv)), 1);
  const airJetFade = new THREE.InstancedBufferAttribute(new Float32Array(AIR_JETS.length).fill(1), 1);
  airJetMesh.geometry.setAttribute('aLiv', airJetLiv);
  airJetMesh.geometry.setAttribute('aFade', airJetFade);
  airJetMesh.frustumCulled = false; airJetMesh.castShadow = false; airJetMesh.receiveShadow = true; airJetMesh.layers.set(1); airJetMesh.renderOrder = 0;
  scene.add(airJetMesh);

  const airJetLights = new THREE.InstancedMesh(jetLightGeo, jetLightMat, AIR_JETS.length);
  airJetLights.geometry.setAttribute('aFade', airJetFade);
  airJetLights.frustumCulled = false; airJetLights.castShadow = false; airJetLights.layers.set(1);
  scene.add(airJetLights);

  /* Twin Volumetric Landing/Approach Light Cones per Jet (KHUSUS MALAM, 0% di siang/sore!) */
  const jetBeamGeo = new THREE.ConeGeometry(13.0, 118, 18, 1, true)
    .translate(0, -59, 0)
    .rotateZ(Math.PI / 2 - 0.19); /* mengarah maju +X & miring ke bawah 11° */
  const jetBeamMat = mkVolBeamMat({ tint: [1.0, 0.96, 0.88], strength: 0.64, noiseScale: 4.0, edgePow: 1.55 });
  const jetBeamMesh = new THREE.InstancedMesh(jetBeamGeo, jetBeamMat, AIR_JETS.length * 2);
  jetBeamMesh.frustumCulled = false; jetBeamMesh.layers.set(1); jetBeamMesh.renderOrder = 3;
  scene.add(jetBeamMesh);

  const _jetNdc = new THREE.Vector3();

  /* Contrail Golden Hour + Lingering Detached Wake Pool (jejak tetap melayang & buyar pelan terbawa angin meski pesawat udah keluar!) */
  const LINGER_N = 10;
  const CONTRAIL_MAX = AIR_JETS.length + LINGER_N;
  const LINGER_TRAILS = Array.from({ length: LINGER_N }, () => ({ active: false, cx: 0, y: 320, cz: 0, yaw: 0, len: 0, w: 24, age: 0, maxAge: 24 }));
  let _lingerCursor = 0;
  const contrailGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const contrailAttr = new THREE.InstancedBufferAttribute(new Float32Array(CONTRAIL_MAX * 2), 2).setUsage(THREE.DynamicDrawUsage);
  contrailGeo.setAttribute('aCTrail', contrailAttr);
  const contrailMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    uniforms: { ...U, ...cloudU, ...CLOUD_OVL_U },
    vertexShader: `${GLSL_COMMON} attribute vec2 aCTrail; varying vec2 vUv; varying vec3 vWPos; varying vec2 vCT;
      void main(){
        vUv = uv;
        vCT = aCTrail;
        if (aCTrail.x < 0.005) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `${GLSL_COMMON}
      uniform vec3 uCloudCol, uSunTrue, uMoonTrue; uniform vec4 uTodPhase; uniform float uOpacity;
      uniform sampler2D tDepth; uniform vec2 uOvlRes;
      varying vec2 vUv; varying vec3 vWPos; varying vec2 vCT;
      void main(){
        float trAlpha = vCT.x, trAge = vCT.y;
        if (trAlpha < 0.005) discard;
        float sceneD = texture2D(tDepth, gl_FragCoord.xy / max(uOvlRes, vec2(1.0))).r;
        if (uRevZ > 0.5 ? (gl_FragCoord.z < sceneD - 1e-4) : (gl_FragCoord.z > sceneD + 1e-4)) discard;
        vec2 dEdge = min(vWPos.xz - uMapXf.xy, (uMapXf.xy + uMapXf.zw) - vWPos.xz);
        float inSlabC = smoothstep(8.0, 105.0, min(dEdge.x, dEdge.y));
        if (inSlabC < 0.01) discard;
        float rLocC = rainAt(vWPos.xz);
        float rainDis = 1.0 - smoothstep(0.10, 0.72, rLocC) * 0.88;
        float u = vUv.x, y = abs(vUv.y - 0.5) * 2.0;
        /* Jejak lama (trAge > 0) melebar & terurai lebih buyar tertiup angin dari ekor ke kepala */
        float spread = mix(0.96, mix(0.22, 0.68, trAge), pow(u, 0.65)) * (1.0 + 0.35 * rLocC + 0.40 * trAge);
        float nW = (vnoise(vec2(u * 26.0 - uTime * 0.25, vUv.y * 8.0 + uTime * 0.14)) - 0.35) * (0.18 + 0.25 * rLocC + 0.26 * trAge);
        float twin = (1.0 - smoothstep(0.05, spread * 0.55, abs(y - mix(0.28, 0.14, u) * (1.0 - 0.35 * trAge)))) + 0.55 * (1.0 - smoothstep(0.0, spread, y));
        float lenFade = smoothstep(0.0, min(0.92, 0.56 + trAge * 0.36), u) * (1.0 - smoothstep(mix(0.96, 0.78, trAge), 1.0, u));
        float a = clamp((twin + nW) * lenFade * trAlpha * inSlabC * rainDis * mix(0.54, 0.22, uNight) * mix(1.0, 0.55, smoothstep(0.9, 2.4, uZoom)), 0.0, 0.64);
        if (a < 0.006) discard;
        float lowSun = (1.0 - smoothstep(-0.02, 0.45, uSunTrue.y)) * smoothstep(-0.14, 0.01, uSunTrue.y);
        float amK = uTodPhase.x, pmK = uTodPhase.y, twK = uTodPhase.z;
        vec3 goldC = mix(vec3(1.18, 0.78, 0.52), vec3(1.42, 0.52, 0.22), clamp(pmK / max(amK + pmK, 1e-3), 0.0, 1.0));
        goldC = mix(goldC, vec3(1.08, 0.38, 0.56), twK * 0.55);
        vec3 col = mix(mix(vec3(0.96, 0.98, 1.02), uCloudCol * 1.12, 0.45), goldC, lowSun * 0.88);
        col = mix(col, vec3(0.44, 0.56, 0.82), uNight * 0.88);
        gl_FragColor = vec4(col, a);
      }`
  });
  const contrailMesh = new THREE.InstancedMesh(contrailGeo, contrailMat, CONTRAIL_MAX);
  contrailMesh.frustumCulled = false; contrailMesh.layers.set(5); contrailMesh.renderOrder = 12;
  scene.add(contrailMesh);

  /* ================================================================
     2. HELIKOPTER TWIN-TURBINE MODERN (3 OPERATOR RESMI: POLRI, BASARNAS SAR, PELITA AIR VIP!)
     ================================================================ */
  const HELI_LIV = [
    { name: 'Polisi Udara', upper: '#f2f5f8', lower: '#162844', stripe: '#d22027', gold: '#e5b942', fin: '#162844', finTip: '#d22027', doghouse: '#1d3252', skid: '#262b33' },
    { name: 'Basarnas SAR', upper: '#f26518', lower: '#132a4e', stripe: '#f8d018', gold: '#ffffff', fin: '#f26518', finTip: '#f8d018', doghouse: '#d85412', skid: '#242930' },
    { name: 'Pelita Air',   upper: '#f6f8fa', lower: '#142a48', stripe: '#ce1c24', gold: '#8cc63f', fin: '#142a48', finTip: '#ce1c24', doghouse: '#1e3554', skid: '#242930' }
  ];

  const HELI_TEX = (() => {
    const W = 1024, BH = 512, SC = MOBILE ? 0.5 : 1.0;
    const cv = document.createElement('canvas'), ce = document.createElement('canvas');
    cv.width = ce.width = W * SC;
    cv.height = ce.height = BH * HELI_LIV.length * SC;
    const g = cv.getContext('2d'), e = ce.getContext('2d');

    const paintAllHelis = (brandIm) => {
      g.setTransform(SC, 0, 0, SC, 0, 0);
      e.setTransform(SC, 0, 0, SC, 0, 0);
      e.fillStyle = '#000';
      e.fillRect(0, 0, W, BH * HELI_LIV.length);

    const HY = (side, th) => side * 210 + 4 + th * 202;
    HELI_LIV.forEach((L, li) => {
      g.save(); e.save();
      g.translate(0, li * BH);
      e.translate(0, li * BH);

      for (const side of [0, 1]) {
        const mir = side === 1;
        /* Badan atas & bawah dua warna tajam modern */
        g.fillStyle = L.upper;
        g.fillRect(0, side * 210, W, 210);
        g.fillStyle = L.lower;
        g.beginPath();
        g.moveTo(0, HY(side, 0.56));
        g.bezierCurveTo(W * 0.35, HY(side, 0.52), W * 0.65, HY(side, 0.58), W, HY(side, 0.68));
        g.lineTo(W, HY(side, 1.0) + 4);
        g.lineTo(0, HY(side, 1.0) + 4);
        g.closePath();
        g.fill();

        /* Cheatline sport menyapu dari hidung ke tail boom */
        g.strokeStyle = L.stripe; g.lineWidth = 10;
        g.beginPath();
        g.moveTo(0, HY(side, 0.52));
        g.bezierCurveTo(W * 0.38, HY(side, 0.47), W * 0.70, HY(side, 0.54), W * 0.96, HY(side, 0.64));
        g.stroke();
        g.strokeStyle = L.gold; g.lineWidth = 3.2;
        g.beginPath();
        g.moveTo(0, HY(side, 0.47));
        g.bezierCurveTo(W * 0.38, HY(side, 0.42), W * 0.70, HY(side, 0.49), W * 0.94, HY(side, 0.59));
        g.stroke();

        /* Kaca kokpit panoramik depan + jendela dagu (chin observation window) + rangka pilar A */
        const cg = g.createLinearGradient(0, HY(side, 0.14), 0, HY(side, 0.56));
        cg.addColorStop(0, '#0a1420');
        cg.addColorStop(0.45, '#193048');
        cg.addColorStop(1, '#09111b');
        g.fillStyle = cg;
        g.beginPath();
        g.moveTo(W * 0.77, HY(side, 0.18));
        g.quadraticCurveTo(W * 0.87, HY(side, 0.18), W * 0.945, HY(side, 0.38));
        g.lineTo(W * 0.935, HY(side, 0.52));
        g.lineTo(W * 0.77, HY(side, 0.48));
        g.closePath();
        g.fill();
        /* Pilar kokpit tipis */
        g.strokeStyle = L.upper; g.lineWidth = 3.0;
        g.beginPath(); g.moveTo(W * 0.845, HY(side, 0.18)); g.lineTo(W * 0.84, HY(side, 0.50)); g.stroke();
        /* Jendela observasi dagu (chin glass) */
        g.fillStyle = '#0c1824';
        g.fillRect(W * 0.855, HY(side, 0.54), W * 0.065, 16);
        /* Glow instrumen kokpit malam (hijau-amber lembut) */
        e.fillStyle = '#75b8c8';
        e.fillRect(W * 0.79, HY(side, 0.28), W * 0.11, 28);

        /* 2 Jendela Kabin Penumpang Panoramik + bingkai pintu geser */
        g.fillStyle = '#0e1b2a';
        for (const [wx, ww] of [[0.59, 0.082], [0.685, 0.070]]) {
          g.beginPath();
          g.roundRect ? g.roundRect(W * wx, HY(side, 0.25), W * ww, 38, 6) : g.rect(W * wx, HY(side, 0.25), W * ww, 38);
          g.fill();
          e.fillStyle = '#ffd58e';
          e.fillRect(W * wx + 4, HY(side, 0.27), W * ww - 8, 30);
        }
        /* Garis pintu geser & panel akses mesin */
        g.strokeStyle = 'rgba(20,30,42,0.45)'; g.lineWidth = 1.6;
        g.strokeRect(W * 0.575, HY(side, 0.20), W * 0.19, 68);
        g.beginPath(); g.moveTo(W * 0.49, HY(side, 0.32)); g.lineTo(W * 0.575, HY(side, 0.32)); g.stroke();

        /* Marking tail boom & REAL OFFICIAL AGENCY EMBLEMS (POLRI / BASARNAS / PELITA AIR!) */
        if (brandIm) {
          if (li === 0) drawAvCell(g, brandIm, 2, 2, W * 0.45, HY(side, 0.22), 62, 54, mir);
          else if (li === 1) drawAvCell(g, brandIm, 3, 2, W * 0.45, HY(side, 0.22), 62, 54, mir);
          else drawAvCell(g, brandIm, 1, 2, W * 0.42, HY(side, 0.22), 116, 46, mir);
        }
        g.save();
        g.translate(W * 0.28, HY(side, 0.36));
        if (mir) g.scale(-1, 1);
        g.font = '900 20px "Helvetica Neue", Arial, sans-serif';
        g.fillStyle = li === 1 ? '#ffffff' : '#162844';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(li === 0 ? 'POLISI UDARA' : li === 1 ? 'BASARNAS · SAR' : 'PELITA AIR', 0, 0);
        g.restore();
      }

      /* Swatch komponen (baris bawah y = 428..512):
         0 doghouse, 1 fin, 2 finTip, 3 skid, 4 exhaust metal, 5 intake/gimbal dark, 6 fenestron shroud, 7 highlight */
      [L.doghouse, L.fin, L.finTip, L.skid, '#646c76', '#151920', L.lower, L.gold].forEach((c, k) => {
        g.fillStyle = c;
        g.fillRect(k * 128, 428, 128, 84);
      });
      g.restore(); e.restore();
    });
    };

    paintAllHelis(_avBrandImg);
    const mk = (c, srgb) => {
      const t = new THREE.CanvasTexture(c);
      t.flipY = false;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      t.needsUpdate = true;
      return t;
    };
    const outHTex = { map: mk(cv, true), emi: mk(ce, true) };
    _avBrandCbs.push(im => { paintAllHelis(im); outHTex.map.needsUpdate = true; outHTex.emi.needsUpdate = true; });
    return outHTex;
  })();

  /* Geometri Helikopter Twin-Turbine Sculpted (NO sausage capsule, NO floating skids, NO Lego boxes!) */
  const heliGeo = (() => {
    const parts = [];
    const fin = (geo, uvFn) => {
      const n = geo.index ? geo.toNonIndexed() : geo;
      n.deleteAttribute('uv');
      const P = n.attributes.position, uv = new Float32Array(P.count * 2);
      for (let t = 0; t < P.count; t += 3) {
        const cz = (P.getZ(t) + P.getZ(t + 1) + P.getZ(t + 2)) / 3;
        for (let k = 0; k < 3; k++) {
          const r = uvFn(P.getX(t + k), P.getY(t + k), P.getZ(t + k), cz);
          uv[(t + k) * 2] = r[0];
          uv[(t + k) * 2 + 1] = r[1];
        }
      }
      n.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      n.computeVertexNormals();
      parts.push(n);
    };
    const SW = k => () => [(k * 128 + 64) / 1024, 470 / 512];

    /* 1) Multi-Station Lofted Fuselage + Tapered Aerodynamic Tail Boom (-7.35 .. +3.65 m) */
    const stations = [
      [-7.35,  0.56, 0.24, 0.18, 0.18, 0.0],
      [-5.20,  0.48, 0.30, 0.22, 0.26, 0.0],
      [-3.15,  0.38, 0.42, 0.28, 0.40, 0.2],
      [-2.35,  0.22, 0.82, 0.44, 0.72, 0.45],
      [-1.40,  0.08, 1.06, 0.72, 1.06, 0.65],
      [ 0.15,  0.05, 1.12, 0.78, 1.14, 0.72],
      [ 1.45,  0.02, 1.04, 0.74, 1.08, 0.65],
      [ 2.45, -0.08, 0.70, 0.56, 0.86, 0.45],
      [ 3.18, -0.18, 0.36, 0.32, 0.48, 0.20],
      [ 3.55, -0.22, 0.12, 0.12, 0.16, 0.0],
      [ 3.66, -0.23, 0.01, 0.01, 0.01, 0.0]
    ];
    const hull = loftHull(stations, 22);
    fin(hull, (x, y, z, cz) => {
      const u = Math.min(0.998, Math.max(0.002, (x + 7.45) / 11.2));
      const yRef = x < -2.3 ? THREE.MathUtils.lerp(0.56, 0.22, Math.max(0, Math.min(1, (x + 7.35) / 5.0))) : 0.02;
      const th = Math.atan2(Math.abs(z), y - yRef) / Math.PI;
      const side = cz >= 0 ? 0 : 1;
      return [u, (side * 210 + 4 + th * 202) / 512];
    });

    /* 2) Upper Twin-Turbine Engine Doghouse + Intake Scoops + Twin Exhausts + Mast Fairing */
    fin(loftHull([
      [-2.35, 0.96, 0.38, 0.14, 0.42, 0.5],
      [-1.55, 1.16, 0.46, 0.22, 0.76, 0.6],
      [ 0.45, 1.18, 0.44, 0.22, 0.78, 0.6],
      [ 1.12, 1.06, 0.26, 0.14, 0.56, 0.4],
      [ 1.38, 0.96, 0.05, 0.04, 0.18, 0.0]
    ], 14), SW(0));
    /* Twin forward turbine air intakes + rear angled metallic exhaust nozzles */
    for (const sd of [-1, 1]) {
      fin(new THREE.CylinderGeometry(0.18, 0.22, 0.45, 10).rotateZ(Math.PI / 2).translate(1.02, 1.24, sd * 0.40), SW(5));
      fin(new THREE.CylinderGeometry(0.15, 0.19, 0.78, 10).rotateZ(Math.PI / 2).rotateY(sd * 0.18).translate(-2.35, 1.24, sd * 0.36), SW(4));
    }
    /* Dorsal tail-rotor driveshaft spine fairing */
    fin(new THREE.BoxGeometry(4.4, 0.14, 0.16).translate(-4.6, 0.80, 0), SW(0));
    /* Main Rotor Mast Fairing Collar */
    fin(new THREE.CylinderGeometry(0.22, 0.34, 0.42, 12).translate(0, 1.66, 0), SW(4));

    /* 3) Empennage: NACA Airfoil Horizontal Stabilizer + Endplate Fins + Swept Vertical Fin + Shrouded Fenestron Duct! */
    for (const sd of [-1, 1]) {
      const hSt = [[-5.02, -5.88, 0.54, sd * 0.16, 0.14, 0], [-5.40, -6.14, 0.56, sd * 1.34, 0.09, 0]];
      fin(airfoilLoft(sd > 0 ? hSt : hSt.slice().reverse(), 'z', 8), SW(1));
      fin(airfoilLoft([[-5.35, -6.15, 0.98, sd * 1.34, 0.08, 0], [-5.45, -6.05, 0.14, sd * 1.34, 0.08, 0]], 'y', 6), SW(2));
    }
    fin(new THREE.TorusGeometry(0.60, 0.15, 10, 22).translate(-7.35, 1.15, 0), SW(6));
    fin(airfoilLoft([[-6.84, -7.86, 1.50, 0, 0.18, 0], [-7.42, -8.28, 2.52, 0, 0.12, 0]], 'y', 8), SW(2));
    fin(airfoilLoft([[-6.86, -7.56, 0.62, 0, 0.15, 0], [-7.28, -7.78, -0.24, 0, 0.10, 0]], 'y', 8), SW(1));
    fin(new THREE.CylinderGeometry(0.16, 0.16, 0.32, 10).rotateX(Math.PI / 2).translate(-7.35, 1.15, 0), SW(4));
    fin(strutBetween([0.10, 0.96, 0.84], [0.10, 1.18, 1.44], 0.042, 0.036, 8), SW(4));
    fin(new THREE.CylinderGeometry(0.12, 0.12, 0.42, 10).rotateZ(Math.PI / 2).translate(0.10, 1.16, 1.38), SW(5));

    /* 4) Welded Tubular Landing Skid Gear (4 Cross-Struts + Curved Front Ski Tips + Boarding Steps!) */
    for (const sd of [-1, 1]) {
      /* Horizontal tubular skid runner */
      fin(new THREE.CylinderGeometry(0.068, 0.068, 4.35, 10).rotateZ(Math.PI / 2).translate(0.45, -1.36, sd * 1.12), SW(3));
      /* Upturned curved front ski tip */
      fin(strutBetween([2.60, -1.36, sd * 1.12], [3.08, -1.04, sd * 1.12], 0.066, 0.052, 8), SW(3));
      /* Rear rounded endcap */
      fin(new THREE.SphereGeometry(0.068, 6, 5).translate(-1.72, -1.36, sd * 1.12), SW(3));
      /* Front & rear welded diagonal tubular cross-struts connecting belly directly to skids! */
      fin(strutBetween([ 1.25, -0.66, sd * 0.56], [ 1.45, -1.36, sd * 1.12], 0.062, 0.062, 8), SW(3));
      fin(strutBetween([-0.95, -0.64, sd * 0.56], [-1.05, -1.36, sd * 1.12], 0.062, 0.062, 8), SW(3));
      /* Side cabin boarding step rail */
      fin(new THREE.BoxGeometry(1.75, 0.045, 0.18).translate(0.15, -1.05, sd * 1.02), SW(4));
    }

    /* 5) Under-Nose FLIR / Searchlight Gimbal Turret Pod + Wire-Strike Cutters + Antennas */
    fin(new THREE.CylinderGeometry(0.12, 0.16, 0.22, 8).translate(2.55, -0.64, 0), SW(5));
    fin(new THREE.SphereGeometry(0.24, 12, 10).translate(2.55, -0.82, 0), SW(5)); /* gimbal turret */
    fin(new THREE.CylinderGeometry(0.13, 0.13, 0.14, 10).rotateZ(Math.PI / 2 - 0.45).translate(2.74, -0.88, 0), SW(4)); /* optical lens housing */
    /* Upper & lower wire-strike cutters */
    fin(new THREE.BoxGeometry(0.45, 0.36, 0.035).rotateZ(-0.45).translate(1.82, 1.12, 0), SW(5));
    fin(new THREE.BoxGeometry(0.42, 0.32, 0.035).rotateZ(0.45).translate(2.10, -0.78, 0), SW(5));
    /* Dorsal & tail VHF antennas */
    fin(new THREE.BoxGeometry(0.28, 0.42, 0.03).rotateZ(-0.28).translate(-3.4, 0.96, 0), SW(5));

    return mergeGeometries(parts);
  })();

  const heliMat = patch(new THREE.MeshStandardMaterial({
    map: HELI_TEX.map, emissiveMap: HELI_TEX.emi, emissive: 0xffffff, emissiveIntensity: 0,
    roughness: 0.24, metalness: 0.28, transparent: false, depthWrite: true, clippingPlanes: SLAB_CLIP
  }), 'heli', sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aHLiv;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n vMapUv.y = (vMapUv.y + aHLiv) / ${HELI_LIV.length.toFixed(1)}; vEmissiveMapUv.y = (vEmissiveMapUv.y + aHLiv) / ${HELI_LIV.length.toFixed(1)};`);
  });
  heliMat.userData.hasArchPBR = true;

  /* 2B) MAIN ROTOR ASSEMBLY: Solid PBR Titanium Hub + Swashplate + 4 Articulated Tapered Airfoil Carbon Blades (2.5° coning + yellow safety tips!) */
  const heliRotorGeo = (() => {
    const gs = [];
    const addG = (g, col) => {
      g.deleteAttribute('uv');
      const n = g.index ? g.toNonIndexed() : g;
      if (!n.attributes.normal) n.computeVertexNormals();
      colorize(n, () => col);
      gs.push(n);
    };
    /* Central steel rotor shaft + swashplate + aerodynamic beanie hub cap */
    addG(new THREE.CylinderGeometry(0.11, 0.13, 0.42, 10).translate(0, -0.14, 0), [0.34, 0.37, 0.42]);
    addG(new THREE.CylinderGeometry(0.32, 0.36, 0.09, 12).translate(0, -0.08, 0), [0.22, 0.25, 0.30]);
    addG(new THREE.CylinderGeometry(0.26, 0.38, 0.18, 12).translate(0, 0.08, 0), [0.16, 0.18, 0.22]);
    addG(new THREE.SphereGeometry(0.26, 10, 6).scale(1, 0.45, 1).translate(0, 0.17, 0), [0.18, 0.20, 0.24]);
    /* 4 Articulated Tapered Carbon Airfoil Blades with 2.5° upward lift coning + pitch-link rods + high-vis tips */
    const cone = 0.044;
    for (let b = 0; b < 4; b++) {
      const ang = (b / 4) * Math.PI * 2;
      const rotBlade = g => g.rotateZ(cone).rotateY(ang);
      addG(rotBlade(strutBetween([0.28, -0.06, 0.10], [0.48, 0.05, 0.10], 0.022, 0.022, 6)), [0.68, 0.72, 0.78]);
      addG(rotBlade(new THREE.CylinderGeometry(0.058, 0.064, 0.76, 8).rotateZ(Math.PI / 2).translate(0.56, 0.03, 0)), [0.28, 0.31, 0.36]);
      addG(rotBlade(airfoilLoft([[0.15, -0.15, 0.03, 0.90, 0.075, 0.18], [0.11, -0.11, 0.03, 4.92, 0.055, 0.16]], 'z', 8).rotateY(Math.PI * 0.5)), [0.11, 0.12, 0.15]);
      addG(rotBlade(airfoilLoft([[0.11, -0.11, 0.03, 4.92, 0.055, 0.15], [0.105, -0.105, 0.03, 5.14, 0.050, 0.14]], 'z', 8).rotateY(Math.PI * 0.5)), [0.95, 0.96, 0.98]);
      addG(rotBlade(airfoilLoft([[0.105, -0.105, 0.03, 5.14, 0.050, 0.14], [0.095, -0.070, 0.03, 5.58, 0.040, 0.10]], 'z', 8).rotateY(Math.PI * 0.5)), [0.96, 0.78, 0.12]);
    }
    return mergeGeometries(gs);
  })();
  const heliRotorMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.36, metalness: 0.42, clippingPlanes: SLAB_CLIP
  });

  /* 2C) VOLUMETRIC MOTION-BLUR SPINNING ROTOR DISC (Coned Ring + Custom GLSL 4-Blade Blur & Tip Glint -> ZERO grey coin!) */
  const heliRotorDiscGeo = (() => {
    const g = new THREE.RingGeometry(0.45, 5.62, 48, 3);
    g.rotateX(-Math.PI / 2);
    const P = g.attributes.position;
    for (let k = 0; k < P.count; k++) {
      const r = Math.hypot(P.getX(k), P.getZ(k));
      P.setY(k, 0.04 + r * 0.044); /* matching 2.5° blade lift coning! */
    }
    g.computeVertexNormals();
    return g;
  })();
  const heliRotorDiscMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    clipping: true,
    clippingPlanes: SLAB_CLIP,
    uniforms: { uTime: U.uTime, uSunCol: U.uSunCol, uNight: U.uNight },
    vertexShader: `
      #include <clipping_planes_pars_vertex>
      varying vec3 vLPos;
      void main(){
        vLPos = position;
        vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
        #include <clipping_planes_vertex>
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      #include <clipping_planes_pars_fragment>
      uniform float uTime, uNight;
      uniform vec3 uSunCol;
      varying vec3 vLPos;
      void main(){
        #include <clipping_planes_fragment>
        float r = length(vLPos.xz) / 5.62;
        if (r < 0.08 || r > 1.0) discard;
        float ang = atan(vLPos.z, vLPos.x);
        float innerCut = smoothstep(0.08, 0.22, r);
        float outerFeather = smoothstep(1.0, 0.87, r);
        /* 4-blade swept rotational motion blur + concentric golden high-vis tip path ring! */
        float streak = 0.38 + 0.62 * pow(0.5 + 0.5 * cos(ang * 4.0 - uTime * 38.0), 2.4);
        float tipBand = smoothstep(0.84, 0.92, r) * smoothstep(1.0, 0.93, r);
        float radialW = mix(0.28, 0.16, r) * streak + tipBand * 0.22;
        float a = radialW * innerCut * outerFeather * mix(0.85, 0.52, uNight);
        if (a < 0.008) discard;
        /* Glint halus dari matahari / cahaya bulan saat bilah menyapu */
        float glint = pow(0.5 + 0.5 * cos(ang * 2.0 - 0.7), 4.0) * (0.28 + 0.35 * (1.0 - uNight));
        vec3 baseC = mix(vec3(0.14, 0.16, 0.20), vec3(0.95, 0.82, 0.28), tipBand * 0.78);
        vec3 col = baseC * mix(0.95, 0.32, uNight) + uSunCol * glint * (1.0 - uNight * 0.75);
        gl_FragColor = vec4(col, a);
      }
    `
  });

  /* 2D) SPINNING 6-BLADE SHROUDED FENESTRON TAIL ROTOR (dipasang presisi di dalam duct ekor!) */
  const heliTailRotorGeo = (() => {
    const gs = [];
    const addG = (g, col) => {
      g.deleteAttribute('uv');
      const n = g.index ? g.toNonIndexed() : g;
      if (!n.attributes.normal) n.computeVertexNormals();
      colorize(n, () => col);
      gs.push(n);
    };
    addG(new THREE.CylinderGeometry(0.10, 0.10, 0.14, 8).rotateX(Math.PI / 2), [0.32, 0.35, 0.40]);
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * Math.PI * 2;
      addG(new THREE.BoxGeometry(0.06, 0.48, 0.025).translate(0, 0.24, 0).rotateZ(a), b % 2 ? [0.16, 0.18, 0.22] : [0.85, 0.72, 0.18]);
    }
    return mergeGeometries(gs);
  })();

  /* 2E) VOLUMETRIC NIGHT-ONLY HELICOPTER SEARCHLIGHT CONE (0% DI SIANG & SORE, HANYA MENYALA MALAM!) */
  const heliBeamGeo = new THREE.ConeGeometry(18, 138, 18, 1, true)
    .translate(0, -69, 0)
    .rotateZ(0.46); /* mengarah ke depan-bawah ~26° dari turret FLIR di bawah hidung! */
  const heliBeamMat = mkVolBeamMat({ tint: [0.92, 0.96, 1.06], strength: 0.30, noiseScale: 5.0, edgePow: 1.75 });

  const _MON_C = toXZ(106.82714, -6.17539), _HI_C = toXZ(106.82300, -6.19498);
  const _SCBD_C = toXZ(106.80780, -6.22620), _GBK_C = toXZ(106.80263, -6.21831), _BLOKM_C = toXZ(106.79880, -6.24350);
  const AIR_HELIS = [
    { cx: (_MON_C[0] + _HI_C[0]) * 0.5, cz: (_MON_C[1] + _HI_C[1]) * 0.5, rx: 540, rz: 980, y: 156, w: 0.044, ph: 0.4, liv: 0, heliType: 0 }, /* Patroli Monas · Thamrin · HI (H145 POLRI Polisi Udara) */
    { cx: _MON_C[0] - 360, cz: _MON_C[1] + 200, rx: 720, rz: 620, y: 194, w: -0.034, ph: 3.1, liv: 1, heliType: 1 },                          /* Patroli SAR JakBar · Tanah Abang (BASARNAS Orange SAR) */
    { cx: (_SCBD_C[0] + _GBK_C[0]) * 0.5, cz: (_GBK_C[1] + _BLOKM_C[1]) * 0.5, rx: 680, rz: 1220, y: 176, w: 0.038, ph: 1.85, liv: 2, heliType: 2 } /* Koridor SCBD · GBK · Senayan · Blok M (Pelita Air VIP) */
  ];

  const heliMesh = new THREE.InstancedMesh(heliGeo, heliMat, AIR_HELIS.length);
  const heliLivAttr = new THREE.InstancedBufferAttribute(new Float32Array(AIR_HELIS.map(h => h.liv)), 1);
  heliMesh.geometry.setAttribute('aHLiv', heliLivAttr);
  const heliRotorMesh = new THREE.InstancedMesh(heliRotorGeo, heliRotorMat, AIR_HELIS.length);
  const heliRotorDiscMesh = new THREE.InstancedMesh(heliRotorDiscGeo, heliRotorDiscMat, AIR_HELIS.length);
  const heliTailRotorMesh = new THREE.InstancedMesh(heliTailRotorGeo, heliRotorMat, AIR_HELIS.length);
  const heliBeamMesh = new THREE.InstancedMesh(heliBeamGeo, heliBeamMat, AIR_HELIS.length);

  for (const m of [heliMesh, heliRotorMesh, heliRotorDiscMesh, heliTailRotorMesh, heliBeamMesh]) {
    m.frustumCulled = false;
    m.layers.set(1);
    scene.add(m);
  }
  heliMesh.castShadow = true; heliMesh.receiveShadow = true; heliMesh.userData.dyn = true;
  heliRotorMesh.castShadow = true; heliRotorMesh.userData.dyn = true;
  heliRotorDiscMesh.renderOrder = 2;
  heliBeamMesh.renderOrder = 3;

  /* ================================================================
     3. VOLUMETRIC NIGHT AVIATION HALOS & STROBES (1 INSTANCED DRAW CALL)
     Menangani nav merah/hijau, double-flash strobe putih, anti-collision
     beacon merah, & starburst lensa landing/searchlight — KHUSUS MALAM!
     ================================================================ */
  const JET_HALO_NODES = [
    /* [lx, ly, lz, r, g, b, size, kind] — kind: 0=steady nav, 1=double strobe, 2=red beacon, 3=landing starburst */
    [-8.2,  0.42, -17.45, 1.00, 0.14, 0.08, 12.5, 0], /* Port Red Nav */
    [-8.2,  0.42,  17.45, 0.10, 1.00, 0.40, 12.5, 0], /* Starboard Green Nav */
    [-8.6,  0.48, -17.55, 1.00, 0.98, 0.95, 22.0, 1], /* Port White Strobe */
    [-8.6,  0.48,  17.55, 1.00, 0.98, 0.95, 22.0, 1], /* Starboard White Strobe */
    [-19.3, 1.50,   0.00, 1.00, 0.98, 0.95, 17.5, 1], /* Tail White Strobe */
    [-1.5,  2.22,   0.00, 1.00, 0.10, 0.08, 16.0, 2], /* Dorsal Red Beacon */
    [-1.5, -2.12,   0.00, 1.00, 0.10, 0.08, 16.0, 2], /* Ventral Red Beacon */
    [ 3.0, -0.95,  -3.20, 1.00, 0.95, 0.84, 18.0, 3], /* Left Landing Starburst */
    [ 3.0, -0.95,   3.20, 1.00, 0.95, 0.84, 18.0, 3]  /* Right Landing Starburst */
  ];
  const HELI_HALO_NODES = [
    [-0.4,  0.12, -1.24, 1.00, 0.14, 0.08,  7.5, 0], /* Port Red Nav */
    [-0.4,  0.12,  1.24, 0.10, 1.00, 0.40,  7.5, 0], /* Starboard Green Nav */
    [-7.55, 2.52,  0.00, 1.00, 0.10, 0.08, 11.5, 2], /* Tail Fin Dorsal Beacon */
    [-8.05, 1.15,  0.00, 1.00, 0.98, 0.95, 10.5, 1], /* Tail White Strobe */
    [ 2.70,-0.88,  0.00, 0.94, 0.97, 1.00, 14.0, 3]  /* Nose Gimbal Xenon Flare */
  ];
  const HALO_MAX = AIR_JETS.length * JET_HALO_NODES.length + AIR_HELIS.length * HELI_HALO_NODES.length;
  const airHaloGeo = new THREE.InstancedBufferGeometry();
  airHaloGeo.copy(new THREE.PlaneGeometry(1, 1));
  const haloPosArr = new Float32Array(HALO_MAX * 3);
  const haloColArr = new Float32Array(HALO_MAX * 4); /* r, g, b, intensity */
  const haloSizeArr = new Float32Array(HALO_MAX * 2); /* size, flareStreak */
  const haloPosAttr = new THREE.InstancedBufferAttribute(haloPosArr, 3).setUsage(THREE.DynamicDrawUsage);
  const haloColAttr = new THREE.InstancedBufferAttribute(haloColArr, 4).setUsage(THREE.DynamicDrawUsage);
  const haloSizeAttr = new THREE.InstancedBufferAttribute(haloSizeArr, 2).setUsage(THREE.DynamicDrawUsage);
  airHaloGeo.setAttribute('aHPos', haloPosAttr);
  airHaloGeo.setAttribute('aHCol', haloColAttr);
  airHaloGeo.setAttribute('aHSize', haloSizeAttr);
  airHaloGeo.instanceCount = HALO_MAX;

  const airHaloMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    clipping: true,
    clippingPlanes: SLAB_CLIP,
    uniforms: { uNight: U.uNight, uZoom: U.uZoom },
    vertexShader: `
      #include <clipping_planes_pars_vertex>
      attribute vec3 aHPos;
      attribute vec4 aHCol;
      attribute vec2 aHSize;
      uniform float uZoom;
      varying vec2 vUv;
      varying vec4 vCol;
      varying float vStreak;
      void main(){
        vUv = uv;
        vCol = aHCol;
        vStreak = aHSize.y;
        if (aHCol.w < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        /* Ukuran adaptif zoom -> terbaca tajam di 500 m maupun 100 m tanpa terlalu bengkak */
        float sz = aHSize.x * mix(1.55, 0.88, smoothstep(0.35, 2.6, uZoom));
        vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = aHPos + (camR * position.x + camU * position.y) * sz;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        #include <clipping_planes_vertex>
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      #include <clipping_planes_pars_fragment>
      varying vec2 vUv;
      varying vec4 vCol;
      varying float vStreak;
      void main(){
        #include <clipping_planes_fragment>
        if (vCol.w < 0.01) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float core = exp(-r * r * 18.0);
        float glow = exp(-r * r * 3.8) * 0.82;
        float corona = pow(max(1.0 - r, 0.0), 2.2) * 0.44;
        /* Subtle horizontal anamorphic streak untuk strobo & landing flare */
        float streak = exp(-abs(p.y) * 11.0) * exp(-abs(p.x) * 2.0) * vStreak * 0.90;
        float k = (core * 2.8 + glow + corona + streak) * vCol.w;
        if (k < 0.005) discard;
        vec3 c = mix(vCol.rgb, vec3(1.0), core * 0.50) * k;
        gl_FragColor = vec4(c, clamp(k, 0.0, 1.0));
      }
    `
  });
  const airHaloMesh = new THREE.Mesh(airHaloGeo, airHaloMat);
  airHaloMesh.frustumCulled = false; airHaloMesh.layers.set(1); airHaloMesh.renderOrder = 4;
  scene.add(airHaloMesh);

  const AVIATION_MESHES = [
    airJetMesh, airJetLights, jetBeamMesh, contrailMesh,
    heliMesh, heliRotorMesh, heliRotorDiscMesh, heliTailRotorMesh, heliBeamMesh,
    airHaloMesh
  ];

  /* -------------------- STEP PER-FRAME -------------------- */
  const _airM = new THREE.Matrix4(), _airQ = new THREE.Quaternion(), _airQ2 = new THREE.Quaternion(), _airQ3 = new THREE.Quaternion();
  const _airP = new THREE.Vector3(), _airS = new THREE.Vector3(), _tmpL = new THREE.Vector3(), _tmpQ = new THREE.Quaternion();

  function stepAviation(dt, t) {
    const { CAM, ENV, RAIN_CELLS } = ctx;
    const inCel = U.uCel.value > 0.35;
    /* KHUSUS MALAM/SENJA: 0.0 mutlak di siang & sore hari (06:00..17:45) */
    const nightVis = THREE.MathUtils.smoothstep(U.uNight.value, 0.24, 0.72);
    const minX = SX0 - 45, maxX = SX1 + 45;
    const minZ = SZ0 - 45, maxZ = SZ1 + 45;
    const zz = CAM.cur.zoom;
    const hasAnyRain = (ENV.anyRain || 0) > 0.04;
    let hi = 0;

    /* 1. PESAWAT KOMERSIAL (5 MASKAPAI NUSANTARA) + VOLUMETRIC NIGHT LANDING CONES & STROBES */
    for (let i = 0; i < AIR_JETS.length; i++) {
      const j = AIR_JETS[i];
      let tx = Math.cos(j.ang), tz = Math.sin(j.ang);
      let steer = 0;
      if (hasAnyRain) {
        for (let c = 0; c < 8; c++) {
          const rc = U.uRainCell.value[c], rObj = RAIN_CELLS[c];
          if (rc.w < 0.35 || !(rObj && (rObj.stK > 0.22 || ENV.wxMode === 3))) continue;
          const dx = rc.x - j.x, dz = rc.y - j.z, dist = Math.hypot(dx, dz), avoidR = rc.z * 2.15 + 90;
          if (dist < avoidR && dist > 1) {
            const fwd = (dx * tx + dz * tz) / dist;
            if (fwd > -0.15) {
              const cross = tx * dz - tz * dx;
              const urg = (1 - dist / avoidR) * Math.min(1.2, rc.w);
              steer += (cross >= 0 ? -1 : 1) * urg * 0.58;
            }
          }
        }
      }
      let dAng = (j.baseAng ?? j.ang) - j.ang;
      dAng -= Math.round(dAng / 6.283185) * 6.283185;
      const turnRate = THREE.MathUtils.clamp(steer + dAng * 0.32, -0.14, 0.14);
      j.ang += turnRate * dt;
      tx = Math.cos(j.ang); tz = Math.sin(j.ang);
      const locR = hasAnyRain ? rainAtSafe(j.x, j.z) : 0;
      const spdEff = j.v * (1 - 0.14 * Math.min(1, locR));
      const prevX = j.x, prevZ = j.z, prevCL = j.cl, prevYaw = Math.atan2(-tz, tx);
      j.x += tx * spdEff * dt; j.z += tz * spdEff * dt;
      let wr = false;
      if (j.x > maxX) { j.x = minX; wr = true; } else if (j.x < minX) { j.x = maxX; wr = true; }
      if (j.z > maxZ) { j.z = minZ; wr = true; } else if (j.z < minZ) { j.z = maxZ; wr = true; }
      if (wr) {
        /* Lepaskan jejak contrail lama ke LINGER_TRAILS agar tetap melayang & buyar pelan tertiup angin di langit (TIDAK ikut hilang!) */
        if (prevCL > 35) {
          const lt = LINGER_TRAILS[_lingerCursor++ % LINGER_N];
          lt.active = true;
          lt.cx = prevX - tx * (prevCL * 0.5 + 14);
          lt.y = j.y - 1.5;
          lt.cz = prevZ - tz * (prevCL * 0.5 + 14);
          lt.yaw = prevYaw;
          lt.len = prevCL;
          lt.w = 24;
          lt.age = 0;
          lt.maxAge = 24;
        }
        j.ang = j.baseAng ?? j.ang;
        j.bank = 0;
      }
      const maxCL = Math.max(85, 620 * (1 - Math.min(0.86, locR * 0.78 + (ENV.stormT || 0) * 0.38)));
      j.cl = wr ? 0 : (j.cl < maxCL ? Math.min(maxCL, j.cl + spdEff * dt) : Math.max(maxCL, j.cl - spdEff * 1.45 * dt));
      const turbRoll = locR > 0.16 ? Math.sin(t * 2.8 + i * 3.1) * 0.04 * Math.min(1, locR) : 0;
      const turbY = locR > 0.16 ? Math.sin(t * 2.1 + i * 2.3) * 0.55 * Math.min(1, locR) : 0;
      const tgtBank = THREE.MathUtils.clamp(-turnRate * 0.85, -0.26, 0.26) + turbRoll;
      j.bank = (j.bank || 0) + (tgtBank - (j.bank || 0)) * Math.min(1, dt * 4.5);

      const yaw = Math.atan2(-tz, tx);
      _airQ.setFromAxisAngle(_pedY, yaw);
      _airQ2.setFromAxisAngle(_xA, j.bank);
      _airQ3.copy(_airQ).multiply(_airQ2);
      const jy = j.y + turbY;
      _airM.compose(_airP.set(j.x, jy, j.z), _airQ3, _airS.setScalar(1));
      airJetMesh.setMatrixAt(i, _airM);
      airJetLights.setMatrixAt(i, _airM);

      /* 100% SOLID OPAQUE dari full-map sampai zoom detail (<= 7.5x) agar livery, sayap, & mesin tajam tanpa pernah transparan!
         Fade lembut baru mulai jauh di street micro-zoom (7.5x -> 16.0x) dan di tepi luar batas slab (6..65 m). */
      const dSlab = Math.min(j.x - SX0, SX1 - j.x, j.z - SZ0, SZ1 - j.z);
      const edgeVis = THREE.MathUtils.smoothstep(dSlab, 6, 65);
      _jetNdc.set(j.x, j.y, j.z).project(ctx.state.cam);
      const dC = Math.hypot(_jetNdc.x, _jetNdc.y);
      const zk = THREE.MathUtils.smoothstep(zz, 12.5, 22.0);
      const centerObstruct = 1.0 - THREE.MathUtils.smoothstep(dC, 0.25, 0.95);
      const zoomVis = 1.0 - zk * (0.72 + 0.28 * centerObstruct);
      j.fade += (zoomVis - j.fade) * Math.min(1, dt * (zoomVis > j.fade ? 18.0 : 4.5));
      if (j.fade > 0.992 && zoomVis >= 0.999) j.fade = 1.0;
      const visFade = j.fade * edgeVis;
      j.visFade = visFade;
      airJetFade.array[i] = visFade;

      /* Twin Volumetric Landing Light Cones (wing roots ±3.2 m, ikut fade mulus di tepi slab!) */
      if (nightVis > 0.005) {
        for (let s = 0; s < 2; s++) {
          const sd = s === 0 ? -1 : 1;
          _tmpL.set(3.0, -0.95, sd * 3.2).applyQuaternion(_airQ3).add(_airP.set(j.x, jy, j.z));
          _airM.compose(_tmpL, _airQ3, _airS.setScalar(visFade));
          jetBeamMesh.setMatrixAt(i * 2 + s, _airM);
        }
      }

      /* Ritme Airbus/Boeing Double-Flash Strobe + Anti-Collision Beacon (KHUSUS MALAM, ikut edgeVis!) */
      const stCy = (t + j.phase) % 1.38;
      const doubleStrobe = (stCy < 0.075 || (stCy > 0.15 && stCy < 0.225)) ? 1.0 : 0.0;
      const bcCy = (t * 0.92 + j.phase * 0.7) % 1.0;
      const beaconPulse = Math.pow(Math.max(0, 1.0 - Math.abs(bcCy - 0.14) / 0.14), 1.8);
      for (let n = 0; n < JET_HALO_NODES.length; n++) {
        const nd = JET_HALO_NODES[n];
        _tmpL.set(nd[0], nd[1], nd[2]).applyQuaternion(_airQ3);
        const o3 = hi * 3, o4 = hi * 4, o2 = hi * 2;
        haloPosArr[o3] = j.x + _tmpL.x;
        haloPosArr[o3 + 1] = jy + _tmpL.y;
        haloPosArr[o3 + 2] = j.z + _tmpL.z;
        let inten = 0, streak = 0;
        if (nightVis > 0.005 && visFade > 0.02) {
          if (nd[7] === 0) inten = 1.95 * nightVis * visFade;
          else if (nd[7] === 1) { inten = (0.20 + 3.40 * doubleStrobe) * nightVis * visFade; streak = 0.25 + doubleStrobe * 1.15; }
          else if (nd[7] === 2) inten = (0.22 + 2.85 * beaconPulse) * nightVis * visFade;
          else { inten = 2.40 * nightVis * visFade; streak = 0.95; }
        }
        haloColArr[o4] = nd[3]; haloColArr[o4 + 1] = nd[4]; haloColArr[o4 + 2] = nd[5]; haloColArr[o4 + 3] = inten;
        haloSizeArr[o2] = nd[6]; haloSizeArr[o2 + 1] = streak;
        hi++;
      }

      /* Active Contrail stabil (Layer 5 post-TAA) */
      const cLen = Math.max(1, j.cl);
      _airM.compose(_airP.set(j.x - tx * (cLen * 0.5 + 14), j.y - 1.5, j.z - tz * (cLen * 0.5 + 14)), _airQ, _airS.set(cLen, 1, 24));
      contrailMesh.setMatrixAt(i, _airM);
      contrailAttr.array[i * 2] = j.cl > 2 ? 1.0 : 0.0;
      contrailAttr.array[i * 2 + 1] = 0.0;
    }
    /* Step Lingering Detached Contrails: melayang ikut arah angin, melebar & buyar lembut selama ~24 detik! */
    const wVec = U.uWind.value;
    for (let li = 0; li < LINGER_N; li++) {
      const lt = LINGER_TRAILS[li], idx = AIR_JETS.length + li;
      if (!lt.active) {
        contrailAttr.array[idx * 2] = 0;
        contrailAttr.array[idx * 2 + 1] = 1;
        continue;
      }
      lt.age += dt;
      const age01 = lt.age / lt.maxAge;
      if (age01 >= 1.0) {
        lt.active = false;
        contrailAttr.array[idx * 2] = 0;
        contrailAttr.array[idx * 2 + 1] = 1;
        continue;
      }
      lt.cx += wVec.x * 3.8 * dt;
      lt.cz += wVec.y * 3.8 * dt;
      const curW = lt.w + age01 * 42.0;
      _airQ.setFromAxisAngle(_pedY, lt.yaw);
      _airM.compose(_airP.set(lt.cx, lt.y, lt.cz), _airQ, _airS.set(lt.len, 1, curW));
      contrailMesh.setMatrixAt(idx, _airM);
      contrailAttr.array[idx * 2] = Math.pow(1.0 - age01, 1.35);
      contrailAttr.array[idx * 2 + 1] = age01;
    }
    airJetMesh.visible = airJetLights.visible = !inCel;
    jetBeamMesh.visible = !inCel && nightVis > 0.005;
    contrailMesh.visible = !inCel;
    airJetMesh.instanceMatrix.needsUpdate = true;
    airJetLights.instanceMatrix.needsUpdate = true;
    airJetFade.needsUpdate = true;
    if (jetBeamMesh.visible) jetBeamMesh.instanceMatrix.needsUpdate = true;
    contrailMesh.instanceMatrix.needsUpdate = true;
    contrailAttr.needsUpdate = true;
    /* Emissive kabin + lampu sorot logo ekor KHUSUS MALAM (0.0 mutlak di siang/sore!) */
    jetMat.emissiveIntensity = nightVis * 2.35;

    /* 2. HELIKOPTER TWIN-TURBINE + 4-BLADE & MOTION-BLUR ROTOR + FENESTRON + NIGHT SEARCHLIGHT */
    for (let i = 0; i < AIR_HELIS.length; i++) {
      const h = AIR_HELIS[i], a = t * h.w + h.ph;
      const hx = h.cx + Math.cos(a) * h.rx, hz = h.cz + Math.sin(a) * h.rz;
      const vx = -Math.sin(a) * h.rx * h.w, vz = Math.cos(a) * h.rz * h.w;
      const hRain = hasAnyRain ? rainAtSafe(hx, hz) : 0;
      const yaw = Math.atan2(-vz, vx);
      /* Forward cruise attitude: yaw + gentle bank into turn + natural -6.5° nose-down forward flight pitch! */
      _airQ.setFromAxisAngle(_pedY, yaw);
      _airQ2.setFromAxisAngle(_xA, Math.sign(h.w) * 0.13 + (hRain > 0.18 ? Math.sin(t * 5.2 + i) * 0.04 * Math.min(1, hRain) : 0));
      _airQ.multiply(_airQ2);
      _tmpQ.setFromAxisAngle(_zA, -0.11); /* -6.3° nose-down forward flight pitch! */
      _airQ.multiply(_tmpQ);

      const hy = h.y + Math.sin(t * 0.65 + h.ph) * 4.0 - Math.min(20, hRain * 18);
      h.x = hx; h.yCur = hy; h.z = hz;
      const hPos = _airP.set(hx, hy, hz);
      _airM.compose(hPos, _airQ, _airS.setScalar(1));
      heliMesh.setMatrixAt(i, _airM);

      /* Main Rotor + Motion-Blur Disc: 100% dikunci di koordinat lokal (0, 1.88, 0) via _airQ -> NOL lepas saat miring! */
      _tmpL.set(0, 1.88, 0).applyQuaternion(_airQ).add(hPos);
      _airQ2.setFromAxisAngle(_pedY, t * 24.0 + i * 1.7);
      _airM.compose(_tmpL, _airQ3.copy(_airQ).multiply(_airQ2), _airS.setScalar(1));
      heliRotorMesh.setMatrixAt(i, _airM);
      _airM.compose(_tmpL, _airQ, _airS.setScalar(1));
      heliRotorDiscMesh.setMatrixAt(i, _airM);

      /* Shrouded Fenestron Tail Rotor: 100% dikunci di dalam duct (-7.35, 1.15, 0) berputar sekitar sumbu Z lokal! */
      _tmpL.set(-7.35, 1.15, 0).applyQuaternion(_airQ).add(hPos);
      _airQ2.setFromAxisAngle(_zA, t * 68.0 + i * 2.3);
      _airM.compose(_tmpL, _airQ3.copy(_airQ).multiply(_airQ2), _airS.setScalar(1));
      heliTailRotorMesh.setMatrixAt(i, _airM);

      /* Night-Only Searchlight Cone dari turret FLIR bawah hidung (2.60, -0.84, 0) menyapu pelan kiri-kanan! */
      if (nightVis > 0.005) {
        _tmpL.set(2.60, -0.84, 0).applyQuaternion(_airQ).add(hPos);
        _airQ2.setFromAxisAngle(_xA, Math.sin(t * 0.48 + h.ph) * 0.24);
        _airM.compose(_tmpL, _airQ3.copy(_airQ).multiply(_airQ2), _airS.setScalar(1));
        heliBeamMesh.setMatrixAt(i, _airM);
      }

      /* Volumetric Night Halos untuk Helikopter (Port Red, Starboard Green, Tail Beacon, Strobe, Gimbal Flare) */
      const hStCy = (t * 1.1 + i * 0.6) % 1.0;
      const hStrobe = hStCy < 0.09 ? 1.0 : 0.0;
      const hBc = Math.pow(Math.max(0, 1.0 - Math.abs(((t * 0.85 + i * 0.5) % 1.0) - 0.16) / 0.16), 1.8);
      for (let n = 0; n < HELI_HALO_NODES.length; n++) {
        const nd = HELI_HALO_NODES[n];
        _tmpL.set(nd[0], nd[1], nd[2]).applyQuaternion(_airQ);
        const o3 = hi * 3, o4 = hi * 4, o2 = hi * 2;
        haloPosArr[o3] = hx + _tmpL.x;
        haloPosArr[o3 + 1] = hy + _tmpL.y;
        haloPosArr[o3 + 2] = hz + _tmpL.z;
        let inten = 0, streak = 0;
        if (nightVis > 0.005) {
          if (nd[7] === 0) inten = 0.88 * nightVis;
          else if (nd[7] === 1) { inten = (0.06 + 1.45 * hStrobe) * nightVis; streak = hStrobe * 0.80; }
          else if (nd[7] === 2) inten = (0.10 + 1.50 * hBc) * nightVis;
          else { inten = 1.35 * nightVis; streak = 0.85; }
        }
        haloColArr[o4] = nd[3]; haloColArr[o4 + 1] = nd[4]; haloColArr[o4 + 2] = nd[5]; haloColArr[o4 + 3] = inten;
        haloSizeArr[o2] = nd[6]; haloSizeArr[o2 + 1] = streak;
        hi++;
      }
    }

    heliMesh.visible = heliRotorMesh.visible = heliRotorDiscMesh.visible = heliTailRotorMesh.visible = !inCel;
    /* STRICTLY NIGHT-ONLY SEARCHLIGHT: 100% OFF di siang & sore (bahkan saat hujan!) */
    heliBeamMesh.visible = !inCel && nightVis > 0.005;
    heliMat.emissiveIntensity = nightVis * 1.15;
    heliMesh.instanceMatrix.needsUpdate = true;
    heliRotorMesh.instanceMatrix.needsUpdate = true;
    heliRotorDiscMesh.instanceMatrix.needsUpdate = true;
    heliTailRotorMesh.instanceMatrix.needsUpdate = true;
    if (heliBeamMesh.visible) heliBeamMesh.instanceMatrix.needsUpdate = true;

    airHaloMesh.visible = !inCel && nightVis > 0.005;
    if (airHaloMesh.visible) {
      haloPosAttr.needsUpdate = true;
      haloColAttr.needsUpdate = true;
      haloSizeAttr.needsUpdate = true;
    }

    /* Optional chase-cam inspect param (?avcam=heli0..1 | jet0..4 & avz=zoom) -> 0 overhead saat tidak dipakai */
    if (_avCam) {
      let ax = null, ay = 0, az = 0;
      if (_avCam.startsWith('heli')) {
        const hi0 = Math.max(0, Math.min(AIR_HELIS.length - 1, +_avCam.slice(4) || 0));
        const hh = AIR_HELIS[hi0];
        if (hh && hh.x != null) { ax = hh.x; ay = hh.yCur ?? hh.y; az = hh.z; }
      } else if (_avCam.startsWith('jet')) {
        const ji0 = Math.max(0, Math.min(AIR_JETS.length - 1, +_avCam.slice(3) || 0));
        const jj = AIR_JETS[ji0];
        if (jj) { ax = jj.x; ay = jj.y; az = jj.z; jj.fade = 1; airJetFade.array[ji0] = 1; airJetFade.needsUpdate = true; }
      }
      if (ax != null) {
        const cb = U.uCamBack.value;
        const k = ay / Math.max(cb.y, 0.1);
        CAM.cur.x = CAM.goal.x = ax - cb.x * k;
        CAM.cur.z = CAM.goal.z = az - cb.z * k;
        if (_avZoom > 0) CAM.cur.zoom = CAM.goal.zoom = _avZoom;
      }
    }
  }

  return {
    AIR_JETS,
    AIR_HELIS,
    AVIATION_MESHES,
    airJetMesh,
    airJetLights,
    jetBeamMesh,
    contrailMesh,
    heliMesh,
    heliRotorMesh,
    heliRotorDiscMesh,
    heliTailRotorMesh,
    heliBeamMesh,
    airHaloMesh,
    jetGeo,
    jetLightGeo,
    stepAviation
  };
}

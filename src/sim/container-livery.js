import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Jakarta 40ft ISO Shipping Container Livery System (1-draw-call InstancedMesh overlay)
 * 7 authentic real-world shipping lines cruising Tol Dalam Kota, Tol Merak, & Tanjung Priok corridors:
 *   Row 0: EVERGREEN    (#007A3D forest green + bold white EVERGREEN)
 *   Row 1: MAERSK       (#42B0D5 sky blue + 7-pointed star + MAERSK)
 *   Row 2: ONE          (#E6007E Ocean Network Express magenta + ONE)
 *   Row 3: MERATUS      (#003B73 Indonesian maritime navy + red chevron + MERATUS)
 *   Row 4: SPIL         (#C8232C Salam Pacific Indonesia Lines crimson + SPIL)
 *   Row 5: MSC          (#D69818 ochre-gold + black MSC emblem)
 *   Row 6: HAPAG-LLOYD  (#EA5E12 maritime orange + navy/white stripe + Hapag-Lloyd)
 */

const N_ROWS = 7;
const AW = 2048;
const ROW_H = 256;
const AH = ROW_H * N_ROWS;

export const CONTAINER_PALETTE = [
  new THREE.Color('#007A3D'), // 0: EVERGREEN
  new THREE.Color('#42B0D5'), // 1: MAERSK
  new THREE.Color('#D81478'), // 2: ONE (Ocean Network Express)
  new THREE.Color('#0D3E78'), // 3: MERATUS
  new THREE.Color('#C4242C'), // 4: SPIL
  new THREE.Color('#D4941A'), // 5: MSC
  new THREE.Color('#E55D14'), // 6: HAPAG-LLOYD
];

export const TRACTOR_CAB_PALETTE = [
  new THREE.Color('#137A3C'), // Hino 500 Signature Green
  new THREE.Color('#148040'), // Hino 500 Ranger Green
  new THREE.Color('#E05618'), // Mitsubishi Fuso Fighter Orange-Red
  new THREE.Color('#ECEEEB'), // Fleet White (Isuzu Giga / UD Quester)
  new THREE.Color('#1B3F72'), // Maritime Logistics Navy
  new THREE.Color('#B82624'), // Nusantara Cargo Red
  new THREE.Color('#9AA3AC'), // Silver Metallic Prime Mover
];

const LINES = [
  { id: 'evergreen', name: 'EVERGREEN',   bg: '#007A3D', fg: '#FFFFFF', acc: '#005A2C', code: 'EGHU 941280', iso: '45G1', plate: 'B 9412 TEU' },
  { id: 'maersk',    name: 'MAERSK',      bg: '#42B0D5', fg: '#FFFFFF', acc: '#1F7FA3', code: 'MSKU 782410', iso: '45G1', plate: 'B 9782 UIU' },
  { id: 'one',       name: 'ONE',         bg: '#DF0D7A', fg: '#FFFFFF', acc: '#A8075B', code: 'ONEU 514920', iso: '45G1', plate: 'B 9514 PEU' },
  { id: 'meratus',   name: 'MERATUS',     bg: '#0B3B73', fg: '#FFFFFF', acc: '#E31E33', code: 'MRTU 408215', iso: '45G1', plate: 'B 9408 UEU' },
  { id: 'spil',      name: 'SPIL',        bg: '#C8232C', fg: '#FFFFFF', acc: '#1A4B8C', code: 'SPIL 629104', iso: '45G1', plate: 'B 9629 SEU' },
  { id: 'msc',       name: 'MSC',         bg: '#D69618', fg: '#14161A', acc: '#14161A', code: 'MSCU 842911', iso: '45G1', plate: 'B 9842 UJU' },
  { id: 'hapag',     name: 'Hapag-Lloyd', bg: '#EA5E12', fg: '#FFFFFF', acc: '#0F366E', code: 'HLXU 318740', iso: '45G1', plate: 'B 9318 TEU' },
];

function drawCorrugation(c, x, y, w, h, step = 18, strength = 0.14) {
  c.save();
  for (let gx = x; gx < x + w; gx += step) {
    c.fillStyle = `rgba(255,255,255,${strength * 0.55})`;
    c.fillRect(gx, y, step * 0.36, h);
    c.fillStyle = `rgba(0,0,0,${strength})`;
    c.fillRect(gx + step * 0.44, y, step * 0.38, h);
  }
  /* Subtle vertical grime + top sunlit weld seam + bottom road dust */
  const gTop = c.createLinearGradient(x, y, x, y + h);
  gTop.addColorStop(0.0, 'rgba(255,255,255,0.12)');
  gTop.addColorStop(0.06, 'rgba(0,0,0,0.0)');
  gTop.addColorStop(0.84, 'rgba(0,0,0,0.04)');
  gTop.addColorStop(1.0, 'rgba(18,16,14,0.34)');
  c.fillStyle = gTop;
  c.fillRect(x, y, w, h);
  /* Structural corner steel header rails */
  c.fillStyle = 'rgba(0,0,0,0.22)';
  c.fillRect(x, y, w, 10);
  c.fillRect(x, y + h - 12, w, 12);
  c.restore();
}

function drawMaerskStar(c, cx, cy, r) {
  c.save();
  c.fillStyle = '#0D4363';
  c.beginPath();
  c.roundRect(cx - r * 1.18, cy - r * 1.18, r * 2.36, r * 2.36, r * 0.24);
  c.fill();
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  const spikes = 7;
  for (let i = 0; i < spikes * 2; i++) {
    const rad = i % 2 === 0 ? r * 0.96 : r * 0.36;
    const ang = -Math.PI * 0.5 + (i * Math.PI) / spikes;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.closePath();
  c.fill();
  c.restore();
}

function drawHighCubeStripe(c, x, y, w, h) {
  c.save();
  c.fillStyle = '#F7C614';
  c.fillRect(x, y, w, h);
  c.fillStyle = '#14161A';
  for (let sx = x; sx < x + w; sx += 12) {
    c.fillRect(sx, y, 6, h);
  }
  c.restore();
}

function drawYellowPlate(c, x, y, w, h, text) {
  c.save();
  c.fillStyle = '#F7C91C';
  c.fillRect(x, y, w, h);
  c.strokeStyle = '#16181C';
  c.lineWidth = 2;
  c.strokeRect(x + 1, y + 1, w - 2, h - 2);
  c.fillStyle = '#111216';
  c.font = `900 ${Math.round(h * 0.56)}px "Helvetica Neue", Arial, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, x + w * 0.5, y + h * 0.52);
  c.restore();
}

function createContainerAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = AW;
  canvas.height = AH;
  const c = canvas.getContext('2d');

  /* Layout per 2048x256 row:
     [0..1280]    40ft Side Panel (u: 0.0000..0.6250)
     [1280..1728] Roof Panel (u: 0.6250..0.84375)
     [1728..2048] Rear Double Doors + Lock Bars + Chevrons (u: 0.84375..1.0000)
  */
  for (let r = 0; r < N_ROWS; r++) {
    const sp = LINES[r];
    const y0 = r * ROW_H;

    /* ==================== 1. SIDE WALL [0..1280] ==================== */
    const sW = 1280;
    c.fillStyle = sp.bg;
    c.fillRect(0, y0, sW, ROW_H);
    drawCorrugation(c, 0, y0, sW, ROW_H, 20, 0.14);

    /* High-cube yellow/black safety marker bands at top corners */
    drawHighCubeStripe(c, 16, y0 + 16, 48, 12);
    drawHighCubeStripe(c, sW - 64, y0 + 16, 48, 12);

    /* Line-specific authentic branding graphics */
    c.save();
    c.textBaseline = 'middle';
    if (sp.id === 'evergreen') {
      c.fillStyle = '#FFFFFF';
      c.font = '900 108px "Helvetica Neue", Arial, sans-serif';
      c.textAlign = 'center';
      c.fillText('EVERGREEN', sW * 0.48, y0 + ROW_H * 0.52);
      /* Subtle crisp white horizontal hairline above & below */
      c.fillStyle = 'rgba(255,255,255,0.88)';
      c.fillRect(150, y0 + 54, 72, 10);
      c.fillRect(150, y0 + 190, 72, 10);
    } else if (sp.id === 'maersk') {
      drawMaerskStar(c, 250, y0 + ROW_H * 0.50, 44);
      c.fillStyle = '#FFFFFF';
      c.font = '900 104px "Helvetica Neue", Arial, sans-serif';
      c.textAlign = 'left';
      c.fillText('MAERSK', 328, y0 + ROW_H * 0.52);
    } else if (sp.id === 'one') {
      /* Subtle diagonal white wave bands on left flank */
      c.fillStyle = 'rgba(255,255,255,0.16)';
      for (let k = 0; k < 3; k++) {
        c.beginPath();
        c.moveTo(80 + k * 42, y0 + ROW_H);
        c.lineTo(175 + k * 42, y0);
        c.lineTo(205 + k * 42, y0);
        c.lineTo(110 + k * 42, y0 + ROW_H);
        c.closePath();
        c.fill();
      }
      c.fillStyle = '#FFFFFF';
      c.font = '900 156px "Helvetica Neue", Arial, sans-serif';
      c.textAlign = 'center';
      c.fillText('ONE', sW * 0.48, y0 + ROW_H * 0.50);
      c.font = '700 22px "Helvetica Neue", Arial, sans-serif';
      c.fillText('OCEAN NETWORK EXPRESS', sW * 0.48, y0 + ROW_H * 0.82);
    } else if (sp.id === 'meratus') {
      /* Indonesian maritime red/white bold diagonal slash + MERATUS */
      c.fillStyle = '#E31E33';
      c.beginPath();
      c.moveTo(95, y0 + ROW_H);
      c.lineTo(195, y0);
      c.lineTo(270, y0);
      c.lineTo(170, y0 + ROW_H);
      c.closePath();
      c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath();
      c.moveTo(270, y0);
      c.lineTo(295, y0);
      c.lineTo(195, y0 + ROW_H);
      c.lineTo(170, y0 + ROW_H);
      c.closePath();
      c.fill();
      c.fillStyle = '#FFFFFF';
      c.font = '900 102px "Helvetica Neue", Arial, sans-serif';
      c.textAlign = 'left';
      c.fillText('MERATUS', 318, y0 + ROW_H * 0.50);
      c.fillStyle = '#FFD166';
      c.font = '700 20px "Helvetica Neue", Arial, sans-serif';
      c.fillText('NUSANTARA INTEGRATED LOGISTICS', 324, y0 + ROW_H * 0.78);
    } else if (sp.id === 'spil') {
      c.fillStyle = '#184484';
      c.fillRect(0, y0 + ROW_H - 42, sW, 42);
      c.fillStyle = '#FFFFFF';
      c.fillRect(148, y0 + 66, 112, 112);
      c.fillStyle = '#C8232C';
      c.font = '900 54px "Helvetica Neue", Arial, sans-serif';
      c.textAlign = 'center';
      c.fillText('S', 204, y0 + 124);
      c.fillStyle = '#FFFFFF';
      c.font = '900 128px "Helvetica Neue", Arial, sans-serif';
      c.textAlign = 'left';
      c.fillText('SPIL', 292, y0 + ROW_H * 0.46);
      c.font = '700 20px "Helvetica Neue", Arial, sans-serif';
      c.fillText('SALAM PACIFIC INDONESIA LINES', 298, y0 + ROW_H * 0.89);
    } else if (sp.id === 'msc') {
      c.fillStyle = '#14161A';
      c.fillRect(178, y0 + 54, 134, 134);
      c.strokeStyle = '#D69618';
      c.lineWidth = 6;
      c.strokeRect(190, y0 + 66, 110, 110);
      c.fillStyle = '#D69618';
      c.font = '900 48px "Helvetica Neue", Arial, sans-serif';
      c.textAlign = 'center';
      c.fillText('mSC', 245, y0 + 124);
      c.fillStyle = '#14161A';
      c.font = '900 132px "Helvetica Neue", Arial, sans-serif';
      c.textAlign = 'left';
      c.fillText('MSC', 348, y0 + ROW_H * 0.52);
    } else {
      /* Hapag-Lloyd orange + bold navy/white diagonal chevron emblem + crisp lettering */
      c.fillStyle = '#0F366E';
      c.beginPath();
      c.moveTo(100, y0 + 188);
      c.lineTo(186, y0 + 64);
      c.lineTo(256, y0 + 64);
      c.lineTo(170, y0 + 188);
      c.closePath();
      c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath();
      c.moveTo(174, y0 + 188);
      c.lineTo(260, y0 + 64);
      c.lineTo(294, y0 + 64);
      c.lineTo(208, y0 + 188);
      c.closePath();
      c.fill();
      c.fillStyle = '#0F366E';
      c.font = '900 88px "Helvetica Neue", Arial, sans-serif';
      c.textAlign = 'left';
      c.fillText('Hapag-Lloyd', 320, y0 + ROW_H * 0.52);
    }

    /* ISO Container serial code + weight block on upper-right side */
    c.fillStyle = sp.fg;
    c.textAlign = 'right';
    c.font = '800 22px "Helvetica Neue", Arial, sans-serif';
    c.fillText(sp.code, sW - 28, y0 + 54);
    c.font = '700 18px "Helvetica Neue", Arial, sans-serif';
    c.fillText(sp.iso, sW - 28, y0 + 80);
    c.font = '600 13px "Helvetica Neue", Arial, sans-serif';
    c.fillText('MAX GROSS 32,500 KG', sW - 28, y0 + 106);
    c.fillText('TARE       3,820 KG', sW - 28, y0 + 124);
    c.restore();

    /* ==================== 2. ROOF PANEL [1280..1728] ==================== */
    const rX = 1280, rW = 448;
    c.fillStyle = sp.bg;
    c.fillRect(rX, y0, rW, ROW_H);
    drawCorrugation(c, rX, y0, rW, ROW_H, 16, 0.13);
    /* High-visibility roof branding for isometric aerial camera! */
    c.save();
    c.fillStyle = sp.fg;
    c.globalAlpha = 0.88;
    c.font = `900 ${sp.id === 'one' ? 88 : sp.id === 'hapag' ? 48 : 58}px "Helvetica Neue", Arial, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(sp.name, rX + rW * 0.5, y0 + ROW_H * 0.5);
    c.globalAlpha = 0.65;
    c.font = '800 18px "Helvetica Neue", Arial, sans-serif';
    c.fillText(sp.code, rX + rW * 0.5, y0 + ROW_H * 0.80);
    c.restore();

    /* ==================== 3. REAR DOUBLE DOORS [1728..2048] ==================== */
    const dX = 1728, dW = 320;
    c.fillStyle = sp.bg;
    c.fillRect(dX, y0, dW, ROW_H);
    /* Door seam + recessed rubber gasket frame */
    c.strokeStyle = 'rgba(0,0,0,0.65)';
    c.lineWidth = 6;
    c.strokeRect(dX + 12, y0 + 12, dW - 24, ROW_H - 24);
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(dX + dW * 0.5, y0 + 12);
    c.lineTo(dX + dW * 0.5, y0 + ROW_H - 12);
    c.stroke();
    /* 4 galvanized vertical steel locking bars */
    for (const bx of [dX + 58, dX + 122, dX + dW - 122, dX + dW - 58]) {
      c.fillStyle = '#C4CBD2';
      c.fillRect(bx - 4, y0 + 14, 8, ROW_H - 28);
      c.fillStyle = '#525A64';
      c.fillRect(bx - 7, y0 + 146, 14, 24);
    }
    /* Brand + ISO code on rear doors */
    c.fillStyle = sp.fg;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `900 ${sp.id === 'hapag' ? 30 : 38}px "Helvetica Neue", Arial, sans-serif`;
    c.fillText(sp.name, dX + dW * 0.5, y0 + 78);
    c.font = '800 18px "Helvetica Neue", Arial, sans-serif';
    c.fillText(sp.code + ' ' + sp.iso, dX + dW * 0.5, y0 + 116);
    /* Red-white retroreflective DOT/Dishub hazard strip across bottom of doors */
    for (let hx = dX + 18; hx < dX + dW - 22; hx += 28) {
      c.fillStyle = ((Math.floor((hx - dX) / 28) & 1) === 0) ? '#E62222' : '#F4F6F8';
      c.fillRect(hx, y0 + ROW_H - 36, 26, 14);
    }
    drawYellowPlate(c, dX + dW * 0.5 - 58, y0 + ROW_H - 72, 116, 28, sp.plate);
  }

  const albedoTex = new THREE.CanvasTexture(canvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = 8;
  albedoTex.needsUpdate = true;
  return albedoTex;
}

function makeQuad(w, h, u0, u1, v0, v1, rx, ry, rz, tx, ty, tz) {
  const g = new THREE.PlaneGeometry(w, h).toNonIndexed();
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const lu = uv.getX(i), lv = uv.getY(i);
    uv.setXY(i, u0 + lu * (u1 - u0), v0 + lv * (v1 - v0));
  }
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(tx, ty, tz);
  return g;
}

function buildContainerDecalGeo() {
  const parts = [];
  /* 40ft container box sits at x: [-6.08..+6.08], y: [1.18..4.04] (h=2.86), z: [-1.22..+1.22], ribs z: ±1.2325 */
  /* Right side (+Z) & Left side (-Z) full corrugated livery panels (Z=±1.260 -> 27.5 mm clear of ribs!) */
  parts.push(makeQuad(12.06, 2.78, 0.002, 0.623, 0.01, 0.99, 0, 0, 0, 0, 2.61, 1.260));
  parts.push(makeQuad(12.06, 2.78, 0.002, 0.623, 0.01, 0.99, 0, Math.PI, 0, 0, 2.61, -1.260));
  /* Top roof panel (Y=4.075 -> 35 mm clear of roof 4.04!) */
  parts.push(makeQuad(11.96, 2.36, 0.627, 0.842, 0.02, 0.98, -Math.PI * 0.5, 0, 0, 0, 4.075, 0));
  /* Rear double doors (-X=-6.115 -> 35 mm clear of container back -6.08!) */
  parts.push(makeQuad(2.38, 2.76, 0.846, 0.998, 0.01, 0.99, 0, -Math.PI * 0.5, 0, -6.115, 2.61, 0));
  return mergeGeometries(parts);
}

export function createContainerLiverySystem(ctx, maxTrailers, slabClip) {
  const { patch, rep, scene } = ctx;
  const SLAB_CLIP = slabClip || ctx.SLAB_CLIP;
  const albedoTex = createContainerAtlas();

  const mat = patch(new THREE.MeshStandardMaterial({
    map: albedoTex,
    roughness: 0.44,
    metalness: 0.24,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: -6,
    clippingPlanes: SLAB_CLIP,
    clipShadows: false,
  }), 'contLivery', sh => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>
      attribute float aLineRow;
      varying vec2 vAtlasUv;
      varying float vContY;`);
    sh.vertexShader = rep(sh.vertexShader, '#include <uv_vertex>', `#include <uv_vertex>
      vContY = position.y;
      float _row = clamp(floor(aLineRow + 0.5), 0.0, ${N_ROWS - 1}.0);
      float _vIn = mix(0.008, 0.992, uv.y);
      vAtlasUv = vec2(uv.x, (1.0 - (_row + 1.0) / ${N_ROWS}.0) + _vIn / ${N_ROWS}.0);`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>
      varying vec2 vAtlasUv;
      varying float vContY;`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <map_fragment>', `#ifdef USE_MAP
      vec4 sampledDiffuseColor = texture2D( map, vAtlasUv );
      diffuseColor *= sampledDiffuseColor;
      #endif
      float _ctWet = wetAt(vWPos.xz);
      float _ctSpray = (1.0 - smoothstep(1.2, 2.0, vContY)) * _ctWet * 0.14;
      diffuseColor.rgb *= (1.0 - 0.16 * _ctWet - _ctSpray);`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      float _ctRain = rainAt(vWPos.xz);
      roughnessFactor = mix(roughnessFactor, mix(0.22, 0.30, clamp(_ctRain, 0.0, 1.0)), _ctWet * 0.72);`);
  });

  const geo = buildContainerDecalGeo();
  const attrRow = new THREE.InstancedBufferAttribute(new Float32Array(maxTrailers), 1);
  attrRow.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aLineRow', attrRow);

  const mesh = new THREE.InstancedMesh(geo, mat, maxTrailers);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.dyn = true;
  mesh.renderOrder = 1;
  scene.add(mesh);

  /* Realistic Jakarta Tanjung Priok / Tol Dalam Kota market share distribution */
  function pickContainerLine(rng) {
    const r = rng();
    if (r < 0.23) return 0; // EVERGREEN (super iconic on Tol Dalam Kota!)
    if (r < 0.41) return 1; // MAERSK
    if (r < 0.56) return 2; // ONE (Magenta)
    if (r < 0.70) return 3; // MERATUS (Indonesian line)
    if (r < 0.82) return 4; // SPIL (Indonesian line)
    if (r < 0.91) return 5; // MSC
    return 6;               // HAPAG-LLOYD
  }

  function updateTrailer(idx, mat4, rowIdx) {
    if (idx < 0 || idx >= maxTrailers) return;
    mesh.setMatrixAt(idx, mat4);
    attrRow.array[idx] = rowIdx;
  }

  function finalize(count, show) {
    const c = show ? Math.min(count, maxTrailers) : 0;
    mesh.count = c;
    mesh.visible = c > 0;
    if (c > 0) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, c * 16);
      mesh.instanceMatrix.needsUpdate = true;
      attrRow.clearUpdateRanges();
      attrRow.addUpdateRange(0, c);
      attrRow.needsUpdate = true;
    }
  }

  return { mesh, pickContainerLine, updateTrailer, finalize };
}

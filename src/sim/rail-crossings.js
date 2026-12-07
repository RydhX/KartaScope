import * as THREE from 'three';

/**
 * Interactive 3D KAI Level Crossing (JPL / Perlintasan Sebidang) System for JakSim.
 * Renders authentic Jakarta KAI crossing infrastructure at every auto-detected at-grade
 * road-rail intersection in `ctx.WORLD_ANCHORS.railCrossings`:
 *  - Dual animated red-white striped hydraulic boom gates (`Palang Pintu KAI`)
 *  - Yellow-black crossing masts with St. Andrew's Cross (`Rambu X`) & alternating
 *    flashing twin red LED warning beacons synchronized to approaching KRL/KAI/ARS trains
 *  - Pos Jaga JPL (KAI crossing guard cabin) with warm night interior illumination
 * Drives `jpl.closed`, `jpl.warn`, and `jpl.armAng` so `traffic.js` brakes cars smoothly
 * behind the lowered gate with zero vehicle-train clipping.
 */
export function createRailCrossingSystem(ctx) {
  const { scene, patch, rep, U, SLAB_CLIP } = ctx;
  const jpls = ctx.WORLD_ANCHORS?.railCrossings || [];
  if (!jpls.length) {
    return {
      jpls: [],
      update() {},
      summary() { return { jplCount: 0, jplClosed: 0, jplList: [] }; },
    };
  }

  const CLIP = SLAB_CLIP || [];
  const staticPos = [], staticCol = [], staticEm = [];
  const c3 = new THREE.Color();

  const pushBoxToBuf = (P, C, E, w, h, d, mat4, hex, em = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.applyMatrix4(mat4);
    const ng = g.index ? g.toNonIndexed() : g;
    const pa = ng.attributes.position.array;
    c3.setHex(hex, THREE.SRGBColorSpace);
    for (let i = 0; i < pa.length; i += 3) {
      P.push(pa[i], pa[i + 1], pa[i + 2]);
      C.push(c3.r, c3.g, c3.b);
      E.push(em);
    }
    g.dispose();
    if (ng !== g) ng.dispose();
  };

  /* Build reusable local-space KAI Boom Arm geometry (hinged at origin, extending UP +Y from 0..1m normalized length,
     scaled in Y per crossing width; rotates around local Z by -armAng to lower across local +X!) */
  const armGeo = (() => {
    const P = [], C = [], E = [];
    const m = new THREE.Matrix4();
    /* Counterweight stub below pivot (-0.16..0) */
    m.makeTranslation(0, -0.09, 0);
    pushBoxToBuf(P, C, E, 0.14, 0.18, 0.14, m, 0x262a30, 0);
    /* 8 alternating red-white striped KAI boom segments from y=0..1.0 */
    const nSeg = 8;
    for (let i = 0; i < nSeg; i++) {
      const y0 = i / nSeg, segH = 1 / nSeg;
      m.makeTranslation(0, y0 + segH * 0.5, 0);
      const isRed = i % 2 === 0;
      pushBoxToBuf(P, C, E, 0.085, segH, 0.065, m, isRed ? 0xd91e24 : 0xf4f4f2, isRed ? 0.35 : 0.05);
    }
    /* Thin hanging skirt bar under the arm */
    m.makeTranslation(0.06, 0.52, 0);
    pushBoxToBuf(P, C, E, 0.025, 0.78, 0.02, m, 0xe8e8e4, 0.05);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('aEm', new THREE.Float32BufferAttribute(E, 1));
    g.computeVertexNormals();
    return g;
  })();

  /* Static crossing structures (pedestals, yellow-black signal masts, St. Andrew's X, Pos Jaga JPL) */
  const gateEntries = [];
  const lampEntries = []; /* 4 beacons per JPL (2 per gate mast: phase 0 & phase 1 alternating!) */
  const _mT = new THREE.Matrix4(), _mR = new THREE.Matrix4(), _mL = new THREE.Matrix4();
  const _vP = new THREE.Vector3(), _vS = new THREE.Vector3(1, 1, 1), _qY = new THREE.Quaternion();
  const _Y = new THREE.Vector3(0, 1, 0), _Z = new THREE.Vector3(0, 0, 1);

  const composeFrame = (x, y, z, yaw, localX = 0, localY = 0, localZ = 0, rotZ = 0) => {
    _qY.setFromAxisAngle(_Y, yaw);
    _mT.compose(_vP.set(x, y, z), _qY, _vS);
    _mL.makeTranslation(localX, localY, localZ);
    if (rotZ) {
      _mR.makeRotationZ(rotZ);
      _mL.multiply(_mR);
    }
    return _mT.clone().multiply(_mL);
  };

  for (let ji = 0; ji < jpls.length; ji++) {
    const jpl = jpls[ji];
    jpl.closed = false;
    jpl.warn = 0;
    jpl.armAng = 0;
    jpl._tracks = null;

    const rTx = jpl.roadTx || 1, rTz = jpl.roadTz || 0;
    const rNx = -rTz, rNz = rTx; /* perpendicular across road */
    const halfW = Math.max(3.2, Math.min(8.5, (jpl.roadW || 7) * 0.5));
    const armLen = Math.max(4.4, Math.min(8.8, halfW * 1.38 + 0.8));

    /* Two opposite crossing gates: one on each side of the twin KRL tracks */
    for (const sideAlong of [-1, 1]) {
      /* Place pedestal on right-hand curb approaching the tracks (left-hand traffic Indonesia: approaching curb = -sideAlong * rN) */
      const sideCurb = -sideAlong;
      const gx = jpl.x + rTx * (sideAlong * 6.4) + rNx * (sideCurb * (halfW + 0.95));
      const gz = jpl.z + rTz * (sideAlong * 6.4) + rNz * (sideCurb * (halfW + 0.95));
      /* Local +X of gate points across the road toward road center */
      const acrossX = -sideCurb * rNx, acrossZ = -sideCurb * rNz;
      const yawGate = Math.atan2(-acrossZ, acrossX);

      /* Concrete plinth + yellow-black hydraulic motor housing */
      pushBoxToBuf(staticPos, staticCol, staticEm, 0.72, 0.24, 0.72, composeFrame(gx, 0.12, gz, yawGate), 0x7b7f84, 0);
      pushBoxToBuf(staticPos, staticCol, staticEm, 0.44, 1.05, 0.40, composeFrame(gx, 0.72, gz, yawGate), 0xe6b41c, 0);
      pushBoxToBuf(staticPos, staticCol, staticEm, 0.48, 0.22, 0.44, composeFrame(gx, 0.42, gz, yawGate), 0x1b1d22, 0);
      pushBoxToBuf(staticPos, staticCol, staticEm, 0.48, 0.20, 0.44, composeFrame(gx, 0.94, gz, yawGate), 0x1b1d22, 0);
      /* Hinged pivot collar */
      pushBoxToBuf(staticPos, staticCol, staticEm, 0.22, 0.22, 0.48, composeFrame(gx, 1.12, gz, yawGate), 0x2b3038, 0);

      /* Signal mast right behind motor box: striped steel post + St. Andrew's Cross + twin beacon backing plate */
      const mx = gx + rTx * (sideAlong * 0.95);
      const mz = gz + rTz * (sideAlong * 0.95);
      const yawFace = Math.atan2(-rTz * sideAlong, rTx * sideAlong); /* faces oncoming road traffic */
      for (let k = 0; k < 6; k++) {
        pushBoxToBuf(staticPos, staticCol, staticEm, 0.14, 0.62, 0.14, composeFrame(mx, 0.31 + k * 0.62, mz, yawFace), k % 2 === 0 ? 0xf0be1e : 0x1b1e24, 0);
      }
      /* St. Andrew's Cross (`Rambu X` kuning-merah) at y=3.35 m facing road */
      pushBoxToBuf(staticPos, staticCol, staticEm, 0.06, 1.12, 0.18, composeFrame(mx, 3.35, mz, yawFace, 0.08, 0, 0, Math.PI * 0.25), 0xf6c218, 0.12);
      pushBoxToBuf(staticPos, staticCol, staticEm, 0.06, 1.12, 0.18, composeFrame(mx, 3.35, mz, yawFace, 0.08, 0, 0, -Math.PI * 0.25), 0xf6c218, 0.12);
      /* Twin warning lamp crossbar + dark visor backing plate at y=2.55 m */
      pushBoxToBuf(staticPos, staticCol, staticEm, 0.12, 0.42, 0.96, composeFrame(mx, 2.55, mz, yawFace, 0.09, 0, 0), 0x181a1e, 0);

      gateEntries.push({ jpl, gx, gz, yawGate, armLen });

      /* Twin alternating red warning beacons (left & right of crossbar, visible both ways along road) */
      for (let bi = 0; bi < 2; bi++) {
        const bOff = bi === 0 ? -0.28 : 0.28;
        const bx = mx + (-rTz) * (bOff * sideAlong) + rTx * (sideAlong * 0.16);
        const bz = mz + (rTx) * (bOff * sideAlong) + rTz * (sideAlong * 0.16);
        lampEntries.push({ jpl, x: bx, y: 2.55, z: bz, phase: bi });
      }
    }

    /* Pos Jaga JPL (KAI Guard Cabin) placed cleanly on sidewalk corner clear of both road & tracks */
    const px = jpl.x + rTx * 8.6 + rNx * (halfW + 3.2);
    const pz = jpl.z + rTz * 8.6 + rNz * (halfW + 3.2);
    const yawPos = Math.atan2(-rTz, rTx);
    /* Concrete plinth + white stucco body + KAI blue & orange bands + overhanging roof + warm glazed window */
    pushBoxToBuf(staticPos, staticCol, staticEm, 3.2, 0.26, 2.8, composeFrame(px, 0.13, pz, yawPos), 0x82868c, 0);
    pushBoxToBuf(staticPos, staticCol, staticEm, 2.8, 2.65, 2.4, composeFrame(px, 1.56, pz, yawPos), 0xedece6, 0);
    pushBoxToBuf(staticPos, staticCol, staticEm, 2.86, 0.34, 2.46, composeFrame(px, 0.85, pz, yawPos), 0x1c3a70, 0);
    pushBoxToBuf(staticPos, staticCol, staticEm, 2.88, 0.16, 2.48, composeFrame(px, 1.12, pz, yawPos), 0xec6c1e, 0);
    /* Warm observation window wrap (glows warmly at night!) */
    pushBoxToBuf(staticPos, staticCol, staticEm, 2.88, 0.82, 1.80, composeFrame(px, 1.98, pz, yawPos), 0x263442, 0.65);
    pushBoxToBuf(staticPos, staticCol, staticEm, 2.10, 0.82, 2.48, composeFrame(px, 1.98, pz, yawPos), 0x263442, 0.65);
    /* Overhanging steel canopy roof */
    pushBoxToBuf(staticPos, staticCol, staticEm, 3.6, 0.24, 3.2, composeFrame(px, 3.00, pz, yawPos), 0x1e3c72, 0);
  }

  /* Static JPL infrastructure mesh (1 draw call for all 6 Jakarta JPLs!) */
  const jplMat = patch(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.48, metalness: 0.22, clippingPlanes: CLIP, clipShadows: true,
  }), 'kaiJpl', sh => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\nattribute float aEm; varying float vEm;');
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvEm = aEm;');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', '#include <common>\nvarying float vEm;');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (vEm > 0.5) totalEmissiveRadiance += vec3(1.15, 0.86, 0.46) * (0.04 + 1.15 * uNight);
      else if (vEm > 0.02) totalEmissiveRadiance += diffuseColor.rgb * vEm * (0.12 + 0.65 * uNight);`);
  });

  if (staticPos.length) {
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(staticPos, 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(staticCol, 3));
    sg.setAttribute('aEm', new THREE.Float32BufferAttribute(staticEm, 1));
    sg.computeVertexNormals();
    const sm = new THREE.Mesh(sg, jplMat);
    sm.castShadow = true;
    sm.receiveShadow = true;
    scene.add(sm);
  }

  /* Animated Boom Arms InstancedMesh (2 per JPL = 12 total) */
  const armMesh = new THREE.InstancedMesh(armGeo, jplMat, Math.max(1, gateEntries.length));
  armMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  armMesh.castShadow = true;
  armMesh.receiveShadow = true;
  armMesh.frustumCulled = false;
  scene.add(armMesh);

  /* Alternating Flashing Red Warning Beacons InstancedMesh (4 per JPL = 24 total) */
  const lampGeo = new THREE.SphereGeometry(0.18, 10, 8);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xff2218, toneMapped: false, clippingPlanes: CLIP });
  const lampMesh = new THREE.InstancedMesh(lampGeo, lampMat, Math.max(1, lampEntries.length));
  lampMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  lampMesh.frustumCulled = false;
  lampMesh.count = 0;
  lampMesh.visible = false;
  scene.add(lampMesh);

  /* Helper: project a point onto a polyline to get exact track arc-length `s` */
  const projPL = (pl, x, z) => {
    let bestD = 1e9, bestS = 0;
    const pts = pl.p;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
      const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
      const d = Math.hypot(a[0] + dx * u - x, a[1] + dz * u - z);
      if (d < bestD) { bestD = d; bestS = pl.c[i] + u * Math.sqrt(l2); }
    }
    return [bestD, bestS];
  };

  let boundTracks = false;
  const bindCorridors = (TRAINS) => {
    const MAIN = TRAINS.MAIN || [];
    for (let ji = 0; ji < jpls.length; ji++) {
      const jpl = jpls[ji];
      jpl._tracks = [];
      for (let ci = 0; ci < MAIN.length; ci++) {
        const c = MAIN[ci];
        if (c.isElev || c.isMRT || c.isLRT) continue;
        const [d, sCross] = projPL(c.pl, jpl.x, jpl.z);
        if (d < 22) jpl._tracks.push({ c, sCross });
      }
    }
    boundTracks = true;
  };

  const _mArm = new THREE.Matrix4(), _qBase = new THREE.Quaternion(), _qTilt = new THREE.Quaternion();
  const _pTmp = new THREE.Vector3(), _sTmp = new THREE.Vector3(), _qZero = new THREE.Quaternion();
  let flashTime = 0;

  /* Initial upright gate matrices */
  const syncVisuals = (dt) => {
    flashTime += dt;
    const flashPhase = Math.floor(flashTime * 2.4) % 2;

    for (let i = 0; i < gateEntries.length; i++) {
      const g = gateEntries[i];
      _qBase.setFromAxisAngle(_Y, g.yawGate);
      _qTilt.setFromAxisAngle(_Z, -g.jpl.armAng);
      _qBase.multiply(_qTilt);
      _mArm.compose(_pTmp.set(g.gx, 1.12, g.gz), _qBase, _sTmp.set(1, g.armLen, 1));
      armMesh.setMatrixAt(i, _mArm);
    }
    armMesh.instanceMatrix.needsUpdate = true;

    let nLamps = 0;
    for (let i = 0; i < lampEntries.length; i++) {
      const l = lampEntries[i];
      if (!l.jpl.warn) continue;
      const lit = l.phase === flashPhase;
      const sc = lit ? (1.05 + 0.25 * (U.uNight?.value || 0)) : 0.35;
      if (!lit) continue;
      _mArm.compose(_pTmp.set(l.x, l.y, l.z), _qZero, _sTmp.setScalar(sc));
      lampMesh.setMatrixAt(nLamps++, _mArm);
    }
    lampMesh.count = nLamps;
    lampMesh.visible = nLamps > 0;
    if (nLamps > 0) lampMesh.instanceMatrix.needsUpdate = true;
  };

  syncVisuals(0);

  return {
    jpls,
    update(dt, TRAINS) {
      if (!TRAINS || !TRAINS.length) return;
      if (!boundTracks) bindCorridors(TRAINS);
      const PITCH = TRAINS.PITCH || 20.5;
      const NCAR = TRAINS.NCAR || 8;

      for (let ji = 0; ji < jpls.length; ji++) {
        const jpl = jpls[ji];
        let trigger = false;
        const trks = jpl._tracks;
        if (trks && trks.length) {
          for (let ti = 0; ti < TRAINS.length; ti++) {
            const T = TRAINS[ti];
            if (T.idle > 0 || T.isMRT || T.isLRT) continue;
            for (let k = 0; k < trks.length; k++) {
              if (trks[k].c !== T.c) continue;
              const sCross = trks[k].sCross;
              const tLen = (T.nCars || NCAR) * PITCH;
              const sHead = T.h;
              const sTail = T.h - T.dir * tLen;
              const dAhead = (sCross - sHead) * T.dir;
              const dPast = (sTail - sCross) * T.dir;
              if (dAhead <= 195 && dPast <= 26) {
                trigger = true;
                break;
              }
            }
            if (trigger) break;
          }
        }
        jpl.closed = trigger;
        const targetAng = trigger ? 1.50 : 0.0;
        const rate = trigger ? 0.72 : 0.58;
        if (jpl.armAng < targetAng) jpl.armAng = Math.min(targetAng, jpl.armAng + rate * dt);
        else if (jpl.armAng > targetAng) jpl.armAng = Math.max(targetAng, jpl.armAng - rate * dt);
        jpl.warn = (trigger || jpl.armAng > 0.08) ? 1 : 0;
      }
      syncVisuals(dt);
    },
    summary() {
      let closed = 0;
      const list = jpls.map(j => {
        if (j.closed) closed++;
        return {
          name: j.name,
          x: Math.round(j.x),
          z: Math.round(j.z),
          tracks: j._tracks ? j._tracks.length : 0,
          closed: j.closed,
          armDeg: Math.round(j.armAng * 180 / Math.PI),
        };
      });
      return { jplCount: jpls.length, jplClosed: closed, jplList: list };
    },
  };
}

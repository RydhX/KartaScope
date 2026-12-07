export async function initBenchHarness(ctx) {
  const qs = new URLSearchParams(location.search);
  const mode = qs.get('bench') || (qs.get('prof') === 'dom' ? 'boot_only' : '');
  if (!mode) return;

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const nextRaf = () => new Promise(r => requestAnimationFrame(r));

  function stats(arr) {
    if (!arr.length) return { n: 0, avg: 0, med: 0, p95: 0, p99: 0, max: 0 };
    const s = arr.slice().sort((a, b) => a - b);
    const n = s.length;
    const sum = s.reduce((a, b) => a + b, 0);
    return {
      n,
      avg: +(sum / n).toFixed(2),
      med: +s[Math.floor(n * 0.50)].toFixed(2),
      p95: +s[Math.min(n - 1, Math.floor(n * 0.95))].toFixed(2),
      p99: +s[Math.min(n - 1, Math.floor(n * 0.99))].toFixed(2),
      max: +s[n - 1].toFixed(2),
    };
  }

  function topProfStats() {
    const ps = window.__profStats || {};
    const out = {};
    for (const k of Object.keys(ps)) {
      const s = stats(ps[k].samples || []);
      out[k] = { med: s.med, p95: s.p95, max: +ps[k].max.toFixed(2) };
    }
    return Object.entries(out)
      .sort((a, b) => b[1].p95 - a[1].p95)
      .slice(0, 10)
      .reduce((o, [k, v]) => { o[k] = v; return o; }, {});
  }

  function resetProfRing() {
    const ps = window.__profStats;
    if (!ps) return;
    for (const k of Object.keys(ps)) {
      ps[k].samples.length = 0;
      ps[k].idx = 0;
      ps[k].max = 0;
    }
  }

  async function measureFrames(nFrames = 90, perFrameFn = null) {
    resetProfRing();
    const dts = [];
    let prev = performance.now();
    for (let i = 0; i < nFrames; i++) {
      if (perFrameFn) perFrameFn(i);
      await nextRaf();
      const now = performance.now();
      dts.push(now - prev);
      prev = now;
    }
    const s = stats(dts);
    const inv = ctx.getResourceInventory();
    return {
      n: s.n,
      avgMs: s.avg,
      medMs: s.med,
      p95Ms: s.p95,
      p99Ms: s.p99,
      maxMs: s.max,
      fps: +(1000 / Math.max(0.1, s.med)).toFixed(1),
      over20: dts.filter(d => d > 20).length,
      over33: dts.filter(d => d > 33.3).length,
      over100: dts.filter(d => d > 100).length,
      cpuMs: +(ctx.AQ.cpuMs || 0).toFixed(2),
      gpuMs: +ctx.AQ.gpuMs.toFixed(2),
      shadowGpuMs: +ctx.AQ.shadowGpuMs.toFixed(2),
      postGpuMs: +ctx.AQ.postGpuMs.toFixed(2),
      passGpuMs: ctx.AQ.passGpuMs ? { ...ctx.AQ.passGpuMs } : undefined,
      aqLvl: ctx.AQ.lvl,
      cpuLvl: ctx.AQ.cpuLvl || 0,
      loopFaults: ctx.state._loopFaultCount || 0,
      calls: inv.render.calls,
      tris: inv.render.triangles,
      programs: inv.memory.programs,
      geometries: inv.memory.geometries,
      textures: inv.memory.textures,
      heapMB: inv.heap?.usedJSHeapMB ?? null,
      topProf: topProfStats(),
    };
  }

  // Wait for Stage 1 hydration to complete before running full scenarios (still captures TTFI totalMs vs hydratedMs)
  const w0 = performance.now();
  while (!ctx.state.hydrationDone && performance.now() - w0 < 45000) {
    await sleep(100);
  }
  await sleep(400);

  const dio = window.__dio;
  const inv0 = ctx.getResourceInventory();
  const report = {
    mode,
    ua: navigator.userAgent,
    dpr: ctx.CFG.dpr,
    viewport: [innerWidth, innerHeight],
    gpu: { tier: ctx.GPU.tier, profile: ctx.GPU.profile, name: ctx.GPU.name, cores: ctx.GPU.cores },
    cfg: {
      shadow: ctx.CFG.shadow, dynShadow: ctx.CFG.dynShadow, cityShadow: ctx.CFG.cityShadow,
      cloudScale: ctx.CFG.cloudScale, cloudSteps: ctx.CFG.cloudSteps,
      msaa: ctx.CFG.msaa, ao: ctx.CFG.ao, vol: ctx.CFG.vol, taa: ctx.CFG.taa,
      traffic: ctx.CFG.traffic,
    },
    boot: {
      bootProfile: window.__bootProfile || null,
      compileMs: window.__compileMs ?? null,
      preupMs: window.__preupMs ?? null,
      gateMs: window.__gateMs || null,
      surf: window.__surf || null,
      wf: window.__wf || null,
      longTasks: window.__longTasks || null,
    },
    counts: {
      veh: ctx.VEH?.length || 0,
      peds: ctx.PEDS?.length || 0,
      edges: ctx.EDGES?.length || 0,
      modb: ctx.MODB?.length || 0,
      tgroups: ctx.TGROUPS?.length || 0,
      trees: ctx.TREE_STATS || null,
      stage1Trees: window.__stage1TreesFlushed || null,
    },
    inventory0: inv0,
    scenarios: {},
  };

  if (mode === 'quick') {
    await sleep(600);
    report.scenarios.current_view = await measureFrames(60);
  } else if (mode === 'auto') {
    // 1. Default Start (Monas z=1.5)
    await sleep(800);
    report.scenarios.default_monas = await measureFrames(90);

    // 2. City Overview
    window.__jaksimJump(0, 1200, 0.45, 0, 0, 14);
    await sleep(1200);
    report.scenarios.overview = await measureFrames(90);

    // 3. Street-level Bundaran HI
    window.__jaksimJump(-985, 2512, 6.0, 0.4, 0, 14);
    await sleep(1200);
    report.scenarios.street_hi = await measureFrames(90);

    // 4. Continuous Pan + Zoom Sweep
    window.__jaksimJump(0, 0, 1.5, 0, 0, 14);
    await sleep(900);
    report.scenarios.pan_zoom_sweep = await measureFrames(120, i => {
      ctx.CAM.goal.x += 18;
      ctx.CAM.goal.z += 12;
      ctx.CAM.goal.zoom = 1.0 + 3.5 * (0.5 + 0.5 * Math.sin(i * 0.08));
    });

    // 5. Time-of-Day Scrub + Night
    window.__jaksimJump(-985, 2512, 1.8, 0, 0, 6);
    await sleep(900);
    report.scenarios.time_scrub = await measureFrames(90, i => {
      ctx.ENV.hour = 6 + (16 * i) / 90;
    });
    ctx.ENV.hour = 21;
    await sleep(1200);
    report.scenarios.night_21 = await measureFrames(90);

    // 6. Rain & Storm
    ctx.ENV.hour = 14;
    dio.setWxMode(2);
    await sleep(1500);
    report.scenarios.rain = await measureFrames(90);
    dio.setWxMode(3);
    await sleep(1500);
    report.scenarios.storm = await measureFrames(90);
    dio.setWxMode(0);
    await sleep(800);

    // 7. Perspective Mode
    window.__jaksimJump(-985, 2512, 2.2, 0.3, 1, 14);
    await sleep(1200);
    report.scenarios.perspective = await measureFrames(90);
    window.__jaksimJump(-985, 2512, 1.8, 0, 0, 14);
    await sleep(800);

    // 8. World B Toggle & Switch Delta
    const wbBefore = ctx.getResourceInventory();
    const t0 = performance.now();
    dio.toggleCel();
    const toggleSyncMs = +(performance.now() - t0).toFixed(1);
    let maxGap = 0, prevW = performance.now();
    for (let i = 0; i < 120; i++) {
      await nextRaf();
      const nw = performance.now();
      if (nw - prevW > maxGap) maxGap = nw - prevW;
      prevW = nw;
      if (ctx.CEL.cur > 0.99 && ctx.worldBArch?.built && i > 40) break;
    }
    await sleep(800);
    const wbSteady = await measureFrames(90);
    dio.toggleCel();
    await sleep(1400);
    dio.toggleCel();
    await sleep(1400);
    dio.toggleCel();
    await sleep(1400);
    const wbAfter = ctx.getResourceInventory();
    report.scenarios.world_b = {
      toggleSyncMs,
      transitionMaxGapMs: +maxGap.toFixed(1),
      steady: wbSteady,
      deltaMemory: {
        geometries: wbAfter.memory.geometries - wbBefore.memory.geometries,
        textures: wbAfter.memory.textures - wbBefore.memory.textures,
        programs: wbAfter.memory.programs - wbBefore.memory.programs,
        heapMB: (wbAfter.heap && wbBefore.heap) ? +(wbAfter.heap.usedJSHeapMB - wbBefore.heap.usedJSHeapMB).toFixed(1) : null,
      },
    };
  } else if (mode === 'worldb_soak' || mode === 'soak_all') {
    const cycles = Math.max(1, Math.min(20, parseInt(qs.get('cycles') || '5', 10) || 5));
    const wbBefore = ctx.getResourceInventory();
    let maxSync = 0, maxGap = 0;
    for (let k = 0; k < cycles; k++) {
      const t0 = performance.now();
      dio.toggleCel();
      const sMs = performance.now() - t0;
      if (sMs > maxSync) maxSync = sMs;
      let prevW = performance.now();
      for (let i = 0; i < 65; i++) {
        await nextRaf();
        const nw = performance.now();
        if (nw - prevW > maxGap) maxGap = nw - prevW;
        prevW = nw;
      }
      dio.toggleCel();
      await sleep(1200);
    }
    const wbAfterSwitch = ctx.getResourceInventory();
    ctx.disposeWorldB?.();
    await sleep(300);
    const wbAfterDispose = ctx.getResourceInventory();
    report.scenarios.world_b_soak = {
      cycles,
      maxSyncMs: +maxSync.toFixed(1),
      maxTransitionGapMs: +maxGap.toFixed(1),
      deltaAfterReturn: {
        geometries: wbAfterSwitch.memory.geometries - wbBefore.memory.geometries,
        textures: wbAfterSwitch.memory.textures - wbBefore.memory.textures,
        programs: wbAfterSwitch.memory.programs - wbBefore.memory.programs,
        heapMB: (wbAfterSwitch.heap && wbBefore.heap) ? +(wbAfterSwitch.heap.usedJSHeapMB - wbBefore.heap.usedJSHeapMB).toFixed(1) : null,
      },
      deltaAfterDispose: {
        geometries: wbAfterDispose.memory.geometries - wbBefore.memory.geometries,
        textures: wbAfterDispose.memory.textures - wbBefore.memory.textures,
        programs: wbAfterDispose.memory.programs - wbBefore.memory.programs,
        heapMB: (wbAfterDispose.heap && wbBefore.heap) ? +(wbAfterDispose.heap.usedJSHeapMB - wbBefore.heap.usedJSHeapMB).toFixed(1) : null,
      },
    };
    if (mode === 'soak_all') {
      const rsBefore = ctx.getResourceInventory();
      for (let r = 0; r < 16; r++) {
        ctx.resize?.();
        await nextRaf();
      }
      await sleep(200);
      const rsAfter = ctx.getResourceInventory();
      report.scenarios.resize_storm = {
        resizes: 16,
        deltaTextures: rsAfter.memory.textures - rsBefore.memory.textures,
        deltaGeometries: rsAfter.memory.geometries - rsBefore.memory.geometries,
        deltaRtMB: +(rsAfter.totalRtMB - rsBefore.totalRtMB).toFixed(2),
        loopFaults: ctx.state._loopFaultCount || 0,
      };
    }
  } else if (mode === 'resize_storm') {
    const rsBefore = ctx.getResourceInventory();
    for (let r = 0; r < 20; r++) {
      ctx.resize?.();
      await nextRaf();
    }
    await sleep(250);
    const rsAfter = ctx.getResourceInventory();
    report.scenarios.resize_storm = {
      resizes: 20,
      deltaTextures: rsAfter.memory.textures - rsBefore.memory.textures,
      deltaGeometries: rsAfter.memory.geometries - rsBefore.memory.geometries,
      deltaRtMB: +(rsAfter.totalRtMB - rsBefore.totalRtMB).toFixed(2),
      loopFaults: ctx.state._loopFaultCount || 0,
    };
  }

  let pre = document.getElementById('jaksim-bench-out');
  if (!pre) {
    pre = document.createElement('pre');
    pre.id = 'jaksim-bench-out';
    pre.style.cssText = 'position:fixed;inset:12px;z-index:99999;background:rgba(10,12,16,0.95);color:#e6edf3;font:11px/1.35 monospace;padding:12px;overflow:auto;border:1px solid #30363d;border-radius:8px;white-space:pre-wrap;user-select:text;';
    document.body.appendChild(pre);
  }
  pre.dataset.status = 'done';
  pre.textContent = JSON.stringify(report);
  document.title = 'JAKSIM_BENCH_DONE';
  window.__benchReport = report;
}

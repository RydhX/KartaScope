import { createAnimeWorld } from './anime-world.js';
import { createCelWorldGeo } from './cel-world-geo.js';
import { createWorldBArch } from './world-b-arch.js';

const _activeByCtx = new WeakMap();

/**
 * Dynamic-import entrypoint for World B (Illustration / Ligne Claire mode).
 * Zero bytes downloaded and zero VRAM allocated on initial Realism boot.
 * Coalesces concurrent calls per ctx and safely cleans up on cancellation or failure.
 */
export function initWorldB(ctx) {
  const existing = _activeByCtx.get(ctx);
  if (existing && !existing.disposed) return existing.promise;

  const entry = { disposed: false, promise: null, handle: null };

  const initPromise = (async () => {
    let animeWorld = null;
    let celWorldGeo = null;
    let worldBArch = null;
    const wbScope = ctx.resources?.createScope?.('worldB') || null;
    if (ctx.resources && ctx.U) {
      for (const k in ctx.U) {
        const v = ctx.U[k]?.value;
        if (v && v.isTexture) ctx.resources.markShared(v);
      }
      if (ctx.sceneDepthTex) ctx.resources.markShared(ctx.sceneDepthTex);
      if (ctx.leafAtlas) ctx.resources.markShared(ctx.leafAtlas);
    }

    const cleanupPartial = () => {
      if (wbScope) {
        if (worldBArch?.root) wbScope.trackObject(worldBArch.root, true);
        if (celWorldGeo?.root) wbScope.trackObject(celWorldGeo.root, true);
      }
      if (animeWorld) {
        const idx = ctx.composer?.passes?.indexOf(animeWorld.celPass) ?? -1;
        if (idx >= 0) ctx.composer.passes.splice(idx, 1);
        animeWorld.dispose?.();
      }
      if (worldBArch) {
        worldBArch.dispose?.();
        ctx.scene?.remove?.(worldBArch.root);
      }
      if (celWorldGeo) {
        celWorldGeo.dispose?.();
        ctx.scene?.remove?.(celWorldGeo.root);
      }
      wbScope?.dispose?.();
      if (ctx.DYN) ctx.DYN.scanF = -999;
      if (ctx.SH) ctx.SH.needStatic = true;
    };

    try {
      animeWorld = createAnimeWorld({
        scene: ctx.scene,
        depthTex: ctx.sceneDepthTex,
        U: ctx.U,
        GLSL_COMMON: ctx.GLSL_COMMON,
        grassU: ctx.grassU,
        GPU: ctx.GPU,
        CFG: ctx.CFG,
        HI: ctx.state.HI,
      });

      celWorldGeo = createCelWorldGeo({
        scene: ctx.scene,
        U: ctx.U,
        GLSL_COMMON: ctx.GLSL_COMMON,
        patch: ctx.patch,
        TREES: ctx.TREES,
        PEDS: ctx.PEDS,
        TRAINS: ctx.TRAINS,
        VEH: ctx.VEH,
        CLOUDS: ctx.CLOUDS,
        JET_SPEC: ctx.JET_SPEC,
        MODB: ctx.MODB,
        GREEN: ctx.GREEN,
        GPU: ctx.GPU,
        CFG: ctx.CFG,
        inView: ctx.inView,
        trainAt: ctx.trainAt,
        CLIP: ctx.TRAINS.CLIP,
        SX0: ctx.SX0,
        SX1: ctx.SX1,
        SZ0: ctx.SZ0,
        SZ1: ctx.SZ1,
        hj: ctx.hj,
      });

      worldBArch = createWorldBArch({
        U: ctx.U,
        MODB: ctx.MODB,
        EXTRA_BLDG: ctx.WORLD_B_EXTRA_BLDG || [],
        LAMPS: ctx.LAMPS,
        CFG: ctx.CFG,
        GPU: ctx.GPU,
        inView: ctx.inView,
        maxAniso: ctx.renderer?.capabilities?.getMaxAnisotropy?.() || 4,
      });

      // Build World B meshes immediately upon explicit lazy load (camera-first chunking)
      celWorldGeo.ensureBuilt();
      worldBArch.ensureBuilt(ctx.CAM?.cur?.x || 0, ctx.CAM?.cur?.z || 0);

      // Pre-compile World B shaders off-scene (passing ctx.scene as targetScene) so Realism never flashes/z-fights!
      if (ctx.renderer.compileAsync) {
        const prevA = celWorldGeo.root.visible;
        const prevB = worldBArch.root.visible;
        const celWasAttached = celWorldGeo.root.parent === ctx.scene;
        if (celWasAttached) ctx.scene.remove(celWorldGeo.root);
        celWorldGeo.root.visible = true;
        worldBArch.root.visible = true;
        try {
          await ctx.renderer.compileAsync(worldBArch.root, ctx.state.cam, ctx.scene);
          if (!entry.disposed && !ctx.state?.contextLost) {
            await ctx.renderer.compileAsync(celWorldGeo.root, ctx.state.cam, ctx.scene);
          }
        } catch (_) {
          // Fallback to lazy draw compile if driver rejects async compile
        }
        celWorldGeo.root.visible = prevA;
        worldBArch.root.visible = prevB;
        if (celWasAttached && !entry.disposed) ctx.scene.add(celWorldGeo.root);
      }

      if (entry.disposed || ctx.state?.contextLost) {
        cleanupPartial();
        if (_activeByCtx.get(ctx) === entry) _activeByCtx.delete(ctx);
        throw new Error('World B initialization cancelled');
      }

      if (worldBArch.root.parent !== ctx.scene) ctx.scene.add(worldBArch.root);
      if (celWorldGeo.root.parent !== ctx.scene) ctx.scene.add(celWorldGeo.root);

      // Force immediate shadow-caster discovery so World B buildings & trees cast shadows on frame 1
      if (ctx.DYN) ctx.DYN.scanF = -999;
      if (ctx.SH) ctx.SH.needStatic = true;

      // Splice celPass cleanly right before BOKEH_PASS (or GRADE fallback) inside EffectComposer (never duplicate)
      if (ctx.composer.passes.indexOf(animeWorld.celPass) < 0) {
        if (ctx.PROF && typeof animeWorld.celPass.render === 'function' && !animeWorld.celPass._profWrapped) {
          const origCelRender = animeWorld.celPass.render.bind(animeWorld.celPass);
          animeWorld.celPass._profWrapped = true;
          animeWorld.celPass.render = (ren, wb, rb, dt, ma) => {
            const ok = !ctx.state.__warming && ctx.gpuTimerBegin?.('cel');
            try { return origCelRender(ren, wb, rb, dt, ma); }
            finally { if (ok) ctx.gpuTimerEnd?.(); }
          };
        }
        const targetPass = ctx.BOKEH_PASS || ctx.GRADE;
        let spliceIdx = targetPass ? ctx.composer.passes.indexOf(targetPass) : -1;
        if (spliceIdx < 0 && ctx.GRADE) spliceIdx = ctx.composer.passes.indexOf(ctx.GRADE);
        if (spliceIdx >= 0) {
          ctx.composer.passes.splice(spliceIdx, 0, animeWorld.celPass);
        } else {
          ctx.composer.addPass(animeWorld.celPass);
        }
      }
      animeWorld.resize(window.innerWidth, window.innerHeight, ctx.CFG.dpr);
      if (wbScope) {
        wbScope.trackObject(worldBArch.root, true);
        wbScope.trackObject(celWorldGeo.root, true);
        if (animeWorld.fx?.petals) wbScope.trackObject(animeWorld.fx.petals, true);
        if (animeWorld.fx?.wind) wbScope.trackObject(animeWorld.fx.wind, true);
        if (animeWorld.fx?.glare) wbScope.trackObject(animeWorld.fx.glare, true);
        if (animeWorld.celPass?.material) wbScope.trackMaterial(animeWorld.celPass.material, true);
      }

      const handle = {
        animeWorld,
        celWorldGeo,
        worldBArch,
        resize(w, h, dpr) {
          if (entry.disposed) return;
          animeWorld.resize(w, h, dpr);
        },
        dispose() {
          if (entry.disposed) return;
          entry.disposed = true;
          cleanupPartial();
          if (_activeByCtx.get(ctx) === entry) _activeByCtx.delete(ctx);
        },
      };
      entry.handle = handle;
      return handle;
    } catch (err) {
      entry.disposed = true;
      cleanupPartial();
      if (_activeByCtx.get(ctx) === entry) _activeByCtx.delete(ctx);
      throw err;
    }
  })();

  entry.promise = initPromise;
  _activeByCtx.set(ctx, entry);
  return initPromise;
}

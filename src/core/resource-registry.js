const TEX_PROPS = [
  'map', 'alphaMap', 'aoMap', 'bumpMap', 'displacementMap', 'emissiveMap',
  'envMap', 'lightMap', 'metalnessMap', 'normalMap', 'roughnessMap',
  'specularMap', 'gradientMap', 'clearcoatMap', 'clearcoatNormalMap',
  'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap',
  'transmissionMap', 'thicknessMap', 'iridescenceMap', 'iridescenceThicknessMap',
];

/**
 * Central GPU & CPU lifecycle ownership registry.
 * Every subsystem creates a named scope and registers geometries, materials,
 * owned textures, render targets, workers, DOM listeners, and cleanup callbacks.
 * Shared global textures marked via `markShared(tex)` are never disposed by child scopes.
 */
export function createResourceRegistry() {
  const scopes = new Map();
  const sharedTextures = new WeakSet();

  function markShared(tex) {
    if (tex && tex.isTexture) sharedTextures.add(tex);
    return tex;
  }

  function isSharedTexture(tex) {
    return !!(tex && sharedTextures.has(tex));
  }

  function createScope(name) {
    if (scopes.has(name)) {
      scopes.get(name).dispose();
    }
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();
    const renderTargets = new Set();
    const workers = new Set();
    const listeners = [];
    const cleanups = [];
    let disposed = false;

    const scope = {
      name,
      get disposed() { return disposed; },

      trackGeometry(geo) {
        if (!disposed && geo && typeof geo.dispose === 'function') geometries.add(geo);
        return geo;
      },

      trackMaterial(mat, ownTextures = false) {
        if (!disposed && mat && typeof mat.dispose === 'function') {
          materials.add(mat);
          if (ownTextures) {
            for (let i = 0; i < TEX_PROPS.length; i++) {
              const t = mat[TEX_PROPS[i]];
              if (t && t.isTexture && !sharedTextures.has(t)) textures.add(t);
            }
            if (mat.uniforms) {
              for (const k in mat.uniforms) {
                const v = mat.uniforms[k]?.value;
                if (v && v.isTexture && !sharedTextures.has(v)) textures.add(v);
              }
            }
          }
        }
        return mat;
      },

      trackTexture(tex) {
        if (!disposed && tex && typeof tex.dispose === 'function' && !sharedTextures.has(tex)) {
          textures.add(tex);
        }
        return tex;
      },

      trackRenderTarget(rt) {
        if (!disposed && rt && typeof rt.dispose === 'function') renderTargets.add(rt);
        return rt;
      },

      trackWorker(worker) {
        if (!disposed && worker && typeof worker.terminate === 'function') workers.add(worker);
        return worker;
      },

      trackListener(target, type, fn, opts) {
        if (!disposed && target && typeof target.addEventListener === 'function') {
          target.addEventListener(type, fn, opts);
          listeners.push([target, type, fn, opts]);
        }
      },

      trackCleanup(fn) {
        if (!disposed && typeof fn === 'function') cleanups.push(fn);
      },

      trackObject(root, ownTextures = false) {
        if (disposed || !root || typeof root.traverse !== 'function') return root;
        root.traverse(o => {
          if (o.geometry) scope.trackGeometry(o.geometry);
          if (o.material) {
            if (Array.isArray(o.material)) {
              for (let i = 0; i < o.material.length; i++) scope.trackMaterial(o.material[i], ownTextures);
            } else {
              scope.trackMaterial(o.material, ownTextures);
            }
          }
        });
        return root;
      },

      stats() {
        return {
          geometries: geometries.size,
          materials: materials.size,
          textures: textures.size,
          renderTargets: renderTargets.size,
          workers: workers.size,
          listeners: listeners.length,
          cleanups: cleanups.length,
        };
      },

      dispose() {
        if (disposed) return;
        disposed = true;
        for (let i = cleanups.length - 1; i >= 0; i--) {
          try { cleanups[i](); } catch (e) { console.warn(`[ResourceRegistry:${name}] cleanup error`, e); }
        }
        cleanups.length = 0;

        for (let i = listeners.length - 1; i >= 0; i--) {
          const [target, type, fn, opts] = listeners[i];
          try { target.removeEventListener(type, fn, opts); } catch (_) {}
        }
        listeners.length = 0;

        for (const w of workers) {
          try { w.terminate(); } catch (_) {}
        }
        workers.clear();

        for (const rt of renderTargets) {
          try { rt.dispose(); } catch (_) {}
        }
        renderTargets.clear();

        for (const tex of textures) {
          if (!sharedTextures.has(tex)) {
            try { tex.dispose(); } catch (_) {}
          }
        }
        textures.clear();

        for (const mat of materials) {
          try { mat.dispose(); } catch (_) {}
        }
        materials.clear();

        for (const geo of geometries) {
          try { geo.dispose(); } catch (_) {}
        }
        geometries.clear();

        scopes.delete(name);
      },
    };

    scopes.set(name, scope);
    return scope;
  }

  function getScope(name) {
    return scopes.get(name) || null;
  }

  function disposeScope(name) {
    const s = scopes.get(name);
    if (s) s.dispose();
  }

  function getSummary() {
    const byScope = {};
    const totals = { geometries: 0, materials: 0, textures: 0, renderTargets: 0, workers: 0, listeners: 0 };
    for (const [k, s] of scopes) {
      const st = s.stats();
      byScope[k] = st;
      totals.geometries += st.geometries;
      totals.materials += st.materials;
      totals.textures += st.textures;
      totals.renderTargets += st.renderTargets;
      totals.workers += st.workers;
      totals.listeners += st.listeners;
    }
    return { scopeCount: scopes.size, totals, byScope };
  }

  function disposeAll() {
    for (const s of Array.from(scopes.values())) s.dispose();
  }

  return { createScope, getScope, disposeScope, markShared, isSharedTexture, getSummary, disposeAll };
}

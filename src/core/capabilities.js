import { CITY_CONFIG } from '../config/city-config.js';

/**
 * Cross-platform CPU/GPU/WebGPU capability profiler & quality tiering engine.
 * Accurately classifies:
 * - Mac Apple Silicon (M1-M4 Base vs Pro/Max/Ultra, including Safari masked "Apple GPU")
 * - iPhone 15 Pro / 16 / 16 Pro+ (A17/A18 Pro) & iPad Pro M-series (never crushed to Tier 0 by pointer:coarse)
 * - Android flagships (Adreno 730/735/740/750/830+, ARM Mali-G715 / Immortalis-G715/G720/G925, Samsung Xclipse 940+)
 * - Desktop dGPUs (NVIDIA RTX/GTX, AMD RX, Intel Arc) vs iGPUs & software rasterizers (SwiftShader -> Tier 0)
 * - Async non-blocking WebGPU (navigator.gpu) adapter probe (shader-f16, vendor, architecture, limits)
 */

const UA = navigator.userAgent || '';
const PLAT = navigator.platform || '';
const IS_IOS = /iPhone|iPad|iPod/i.test(UA) || (PLAT === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_IPAD = /iPad/i.test(UA) || (PLAT === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_IPHONE = /iPhone|iPod/i.test(UA);
const IS_ANDROID = /Android/i.test(UA);
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches;
const SMALL_SCREEN = Math.min(window.screen?.width || innerWidth, window.screen?.height || innerHeight) < 600;

export const IS_PHONE = IS_IPHONE || (IS_ANDROID && SMALL_SCREEN) || (COARSE && SMALL_SCREEN);
export const IS_TABLET = IS_IPAD || (IS_ANDROID && !SMALL_SCREEN);
export const MOBILE = IS_PHONE; // Touch phone form factor (iPad Pro M-series is NOT treated as weak mobile)
export const TOUCH_DEVICE = COARSE || IS_IOS || IS_ANDROID;
export const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches;

const _qs = new URLSearchParams(location.search);

function probeWebGL2() {
  let raw = '';
  let mts = 4096;
  let maxUnits = 16;
  let max3D = 256;
  let maxSamples = 4;
  let colorBufferFloat = false;
  let colorBufferHalfFloat = false;
  let floatLinear = false;
  let hasTimerQuery = false;

  try {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const g = c.getContext('webgl2', { powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false });
    if (g) {
      try {
        const dbg = g.getExtension('WEBGL_debug_renderer_info');
        raw = dbg ? String(g.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : String(g.getParameter(g.RENDERER) || '');
        mts = g.getParameter(g.MAX_TEXTURE_SIZE) || 4096;
        maxUnits = g.getParameter(g.MAX_TEXTURE_IMAGE_UNITS) || 16;
        max3D = g.getParameter(g.MAX_3D_TEXTURE_SIZE) || 256;
        maxSamples = g.getParameter(g.MAX_SAMPLES) || 0;
        colorBufferFloat = !!g.getExtension('EXT_color_buffer_float');
        colorBufferHalfFloat = !!g.getExtension('EXT_color_buffer_half_float') || colorBufferFloat;
        floatLinear = !!g.getExtension('OES_texture_float_linear');
        // Safe EXT_disjoint_timer_query_webgl2 probe (isolated so Safari/Firefox/SwiftShader never throw or abort probe)
        try {
          const tq = g.getExtension('EXT_disjoint_timer_query_webgl2');
          if (
            tq &&
            typeof tq.TIME_ELAPSED_EXT === 'number' &&
            typeof tq.GPU_DISJOINT_EXT === 'number' &&
            typeof g.createQuery === 'function' &&
            typeof g.beginQuery === 'function' &&
            typeof g.endQuery === 'function' &&
            typeof g.getQueryParameter === 'function'
          ) {
            g.getParameter(tq.GPU_DISJOINT_EXT);
            hasTimerQuery = true;
          }
        } catch (_) {
          hasTimerQuery = false;
        }
      } finally {
        try { g.getExtension('WEBGL_lose_context')?.loseContext(); } catch (_) {}
      }
    }
  } catch (_) {
    // Fallback to conservative probe defaults
  }

  return { raw, mts, maxUnits, max3D, maxSamples, colorBufferFloat, colorBufferHalfFloat, floatLinear, hasTimerQuery };
}

export function detectHardware() {
  const gl = probeWebGL2();
  const cores = navigator.hardwareConcurrency || 8;
  const memGB = navigator.deviceMemory || 0;
  const dprRaw = window.devicePixelRatio || 1;
  const isMac = /Mac/i.test(PLAT) && !IS_IOS;

  const isSoftware = /SwiftShader|llvmpipe|Software|Microsoft Basic|WARP/i.test(gl.raw);
  const isAppleRaw = /Apple (M\d|GPU)/i.test(gl.raw);
  const isAppleSilicon = !IS_IOS && (isAppleRaw || (isMac && gl.mts >= 16384 && !/Intel|AMD|Radeon|NVIDIA/i.test(gl.raw)));
  const isAppleProMax = isAppleSilicon && (
    /Apple M\d+ (Pro|Max|Ultra)/i.test(gl.raw) ||
    (isAppleRaw && !/Apple M\d\b/i.test(gl.raw) && cores >= 10)
  );
  const isAppleM3M4 = isAppleSilicon && /Apple M[3-9]/i.test(gl.raw);

  const isIntelArc = /Intel.*Arc/i.test(gl.raw);
  const isHighDiscrete = /RTX\s*(30[7-9]0|40[6-9]0|50\d\d)|RX\s*(6[89]00|7[7-9]00|90\d\d)|Radeon Pro (5[5-9]|W6|Vega)/i.test(gl.raw);
  const isMidDiscrete = /RTX\s*(20\d\d|30[56]0|4050)|GTX\s*(10[6-8]0|16[56]0)|RX\s*(5[6-9]00|6[67]00|7600)/i.test(gl.raw) || isIntelArc;
  const isIntegrated = !isIntelArc && /Intel|UHD|Iris|Radeon\(TM\) Graphics|Vega \d+ Graphics/i.test(gl.raw);

  // Mobile flagship GPU classification (iPhone 13-16+ incl. Display Zoom 693pt, iPad Pro M-series, Pixel 8/9 Tensor Mali-G715, Dimensity 9200/9300/9400 Immortalis, SD 8 Gen 1/2/3/8s/Elite Adreno 730+, Xclipse)
  const screenLong = Math.max(window.screen?.width || innerWidth, window.screen?.height || innerHeight);
  const isModernIPhone = IS_IPHONE && dprRaw >= 3 && screenLong >= 693 && gl.mts >= 8192;
  const isProIPad = IS_IPAD && gl.mts >= 16384 && (cores >= 8 || screenLong >= 1180); // iPad Pro M1-M4 / Air M2+
  const isAndroidFlagship = IS_ANDROID && /(?:Adreno(?:\s*\(TM\))?\s*(?:7[3-9]\d|8\d\d)|(?:Mali|Immortalis)-G(?:715|720|9\d\d)|Xclipse\s*9[4-9]\d)/i.test(gl.raw);
  const isLowMobileGPU = /Mali-G[5-7]\d\b|Mali-T|Adreno\s*\(TM\)\s*[3-6]\d\d|PowerVR/i.test(gl.raw);

  let tier = 2;
  let profile = 'desktop-mid';

  if (isSoftware) {
    tier = 0;
    profile = 'software';
  } else if (IS_IPHONE) {
    tier = isModernIPhone ? 1 : 0;
    profile = isModernIPhone ? 'iphone-modern' : 'iphone-legacy';
  } else if (IS_IPAD) {
    tier = isProIPad ? 2 : 1;
    profile = isProIPad ? 'ipad-m-series' : 'ipad-base';
  } else if (IS_ANDROID) {
    if (isAndroidFlagship && (!memGB || memGB >= 6)) {
      tier = 1;
      profile = 'android-flagship';
    } else {
      tier = 0;
      profile = 'android-mid';
    }
  } else if (isAppleProMax || isHighDiscrete) {
    tier = 3;
    profile = isAppleProMax ? 'mac-pro-max' : 'discrete-high';
  } else if (isAppleSilicon) {
    tier = 2;
    profile = isAppleM3M4 ? 'mac-m3-m4' : 'mac-m-base';
  } else if (isMidDiscrete) {
    tier = 2;
    profile = isIntelArc ? 'intel-arc' : 'discrete-mid';
  } else if (isIntegrated) {
    tier = 1;
    profile = isMac ? 'mac-intel' : 'integrated';
  } else if (isLowMobileGPU || gl.mts < 8192) {
    tier = 0;
    profile = 'low-gpu';
  } else if (memGB && memGB <= 4) {
    tier = Math.min(tier, 1);
    profile = 'low-mem';
  }

  // Respect saved adaptive calibration (v3 key flushes broken v2 cold-boot Tier-0 traps on Apple Silicon / desktop GPUs)
  const capTier = isSoftware ? 0 : (IS_IPHONE ? 1 : (IS_ANDROID ? (isAndroidFlagship ? 1 : 0) : (IS_IPAD ? 2 : 3)));
  const minTier = (!isSoftware && (isAppleSilicon || isHighDiscrete || isMidDiscrete)) ? 1 : 0;
  const storeKey = `dio.prof.v3.${profile}|${Math.round(screen.width)}x${Math.round(screen.height)}`;
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(storeKey) || 'null');
  } catch (_) {
    saved = null;
  }

  const baseTier = tier;
  if (saved && typeof saved.adj === 'number') {
    tier = Math.max(minTier, Math.min(capTier, baseTier + saved.adj));
  }

  const qTier = _qs.get('tier');
  if (qTier !== null && /^[0-3]$/.test(qTier)) {
    tier = Number(qTier);
  }

  const timerQuery = !isSoftware && gl.hasTimerQuery;

  const gpu = {
    raw: gl.raw || 'unknown',
    mts: gl.mts,
    maxUnits: gl.maxUnits,
    max3D: gl.max3D,
    maxSamples: gl.maxSamples,
    colorBufferFloat: gl.colorBufferFloat,
    colorBufferHalfFloat: gl.colorBufferHalfFloat,
    floatLinear: gl.floatLinear,
    hasTimerQuery: timerQuery,
    timerQuery,
    cores,
    memGB,
    isMac,
    isIOS: IS_IOS,
    isIPhone: IS_IPHONE,
    isIPad: IS_IPAD,
    isAndroid: IS_ANDROID,
    isApple: isAppleSilicon || IS_IOS,
    isAppleProMax,
    isSoftware,
    tier,
    base: baseTier,
    cap: capTier,
    profile,
    storeKey,
    webgpu: {
      supported: typeof navigator !== 'undefined' && 'gpu' in navigator,
      probed: false,
      vendor: '',
      architecture: '',
      device: '',
      shaderF16: false,
      maxStorageBuffer: 0,
    },
  };

  return gpu;
}

/**
 * Non-blocking WebGPU adapter probe (with 250ms timeout).
 * Refines hardware telemetry for M-series, A17/A18 Pro, and modern Android Chrome even when WebGL2 strings are masked.
 */
export async function probeWebGPU(gpu) {
  if (!gpu?.webgpu?.supported || !navigator.gpu?.requestAdapter) return gpu?.webgpu || null;
  let tid = 0;
  try {
    const adapter = await Promise.race([
      navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }),
      new Promise(resolve => { tid = setTimeout(() => resolve(null), 250); }),
    ]);
    if (!adapter) return gpu.webgpu;
    const info = adapter.info || (typeof adapter.requestAdapterInfo === 'function' ? await adapter.requestAdapterInfo() : null);
    gpu.webgpu.probed = true;
    gpu.webgpu.vendor = info?.vendor || '';
    gpu.webgpu.architecture = info?.architecture || '';
    gpu.webgpu.device = info?.device || '';
    gpu.webgpu.shaderF16 = adapter.features?.has?.('shader-f16') || false;
    gpu.webgpu.maxStorageBuffer = adapter.limits?.maxStorageBufferBindingSize || 0;
  } catch (_) {
    // WebGPU unavailable or denied; stay cleanly on WebGL2
  } finally {
    if (tid) clearTimeout(tid);
  }
  return gpu.webgpu;
}

export function createConfig(gpu) {
  const T3 = (a, b, c) => (gpu.tier <= 0 ? a : gpu.tier === 1 ? b : c);
  const T4 = (a, b, c, d) => [a, b, c, d][gpu.tier];

  // Balanced Retina DPR cap: crisp with TAA + CAS sharpen while slashing 25-35% fillrate & thermal load on Apple Silicon / laptops
  const dprCap = gpu.isIPhone
    ? (gpu.tier >= 1 ? 1.25 : 1.00)
    : gpu.isAndroid
      ? (gpu.tier >= 1 ? 1.20 : 1.00)
      : T4(1.00, 1.15, 1.30, 1.40);

  const qDpr = parseFloat(_qs.get('dpr') || '0');
  const dprMax = qDpr > 0 ? Math.min(2, qDpr) : dprCap;

  const isLowRamMobile = gpu.isIOS || gpu.isAndroid;
  const fastMobile = Boolean(MOBILE && gpu.tier === 0);

  return {
    T3,
    T4,
    fastMobile,
    pitch: Math.atan(1 / Math.SQRT2),
    frustumH: 900,
    zoom: { min: 0.18, max: 36, start: 1.5 },
    start: [CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat],
    yaw: Math.PI / 4,
    hour: 7 + 41 / 60,
    shadow: T4(1536, 2048, 2048, 3072),
    dynShadow: T4(512, 512, 768, 1024),
    cityShadow: T4(1024, 1536, 2048, 2048),
    dynEvery: T4(4, 3, 3, 3),
    taa: !fastMobile && !_qs.has('notaa'),
    msaa: fastMobile ? 2 : (_qs.has('notaa') ? T4(0, 2, 2, 2) : 0),
    bloomMips: T4(3, 3, 4, 4),
    gtaoSamples: T4(0, 4, 5, 6),
    dprMax,
    dpr: Math.min(window.devicePixelRatio || 1, dprMax),
    ao: fastMobile ? false : (gpu.tier >= 1 && !gpu.isSoftware),
    vol: fastMobile ? false : !gpu.isSoftware,
    volN: T4(6, 8, 10, 12),
    volScale: T4(0.25, 0.30, 0.34, 0.38),
    cloudScale: T4(0.32, 0.40, 0.42, 0.46),
    cloudSteps: T4(24, 28, 32, 36),
    cloudMaxPerPx: T4(2, 2, 2, 2),
    cloudShadowSteps: T4(1, 1, 1, 2),
    cirrusLayers: T4(1, 1, 1, 2),
    surfCell: (isLowRamMobile && gpu.tier <= 1) ? 4 : 2,
    bakeMaxRes: isLowRamMobile ? 1024 : T4(1024, 1536, 2048, 2048),
    lodK: T4(0.62, 0.82, 0.94, 1.0),
    atlas: T4(384, 512, 640, 768),
    wind: [0.86, 0.5, 1.0],
    leaves: T4(24, 34, 42, 48),
    falling: T4(80, 180, 260, 340),
    grass: T4(3500, 7500, 11000, 15000),
    birds: T4(24, 42, 60, 72),
    traffic: {
      car: T4(1500, 2300, 3100, 3800),
      taxi: T4(240, 380, 500, 620),
      boxvan: T4(140, 220, 300, 360),
      truck: T4(110, 180, 240, 300),
      container: T4(70, 115, 155, 195),
      moto: T4(1850, 2900, 3800, 4600),
      bus: T4(190, 240, 290, 330),
      coach: T4(70, 105, 140, 175),
      bajaj: T4(100, 160, 210, 260),
      mikro: T4(110, 175, 235, 285),
    },
    peds: T4(700, 1400, 2100, 2700),
    cam: { smooth: 7.5 },
    tilt: { band: 0.145, maxPx: 17 },
    fpsCap: gpu.isSoftware ? 30 : 60,
  };
}

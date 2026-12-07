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

const UA = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
const PLAT = typeof navigator !== 'undefined' ? (navigator.platform || '') : '';
const MAX_TOUCH = typeof navigator !== 'undefined' ? (navigator.maxTouchPoints || 0) : 0;
const IS_IOS = /iPhone|iPad|iPod/i.test(UA) || (PLAT === 'MacIntel' && MAX_TOUCH > 1);
const IS_IPAD = /iPad/i.test(UA) || (PLAT === 'MacIntel' && MAX_TOUCH > 1);
const IS_IPHONE = /iPhone|iPod/i.test(UA);
const IS_ANDROID = /Android/i.test(UA);
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches;
const _SCR_W = typeof window !== 'undefined' ? (window.screen?.width || window.innerWidth || 1280) : 1280;
const _SCR_H = typeof window !== 'undefined' ? (window.screen?.height || window.innerHeight || 720) : 720;
const SMALL_SCREEN = Math.min(_SCR_W, _SCR_H) < 600;

const _DEV_MEM = typeof navigator !== 'undefined' ? (Number(navigator.deviceMemory) || 0) : 0;

export function detectMobileAndConstrained(env = {}) {
  const ua = env.ua !== undefined ? String(env.ua || '') : UA;
  const platform = env.platform !== undefined ? String(env.platform || '') : PLAT;
  const maxTouchPoints = env.maxTouchPoints !== undefined ? (Number(env.maxTouchPoints) || 0) : MAX_TOUCH;
  const deviceMemory = env.deviceMemory !== undefined ? (Number(env.deviceMemory) || 0) : _DEV_MEM;

  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
  const isIPhone = /iPhone|iPod/i.test(ua);
  const isIPad = /iPad/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isMobile = Boolean(isIOS || isAndroid || /Mobile/i.test(ua));
  const isLowMemory = deviceMemory > 0 && deviceMemory <= 4;
  const isConstrainedDevice = Boolean(isMobile || isLowMemory);

  return {
    isIOS,
    isIPhone,
    isIPad,
    isAndroid,
    isMobile,
    isLowMemory,
    isConstrainedDevice,
    skipHeavyBakes: isConstrainedDevice,
    skipHeavySubsystems: isMobile,
    mobileCorridorCapM: isMobile ? 1400 : 0,
  };
}

const _BOOT_ENV = detectMobileAndConstrained();
export const IS_PHONE = IS_IPHONE || (IS_ANDROID && SMALL_SCREEN) || (COARSE && SMALL_SCREEN);
export const IS_TABLET = IS_IPAD || (IS_ANDROID && !SMALL_SCREEN);
export const MOBILE = IS_PHONE; // Touch phone form factor (iPad Pro M-series is NOT treated as weak mobile)
export const IS_MOBILE = _BOOT_ENV.isMobile;
export const IS_CONSTRAINED_DEVICE = _BOOT_ENV.isConstrainedDevice;
export const TOUCH_DEVICE = COARSE || IS_IOS || IS_ANDROID;
export const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches;

const _qs = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams('');

export const QUALITY_ORDER = ['lite', 'balanced', 'ultra'];

export const QUALITY_PRESETS = Object.freeze({
  lite: Object.freeze({
    tier: 0,
    label: 'Lite',
    directRender: true,
    shadows: false,
    dprMax: 1.0,
    shadow: 0,
    cityShadow: 0,
    dynShadow: 0,
    dynEvery: 8,
    shadowThrottleMs: 220,
    ao: false,
    gtaoSamples: 0,
    gtaoPdSamples: 3,
    sscs: false,
    vol: false,
    volN: 0,
    volScale: 0.25,
    clouds: false,
    cloudScale: 0.25,
    cloudSteps: 16,
    cloudMaxPerPx: 1,
    cloudShadowSteps: 1,
    cirrusLayers: 0,
    cirrusScale: 0.20,
    taa: false,
    msaa: 0,
    bloom: false,
    bloomMips: 0,
    bokeh: false,
    bokehFast: true,
    bakedAO: true,
    perceivedUltraForward: true,
    toneMapping: 'aces',
  }),
  balanced: Object.freeze({
    tier: 1,
    label: 'Bal',
    directRender: false,
    shadows: true,
    dprMax: 1.25,
    shadow: 1536,
    cityShadow: 1024,
    dynShadow: 512,
    dynEvery: 4,
    shadowThrottleMs: 120,
    ao: true,
    gtaoSamples: 4,
    gtaoPdSamples: 3,
    sscs: true,
    vol: true,
    volN: 8,
    volScale: 0.30,
    clouds: true,
    cloudScale: 0.33,
    cloudSteps: 24,
    cloudMaxPerPx: 2,
    cloudShadowSteps: 1,
    cirrusLayers: 1,
    cirrusScale: 0.25,
    taa: true,
    msaa: 0,
    bloom: true,
    bloomMips: 3,
    bokeh: true,
    bokehFast: true,
    bakedAO: true,
    perceivedUltraForward: false,
    toneMapping: 'agx',
  }),
  ultra: Object.freeze({
    tier: 2,
    label: 'Ultra',
    directRender: false,
    shadows: true,
    dprMax: 1.5,
    shadow: 3072,
    cityShadow: 2048,
    dynShadow: 1024,
    dynEvery: 3,
    shadowThrottleMs: 85,
    ao: true,
    gtaoSamples: 6,
    gtaoPdSamples: 6,
    sscs: true,
    vol: true,
    volN: 12,
    volScale: 0.38,
    clouds: true,
    cloudScale: 0.46,
    cloudSteps: 36,
    cloudMaxPerPx: 2,
    cloudShadowSteps: 2,
    cirrusLayers: 2,
    cirrusScale: 0.33,
    taa: true,
    msaa: 0,
    bloom: true,
    bloomMips: 4,
    bokeh: true,
    bokehFast: false,
    bakedAO: true,
    perceivedUltraForward: false,
    toneMapping: 'agx',
  }),
});

export function normalizeQualityPreset(name) {
  if (name === null || name === undefined) return null;
  const s = String(name).trim().toLowerCase();
  if (s === 'lite' || s === '0' || s === 'low') return 'lite';
  if (s === 'bal' || s === 'balanced' || s === '1' || s === 'med' || s === 'medium') return 'balanced';
  if (s === 'ultra' || s === '2' || s === 'high') return 'ultra';
  return null;
}

export function classifyGpuPreset(rawRenderer = '', opts = {}) {
  const raw = String(rawRenderer || '');
  const {
    isIOS = false,
    isPhone = false,
    isAndroid = false,
    isProIPad = false,
    isAppleProMax = false,
    mts = 8192,
    memGB = 0,
  } = opts;

  if (/SwiftShader|llvmpipe|Software|Microsoft Basic|WARP/i.test(raw)) return 'lite';
  if (isPhone) return 'lite';
  if (isIOS && !isProIPad) return 'lite';
  if (isAndroid && !isProIPad) return 'lite';
  if (mts > 0 && mts < 8192) return 'lite';
  if (memGB > 0 && memGB <= 4) return 'lite';

  const isIntelArcDiscrete = /Intel.*Arc.*\b[AB]\d{3}\b/i.test(raw);
  if (isIntelArcDiscrete) return 'balanced';

  const isHighDiscrete = /RTX\s*(30[7-9]0|40[6-9]0|50\d\d)|RX\s*(6[89]00|7[7-9]00|90\d\d)|Radeon Pro (5[5-9]|W6|Vega)/i.test(raw);
  if (isAppleProMax || isHighDiscrete) return 'ultra';

  const isDiscreteRadeon = /RX\s*\d|Radeon Pro|Radeon VII/i.test(raw);
  const isIntegratedIntel = /Intel|UHD|HD Graphics|Iris/i.test(raw);
  const isIntegratedAmd = !isDiscreteRadeon && /Radeon\s*\(TM\)\s*Graphics|Radeon\s*Vega\s*\d+|Radeon\s*R[2-7]\b|Radeon\s*\d{3}M\b/i.test(raw);
  if (isIntegratedIntel || isIntegratedAmd) return 'lite';

  return 'balanced';
}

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
  const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 8) : 8;
  const memGB = typeof navigator !== 'undefined' ? (navigator.deviceMemory || 0) : 0;
  const dprRaw = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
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
  const screenLong = Math.max(_SCR_W, _SCR_H);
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

  const defaultQuality = classifyGpuPreset(gl.raw, {
    isMac,
    isIOS: IS_IOS,
    isPhone: IS_PHONE,
    isIPad: IS_IPAD,
    isAndroid: IS_ANDROID,
    isProIPad,
    isAppleSilicon,
    isAppleProMax,
    mts: gl.mts,
    memGB,
  });

  let savedQuality = null;
  try {
    savedQuality = normalizeQualityPreset(localStorage.getItem('kartascope.quality'));
  } catch (_) {
    savedQuality = null;
  }
  const qQuality = normalizeQualityPreset(_qs.get('quality') ?? _qs.get('q'));
  const quality = qQuality || savedQuality || defaultQuality;
  if (defaultQuality === 'lite' && isIntegrated) {
    tier = Math.min(tier, 0);
  }

  const timerQuery = !isSoftware && gl.hasTimerQuery;
  const envProfile = detectMobileAndConstrained({
    ua: UA,
    platform: PLAT,
    maxTouchPoints: MAX_TOUCH,
    deviceMemory: memGB,
  });
  const forceFullCity = _qs.get('fullcity') === '1';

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
    isMobile: envProfile.isMobile,
    isConstrainedDevice: envProfile.isConstrainedDevice,
    skipHeavyBakes: envProfile.skipHeavyBakes && !forceFullCity,
    skipHeavySubsystems: envProfile.skipHeavySubsystems && !forceFullCity,
    mobileCorridorCapM: forceFullCity ? 0 : envProfile.mobileCorridorCapM,
    isApple: isAppleSilicon || IS_IOS,
    isAppleProMax,
    isSoftware,
    tier,
    base: baseTier,
    cap: capTier,
    profile,
    storeKey,
    defaultQuality,
    quality,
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

export function applyPresetToConfig(cfg, presetName, dprRaw = 1, opts = {}) {
  const key = normalizeQualityPreset(presetName) || 'balanced';
  const preset = QUALITY_PRESETS[key];
  const { qDpr = 0, noTaa = false, fastMobile = false, maxTexSize = 4096 } = opts;
  const isMobile = Boolean(opts.isMobile ?? cfg.isMobile);

  Object.assign(cfg, preset);
  cfg.quality = key;
  cfg.qualityTier = preset.tier;
  if (maxTexSize > 0 && cfg.shadow > maxTexSize) {
    cfg.shadow = maxTexSize;
  }
  if (fastMobile || isMobile) {
    if (key === 'lite') {
      cfg.ao = false;
      cfg.vol = false;
      cfg.taa = false;
    } else if (fastMobile) {
      cfg.ao = false;
      cfg.vol = false;
      cfg.taa = false;
    }
  }
  if (noTaa) {
    cfg.taa = false;
  }
  const presetDprMax = (key === 'lite' && isMobile) ? 1.25 : preset.dprMax;
  cfg.dprMax = qDpr > 0 ? Math.min(2, qDpr) : presetDprMax;
  cfg.dpr = Math.min(dprRaw || 1, cfg.dprMax);
  return cfg;
}

export function createConfig(gpu) {
  const T3 = (a, b, c) => (gpu.tier <= 0 ? a : gpu.tier === 1 ? b : c);
  const T4 = (a, b, c, d) => [a, b, c, d][gpu.tier];

  const qDpr = parseFloat(_qs.get('dpr') || '0');
  const dprRaw = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
  const isMobile = Boolean(gpu.isMobile || gpu.isIOS || gpu.isAndroid);
  const isConstrainedDevice = Boolean(gpu.isConstrainedDevice ?? (isMobile || (gpu.memGB > 0 && gpu.memGB <= 4)));
  const isLowRamMobile = isMobile;
  const fastMobile = Boolean(MOBILE && gpu.tier === 0);

  const cfg = {
    T3,
    T4,
    fastMobile,
    isMobile,
    isConstrainedDevice,
    skipHeavyBakes: Boolean(gpu.skipHeavyBakes ?? isConstrainedDevice),
    skipHeavySubsystems: Boolean(gpu.skipHeavySubsystems ?? isMobile),
    mobileCorridorCapM: gpu.mobileCorridorCapM !== undefined ? gpu.mobileCorridorCapM : (isMobile ? 1400 : 0),
    pitch: Math.atan(1 / Math.SQRT2),
    frustumH: 900,
    zoom: { min: 0.18, max: 36, start: 1.5 },
    start: [CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat],
    yaw: Math.PI / 4,
    hour: 7 + 41 / 60,
    surfCell: (isLowRamMobile && gpu.tier <= 1) ? 4 : 2,
    bakeMaxRes: isLowRamMobile ? 1024 : T4(1024, 1536, 2048, 2048),
    lodK: T4(0.62, 0.82, 0.94, 1.0),
    atlas: T4(384, 512, 640, 768),
    wind: [0.86, 0.5, 1.0],
    leaves: T4(18, 34, 42, 48),
    falling: T4(40, 180, 260, 340),
    grass: T4(1800, 7500, 11000, 15000),
    birds: T4(16, 42, 60, 72),
    traffic: {
      car: T4(560, 2300, 3100, 3800),
      taxi: T4(90, 380, 500, 620),
      boxvan: T4(55, 220, 300, 360),
      truck: T4(45, 180, 240, 300),
      container: T4(25, 115, 155, 195),
      moto: T4(680, 2900, 3800, 4600),
      bus: T4(80, 240, 290, 330),
      coach: T4(25, 105, 140, 175),
      bajaj: T4(40, 160, 210, 260),
      mikro: T4(45, 175, 235, 285),
    },
    peds: T4(280, 1400, 2100, 2700),
    cam: { smooth: 7.5 },
    tilt: { band: 0.145, maxPx: 17 },
    fpsCap: gpu.isSoftware ? 30 : 60,
  };

  return applyPresetToConfig(cfg, gpu.quality || 'balanced', dprRaw, {
    qDpr,
    noTaa: _qs.has('notaa'),
    fastMobile,
    isMobile,
    maxTexSize: gpu.mts || 4096,
  });
}

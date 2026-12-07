# KartaScope

**KartaScope** is a real-time WebGL2 / Three.js r180 3D Urban Digital Twin & Living-City Simulator for **Yogyakarta, Indonesia**.

## Architecture
- **Single Source of Truth**: `src/config/city-config.js` (origin at **Tugu Pal Putih, Yogyakarta** `-7.7829°, 110.3670°`, ~113 m ASL).
- **Procedural Engine**: Modular ES architecture (`src/core/`, `src/engine/`, `src/world/`, `src/sim/`, `src/atmosphere/`, `src/audio/`, `src/post/`, `src/world-b/`).
- **Code-Split Districts**: Lazy-loaded district & landmark registry in `src/world/districts/registry.js`.

## Run Locally

Requires Node.js 18+.

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:8098/` in a WebGL2-capable browser.

## Verification Gates

```bash
npm test
npm run audit:perf
npm run build
```

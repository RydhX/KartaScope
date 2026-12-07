import { defineConfig } from 'vite';

const KARTASCOPE_BANNER = '/*! KartaScope | Yogyakarta 3D Urban Digital Twin | MIT License */\n';

const kartascopeBannerPlugin = {
  name: 'kartascope-banner',
  apply: 'build',
  generateBundle(_, bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type === 'chunk' && chunk.fileName.endsWith('.js')) {
        chunk.code = KARTASCOPE_BANNER + chunk.code;
      }
    }
  },
};

export default defineConfig({
  base: '/',
  publicDir: 'public',
  plugins: [kartascopeBannerPlugin],
  server: {
    host: '127.0.0.1',
    port: 8098,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 8098,
    strictPort: true,
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'vendor-three';
          if (id.includes('node_modules/motion')) return 'vendor-motion';
          if (id.includes('/src/world-b/')) return 'world-b';
          if (id.includes('/src/world/arch/')) return 'arch-kernel';
          if (id.includes('/src/world/')) return 'city-world';
          if (id.includes('/src/sim/')) return 'city-sim';
          if (id.includes('/src/post/') || id.includes('/src/atmosphere/')) return 'city-atmosphere';
          return undefined;
        },
      },
    },
  },
});

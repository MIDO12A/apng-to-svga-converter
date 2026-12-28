import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', '@fe-daily/libimagequant-wasm', 'libpag', '@imgly/background-removal'],
      include: ['protobufjs/minimal']
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {
        ignored: [
          '**/ffmpeg-8.1.1/**',
          '**/vaptool_win_v2.0.6/**',
          '**/animtool-src/**',
          '**/SVGAConverter_AE/**',
          '**/New folder/**',
          '**/temp_extract/**',
          '**/test_demo/**',
          '**/test_extract/**',
          '**/public/**',
        ],
      },
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp'
      }
    },
  };
});

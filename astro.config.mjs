import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import tailwindcss from '@tailwindcss/vite';

const BUILD_ID = 'b-' + Date.now().toString(36);

export default defineConfig({
  output: 'server',
  site: 'https://proteusmatrix.com',
  adapter: cloudflare({
    imageService: 'passthrough',
    platformProxy: {
      enabled: true,
    },
  }),
  vite: {
    plugins: [tailwindcss()],
    define: {
      __MATRIX_BUILD_ID__: JSON.stringify(BUILD_ID),
    },
    worker: {
      format: 'es',
    },
    build: {
      sourcemap: false,
      minify: 'esbuild',
    },
  },
});

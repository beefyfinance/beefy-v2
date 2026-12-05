import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { chainLoadersPlugin } from './tools/bundle/chain-loaders-plugin.ts';
import { muiCompatSvgrPlugin, standardSvgrPlugin } from './tools/bundle/svgr.ts';

// biome-ignore lint/style/noDefaultExport: required for Vite
export default defineConfig({
  plugins: [standardSvgrPlugin(), muiCompatSvgrPlugin(), chainLoadersPlugin()],
  // .riv files are imported as urls; without this vite tries to parse them as JS
  assetsInclude: ['**/*.riv'],
  resolve: {
    alias: [
      // the package's main entry is its Node build; the app runs the IndexedDB one
      {
        find: /^@walletconnect\/keyvaluestorage$/,
        replacement: fileURLToPath(
          new URL('./node_modules/@walletconnect/keyvaluestorage/dist/index.es.js', import.meta.url)
        ),
      },
    ],
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
    passWithNoTests: true,
    globalSetup: ['./vitest.global-setup.ts'],
    server: {
      deps: {
        // so vi.mock intercepts the wallet SDK imports inside the connectors
        inline: [/@wagmi\/connectors/],
      },
    },
  },
});

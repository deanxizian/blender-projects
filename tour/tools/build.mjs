import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const modules = path.resolve(process.env.TOUR_NODE_MODULES || path.join(root, 'node_modules'));
const { build } = await import(pathToFileURL(path.join(modules, 'vite/dist/node/index.js')).href);
const three = path.join(modules, 'three');

await build({
  configFile: false,
  root,
  base: './',
  publicDir: false,
  resolve: { alias: [
    { find: /^three$/, replacement: three + '/build/three.module.js' },
    { find: /^three\/addons\//, replacement: three + '/examples/jsm/' },
  ] },
  build: {
    target: 'es2022',
    outDir: 'site',
    // The shared scene files and license notices live in the release directory.
    emptyOutDir: false,
    modulePreload: false,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 900,
    rolldownOptions: { output: { entryFileNames: 'tour.js', assetFileNames: '[name][extname]' } },
  },
});

import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(
  await readFile(new URL('../apps/api/package.json', import.meta.url), 'utf8'),
);
await mkdir(new URL('../apps/api/dist', import.meta.url), { recursive: true });
await build({
  absWorkingDir: root,
  entryPoints: ['apps/api/src/index.ts'],
  outfile: 'apps/api/dist/index.js',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  external: Object.keys(manifest.dependencies).filter(
    (name) => name !== '@contact-workspace/shared',
  ),
  sourcemap: true,
  logLevel: 'info',
});

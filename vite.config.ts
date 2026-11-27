import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';

const root = fileURLToPath(new URL('./', import.meta.url));

export function createViteConfig(environment: Record<string, string>): UserConfig {
  function port(name: string, fallback: number) {
    const value = environment[name] === undefined ? fallback : Number(environment[name]);
    if (!Number.isInteger(value) || value < 1 || value > 65535) {
      throw new Error(`${name} must be an integer between 1 and 65535.`);
    }
    return value;
  }

  // Wildcard API bind addresses are not client destinations.
  const apiHost = environment.HOST ?? '127.0.0.1';
  const targetHost = ['0.0.0.0', '::'].includes(apiHost) ? '127.0.0.1' : apiHost;
  const target =
    environment.API_PROXY_TARGET ||
    `http://${targetHost.includes(':') ? `[${targetHost}]` : targetHost}:${port('PORT', 4000)}`;
  const url = new URL(target);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('API_PROXY_TARGET must be an HTTP or HTTPS URL.');
  }

  return {
    plugins: [react()],
    envDir: root,
    build: { outDir: 'dist/client', emptyOutDir: true },
    server: {
      host: environment.WEB_HOST ?? '127.0.0.1',
      port: port('WEB_PORT', 5173),
      strictPort: true,
      proxy: { '/api': target },
    },
  };
}

export default defineConfig(({ mode }) => {
  // These values are consumed by the dev server; only VITE_* variables are exposed to clients.
  return createViteConfig(loadEnv(mode, root, ''));
});

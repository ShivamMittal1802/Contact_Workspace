// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createViteConfig } from '../../vite.config';

describe('development environment configuration', () => {
  it('uses configured API and web addresses without exposing server variables', () => {
    const config = createViteConfig({
      HOST: 'localhost',
      PORT: '4321',
      WEB_HOST: '0.0.0.0',
      WEB_PORT: '5432',
      MONGODB_URI: 'mongodb://private-user:private-password@private-host/database',
    });
    expect(config.server).toMatchObject({
      host: '0.0.0.0',
      port: 5432,
      strictPort: true,
      proxy: { '/api': 'http://localhost:4321' },
    });
    expect(JSON.stringify(config)).not.toContain('private-password');
    expect(config.envPrefix).toBeUndefined();
  });

  it('connects to a loopback address when the API listens on all interfaces', () => {
    for (const HOST of ['0.0.0.0', '::']) {
      expect(createViteConfig({ HOST, PORT: '4321' }).server?.proxy).toEqual({
        '/api': 'http://127.0.0.1:4321',
      });
    }
    expect(createViteConfig({ HOST: '::1' }).server?.proxy).toEqual({
      '/api': 'http://[::1]:4000',
    });
  });

  it('supports an explicit proxy target and rejects invalid ports and protocols', () => {
    expect(createViteConfig({ API_PROXY_TARGET: 'https://api.example.com' }).server?.proxy).toEqual(
      { '/api': 'https://api.example.com' },
    );
    for (const name of ['PORT', 'WEB_PORT']) {
      for (const value of ['', '0', '65536', '1.5', 'abc']) {
        expect(() => createViteConfig({ [name]: value })).toThrow(name);
      }
    }
    expect(() => createViteConfig({ API_PROXY_TARGET: 'ftp://api.example.com' })).toThrow(
      'HTTP or HTTPS',
    );
  });
});

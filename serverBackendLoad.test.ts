import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import app from './api/index.ts';

const require = createRequire(import.meta.url);

test('jwks-rsa loads jose via CommonJS and converts JWK to SPKI PEM', async () => {
  const { retrieveSigningKeys } = require('jwks-rsa/src/utils') as {
    retrieveSigningKeys: (jwks: unknown[]) => Promise<Array<{ kid?: string; getPublicKey: () => string }>>;
  };
  const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  const keys = await retrieveSigningKeys([{ ...jwk, use: 'sig', kid: 'kid-test' }]);
  assert.equal(keys.length, 1);
  assert.equal(keys[0].kid, 'kid-test');
  assert.ok(keys[0].getPublicKey().startsWith('-----BEGIN PUBLIC KEY-----'));
});

test('Vercel backend entrypoint loads and handles /api/health and /api/auth/session token checks', async () => {
  await new Promise<void>((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', async () => {
      try {
        const address = server.address();
        assert.ok(address && typeof address !== 'string');
        const baseUrl = `http://127.0.0.1:${address.port}`;

        const healthRes = await fetch(`${baseUrl}/api/health`);
        assert.equal(healthRes.status, 200);
        const healthBody = (await healthRes.json()) as { ok?: boolean; timezone?: string };
        assert.equal(healthBody.ok, true);
        assert.equal(healthBody.timezone, 'Asia/Jakarta');

        const missingAuthRes = await fetch(`${baseUrl}/api/auth/session`, { method: 'POST' });
        assert.equal(missingAuthRes.status, 401);

        const invalidAuthRes = await fetch(`${baseUrl}/api/auth/session`, {
          method: 'POST',
          headers: { Authorization: 'Bearer invalid.jwt.token' },
        });
        assert.equal(invalidAuthRes.status, 401);

        server.close((err) => (err ? reject(err) : resolve()));
      } catch (err) {
        server.close(() => reject(err));
      }
    });
  });
});

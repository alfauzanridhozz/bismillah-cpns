import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import app from './api/index.ts';
import { extractSafeErrorInfo } from './serverFirestoreRest.ts';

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

test('extractSafeErrorInfo extracts error codes and redacts tokens and credentials', () => {
  const firebaseErr = Object.assign(
    new Error(
      'Decoding Bearer secret-token-123 failed for eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sigvalue private_key="-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----"'
    ),
    { code: 'auth/argument-error' }
  );
  const safeAuth = extractSafeErrorInfo(firebaseErr);
  assert.equal(safeAuth.code, 'auth/argument-error');
  assert.ok(!safeAuth.message.includes('secret-token-123'));
  assert.ok(!safeAuth.message.includes('eyJhbGciOiJSUzI1NiJ9'));
  assert.ok(!safeAuth.message.includes('BEGIN PRIVATE KEY'));

  const firestoreErr = new Error(
    'Firestore read failed (403): {"error":{"code":403,"message":"Missing or insufficient permissions.","status":"PERMISSION_DENIED"}}'
  );
  const safeFirestore = extractSafeErrorInfo(firestoreErr);
  assert.equal(safeFirestore.code, 'HTTP_403_PERMISSION_DENIED');
  assert.equal(safeFirestore.message, 'Firestore read failed (403): Missing or insufficient permissions.');
});

test('Vercel backend entrypoint loads and handles /api/health and /api/auth/session token checks with safe logs', async () => {
  const capturedLogs: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    capturedLogs.push(args.map(String).join(' '));
  };

  try {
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

          const dummyToken = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.fakesig';
          const invalidAuthRes = await fetch(`${baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${dummyToken}` },
          });
          assert.equal(invalidAuthRes.status, 401);

          assert.ok(
            capturedLogs.some(
              (line) =>
                line.includes('stage=verifyIdToken') &&
                line.includes('path=/api/auth/session') &&
                line.includes('code=') &&
                !line.includes(dummyToken)
            )
          );

          server.close((err) => (err ? reject(err) : resolve()));
        } catch (err) {
          server.close(() => reject(err));
        }
      });
    });
  } finally {
    console.error = origError;
  }
});

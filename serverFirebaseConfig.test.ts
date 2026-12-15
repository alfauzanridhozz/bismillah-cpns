import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizePrivateKey,
  resolveServerFirebaseConfig,
} from './serverFirebaseConfig.ts';

test('normalizePrivateKey handles escaped \\n and surrounding quotes', () => {
  const raw = '"-----BEGIN PRIVATE KEY-----\\nABC123\\nXYZ789\\n-----END PRIVATE KEY-----\\n"';
  const normalized = normalizePrivateKey(raw);
  assert.equal(
    normalized,
    '-----BEGIN PRIVATE KEY-----\nABC123\nXYZ789\n-----END PRIVATE KEY-----'
  );
});

test('normalizePrivateKey preserves real newlines and handles single quotes', () => {
  const raw = "'-----BEGIN PRIVATE KEY-----\nLINE1\n-----END PRIVATE KEY-----'";
  const normalized = normalizePrivateKey(raw);
  assert.equal(
    normalized,
    '-----BEGIN PRIVATE KEY-----\nLINE1\n-----END PRIVATE KEY-----'
  );
  assert.equal(normalizePrivateKey(undefined), '');
  assert.equal(normalizePrivateKey('   '), '');
});

test('resolveServerFirebaseConfig reads Vercel backend env vars and defaults database ID to (default)', () => {
  const cfg = resolveServerFirebaseConfig({
    FIREBASE_PROJECT_ID: 'my-bps-project',
    FIREBASE_CLIENT_EMAIL: 'firebase-adminsdk@my-bps-project.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nKEY\\n-----END PRIVATE KEY-----',
  });
  assert.ok(cfg);
  assert.equal(cfg.projectId, 'my-bps-project');
  assert.equal(cfg.firestoreDatabaseId, '(default)');
  assert.equal(cfg.hasServiceAccount, true);
  assert.ok(cfg.privateKey?.includes('\nKEY\n'));
});

test('resolveServerFirebaseConfig respects explicit FIREBASE_DATABASE_ID', () => {
  const cfg = resolveServerFirebaseConfig({
    FIREBASE_PROJECT_ID: 'my-bps-project',
    FIREBASE_CLIENT_EMAIL: 'svc@my-bps-project.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----',
    FIREBASE_DATABASE_ID: 'cpns-prod-db',
  });
  assert.ok(cfg);
  assert.equal(cfg.firestoreDatabaseId, 'cpns-prod-db');
  assert.equal(cfg.hasServiceAccount, true);
});

test('resolveServerFirebaseConfig returns null when env and fallback are absent', () => {
  const cfg = resolveServerFirebaseConfig({}, '/nonexistent/firebase-applet-config.json');
  assert.equal(cfg, null);
});

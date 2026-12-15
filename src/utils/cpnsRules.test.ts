import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDaysUntilExam,
  canAccessAdminPanel,
  canManageInviteCodes,
  canManageUsers,
  getJakartaDateKey,
  getJakartaHour,
  isValidInviteCodeFormat,
  normalizeInviteCode,
  validateProfileDraft,
} from './cpnsRules.ts';

test('Jakarta timezone helpers compute WIB date and hour accurately', () => {
  const utc = new Date('2026-08-17T18:30:00Z'); // 01:30 WIB on 2026-08-18
  assert.equal(getJakartaDateKey(utc), '2026-08-18');
  assert.equal(getJakartaHour(utc), 1);
});

test('calculateDaysUntilExam computes accurate day delta in WIB', () => {
  const now = new Date('2026-08-10T03:00:00Z');
  assert.equal(calculateDaysUntilExam('2026-08-17', now), 7);
});

test('invite code normalization and validation enforce format', () => {
  assert.equal(normalizeInviteCode(' cpns-2026 '), 'CPNS-2026');
  assert.equal(isValidInviteCodeFormat('CPNS-2026'), true);
  assert.equal(isValidInviteCodeFormat('ab'), false);
});

test('validateProfileDraft catches invalid scores, URLs, and usernames', () => {
  const errs = validateProfileDraft({
    nama: 'A',
    username: 'a b',
    fotoUrl: 'javascript:alert(1)',
    targetInstansi: '',
    jabatan: '',
    tanggalUjian: '17-08-2026',
    targetSkorTWK: 200,
    targetSkorTIU: 100,
    targetSkorTKP: 190,
    targetSoalHarian: 30,
    durasiBelajarMenit: 90,
    themePreference: 'light',
  });
  assert.ok(errs.nama);
  assert.ok(errs.username);
  assert.ok(errs.fotoUrl);
  assert.ok(errs.targetSkorTWK);
});

test('RBAC permission helpers enforce super_admin, admin, and active status', () => {
  assert.equal(canAccessAdminPanel('admin', 'active'), true);
  assert.equal(canAccessAdminPanel('admin', 'suspended'), false);
  assert.equal(canManageUsers('super_admin', 'active'), true);
  assert.equal(canManageUsers('admin', 'active'), false);
  assert.equal(canManageInviteCodes('super_admin', 'active'), true);
});

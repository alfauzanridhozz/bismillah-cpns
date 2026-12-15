import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesText = fs.readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');

test('firestore.rules enforces default-deny catch-all and excludes public rules', () => {
  assert.match(rulesText, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
  assert.doesNotMatch(rulesText, /allow\s+(read|write|get|list)\s*:\s*if\s+true\b/);
});

test('firestore.rules enforces email_verified on bootstrapped super admin and writes', () => {
  assert.match(rulesText, /function isVerified\(\)\s*\{\s*return isSignedIn\(\) && request\.auth\.token\.email_verified == true;/);
  assert.match(rulesText, /function isBootstrappedSuperAdmin\(\)\s*\{\s*return isVerified\(\) && request\.auth\.token\.email == 'alfauzanridhozz@gmail\.com'/);
});

test('firestore.rules validates all required collections from firebase-blueprint.json', () => {
  const blueprint = JSON.parse(fs.readFileSync(new URL('./firebase-blueprint.json', import.meta.url), 'utf8'));
  const expectedPrefixes = [
    '/roles/{uid}',
    '/userProfiles/{uid}',
    '/leaderboard/{uid}',
    '/leaderboardPackages/{entryId}',
    '/inviteCodes/{codeId}',
    '/materiCategories/{categoryId}',
    '/questions/{questionId}',
    '/questionSecrets/{questionId}',
    '/questionItemStats/{questionId}',
    '/platformMetrics/{metricId}',
    '/dailyPlatformStats/{dateKey}',
    '/tryOutPackages/{packageId}',
    '/tryOutAttempts/{attemptId}',
    '/tryOutResults/{resultId}',
    '/questionReports/{reportId}',
    '/appSettings/{settingId}',
    '/users/{uid}/practiceSessions/{sessionId}',
    '/users/{uid}/practiceAttempts/{attemptId}',
    '/users/{uid}/dailyStats/{dateKey}',
    '/users/{uid}/questionNotes/{questionId}',
    '/users/{uid}/mistakes/{itemId}',
    '/users/{uid}/bookmarks/{itemId}',
    '/users/{uid}/studyPlans/{itemId}',
    '/users/{uid}/practiceHistory/{itemId}',
  ];

  assert.equal(Object.keys(blueprint.firestore).length, expectedPrefixes.length);
  for (const pathMatch of expectedPrefixes) {
    assert.ok(rulesText.includes(`match ${pathMatch}`), `Missing rule block for ${pathMatch}`);
  }
});

test('firestore.rules isolates questionSecrets and questionItemStats strictly to Admin/Super Admin', () => {
  assert.match(rulesText, /match \/questionSecrets\/\{questionId\} \{\s*allow get: if isValidId\(questionId\) && isAdminOrSuper\(\);\s*allow list: if isAdminOrSuper\(\);/);
  assert.match(rulesText, /match \/questionItemStats\/\{questionId\} \{\s*allow get: if isValidId\(questionId\) && isAdminOrSuper\(\);\s*allow list: if isAdminOrSuper\(\);/);
  assert.match(rulesText, /allow list: if isAdminOrSuper\(\) \|\| \(isActiveUser\(\) && resource\.data\.status == 'published'\);/);
});

test('firestore.rules enforces consentGranted on leaderboard list queries and prevents self role escalation', () => {
  assert.match(rulesText, /consentGranted == true/);
  assert.match(rulesText, /incoming\(\)\.role == 'user'/);
  assert.match(rulesText, /incoming\(\)\.status == 'active'/);
  assert.match(rulesText, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(/);
  assert.match(rulesText, /data\.keys\(\)\.hasOnly\(/);
});

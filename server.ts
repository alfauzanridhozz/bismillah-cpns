import 'dotenv/config';
import express, { type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { type DecodedIdToken } from 'firebase-admin/auth';
import {
  ensureFirebaseAdminInitialized,
  resolveServerFirebaseConfig,
} from './serverFirebaseConfig.ts';
import {
  commitWritesViaRest,
  docResourcePrefix,
  extractSafeErrorInfo,
  getDocViaRest,
  isValidDocId,
  makeAuthMiddleware,
  runCountQueryViaRest,
  toFirestoreFields,
  type AuthedRequest,
} from './serverFirestoreRest.ts';
import { registerLearningRoutes } from './serverRoutes.ts';

const serverFilename =
  typeof __filename === 'string'
    ? __filename
    : import.meta.url
      ? fileURLToPath(import.meta.url)
      : path.resolve(process.cwd(), 'server.ts');
const serverDirname = typeof __dirname === 'string' ? __dirname : path.dirname(serverFilename);

const firebaseConfig = resolveServerFirebaseConfig(
  process.env,
  path.resolve(serverDirname, 'firebase-applet-config.json')
);
const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'alfauzanridhozz@gmail.com';

ensureFirebaseAdminInitialized(firebaseConfig);

const requireFirebaseAuth = makeAuthMiddleware(firebaseConfig);

function isBootstrappedSuperAdmin(decoded: DecodedIdToken): boolean {
  return (
    decoded.email_verified === true &&
    decoded.email?.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL
  );
}

async function resolveCallerRole(
  req: AuthedRequest
): Promise<{
  role: 'super_admin' | 'admin' | 'user' | null;
  status: 'active' | 'suspended' | null;
  roleDoc: Record<string, unknown> | null;
  bootstrapped: boolean;
}> {
  const decoded = req.authUser!;
  const idToken = req.idToken!;
  const bootstrapped = isBootstrappedSuperAdmin(decoded);

  const roleSnap = await getDocViaRest(firebaseConfig!, `roles/${decoded.uid}`, idToken);
  if (roleSnap.exists && roleSnap.data) {
    const role = roleSnap.data.role as 'super_admin' | 'admin' | 'user';
    const status = roleSnap.data.status as 'active' | 'suspended';
    return {
      role: bootstrapped ? 'super_admin' : role,
      status: bootstrapped ? 'active' : status,
      roleDoc: roleSnap.data,
      bootstrapped,
    };
  }

  if (bootstrapped) {
    return { role: 'super_admin', status: 'active', roleDoc: null, bootstrapped: true };
  }

  return { role: null, status: null, roleDoc: null, bootstrapped: false };
}

export function createApp() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'Road to CPNS',
      timezone: 'Asia/Jakarta',
      firebaseConfigured: Boolean(firebaseConfig),
      adminSdkConfigured: Boolean(firebaseConfig?.hasServiceAccount),
      serverTimeIso: new Date().toISOString(),
    });
  });

  app.post('/api/auth/session', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    let stage: 'baca roles/{uid}' | 'bootstrap Super Admin' = 'baca roles/{uid}';
    try {
      const decoded = req.authUser!;
      const idToken = req.idToken!;
      const resolved = await resolveCallerRole(req);

      if (resolved.bootstrapped && !resolved.roleDoc && firebaseConfig) {
        stage = 'bootstrap Super Admin';
        const prefix = docResourcePrefix(firebaseConfig);
        await commitWritesViaRest(
          firebaseConfig,
          [
            {
              update: {
                name: `${prefix}/roles/${decoded.uid}`,
                fields: toFirestoreFields({
                  uid: decoded.uid,
                  email: decoded.email ?? BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
                  displayName: (decoded.name as string | undefined) ?? 'Super Admin',
                  role: 'super_admin',
                  status: 'active',
                  inviteCodeUsed: 'BOOTSTRAP_SUPER_ADMIN',
                  updatedBy: decoded.uid,
                }),
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: { exists: false },
            },
          ],
          idToken
        );
        stage = 'baca roles/{uid}';
        const refreshed = await resolveCallerRole(req);
        res.json({
          uid: decoded.uid,
          email: decoded.email ?? '',
          emailVerified: Boolean(decoded.email_verified),
          role: refreshed.role,
          status: refreshed.status,
          roleDoc: refreshed.roleDoc,
          isBootstrappedSuperAdmin: true,
        });
        return;
      }

      res.json({
        uid: decoded.uid,
        email: decoded.email ?? '',
        emailVerified: Boolean(decoded.email_verified),
        role: resolved.role,
        status: resolved.status,
        roleDoc: resolved.roleDoc,
        isBootstrappedSuperAdmin: resolved.bootstrapped,
      });
    } catch (error) {
      const safe = extractSafeErrorInfo(error);
      const uid = req.authUser?.uid ?? 'unknown';
      console.error(
        `[auth/session] stage="${stage}" uid=${uid} code=${safe.code} message=${safe.message}`
      );
      res.status(500).json({ error: 'Gagal memverifikasi sesi akun.' });
    }
  });

  app.post('/api/auth/redeem-invite', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const decoded = req.authUser!;
      const idToken = req.idToken!;
      if (decoded.email_verified !== true) {
        res.status(403).json({
          error: 'Email Anda belum terverifikasi. Silakan klik tautan verifikasi pada email Anda terlebih dahulu.',
          code: 'EMAIL_NOT_VERIFIED',
        });
        return;
      }

      const rawCode = typeof req.body?.inviteCode === 'string' ? req.body.inviteCode : '';
      const code = rawCode.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{4,32}$/.test(code)) {
        res.status(400).json({
          error: 'Format kode undangan tidak valid (4–32 karakter huruf kapital, angka, - atau _).',
        });
        return;
      }

      const existingRole = await getDocViaRest(firebaseConfig!, `roles/${decoded.uid}`, idToken);
      if (existingRole.exists) {
        res.status(409).json({ error: 'Akun Anda sudah memiliki peran aktif.' });
        return;
      }

      const inviteSnap = await getDocViaRest(firebaseConfig!, `inviteCodes/${code}`, idToken);
      if (!inviteSnap.exists || !inviteSnap.data) {
        res.status(404).json({ error: 'Kode undangan tidak ditemukan.' });
        return;
      }

      const inviteData = inviteSnap.data;
      if (inviteData.isActive !== true) {
        res.status(400).json({ error: 'Kode undangan sudah dinonaktifkan oleh Super Admin.' });
        return;
      }

      const usedCount = Number(inviteData.usedCount ?? 0);
      const maxUses = Number(inviteData.maxUses ?? 0);
      if (usedCount >= maxUses) {
        res.status(400).json({ error: 'Kuota penggunaan kode undangan telah habis.' });
        return;
      }

      if (typeof inviteData.expiresAt === 'string' && inviteData.expiresAt) {
        const expMs = Date.parse(inviteData.expiresAt);
        if (!Number.isNaN(expMs) && Date.now() > expMs) {
          res.status(400).json({ error: 'Kode undangan sudah kedaluwarsa.' });
          return;
        }
      }

      const displayNameInput =
        typeof req.body?.displayName === 'string' && req.body.displayName.trim()
          ? req.body.displayName.trim().slice(0, 120)
          : ((decoded.name as string | undefined) ?? decoded.email?.split('@')[0] ?? 'Peserta CPNS');

      const docPrefix = docResourcePrefix(firebaseConfig!);

      await commitWritesViaRest(
        firebaseConfig!,
        [
          {
            update: {
              name: `${docPrefix}/roles/${decoded.uid}`,
              fields: toFirestoreFields({
                uid: decoded.uid,
                email: decoded.email ?? '',
                displayName: displayNameInput,
                role: 'user',
                status: 'active',
                inviteCodeUsed: code,
                updatedBy: decoded.uid,
              }),
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: false },
          },
          {
            update: {
              name: `${docPrefix}/inviteCodes/${code}`,
              fields: toFirestoreFields({
                code: inviteData.code,
                label: inviteData.label,
                maxUses,
                usedCount: usedCount + 1,
                isActive: inviteData.isActive,
                expiresAt: inviteData.expiresAt ?? null,
                createdBy: inviteData.createdBy,
                createdAt: inviteData.createdAt,
              }),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            updateMask: {
              fieldPaths: ['usedCount', 'updatedAt'],
            },
            currentDocument: { exists: true },
          },
          {
            update: {
              name: `${docPrefix}/platformMetrics/summary`,
              fields: toFirestoreFields({ metricId: 'summary' }),
            },
            updateMask: { fieldPaths: ['metricId'] },
            updateTransforms: [
              { fieldPath: 'totalPracticeAttempts', increment: { integerValue: '0' } },
              { fieldPath: 'totalTryOutSubmissions', increment: { integerValue: '0' } },
              { fieldPath: 'totalTryOutScoreSum', increment: { integerValue: '0' } },
              { fieldPath: 'totalUsersCount', increment: { integerValue: '1' } },
              { fieldPath: 'activeUsersCount', increment: { integerValue: '1' } },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ],
        idToken
      );

      res.json({
        ok: true,
        role: 'user',
        status: 'active',
        inviteCodeUsed: code,
      });
    } catch (error) {
      console.error('Error in /api/auth/redeem-invite:', error);
      res.status(500).json({ error: 'Gagal mengaktifkan kode undangan. Pastikan kode valid dan akun terverifikasi.' });
    }
  });

  app.post(
    '/api/admin/users/:targetUid/role',
    requireFirebaseAuth,
    async (req: AuthedRequest, res: Response) => {
      try {
        const caller = await resolveCallerRole(req);
        if (caller.role !== 'super_admin' || caller.status !== 'active') {
          res.status(403).json({ error: 'Hanya Super Admin aktif yang dapat mengubah peran pengguna.' });
          return;
        }

        const targetUid = req.params.targetUid;
        if (!isValidDocId(targetUid)) {
          res.status(400).json({ error: 'UID target tidak valid.' });
          return;
        }

        const nextRole = req.body?.role;
        const nextStatus = req.body?.status;
        if (!['super_admin', 'admin', 'user'].includes(nextRole)) {
          res.status(400).json({ error: 'Peran harus berupa super_admin, admin, atau user.' });
          return;
        }
        if (!['active', 'suspended'].includes(nextStatus)) {
          res.status(400).json({ error: 'Status akun harus berupa active atau suspended.' });
          return;
        }

        if (targetUid === req.authUser!.uid && (nextRole !== 'super_admin' || nextStatus !== 'active')) {
          res.status(400).json({ error: 'Super Admin tidak dapat menurunkan peran atau menonaktifkan akunnya sendiri.' });
          return;
        }

        const targetSnap = await getDocViaRest(firebaseConfig!, `roles/${targetUid}`, req.idToken!);
        if (!targetSnap.exists || !targetSnap.data) {
          res.status(404).json({ error: 'Data pengguna tidak ditemukan di koleksi roles.' });
          return;
        }

        const prefix = docResourcePrefix(firebaseConfig!);
        const prevStatus = String(targetSnap.data.status ?? 'active');
        const activeDelta = prevStatus === nextStatus ? 0 : nextStatus === 'active' ? 1 : -1;
        const writes: unknown[] = [
          {
            update: {
              name: `${prefix}/roles/${targetUid}`,
              fields: toFirestoreFields({
                ...targetSnap.data,
                role: nextRole,
                status: nextStatus,
                updatedBy: req.authUser!.uid,
              }),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            updateMask: {
              fieldPaths: ['role', 'status', 'updatedBy', 'updatedAt'],
            },
            currentDocument: { exists: true },
          },
        ];

        if (activeDelta !== 0) {
          const [totalUsersCount, activeUsersCount] = await Promise.all([
            runCountQueryViaRest(firebaseConfig!, { from: [{ collectionId: 'roles' }] }, req.idToken!).catch(() => 0),
            runCountQueryViaRest(
              firebaseConfig!,
              {
                from: [{ collectionId: 'roles' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'active' },
                  },
                },
              },
              req.idToken!
            ).catch(() => 0),
          ]);
          const adjustedActive = Math.max(0, activeUsersCount + activeDelta);
          writes.push({
            update: {
              name: `${prefix}/platformMetrics/summary`,
              fields: toFirestoreFields({
                metricId: 'summary',
                totalUsersCount,
                activeUsersCount: adjustedActive,
              }),
            },
            updateMask: { fieldPaths: ['metricId', 'totalUsersCount', 'activeUsersCount'] },
            updateTransforms: [
              { fieldPath: 'totalPracticeAttempts', increment: { integerValue: '0' } },
              { fieldPath: 'totalTryOutSubmissions', increment: { integerValue: '0' } },
              { fieldPath: 'totalTryOutScoreSum', increment: { integerValue: '0' } },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          });
        }

        await commitWritesViaRest(firebaseConfig!, writes, req.idToken!);

        res.json({ ok: true, targetUid, role: nextRole, status: nextStatus });
      } catch (error) {
        console.error('Error in /api/admin/users/:targetUid/role:', error);
        res.status(500).json({ error: 'Gagal memperbarui peran pengguna.' });
      }
    }
  );

  app.post('/api/admin/invite-codes', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = await resolveCallerRole(req);
      if (caller.role !== 'super_admin' || caller.status !== 'active') {
        res.status(403).json({ error: 'Hanya Super Admin aktif yang dapat membuat kode undangan.' });
        return;
      }

      const rawCode = typeof req.body?.code === 'string' ? req.body.code : '';
      const code = rawCode.trim().toUpperCase();
      const label = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
      const maxUses = Number(req.body?.maxUses ?? 1);
      const expiresAtRaw = typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim() ? req.body.expiresAt.trim() : null;

      if (!/^[A-Z0-9_-]{4,32}$/.test(code)) {
        res.status(400).json({ error: 'Kode undangan harus 4–32 karakter (A-Z, 0-9, -, _).' });
        return;
      }
      if (label.length < 2 || label.length > 100) {
        res.status(400).json({ error: 'Label keterangan wajib diisi (2–100 karakter).' });
        return;
      }
      if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000) {
        res.status(400).json({ error: 'Kuota maksimal harus bilangan bulat 1 hingga 10.000.' });
        return;
      }

      let expiresAt: Date | null = null;
      if (expiresAtRaw) {
        const parsedDate = new Date(expiresAtRaw);
        if (Number.isNaN(parsedDate.getTime())) {
          res.status(400).json({ error: 'Format tanggal kedaluwarsa tidak valid.' });
          return;
        }
        expiresAt = parsedDate;
      }

      const existing = await getDocViaRest(firebaseConfig!, `inviteCodes/${code}`, req.idToken!);
      if (existing.exists) {
        res.status(409).json({ error: 'Kode undangan tersebut sudah terdaftar.' });
        return;
      }

      const prefix = docResourcePrefix(firebaseConfig!);
      await commitWritesViaRest(
        firebaseConfig!,
        [
          {
            update: {
              name: `${prefix}/inviteCodes/${code}`,
              fields: toFirestoreFields({
                code,
                label,
                maxUses,
                usedCount: 0,
                isActive: true,
                expiresAt,
                createdBy: req.authUser!.uid,
              }),
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: false },
          },
        ],
        req.idToken!
      );

      res.status(201).json({ ok: true, code });
    } catch (error) {
      console.error('Error in POST /api/admin/invite-codes:', error);
      res.status(500).json({ error: 'Gagal membuat kode undangan.' });
    }
  });

  app.patch('/api/admin/invite-codes/:code', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = await resolveCallerRole(req);
      if (caller.role !== 'super_admin' || caller.status !== 'active') {
        res.status(403).json({ error: 'Hanya Super Admin aktif yang dapat memperbarui kode undangan.' });
        return;
      }

      const code = req.params.code.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{4,32}$/.test(code)) {
        res.status(400).json({ error: 'Kode tidak valid.' });
        return;
      }

      const existing = await getDocViaRest(firebaseConfig!, `inviteCodes/${code}`, req.idToken!);
      if (!existing.exists || !existing.data) {
        res.status(404).json({ error: 'Kode undangan tidak ditemukan.' });
        return;
      }

      const isActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : existing.data.isActive;
      const maxUses = req.body?.maxUses !== undefined ? Number(req.body.maxUses) : Number(existing.data.maxUses);
      const label = typeof req.body?.label === 'string' ? req.body.label.trim() : String(existing.data.label);
      const usedCount = Number(existing.data.usedCount ?? 0);

      if (!Number.isInteger(maxUses) || maxUses < usedCount || maxUses > 10000) {
        res.status(400).json({ error: `Kuota maksimal harus >= jumlah terpakai (${usedCount}) dan <= 10.000.` });
        return;
      }

      const prefix = docResourcePrefix(firebaseConfig!);
      await commitWritesViaRest(
        firebaseConfig!,
        [
          {
            update: {
              name: `${prefix}/inviteCodes/${code}`,
              fields: toFirestoreFields({
                ...existing.data,
                label,
                maxUses,
                isActive,
              }),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            updateMask: {
              fieldPaths: ['label', 'maxUses', 'isActive', 'updatedAt'],
            },
            currentDocument: { exists: true },
          },
        ],
        req.idToken!
      );

      res.json({ ok: true, code, isActive, maxUses });
    } catch (error) {
      console.error('Error in PATCH /api/admin/invite-codes/:code:', error);
      res.status(500).json({ error: 'Gagal memperbarui kode undangan.' });
    }
  });

  app.put('/api/admin/settings', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = await resolveCallerRole(req);
      if ((caller.role !== 'super_admin' && caller.role !== 'admin') || caller.status !== 'active') {
        res.status(403).json({ error: 'Hanya Admin atau Super Admin aktif yang dapat mengubah pengaturan platform.' });
        return;
      }

      const namaPlatform = typeof req.body?.namaPlatform === 'string' ? req.body.namaPlatform.trim() : 'Road to CPNS';
      const tahunSeleksi = Number(req.body?.tahunSeleksi ?? 2026);
      const passingGradeTWK = Number(req.body?.passingGradeTWK ?? 65);
      const passingGradeTIU = Number(req.body?.passingGradeTIU ?? 80);
      const passingGradeTKP = Number(req.body?.passingGradeTKP ?? 166);
      const registrasiWajibKodeUndangan = Boolean(req.body?.registrasiWajibKodeUndangan ?? true);
      const pengumuman = typeof req.body?.pengumuman === 'string' ? req.body.pengumuman.trim().slice(0, 500) : '';

      if (namaPlatform.length < 2 || namaPlatform.length > 100) {
        res.status(400).json({ error: 'Nama platform harus 2–100 karakter.' });
        return;
      }
      if (!Number.isInteger(tahunSeleksi) || tahunSeleksi < 2024 || tahunSeleksi > 2035) {
        res.status(400).json({ error: 'Tahun seleksi harus antara 2024 hingga 2035.' });
        return;
      }
      if (passingGradeTWK < 0 || passingGradeTWK > 150 || passingGradeTIU < 0 || passingGradeTIU > 175 || passingGradeTKP < 0 || passingGradeTKP > 225) {
        res.status(400).json({ error: 'Nilai ambang batas (Passing Grade) melebihi rentang maksimal SKD.' });
        return;
      }

      const prefix = docResourcePrefix(firebaseConfig!);
      await commitWritesViaRest(
        firebaseConfig!,
        [
          {
            update: {
              name: `${prefix}/appSettings/platform`,
              fields: toFirestoreFields({
                namaPlatform,
                tahunSeleksi,
                passingGradeTWK,
                passingGradeTIU,
                passingGradeTKP,
                registrasiWajibKodeUndangan,
                pengumuman,
                updatedBy: req.authUser!.uid,
              }),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
        req.idToken!
      );

      res.json({ ok: true });
    } catch (error) {
      console.error('Error in PUT /api/admin/settings:', error);
      res.status(500).json({ error: 'Gagal menyimpan pengaturan platform.' });
    }
  });

  registerLearningRoutes({
    app,
    firebaseConfig,
    requireFirebaseAuth,
    resolveCallerRole,
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vitePkg: string = 'vite';
    const { createServer: createViteServer } = (await import(vitePkg)) as {
      createServer: (opts: {
        server: { middlewareMode: boolean };
        appType: string;
      }) => Promise<{ middlewares: express.RequestHandler }>;
    };
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(serverDirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Road to CPNS server listening on http://0.0.0.0:${port}`);
  });
}

const isMainModule =
  !process.env.VERCEL &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(serverFilename);
if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

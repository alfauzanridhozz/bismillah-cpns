import fs from 'fs';
import { cert, getApps, initializeApp } from 'firebase-admin/app';

export interface ServerFirebaseConfig {
  projectId: string;
  firestoreDatabaseId: string;
  clientEmail?: string;
  privateKey?: string;
  hasServiceAccount: boolean;
}

export function normalizePrivateKey(raw?: string): string {
  if (!raw) return '';
  let trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1);
  }
  return trimmed.replace(/\\n/g, '\n').trim();
}

export function resolveServerFirebaseConfig(
  env: Record<string, string | undefined> = process.env,
  fallbackConfigPath?: string
): ServerFirebaseConfig | null {
  const envProjectId = env.FIREBASE_PROJECT_ID?.trim();
  const envClientEmail = env.FIREBASE_CLIENT_EMAIL?.trim();
  const envPrivateKey = normalizePrivateKey(env.FIREBASE_PRIVATE_KEY);
  const envDatabaseId = env.FIREBASE_DATABASE_ID?.trim();

  if (envProjectId) {
    return {
      projectId: envProjectId,
      firestoreDatabaseId: envDatabaseId || '(default)',
      clientEmail: envClientEmail || undefined,
      privateKey: envPrivateKey || undefined,
      hasServiceAccount: Boolean(envClientEmail && envPrivateKey),
    };
  }

  if (fallbackConfigPath && fs.existsSync(fallbackConfigPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(fallbackConfigPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      if (
        parsed.projectId &&
        parsed.projectId !== 'remixed-project-id' &&
        parsed.firestoreDatabaseId &&
        parsed.firestoreDatabaseId !== 'remixed-firestore-database-id'
      ) {
        return {
          projectId: parsed.projectId,
          firestoreDatabaseId: envDatabaseId || parsed.firestoreDatabaseId,
          hasServiceAccount: false,
        };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function ensureFirebaseAdminInitialized(config: ServerFirebaseConfig | null): boolean {
  if (!config) return false;
  if (getApps().length > 0) return true;

  if (config.clientEmail && config.privateKey) {
    initializeApp({
      credential: cert({
        projectId: config.projectId,
        clientEmail: config.clientEmail,
        privateKey: config.privateKey,
      }),
      projectId: config.projectId,
    });
    return true;
  }

  initializeApp({ projectId: config.projectId });
  return true;
}

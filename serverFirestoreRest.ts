import { getApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type { NextFunction, Request, Response } from 'express';

export interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

export interface AuthedRequest extends Request {
  authUser?: DecodedIdToken;
  idToken?: string;
}

export type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export interface FirestoreDocumentResponse {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

export function firestoreBaseUrl(config: FirebaseAppletConfig): string {
  return `https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/${config.firestoreDatabaseId}`;
}

export function docResourcePrefix(config: FirebaseAppletConfig): string {
  return `projects/${config.projectId}/databases/${config.firestoreDatabaseId}/documents`;
}

export function fromFirestoreValue(val: FirestoreValue): unknown {
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values ?? []).map((item) => fromFirestoreValue(item));
  }
  if ('mapValue' in val) {
    return fromFirestoreFields(val.mapValue.fields);
  }
  return null;
}

export function fromFirestoreFields(fields?: Record<string, FirestoreValue>): Record<string, unknown> {
  if (!fields) return {};
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(fields)) {
    result[key] = fromFirestoreValue(val);
  }
  return result;
}

export function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    return {
      mapValue: {
        fields: toFirestoreFields(val as Record<string, unknown>),
      },
    };
  }
  return { stringValue: String(val) };
}

export function toFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      fields[key] = toFirestoreValue(val);
    }
  }
  return fields;
}

export function extractDocIdFromName(name?: string): string {
  if (!name) return '';
  const parts = name.split('/');
  return parts[parts.length - 1] ?? '';
}

export async function getDocViaRest(
  config: FirebaseAppletConfig,
  docPath: string,
  idToken: string
): Promise<{ exists: boolean; id: string; data: Record<string, unknown> | null }> {
  const url = `${firestoreBaseUrl(config)}/documents/${docPath}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (resp.status === 404) {
    return { exists: false, id: extractDocIdFromName(docPath), data: null };
  }
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Firestore read failed (${resp.status}): ${errText}`);
  }
  const json = (await resp.json()) as FirestoreDocumentResponse;
  return {
    exists: true,
    id: extractDocIdFromName(json.name) || extractDocIdFromName(docPath),
    data: fromFirestoreFields(json.fields),
  };
}

export async function batchGetViaRest(
  config: FirebaseAppletConfig,
  docPaths: string[],
  idToken: string
): Promise<Map<string, Record<string, unknown>>> {
  const result = new Map<string, Record<string, unknown>>();
  if (!docPaths.length) return result;
  const prefix = docResourcePrefix(config);
  const url = `${firestoreBaseUrl(config)}/documents:batchGet`;

  for (let i = 0; i < docPaths.length; i += 100) {
    const chunk = docPaths.slice(i, i + 100);
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        documents: chunk.map((p) => `${prefix}/${p}`),
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Firestore batchGet failed (${resp.status}): ${errText}`);
    }
    const items = (await resp.json()) as { found?: FirestoreDocumentResponse; missing?: string }[];
    for (const item of items) {
      if (item.found?.name) {
        const relPath = item.found.name.startsWith(`${prefix}/`)
          ? item.found.name.slice(prefix.length + 1)
          : extractDocIdFromName(item.found.name);
        result.set(relPath, fromFirestoreFields(item.found.fields));
      }
    }
  }
  return result;
}

export async function runQueryViaRest(
  config: FirebaseAppletConfig,
  parentSubpath: string,
  structuredQuery: Record<string, unknown>,
  idToken: string
): Promise<{ id: string; path: string; data: Record<string, unknown> }[]> {
  const parent = parentSubpath
    ? `${firestoreBaseUrl(config)}/documents/${parentSubpath}`
    : `${firestoreBaseUrl(config)}/documents`;
  const url = `${parent}:runQuery`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Firestore runQuery failed (${resp.status}): ${errText}`);
  }
  const rows = (await resp.json()) as { document?: FirestoreDocumentResponse }[];
  const prefix = docResourcePrefix(config);
  const out: { id: string; path: string; data: Record<string, unknown> }[] = [];
  for (const row of rows) {
    if (row.document?.name) {
      const id = extractDocIdFromName(row.document.name);
      const relPath = row.document.name.startsWith(`${prefix}/`)
        ? row.document.name.slice(prefix.length + 1)
        : row.document.name;
      out.push({
        id,
        path: relPath,
        data: fromFirestoreFields(row.document.fields),
      });
    }
  }
  return out;
}

export async function runCountQueryViaRest(
  config: FirebaseAppletConfig,
  structuredQuery: Record<string, unknown>,
  idToken: string
): Promise<number> {
  const url = `${firestoreBaseUrl(config)}/documents:runAggregationQuery`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredAggregationQuery: {
        structuredQuery,
        aggregations: [{ alias: 'totalCount', count: {} }],
      },
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Firestore runAggregationQuery failed (${resp.status}): ${errText}`);
  }
  const rows = (await resp.json()) as {
    result?: { aggregateFields?: { totalCount?: { integerValue?: string } } };
  }[];
  const val = rows[0]?.result?.aggregateFields?.totalCount?.integerValue;
  return val ? Number(val) : 0;
}

export async function commitWritesViaRest(
  config: FirebaseAppletConfig,
  writes: unknown[],
  idToken: string
): Promise<void> {
  if (!writes.length) return;
  const url = `${firestoreBaseUrl(config)}/documents:commit`;
  for (let i = 0; i < writes.length; i += 450) {
    const chunk = writes.slice(i, i + 450);
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes: chunk }),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Firestore commit failed (${resp.status}): ${errText}`);
    }
  }
}

export function getAdminFirestore(config: FirebaseAppletConfig) {
  const dbId = (config.firestoreDatabaseId || '').trim();
  return dbId && dbId !== '(default)'
    ? getFirestore(getApp(), dbId)
    : getFirestore(getApp());
}

export async function tryReadAdminSdkDoc(
  config: FirebaseAppletConfig,
  collectionName: string,
  docId: string
): Promise<Record<string, unknown> | null> {
  try {
    const db = getAdminFirestore(config);
    const snap = await db.collection(collectionName).doc(docId).get();
    if (!snap.exists) return null;
    return (snap.data() as Record<string, unknown>) ?? null;
  } catch (err) {
    console.error(`Admin SDK read failed (${collectionName}/${docId}):`, err instanceof Error ? err.message : err);
    return null;
  }
}

export async function batchReadAdminSdkDocs(
  config: FirebaseAppletConfig,
  collectionName: string,
  docIds: string[]
): Promise<Map<string, Record<string, unknown>>> {
  const result = new Map<string, Record<string, unknown>>();
  const uniqueIds = Array.from(new Set(docIds.filter((id) => isValidDocId(id))));
  if (!uniqueIds.length) return result;

  try {
    const db = getAdminFirestore(config);
    for (let i = 0; i < uniqueIds.length; i += 100) {
      const chunk = uniqueIds.slice(i, i + 100);
      const refs = chunk.map((id) => db.collection(collectionName).doc(id));
      const snaps = await db.getAll(...refs);
      for (const snap of snaps) {
        if (snap.exists) {
          const data = snap.data() as Record<string, unknown> | undefined;
          if (data) {
            result.set(snap.id, data);
          }
        }
      }
    }
  } catch (err) {
    console.error(
      `Admin SDK batch read failed (${collectionName}):`,
      err instanceof Error ? err.message : err
    );
  }
  return result;
}

export function extractSafeErrorInfo(error: unknown): { code: string; message: string } {
  const errObj = error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
  const rawCode = typeof errObj?.code === 'string' && errObj.code.trim() ? errObj.code.trim() : '';
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : typeof error === 'string'
          ? error
          : 'Unknown error';

  let code = rawCode;
  if (!code) {
    const httpMatch = /failed \((\d{3})\)/.exec(rawMessage);
    const statusMatch = /"status"\s*:\s*"([A-Z_]+)"/.exec(rawMessage);
    if (httpMatch) {
      code = statusMatch ? `HTTP_${httpMatch[1]}_${statusMatch[1]}` : `HTTP_${httpMatch[1]}`;
    } else if (error instanceof Error && error.name && error.name !== 'Error') {
      code = error.name;
    } else {
      code = 'UNKNOWN_ERROR';
    }
  }

  let message = rawMessage;
  const jsonMsgMatch = /"message"\s*:\s*"([^"]+)"/.exec(rawMessage);
  if (/^Firestore .+ failed \(\d{3}\):/.test(rawMessage) && jsonMsgMatch) {
    const prefix = rawMessage.split(':')[0];
    message = `${prefix}: ${jsonMsgMatch[1]}`;
  }

  message = message
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[REDACTED_JWT]')
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
      '[REDACTED_PRIVATE_KEY]'
    )
    .replace(
      /(private_key|client_email|apiKey|api_key|idToken|refreshToken|access_token|secret)\s*[:=]\s*["']?[^"',}\s]+["']?/gi,
      '$1=[REDACTED]'
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);

  return {
    code: code.slice(0, 80),
    message: message || 'Unknown error',
  };
}

export function isValidDocId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function makeAuthMiddleware(config: FirebaseAppletConfig | null) {
  return async function requireFirebaseAuth(
    req: AuthedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (!config) {
      console.error(
        `[auth] stage=verifyIdToken path=${req.path} code=MISSING_FIREBASE_CONFIG message=Konfigurasi Firebase server belum aktif.`
      );
      res.status(503).json({ error: 'Konfigurasi Firebase belum aktif.' });
      return;
    }
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      console.warn(
        `[auth] stage=verifyIdToken path=${req.path} code=MISSING_AUTH_HEADER message=Header Authorization Bearer tidak ditemukan.`
      );
      res.status(401).json({ error: 'Token autentikasi tidak ditemukan.' });
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      console.warn(
        `[auth] stage=verifyIdToken path=${req.path} code=EMPTY_AUTH_TOKEN message=Bearer token kosong.`
      );
      res.status(401).json({ error: 'Token autentikasi kosong.' });
      return;
    }
    try {
      const adminApp = getApp();
      const decoded = await getAuth(adminApp).verifyIdToken(token);
      req.authUser = decoded;
      req.idToken = token;
      next();
    } catch (error) {
      const safe = extractSafeErrorInfo(error);
      console.error(
        `[auth] stage=verifyIdToken path=${req.path} code=${safe.code} message=${safe.message}`
      );
      res.status(401).json({ error: 'Token autentikasi tidak valid atau telah kedaluwarsa.' });
    }
  };
}

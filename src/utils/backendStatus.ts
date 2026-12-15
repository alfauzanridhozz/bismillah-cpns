import { useEffect, useState } from 'react';

export interface BackendHealthStatus {
  checked: boolean;
  ok: boolean;
  firebaseConfigured: boolean;
  adminSdkConfigured: boolean;
}

let cachedStatus: BackendHealthStatus | null = null;
let pendingFetch: Promise<BackendHealthStatus> | null = null;

export async function fetchBackendHealthStatus(): Promise<BackendHealthStatus> {
  if (cachedStatus) return cachedStatus;
  if (pendingFetch) return pendingFetch;

  pendingFetch = fetch('/api/health')
    .then(async (resp) => {
      const data = (await resp.json().catch(() => ({}))) as Partial<BackendHealthStatus>;
      const status: BackendHealthStatus = {
        checked: true,
        ok: Boolean(resp.ok && data.ok),
        firebaseConfigured: Boolean(data.firebaseConfigured),
        adminSdkConfigured: Boolean(data.adminSdkConfigured),
      };
      cachedStatus = status;
      return status;
    })
    .catch(() => {
      const fallback: BackendHealthStatus = {
        checked: true,
        ok: false,
        firebaseConfigured: false,
        adminSdkConfigured: false,
      };
      cachedStatus = fallback;
      return fallback;
    })
    .finally(() => {
      pendingFetch = null;
    });

  return pendingFetch;
}

export function useBackendHealth(): BackendHealthStatus {
  const [status, setStatus] = useState<BackendHealthStatus>(
    cachedStatus ?? {
      checked: false,
      ok: false,
      firebaseConfigured: true,
      adminSdkConfigured: false,
    }
  );

  useEffect(() => {
    let active = true;
    void fetchBackendHealthStatus().then((res) => {
      if (active) setStatus(res);
    });
    return () => {
      active = false;
    };
  }, []);

  return status;
}

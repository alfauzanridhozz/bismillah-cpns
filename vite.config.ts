import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

interface LocalFirebaseFallback {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

function readLocalDevFallback(): LocalFirebaseFallback | null {
  const filePath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as LocalFirebaseFallback;
    if (!parsed.apiKey || !parsed.projectId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const hasExplicitClientEnv = Boolean(env.VITE_FIREBASE_API_KEY?.trim());
  const localFallback = hasExplicitClientEnv ? null : readLocalDevFallback();

  const define: Record<string, string> = {};

  if (localFallback) {
    define['import.meta.env.VITE_FIREBASE_API_KEY'] = JSON.stringify(localFallback.apiKey ?? '');
    define['import.meta.env.VITE_FIREBASE_AUTH_DOMAIN'] = JSON.stringify(localFallback.authDomain ?? '');
    define['import.meta.env.VITE_FIREBASE_PROJECT_ID'] = JSON.stringify(localFallback.projectId ?? '');
    define['import.meta.env.VITE_FIREBASE_STORAGE_BUCKET'] = JSON.stringify(localFallback.storageBucket ?? '');
    define['import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID'] = JSON.stringify(
      localFallback.messagingSenderId ?? ''
    );
    define['import.meta.env.VITE_FIREBASE_APP_ID'] = JSON.stringify(localFallback.appId ?? '');
    define['import.meta.env.VITE_FIREBASE_DATABASE_ID'] = JSON.stringify(
      localFallback.firestoreDatabaseId ?? '(default)'
    );
  } else if (!env.VITE_FIREBASE_DATABASE_ID?.trim() && env.FIREBASE_DATABASE_ID?.trim()) {
    define['import.meta.env.VITE_FIREBASE_DATABASE_ID'] = JSON.stringify(env.FIREBASE_DATABASE_ID.trim());
  }

  return {
    define,
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});

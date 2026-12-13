import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const envPath = resolve(root, '.env');

export function ensureLocalEnv() {
  if (existsSync(envPath)) return;
  const password = randomBytes(24).toString('hex');
  const settings = [
    `DATABASE_URL=postgresql://uzbite:${password}@127.0.0.1:55433/uzbite_business?schema=public`,
    `POSTGRES_PASSWORD=${password}`,
    'POSTGRES_DB=uzbite_business',
    'POSTGRES_PORT=55433',
    'REDIS_URL=redis://127.0.0.1:6379',
    `JWT_SECRET=${randomBytes(48).toString('hex')}`,
    `JWT_REFRESH_SECRET=${randomBytes(48).toString('hex')}`,
    'HOST=127.0.0.1',
    'PORT=8181',
    'NODE_ENV=development',
    'ALLOWED_ORIGINS=http://localhost:8082,http://127.0.0.1:8082',
    'UZBITE_API_BASE_URL=http://127.0.0.1:8181',
    'GEMINI_API_KEY=',
    'GEMINI_MODEL=gemini-2.5-flash',
    'COARENA_API_KEY=',
    'COARENA_BASE_URL=https://coarena.ai/api/v1',
    'COARENA_MODEL=gemini-3-8-flash',
  ];

  try {
    writeFileSync(envPath, `${settings.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code === 'EEXIST') return;
    throw error;
  }
  console.log('Created ignored local .env with random credentials.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensureLocalEnv();
  console.log('Local configuration ready. Run npm run dev.');
}

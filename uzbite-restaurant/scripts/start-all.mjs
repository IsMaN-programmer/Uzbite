import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { startLocalPostgres } from './local-postgres.mjs';
import { ensureLocalEnv } from './setup-local.mjs';

const root = resolve(import.meta.dirname, '..');
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function log(step, message) {
  console.log(`[UzBite Business] [${step}] ${message}`);
}

function runSync(cmd, args) {
  if (process.platform === 'win32') {
    execFileSync('cmd.exe', ['/d', '/c', cmd, ...args], {
      cwd: root,
      stdio: 'inherit',
    });
    return;
  }
  execFileSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
  });
}

function isPortOpen(port, host = '127.0.0.1', timeoutMs = 1000) {
  return new Promise(resolveOpen => {
    const socket = createConnection({ host, port });
    const done = result => {
      socket.removeAllListeners();
      socket.destroy();
      resolveOpen(result);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function fetchJson(url, options) {
  try {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

async function isHttpUp(url) {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitFor(fn, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  return false;
}

function launchWindowsWindow(title, command, minimized = true) {
  const wrapped = `${command} || (echo. & echo [UzBite Business] Process exited with an error. & pause)`;
  const startArgs = ['/d', '/c', 'start', title];
  if (minimized) startArgs.push('/min');
  startArgs.push('cmd.exe', '/c', wrapped);
  const child = spawn('cmd.exe', startArgs, {
    cwd: root,
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
}

async function ensureEnvironmentAndBuilds(apiAlreadyUp) {
  log('1/5', 'Checking .env, dependencies, and build artifacts...');

  if (!apiAlreadyUp) {
    if (!existsSync(resolve(root, 'node_modules/.prisma/client/schema.prisma'))) {
      log('1/5', 'Generating Prisma Client...');
      runSync(npxBin, ['prisma', 'generate']);
    }

    const requiredDist = [
      'apps/backend/dist/index.js',
      'apps/desktop/dist/index.html',
      'packages/finance-mcp/dist/index.js',
    ];
    if (requiredDist.some(rel => !existsSync(resolve(root, rel)))) {
      log('1/5', 'Building workspaces...');
      runSync(npmBin, ['run', 'build']);
    }
  }
}

async function ensureDatabaseReady(apiAlreadyUp, pgPort) {
  if (apiAlreadyUp) return;

  log('2/5', `Checking local PostgreSQL (127.0.0.1:${pgPort})...`);
  await startLocalPostgres();

  log('3/5', 'Applying restaurant database migrations...');
  runSync(npmBin, ['run', 'db:migrate']);
}

async function ensureBackendRunning(apiAlreadyUp, apiPort) {
  const apiBase = `http://127.0.0.1:${apiPort}`;
  log('4/5', `Checking Backend API (${apiBase})...`);
  if (apiAlreadyUp) {
    log('4/5', `Backend API is already running on ${apiBase}.`);
    return;
  }

  if (await isPortOpen(apiPort)) {
    const recovered = await waitFor(async () => {
      const health = await fetchJson(`${apiBase}/api/health`);
      return health.ok && health.data?.data?.service === 'uzbite-restaurant' && health.data?.data?.database === 'connected';
    }, 5_000);
    if (recovered) {
      log('4/5', `Backend API is ready on ${apiBase}.`);
      return;
    }
    throw new Error(`Port ${apiPort} is already occupied by an unhealthy or unrelated process. Stop it and retry.`);
  }

  launchWindowsWindow('UzBite Business Backend Server (keep open)', 'npm run dev:server', true);
  const ok = await waitFor(async () => {
    const health = await fetchJson(`${apiBase}/api/health`);
    return health.ok && health.data?.data?.service === 'uzbite-restaurant' && health.data?.data?.database === 'connected';
  }, 90_000);

  if (!ok) {
    throw new Error(`Backend API did not become healthy on ${apiBase}/api/health within 90s.`);
  }
  log('4/5', 'Backend API is ready.');
}

async function launchBusinessDesktop() {
  log('5/5', 'Starting the UzBite restaurant workspace...');
  const rendererUrl = 'http://localhost:8082';
  const alreadyUp = await isHttpUp(rendererUrl);
  launchWindowsWindow('UzBite Business Desktop', 'npm run desktop -w @uzbite/desktop', true);
  if (!alreadyUp) {
    const ok = await waitFor(() => isHttpUp(rendererUrl), 45_000);
    if (!ok) {
      throw new Error(`UzBite Business UI did not respond on ${rendererUrl} within 45s.`);
    }
  }
  log('5/5', `UzBite Business Desktop launched (${rendererUrl}).`);
}

async function verifyAllSystems(apiBase, pgPort) {
  const health = await fetchJson(`${apiBase}/api/health`);
  const workspace = await fetchJson(`${apiBase}/api/restaurant/workspace`);
  if (!health.ok || health.data?.data?.service !== 'uzbite-restaurant' || workspace.status !== 401) {
    throw new Error('The restaurant workspace did not pass its readiness check.');
  }

  console.log('');
  console.log('============================================================');
  console.log('  UzBite Restaurant — READY');
  console.log('============================================================');
  console.log(`  PostgreSQL : 127.0.0.1:${pgPort} (${health.data?.data?.database ?? 'unknown'})`);
  console.log(`  Backend API: ${apiBase} (health=${health.status})`);
  console.log(`  Business UI: http://localhost:8082 + Electron Window`);
  console.log('  Create your restaurant account on the sign-in screen.');
  console.log('============================================================');
  console.log('');
}

async function main() {
  ensureLocalEnv();
  loadEnv({ path: resolve(root, '.env'), quiet: true });
  const apiPort = Number(process.env.PORT || 8081);
  const apiBase = `http://127.0.0.1:${apiPort}`;
  const pgPort = Number(new URL(process.env.DATABASE_URL).port || 5432);
  const initialHealth = await fetchJson(`${apiBase}/api/health`);
  const apiAlreadyUp = initialHealth.ok && initialHealth.data?.data?.service === 'uzbite-restaurant' && initialHealth.data?.data?.database === 'connected';

  await ensureEnvironmentAndBuilds(apiAlreadyUp);
  await ensureDatabaseReady(apiAlreadyUp, pgPort);
  await ensureBackendRunning(apiAlreadyUp, apiPort);
  await launchBusinessDesktop();
  await verifyAllSystems(apiBase, pgPort);
}

main().catch(error => {
  console.error('[UzBite Business] Startup failed:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});

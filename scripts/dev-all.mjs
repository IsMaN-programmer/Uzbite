import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parse } from 'dotenv';
import { startLocalPostgres } from './local-postgres.mjs';

const root = resolve(import.meta.dirname, '..');
const restaurant = resolve(root, 'uzbite-restaurant');
const checking = process.argv.includes('--check');
const apiPort = checking ? 8101 : 8091;
const restaurantApiPort = checking ? 8201 : 8191;
const customerPort = checking ? 8100 : 8090;
const restaurantPort = checking ? 8102 : 8092;
const databaseName = checking ? 'uzbite_fullstack_check' : 'uzbite_fullstack';
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const restaurantApiOrigin = `http://127.0.0.1:${restaurantApiPort}`;
const customerUrl = `http://localhost:${customerPort}`;
const restaurantUrl = `http://localhost:${restaurantPort}`;

function run(cwd, args, env = process.env) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit', windowsHide: true });
    child.once('error', fail);
    child.once('exit', code => code === 0 ? done() : fail(new Error(`${args.slice(1).join(' ')} завершился с кодом ${code}`)));
  });
}

async function readSettings(directory) {
  const path = resolve(directory, '.env');
  if (!existsSync(path)) await run(directory, ['scripts/setup-local.mjs']);
  return parse(readFileSync(path));
}

async function ensurePrismaClient(directory) {
  const schema = resolve(directory, 'prisma/schema.prisma');
  const generated = resolve(directory, 'node_modules/.prisma/client');
  const original = readFileSync(schema, 'utf8');
  const normalize = text => text.replaceAll('\r', '').trim();
  const generatedSchema = resolve(generated, 'schema.prisma');
  if (existsSync(generatedSchema) && normalize(readFileSync(generatedSchema, 'utf8')) === normalize(original)) return;

  const prisma = 'node_modules/prisma/build/index.js';
  if (process.platform !== 'win32') {
    await run(directory, [prisma, 'generate']);
    return;
  }
  // Windows keeps a native Prisma engine locked while a separate app uses it.
  const staging = resolve(directory, '.local/prisma-fullstack');
  const output = resolve(staging, 'client');
  mkdirSync(staging, { recursive: true });
  writeFileSync(resolve(staging, 'schema.prisma'), original.replace(/generator client\s*\{/, '$&\n  output = "./client"'));
  const installedEngine = resolve(directory, 'node_modules/@prisma/engines/query_engine-windows.dll.node');
  const generationEnv = existsSync(installedEngine)
    ? { ...process.env, PRISMA_QUERY_ENGINE_LIBRARY: installedEngine }
    : process.env;
  await run(directory, [prisma, 'generate', '--schema', resolve(staging, 'schema.prisma')], generationEnv);

  mkdirSync(generated, { recursive: true });
  for (const entry of readdirSync(output, { withFileTypes: true })) {
    if (entry.name === 'schema.prisma') continue;
    const source = resolve(output, entry.name);
    const target = resolve(generated, entry.name);
    if (entry.name.endsWith('.dll.node') && existsSync(target) && readFileSync(source).equals(readFileSync(target))) continue;
    if (entry.isDirectory()) cpSync(source, target, { recursive: true });
    else copyFileSync(source, target);
  }
  copyFileSync(schema, generatedSchema);
}

async function waitForApplications() {
  const deadline = Date.now() + 60_000;
  const checks = [
    [apiOrigin + '/api/health', payload => payload.data?.database === 'connected'],
    [restaurantApiOrigin + '/api/health', payload => payload.data?.database === 'connected'],
    [customerUrl, null],
    [restaurantUrl, null],
  ];
  while (Date.now() < deadline) {
    const results = await Promise.allSettled(checks.map(async ([url, accept]) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      return response.ok && (!accept || accept(await response.json()));
    }));
    if (results.every(result => result.status === 'fulfilled' && result.value)) return;
    await wait(500);
  }
  throw new Error('Оба приложения не успели запуститься. Проверьте сообщения API и Vite.');
}

let stopDatabase;
const processes = [];
let stopping = false;
let onStop;
let appFailed;
const ended = new Promise((done, fail) => { onStop = done; appFailed = fail; });
void ended.catch(() => {});

function startApp(name, cwd, args, env) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  processes.push(child);
  child.once('error', appFailed);
  child.once('exit', (code, signal) => {
    if (!stopping) appFailed(new Error(`${name} завершился (${code ?? signal})`));
  });
}

async function stopApps() {
  stopping = true;
  await Promise.all(processes.map(child => {
    if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
    return new Promise(done => {
      child.once('exit', done);
      child.kill();
    });
  }));
}

function interrupt() {
  stopping = true;
  onStop();
}
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);

try {
  const [customer, business] = await Promise.all([readSettings(root), readSettings(restaurant)]);
  const database = new URL(customer.DATABASE_URL);
  database.pathname = '/' + databaseName;
  database.port = checking ? '55435' : '55434';
  process.env.DATABASE_URL = database.href;
  stopDatabase = await startLocalPostgres({ clusterName: checking ? 'postgres-fullstack-check' : 'postgres-fullstack' });

  await Promise.all([
    ensurePrismaClient(root),
    ensurePrismaClient(restaurant),
  ]);
  await run(root, ['node_modules/prisma/build/index.js', 'migrate', 'deploy']);
  if (process.argv.includes('--seed')) await run(root, ['--import', 'tsx', 'prisma/seed.ts']);

  const base = { DATABASE_URL: database.href, NODE_ENV: 'development' };
  const geocoderKey = checking ? '' : process.env.YANDEX_GEOCODER_API_KEY ?? customer.YANDEX_GEOCODER_API_KEY ?? business.YANDEX_GEOCODER_API_KEY ?? '';
  const testBrowserEnv = checking ? { VITE_YANDEX_MAPS_API_KEY: '' } : {};
  const allowLocal = (settings, port) => [settings.ALLOWED_ORIGINS, `http://localhost:${port}`, `http://127.0.0.1:${port}`].filter(Boolean).join(',');
  const customerEnv = {
    ...customer, ...base, PORT: String(apiPort), HOST: '127.0.0.1', DEMO_ORDER_FLOW: 'false',
    UZBITE_WEB_PORT: String(customerPort), ALLOWED_ORIGINS: allowLocal(customer, customerPort), ...testBrowserEnv,
  };
  const restaurantEnv = {
    ...business, ...base, PORT: String(restaurantApiPort), HOST: '127.0.0.1', UZBITE_SHARED_WORKSPACE: 'true',
    UZBITE_RESTAURANT_WEB_PORT: String(restaurantPort), ALLOWED_ORIGINS: allowLocal(business, restaurantPort),
    VITE_UZBITE_CUSTOMER_URL: customerUrl, ...testBrowserEnv,
  };
  const api = ['--import', 'tsx', 'src/index.ts'];
  const vite = ['../../node_modules/vite/bin/vite.js'];
  startApp('API покупателя', resolve(root, 'apps/backend'), api, { ...customerEnv, YANDEX_GEOCODER_API_KEY: geocoderKey });
  startApp('Приложение покупателя', resolve(root, 'apps/frontend'), vite, customerEnv);
  startApp('API ресторана', resolve(restaurant, 'apps/backend'), api, { ...restaurantEnv, YANDEX_GEOCODER_API_KEY: geocoderKey });
  startApp('Кабинет ресторана', resolve(restaurant, 'apps/desktop'), vite, restaurantEnv);

  await Promise.race([waitForApplications(), ended]);
  if (stopping) throw new Error('Запуск остановлен.');
  console.log(`\nПокупатель  ${customerUrl}\nРесторан    ${restaurantUrl}\nОбщая база  ${databaseName}\n`);
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    for (const url of [customerUrl, restaurantUrl]) {
      spawn('cmd.exe', ['/d', '/c', 'start', '', url], { windowsHide: true, stdio: 'ignore' }).unref();
    }
  }
  if (checking) {
    const testEnv = { ...process.env, UZBITE_TEST_STOREFRONT_URL: customerUrl, UZBITE_TEST_WORKSPACE_URL: restaurantUrl };
    await Promise.race([run(root, ['--test', 'tests/restaurant-realtime.test.mjs'], testEnv), ended]);
  } else {
    await ended;
  }
} catch (error) {
  if (error instanceof Error) console.error(error.message);
  process.exitCode = 1;
} finally {
  await stopApps();
  await stopDatabase?.();
}

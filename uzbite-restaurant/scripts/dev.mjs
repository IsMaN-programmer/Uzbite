import concurrently from 'concurrently';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { startLocalPostgres } from './local-postgres.mjs';
import { ensureLocalEnv } from './setup-local.mjs';

const cwd = resolve(import.meta.dirname, '..');
const schema = resolve(cwd, 'prisma/schema.prisma');
const generatedSchema = resolve(cwd, 'node_modules/.prisma/client/schema.prisma');

async function runDatabaseCommand(command, errorMessage) {
  const { result } = concurrently([{ command, name: 'db', prefixColor: 'green' }], { cwd });
  try {
    await result;
  } catch {
    throw new Error(errorMessage);
  }
}

let stopDatabase;
try {
  if (!process.env.UZBITE_ENV_FILE) ensureLocalEnv();
  stopDatabase = await startLocalPostgres();
  if (!existsSync(generatedSchema) || statSync(generatedSchema).mtimeMs < statSync(schema).mtimeMs) {
    await runDatabaseCommand('npm run db:generate', 'Could not generate Prisma Client. See the database output above.');
  }
  await runDatabaseCommand('npm run db:migrate', 'Could not apply database migrations. See the database output above.');
  const { result } = concurrently(
    [
      { command: 'npm run dev -w @uzbite/backend', name: 'api', prefixColor: 'yellow' },
      { command: 'npm run dev -w @uzbite/desktop', name: 'business', prefixColor: 'magenta' },
    ],
    { cwd, killOthersOn: ['success', 'failure'] },
  );
  await result;
} catch (error) {
  if (error instanceof Error) console.error(error.message);
  process.exitCode = 1;
} finally {
  await stopDatabase?.();
}

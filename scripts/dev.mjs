import concurrently from 'concurrently';
import {resolve} from 'node:path';
import {startLocalPostgres} from './local-postgres.mjs';

const cwd = resolve(import.meta.dirname, '..');
let stopDatabase;
try {
  stopDatabase = await startLocalPostgres();
  const migration = concurrently([
    {command: 'npm run db:migrate', name: 'db', prefixColor: 'green'},
  ], {cwd});
  try {
    await migration.result;
  } catch {
    throw new Error('Local database migration failed. See the Prisma error above.');
  }

  const {result} = concurrently([
    {command: 'npm run dev -w @uzbite/backend', name: 'api', prefixColor: 'yellow'},
    {command: 'npm run dev -w @uzbite/frontend', name: 'web', prefixColor: 'cyan'},
  ], {cwd, killOthersOn: ['success', 'failure']});
  await result;
} catch (error) {
  if (error instanceof Error) console.error(error.message);
  process.exitCode = 1;
} finally {
  await stopDatabase?.();
}

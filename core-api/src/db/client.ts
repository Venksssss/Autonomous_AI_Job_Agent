import path from 'node:path';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import { isSyncedFolder } from '../env';
import { REPO_ROOT } from '../lib/paths';
import * as schema from './schema';

export type Db = PgliteDatabase<typeof schema>;

export interface DbHandle {
  db: Db;
  close: () => Promise<void>;
}

// The database is embedded (PGlite, Postgres compiled to WASM): no server, no Docker.
// DATA_DIR is a folder on disk; 'memory://' gives a throwaway database (tests, demo).
export const MEMORY_DATA_DIR = 'memory://';

export class DbOpenError extends Error {}

export function resolveDataDir(dataDir: string): string {
  if (dataDir === MEMORY_DATA_DIR || path.isAbsolute(dataDir)) return dataDir;
  return path.resolve(REPO_ROOT, dataDir);
}

export const lockFileFor = (dir: string) => `${dir}.lock`;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means the process exists but belongs to someone else.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// Only one process may open a data folder: two PGlite instances on the same files corrupt them.
// The lock is a sibling file holding the owner's PID. A lock left by a dead process is taken over.
export function acquireLock(dir: string): () => void {
  const file = lockFileFor(dir);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, 'wx');
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        process.off('exit', release);
        try {
          if (fs.readFileSync(file, 'utf8').trim() === String(process.pid)) fs.unlinkSync(file);
        } catch {
          // Already gone.
        }
      };
      process.on('exit', release);
      return release;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      const owner = Number.parseInt(safeRead(file), 10);
      if (Number.isInteger(owner) && owner !== process.pid && isAlive(owner)) {
        throw new DbOpenError(
          `The database folder ${dir} is in use by another process (PID ${owner}). ` +
            'Stop the running API (Ctrl+C in its terminal) before running this command, ' +
            'or use the dashboard, which talks to the running API.',
        );
      }
      // Stale lock from a process that has exited.
      fs.rmSync(file, { force: true });
    }
  }
  throw new DbOpenError(`Could not lock the database folder ${dir}.`);
}

function safeRead(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

// Postgres writes postmaster.pid while running and removes it on a clean close. If the process was
// killed it stays behind and PGlite refuses to start ("failed to initialize"). We hold our own lock,
// so no live instance can be using the folder and the file is safe to remove.
function removeStalePostmasterPid(dir: string): void {
  const pidFile = path.join(dir, 'postmaster.pid');
  if (fs.existsSync(pidFile)) fs.rmSync(pidFile, { force: true });
}

export async function createDb(dataDir: string): Promise<DbHandle> {
  const dir = resolveDataDir(dataDir);
  if (dir === MEMORY_DATA_DIR) {
    const client = new PGlite({ dataDir: dir, extensions: { vector } });
    await client.waitReady;
    return { db: drizzle(client, { schema }), close: () => client.close() };
  }

  if (isSyncedFolder(dir)) {
    throw new DbOpenError(
      `DATA_DIR (${dir}) is inside a cloud-synced folder. Sync clients such as OneDrive turn the ` +
        'database files into placeholders and lock them, and the database then cannot open. ' +
        'Remove DATA_DIR from .env to use the default local folder, or point it at a folder ' +
        'that is not synced.',
    );
  }
  // PGlite does not create missing parent folders, so make the data folder first.
  fs.mkdirSync(dir, { recursive: true });
  const release = acquireLock(dir);
  let client: PGlite;
  try {
    removeStalePostmasterPid(dir);
    client = new PGlite({ dataDir: dir, extensions: { vector } });
    await client.waitReady;
  } catch (err) {
    release();
    if (err instanceof DbOpenError) throw err;
    throw new DbOpenError(
      `Could not open the database in ${dir}: ${err instanceof Error ? err.message : String(err)}. ` +
        'If it keeps failing, move that folder aside; the app creates a new one on the next start.',
    );
  }
  const db = drizzle(client, { schema });
  let closed = false;
  return {
    db,
    close: async () => {
      if (closed) return;
      closed = true;
      try {
        await client.close();
      } finally {
        release();
      }
    },
  };
}

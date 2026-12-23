import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type Db = Database.Database;

export function resolveTargetRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '../../..');
}

export function openDatabase(rootDir: string, dbPath?: string): { db: Db; dbPath: string } {
  const resolved = dbPath && dbPath.length > 0 ? path.resolve(dbPath) : path.join(rootDir, 'data', 'qiya.sqlite');
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const isNew = !fs.existsSync(resolved) || fs.statSync(resolved).size === 0;
  const db = new Database(resolved);
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('journal_mode = WAL');
  if (isNew) {
    const seedPath = path.join(rootDir, 'fixtures', 'seed.sql');
    const seedSql = fs.readFileSync(seedPath, 'utf8');
    db.exec(seedSql);
  }
  // Upgrade-safe: an older v1.4 data file can be upgraded in place when the v2 code starts.
  db.exec([
    'CREATE TABLE IF NOT EXISTS mutation_receipts (',
    '  volunteer_id TEXT NOT NULL,',
    '  mutation_id TEXT NOT NULL,',
    '  payload_hash TEXT NOT NULL,',
    '  action TEXT NOT NULL,',
    '  shift_id TEXT NOT NULL,',
    '  receipt_json TEXT NOT NULL,',
    '  created_at TEXT NOT NULL,',
    '  PRIMARY KEY (volunteer_id, mutation_id)',
    ')',
  ].join(' '));
  return { db, dbPath: resolved };
}

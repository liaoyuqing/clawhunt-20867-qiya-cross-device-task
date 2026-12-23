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
  if (isNew) {
    const seedPath = path.join(rootDir, 'fixtures', 'seed.sql');
    const seedSql = fs.readFileSync(seedPath, 'utf8');
    db.exec(seedSql);
  }
  return { db, dbPath: resolved };
}

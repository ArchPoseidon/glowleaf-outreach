import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-ignore plain JS helper
import { startPg } from '../scripts/pg-lib.mjs';

let pg: { stop: () => Promise<void> } | undefined;
export async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowleaf-test-pg-'));
  const port = 54330;
  const started = await startPg({ dir, port });
  pg = started;
  process.env.DATABASE_URL = started.url;
  execSync('npx prisma migrate deploy', { stdio: 'ignore', env: process.env });
}
export async function teardown() { await pg?.stop(); }

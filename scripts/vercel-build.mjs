// Vercel build entry. Self-healing: whatever the install step did (or did not do), make sure the project's dependencies are present,
// generate the Prisma client with the project's own copy, then build the web app. All paths are relative to the repo root, not the cwd.
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd) => { console.log(`> ${cmd}`); execSync(cmd, { cwd: root, stdio: 'inherit', env: { ...process.env, NODE_ENV: 'development' } }); };
const prismaCli = resolve(root, 'node_modules/prisma/build/index.js');
const viteCli = resolve(root, 'apps/web/node_modules/vite/bin/vite.js');
const rootVite = resolve(root, 'node_modules/vite/bin/vite.js');

if (!existsSync(prismaCli) || !(existsSync(viteCli) || existsSync(rootVite))) {
  console.log('Dependencies are missing after the install step (prisma or vite not found). Installing them now.');
  try { run('npm ci --include=dev --no-audit --no-fund'); } catch { run('npm install --include=dev --no-audit --no-fund'); }
}
if (!existsSync(prismaCli)) throw new Error('prisma is still missing after install: check that package.json lists it and the install command ran in the repo root.');
run(`node "${prismaCli}" generate`);
run('npm run build:web');

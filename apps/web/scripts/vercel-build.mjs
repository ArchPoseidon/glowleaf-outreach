// A Vercel project whose Root Directory is apps/web runs `node scripts/vercel-build.mjs` from this folder.
// Forward to the real build script at the repository root, which installs dependencies and builds the web app.
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
execSync(`node "${resolve(root, 'scripts/vercel-build.mjs')}"`, { stdio: 'inherit', cwd: root });

// vercel.json (shared with the main project) says the output is apps/web/dist, relative to the repository root. A project rooted at
// apps/web resolves that path from here, so publish a copy there too. Harmless for any other layout.
const built = resolve(root, 'apps/web/dist');
const here = resolve(root, 'apps/web/apps/web/dist');
if (existsSync(built) && process.cwd().replace(/\/$/, '').endsWith('apps/web') ) { mkdirSync(dirname(here), { recursive: true }); cpSync(built, here, { recursive: true }); }

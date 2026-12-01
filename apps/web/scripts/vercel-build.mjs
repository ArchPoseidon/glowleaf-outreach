// A Vercel project whose Root Directory is apps/web runs `node scripts/vercel-build.mjs` from this folder.
// Forward to the real build script at the repository root, which installs dependencies and builds the web app.
import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
execSync(`node "${resolve(root, 'scripts/vercel-build.mjs')}"`, { stdio: 'inherit', cwd: root });

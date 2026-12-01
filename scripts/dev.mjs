// One command to start everything: embedded Postgres (unless DATABASE_URL points elsewhere), migrations, API, worker, web.
import { spawn, execSync } from 'node:child_process';
import net from 'node:net';
import dotenv from 'dotenv';
dotenv.config({ quiet: true });
const procs = [];
const run = (name, cmd, args, env = {}) => {
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
  const tag = `[${name}] `;
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => process.stdout.write(d.toString().split('\n').filter(Boolean).map((l) => tag + l).join('\n') + '\n'));
  p.on('exit', (c) => console.log(`${tag}exited (${c})`));
  procs.push(p);
  return p;
};
const waitPort = (port) => new Promise((res, rej) => { const t0 = Date.now(); const tryIt = () => { const s = net.connect(port, '127.0.0.1'); s.on('connect', () => { s.destroy(); res(); }); s.on('error', () => { s.destroy(); Date.now() - t0 > 60000 ? rej(new Error('timeout')) : setTimeout(tryIt, 500); }); }; tryIt(); });
const dbUrl = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:54329/glowleaf';
process.env.DATABASE_URL = dbUrl;
if (/localhost:54329|127\.0\.0\.1:54329/.test(dbUrl)) { run('db', 'node', ['scripts/db.mjs']); await waitPort(54329); }
execSync('npx prisma migrate deploy', { stdio: 'inherit', env: process.env });
run('api', 'npx', ['tsx', 'apps/api/src/index.ts']);
run('worker', 'npx', ['tsx', 'apps/worker/src/index.ts']);
run('web', 'npm', ['run', 'dev', '-w', 'apps/web']);
const bye = () => { procs.forEach((p) => p.kill('SIGTERM')); setTimeout(() => process.exit(0), 1500); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
console.log(`\nGlowleaf Outreach: web http://localhost:${process.env.WEB_PORT || 5173}  api http://localhost:${process.env.API_PORT || 4000}\n`);

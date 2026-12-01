import { tick, env } from '@glowleaf/server';

const every = Number(env('TICK_MS', '15000'));
let running = false;
async function run() {
  if (running) return;
  running = true;
  try { await tick(); } catch (e) { console.error('[worker] tick failed:', (e as Error).message); } finally { running = false; }
}
console.log(`[worker] ticking every ${every / 1000}s (timers + mail polling)`);
await run();
setInterval(run, every);

// Keeps a local embedded Postgres running for development.
import { startPg } from './pg-lib.mjs';
const port = Number(process.env.PG_PORT || 54329);
const pg = await startPg({ dir: new URL('../.data/pg', import.meta.url).pathname, port });
console.log(`[db] embedded Postgres ready on ${pg.url}`);
const bye = async () => { await pg.stop(); process.exit(0); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
setInterval(() => {}, 1 << 30);

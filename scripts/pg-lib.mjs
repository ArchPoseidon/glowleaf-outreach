import EmbeddedPostgres from 'embedded-postgres';
import fs from 'node:fs';

/** Start (or init) an embedded Postgres. Returns {stop}. */
export async function startPg({ dir, port, db = 'glowleaf' }) {
  const fresh = !fs.existsSync(`${dir}/PG_VERSION`);
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'postgres', port, persistent: true, onLog: () => {}, onError: () => {} });
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase(db);
  return { stop: () => pg.stop(), url: `postgresql://postgres:postgres@localhost:${port}/${db}` };
}

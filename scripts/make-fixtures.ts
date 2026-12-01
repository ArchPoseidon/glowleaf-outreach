import fs from 'node:fs';
import { buildWorkbook, validRoster, failingRoster, FAILING } from './fixtures-lib.js';

fs.mkdirSync('fixtures', { recursive: true });
fs.writeFileSync('fixtures/valid-roster-12.xlsx', await buildWorkbook(validRoster()));
for (const k of Object.keys(FAILING)) fs.writeFileSync(`fixtures/fail-${k}.xlsx`, await failingRoster(k));
console.log('Fixtures written to fixtures/ (deadlines are 45 days from today; rerun `npm run fixtures` if they go stale).');
console.log('Note: fail-V10 needs "blocked@creatormail.test" on the do-not-contact list first (run S13 or POST an opt-out).');

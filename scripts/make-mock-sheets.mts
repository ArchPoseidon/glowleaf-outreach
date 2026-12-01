// Builds the three mock sheets in the owner's template format.
// Usage: tsx scripts/make-mock-sheets.mts <creator-inbox> <manager-inbox> [outDir]
import fs from 'node:fs';
import { SHEETS, bySheet } from './mock-scenarios.js';
import { buildSheet } from './mock-sheets-lib.js';
const [creatorInbox, managerInbox, outDir = 'fixtures/mock'] = process.argv.slice(2);
if (!creatorInbox || !managerInbox) { console.error('usage: make-mock-sheets.mts <creator-inbox> <manager-inbox> [outDir]'); process.exit(1); }
const [local, domain] = creatorInbox.split('@');
fs.mkdirSync(outDir, { recursive: true });
for (const key of ['A', 'B', 'C'] as const) {
  fs.writeFileSync(`${outDir}/${SHEETS[key].file}`, await buildSheet(key, (code) => `${local}+${key.toLowerCase()}${code.slice(-2)}@${domain}`, managerInbox));
  console.log(`wrote ${outDir}/${SHEETS[key].file}: ${bySheet(key).length} creators (${local}+${key.toLowerCase()}01..@${domain}), manager ${managerInbox}`);
}

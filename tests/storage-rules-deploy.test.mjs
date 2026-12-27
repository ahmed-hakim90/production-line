import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchPaths, pathsLostByDeploy, publishStorageRules } from '../scripts/lib/storageRulesDeploy.mjs';

const source = readFileSync(new URL('../storage.rules', import.meta.url), 'utf8');
const LISTA_PATHS = [
  '/magrabi-lista/{seg}/chat-index/{fileName}',
  '/magrabi-lista/{seg}/files/{allPaths=**}',
  '/magrabi-lista/{seg}/images/{allPaths=**}',
  '/magrabi-lista/files/{allPaths=**}',
  '/magrabi-lista/images/{allPaths=**}',
  '/magrabi-lista/site/{allPaths=**}',
];
const paths = matchPaths(source);
for (const path of [...LISTA_PATHS, '/company/{tenantId}/{module}/{documentId}/{fileName}']) {
  assert.ok(paths.includes(path), `storage.rules must keep ${path} (shared bucket)`);
}
assert.deepEqual(matchPaths('  // match /old/{x} {\n  match /new/{x} {\n'), ['/new/{x}']);
assert.deepEqual(pathsLostByDeploy(`${source}\nmatch /other-app/{x} {\n`, source), ['/other-app/{x}']);

const fake = (liveSource) => {
  const calls = [];
  return {
    calls,
    getStorageRuleset: async () => ({ name: 'live', source: [{ name: 'storage.rules', content: liveSource }] }),
    releaseStorageRulesetFromSource: async (next, bucket) => { calls.push([next, bucket]); return { name: 'next' }; },
  };
};
const log = { log() {}, warn() {} };
const publish = (rules, bucket = 'b') => publishStorageRules({ rules, bucket, source, log });

const same = fake(source);
assert.equal(await publish(same), 'unchanged');
assert.equal(same.calls.length, 0);
const older = fake(source.replace("'repair_jobs', 'quality'", "'repair_jobs'"));
assert.equal(await publish(older), 'released');
assert.deepEqual(older.calls, [[source, 'b']]);
const foreign = fake(`${source}\nmatch /other-app/{x} {\n`);
assert.equal(await publish(foreign), 'skipped');
assert.equal(foreign.calls.length, 0);
assert.equal(await publish(older, ''), 'skipped');

console.log('storage rules deploy passed');

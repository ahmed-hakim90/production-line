import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapLimited } from '../modules/quality/domain/mapLimited.ts';

let running = 0;
let peak = 0;
const items = Array.from({ length: 1443 }, (_, index) => index);
const mapped = await mapLimited(items, 20, async (item) => {
  running += 1;
  peak = Math.max(peak, running);
  await new Promise((resolve) => { setImmediate(resolve); });
  running -= 1;
  return item * 2;
});
assert.equal(peak, 20);
assert.deepEqual(mapped, items.map((item) => item * 2));
assert.deepEqual(await mapLimited([], 20, async (item) => item), []);

let started = 0;
await assert.rejects(mapLimited(items, 5, async () => {
  started += 1;
  throw new Error('offline');
}), /offline/);
assert.equal(started, 5);

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const sampleService = read('modules/quality/services/qualitySampleService.ts');
const palletService = read('modules/quality/services/qualityPalletService.ts');
const linkService = read('modules/quality/services/productionQualityLinkService.ts');
// A cached empty answer must never pass for "no defects recorded".
assert.match(read('modules/quality/services/qualityGateway.ts'), /getDocsFromServer\(qmsChildCollection/);
for (const source of [sampleService, palletService, linkService]) {
  assert.doesNotMatch(source, /getDocs\([^)]*defects/);
}
// Every subcollection used under a pull needs a rule; this one never had any.
assert.doesNotMatch(sampleService, /defect_history/);
// Moving pulls deletes the source only after its defects were copied.
assert.ok(linkService.indexOf("copy.targetId, 'defects'") < linkService.indexOf("batch.delete(doc(db, 'quality_line_sample_pulls', copy.sourceId))"));

console.log('Quality defect detail loading tests passed.');

import assert from 'node:assert/strict';
import { DEFAULT_INJECTION_AQL_PLANS, normalizeInjectionAqlPlans } from '../modules/injection/domain/aql';
import { lookupAqlPlan } from '../modules/quality/domain/aql';

const defaults = normalizeInjectionAqlPlans(undefined);
assert.deepEqual(defaults, DEFAULT_INJECTION_AQL_PLANS);
assert.deepEqual(
  (({ sampleSize, acceptLimit, rejectLimit }) => ({ sampleSize, acceptLimit, rejectLimit }))(lookupAqlPlan(120, defaults)),
  { sampleSize: 20, acceptLimit: 2, rejectLimit: 3 },
);

const edited = normalizeInjectionAqlPlans([
  {
    id: 'small-lot',
    batchMin: 1,
    batchMax: 10,
    sampleSize: 4,
    acceptLimit: 1,
    rejectLimit: 2,
    aqlLevel: 'المستوى العام الثاني (Level II)',
    isActive: true,
  },
  {
    id: 'inactive-lot',
    batchMin: 11,
    batchMax: 20,
    sampleSize: 5,
    acceptLimit: 1,
    rejectLimit: 2,
    aqlLevel: 'المستوى العام الثاني (Level II)',
    isActive: false,
  },
]);
assert.equal(lookupAqlPlan(5, edited).sampleSize, 4);
assert.throws(() => normalizeInjectionAqlPlans([
  { ...edited[0], batchMax: 12 },
  { ...edited[1], isActive: true },
]), /لا يجوز أن تتداخل/);
assert.throws(() => normalizeInjectionAqlPlans([
  { ...edited[0], rejectLimit: edited[0].acceptLimit },
]), /حد الرفض/);

console.log('injection AQL checks passed');

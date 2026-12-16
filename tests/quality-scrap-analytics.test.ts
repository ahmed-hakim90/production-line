import assert from 'node:assert/strict';
import { buildQualityScrapAnalytics } from '../modules/quality/domain/qualityScrapAnalytics.ts';
import type { QualityScrapReport } from '../modules/quality/model.ts';

function scrapRow(overrides: Partial<QualityScrapReport>): QualityScrapReport {
  return {
    id: 'scrap-1',
    tenantId: 'tenant-1',
    moduleSource: 'qms',
    reportDate: '2026-12-01',
    reportType: 'manual',
    lineId: 'line-1',
    lineName: 'خط 1',
    productId: 'product-1',
    productName: 'منتج 1',
    sector: 'home',
    quantity: 2,
    reasonLabel: 'خدش',
    responsibleName: 'أحمد',
    productionSupervisorName: '',
    qualitySupervisorName: '',
    recommendation: '',
    createdByUid: 'user-1',
    createdByName: 'مستخدم',
    ...overrides,
  };
}

const analytics = buildQualityScrapAnalytics([
  scrapRow({ id: 'one', quantity: 2 }),
  scrapRow({
    id: 'two',
    lineId: 'line-2',
    lineName: 'خط 2',
    productId: 'product-2',
    productName: 'منتج 2',
    reasonLabel: 'كسر',
    responsibleName: 'منى',
    quantity: 5,
  }),
  scrapRow({
    id: 'three',
    reportType: 'hourly',
    quantity: 4,
    periods: [
      { slotName: '08:00', reasonId: 'reason-1', reasonLabel: 'خدش', quantity: 1 },
      { slotName: '09:00', reasonId: 'reason-2', reasonLabel: 'كسر', quantity: 3 },
    ],
  }),
]);

assert.equal(analytics.recordCount, 3);
assert.equal(analytics.totalQuantity, 11);
assert.deepEqual(analytics.reasons.map(({ name, quantity }) => [name, quantity]), [
  ['كسر', 8],
  ['خدش', 3],
]);
assert.deepEqual(analytics.products.map(({ name, quantity }) => [name, quantity]), [
  ['منتج 1', 6],
  ['منتج 2', 5],
]);
assert.deepEqual(analytics.lines.map(({ name, quantity }) => [name, quantity]), [
  ['خط 1', 6],
  ['خط 2', 5],
]);
assert.equal(analytics.responsibles[0]?.name, 'أحمد');
assert.equal(analytics.responsibles[0]?.quantity, 6);
assert.deepEqual(buildQualityScrapAnalytics([]), {
  recordCount: 0,
  totalQuantity: 0,
  reasons: [],
  responsibles: [],
  products: [],
  lines: [],
});

console.log('quality scrap analytics passed');

import assert from 'node:assert/strict';
import { applyProductionTagOrder } from '../modules/quality/domain/productionTagOrder.ts';
import { sortPalletAcceptanceTags } from '../modules/quality/domain/palletAcceptanceTagOrder.ts';

const tags = [
  { id: 'home-c', sector: 'home' as const, displayOrder: 3 },
  { id: 'seria-b', sector: 'seria' as const, displayOrder: 2 },
  { id: 'home-a', sector: 'home' as const, displayOrder: 1 },
];

assert.deepEqual(
  applyProductionTagOrder(tags, 'all', ['home-c', 'seria-b', 'home-a'])
    .map(({ id, displayOrder }) => ({ id, displayOrder })),
  [
    { id: 'home-c', displayOrder: 1 },
    { id: 'seria-b', displayOrder: 2 },
    { id: 'home-a', displayOrder: 3 },
  ],
);

assert.deepEqual(
  applyProductionTagOrder(tags, 'home', ['home-c', 'home-a'])
    .map(({ id, displayOrder }) => ({ id, displayOrder })),
  [
    { id: 'home-c', displayOrder: 1 },
    { id: 'seria-b', displayOrder: 2 },
    { id: 'home-a', displayOrder: 3 },
  ],
);

assert.throws(
  () => applyProductionTagOrder(tags, 'home', ['home-c', 'seria-b']),
  /تعذر تغيير ترتيب الأوسمة/,
);

const acceptanceTags = [
  { id: 'line-7-product-b', lineId: 'line-7', lineName: 'خط 7', productName: 'منتج ب', sector: 'home' as const, displayOrder: 2, tenantId: 't', productId: 'p-b', isActive: true },
  { id: 'line-1-product-a', lineId: 'line-1', lineName: 'خط 1', productName: 'منتج أ', sector: 'home' as const, displayOrder: 1, tenantId: 't', productId: 'p-a', isActive: true },
  { id: 'line-7-product-a', lineId: 'line-7', lineName: 'خط 7', productName: 'منتج أ', sector: 'home' as const, displayOrder: 1, tenantId: 't', productId: 'p-a', isActive: true },
];

assert.deepEqual(
  sortPalletAcceptanceTags(acceptanceTags, [
    { id: 'line-7', name: 'خط 7', code: 'LINE-007', sortOrder: 7 },
    { id: 'line-1', name: 'خط 1', code: 'LINE-001', sortOrder: 1 },
  ]).map((tag) => tag.id),
  ['line-1-product-a', 'line-7-product-a', 'line-7-product-b'],
);

import assert from 'node:assert/strict';
import { applyProductionTagOrder } from '../modules/quality/domain/productionTagOrder.ts';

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

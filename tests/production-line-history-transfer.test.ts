import assert from 'node:assert/strict';
import {
  buildLineHistoryPatch,
  buildMovedReportUniqueKey,
  buildQualityPalletId,
  buildQualityPeriodStatusId,
} from '../functions/src/productionLineHistoryTransferCore.ts';

assert.deepEqual(
  buildLineHistoryPatch({
    lineId: 'deleted-line',
    lineName: 'الخط القديم',
    productId: 'shared-product',
  }, 'deleted-line', 'target-line', 'الخط الجديد'),
  { lineId: 'target-line', lineName: 'الخط الجديد' },
);

assert.equal(
  buildLineHistoryPatch({
    lineId: 'another-line',
    lineName: 'خط آخر',
    productId: 'shared-product',
  }, 'deleted-line', 'target-line', 'الخط الجديد'),
  null,
);

assert.deepEqual(
  buildLineHistoryPatch({ lineId: 'deleted-line', productId: 'product' }, 'deleted-line', 'target-line', 'الخط الجديد'),
  { lineId: 'target-line' },
);

assert.notEqual(
  buildQualityPalletId('tenant', 'deleted-line', '2026-01-03', 12),
  buildQualityPalletId('tenant', 'target-line', '2026-01-03', 12),
);
assert.equal(
  buildQualityPeriodStatusId('tenant', '2026-01-03', '08:00', 'target-line'),
  'tenant__2026-01-03__08_00__target-line',
);

const uniqueSource = {
  date: '2026-01-03',
  lineId: 'deleted-line',
  employeeId: 'employee',
  productId: 'product',
  reportType: 'finished_product',
  workOrderId: 'work-order',
};
assert.notEqual(
  buildMovedReportUniqueKey(uniqueSource, 'target-line'),
  buildMovedReportUniqueKey(uniqueSource, 'deleted-line'),
);

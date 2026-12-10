import assert from 'node:assert/strict';
import { qualityInspectorPerformanceRecords, qualityReportRecords, reportColumnsFor } from '../modules/quality/domain/qualityReportColumns.ts';
import type { QualityLinePull } from '../modules/quality/model.ts';

const pallet = {
  id: 'p1',
  date: '2026-10-31',
  lineId: 'line-1',
  lineName: 'خط 1',
  productId: 'product-1',
  productName: 'جهاز',
  productCode: 'A1',
  palletNumber: 4,
  quantityOnPallet: 100,
  inspectedQuantity: 20,
  rejectedQuantity: 2,
  inspectionStatus: 'تم الفحص',
  palletDecision: 'مرفوض',
  inspectorName: 'مراقب',
  defects: [{ reasonLabel: 'كسر', count: 2 }],
};

const records = qualityReportRecords({
  kind: 'daily',
  pallets: [pallet],
  production: [{ lineId: 'line-1', productId: 'product-1', lineName: 'خط 1', productName: 'جهاز', productCode: 'A1', quantityProduced: 12 }],
});

assert.equal(records[0]?.cells.produced, 12);
assert.notEqual(records[0]?.cells.produced, pallet.quantityOnPallet);
assert.equal(records[0]?.cells.inspected, 20);
assert.equal(records[0]?.cells.rejectionRate, '10٪');

const product = qualityReportRecords({
  kind: 'product',
  pallets: [pallet],
  production: [],
});
assert.equal(product[0]?.cells.produced, '—');
assert.equal(product[0]?.cells.inspectedLot, 100);

const columns = reportColumnsFor('waiting', ['date', 'palletNumber']);
assert.deepEqual(columns.map((column) => column.id), ['date', 'palletNumber']);
assert.equal(reportColumnsFor('waiting', []).length, 8);

const pull: QualityLinePull = {
  id: 'pull-1',
  tenantId: 'tenant-1',
  moduleSource: 'qms',
  date: '2026-10-31',
  slotKey: 'morning',
  startTime: '08:00',
  endTime: '09:00',
  lineId: 'line-1',
  lineName: 'خط 1',
  productId: 'product-1',
  productName: 'جهاز',
  stationId: 'station-1',
  stationName: 'محطة 1',
  inspectorEmployeeId: 'inspector-1',
  inspectorName: 'المراقب الأول',
  additionalInspectors: [{ employeeId: 'inspector-2', employeeName: 'المراقب الثاني', sampleCount: 3 }],
  sampleCount: 10,
  additionalSampleCount: 3,
  sampleCountSemantics: 'base_plus_additional',
  status: 'completed',
  defectCount: 4,
  sector: 'home',
  createdByUid: 'user-1',
  createdByName: 'مستخدم',
  defects: [
    { tenantId: 'tenant-1', reasonId: 'd1', reasonCode: 'D1', reasonLabel: 'عيب أول', count: 2, inspectorEmployeeId: 'inspector-1', inspectorName: 'المراقب الأول' },
    { tenantId: 'tenant-1', reasonId: 'd2', reasonCode: 'D2', reasonLabel: 'عيب ثان', count: 2, inspectorEmployeeId: 'inspector-2', inspectorName: 'المراقب الثاني' },
  ],
};
const inspectorRecords = qualityInspectorPerformanceRecords([pull]);
assert.deepEqual(inspectorRecords.map((record) => record.cells), [
  { inspectorName: 'المراقب الأول', pulls: 1, samples: 7, defects: 2 },
  { inspectorName: 'المراقب الثاني', pulls: 1, samples: 3, defects: 2 },
]);
const inspectorReport = qualityReportRecords({
  kind: 'inspectors',
  pallets: [],
  production: [],
  linePulls: [pull],
});
assert.equal(inspectorReport.length, 2);
assert.equal(inspectorReport[0]?.cells.samples, 7);

console.log('quality report columns ok');

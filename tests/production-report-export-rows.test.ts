import assert from 'node:assert/strict';
import { buildProductionReportExportRows, resolveCategorySector } from '../modules/production/utils/productionReportExportRows.ts';
import type { ProductionReport } from '../types.ts';

const reports = [
  {
    id: 'report-1',
    reportCode: 'PR-001',
    date: '2026-06-24',
    lineId: 'line-1',
    productId: 'product-1',
    employeeId: 'sup-1',
    quantityProduced: 120,
    workersCount: 2,
    workersProductionCount: 1,
    workersPackagingCount: 1,
    workersQualityCount: 0,
    workersMaintenanceCount: 0,
    workersExternalCount: 0,
    workHours: 8,
    workerOutputs: [
      {
        workerId: 'worker-1',
        workerName: 'عامل 1',
        productId: 'product-1',
        productName: 'منتج 1',
        lineId: 'line-1',
        lineName: 'خط 1',
        dailyTargetQty: 100,
        outputQty: 120,
        achievementPercent: 120,
        isPresent: true,
      },
      {
        workerId: 'worker-2',
        workerName: 'عامل 2',
        productId: 'product-1',
        productName: 'منتج 1',
        lineId: 'line-1',
        lineName: 'خط 1',
        dailyTargetQty: 100,
        outputQty: 0,
        achievementPercent: 0,
        isPresent: false,
      },
    ],
    componentScrapItems: [
      { materialId: 'mat-1', materialName: 'Scrap', quantity: 5 },
    ],
    workOrderId: 'wo-1',
  },
] satisfies ProductionReport[];

const rows = buildProductionReportExportRows(
  reports,
  {
    getLineName: (id) => ({ 'line-1': 'خط 1' }[id] || id),
    getProductName: (id) => ({ 'product-1': 'منتج 1' }[id] || id),
    getEmployeeName: (id) => ({ 'sup-1': 'مشرف 1' }[id] || id),
    getWorkOrder: (id) => ({ 'wo-1': { workOrderNumber: 'WO-001', quantity: 200, maxWorkers: 4 } }[id] as any),
  },
  new Map([['report-1', 12.345]]),
);

assert.equal(rows.length, 1);
assert.deepEqual(
  {
    code: rows[0]['كود التقرير'],
    line: rows[0]['خط الإنتاج'],
    product: rows[0]['المنتج'],
    supervisor: rows[0]['الموظف'],
    produced: rows[0]['الكمية المنتجة'],
    waste: rows[0]['الهالك'],
    present: rows[0]['أيام حضور'],
    absent: rows[0]['أيام غياب'],
    unitCost: rows[0]['تكلفة الوحدة'],
    workOrder: rows[0]['أمر الشغل'],
  },
  {
    code: 'PR-001',
    line: 'خط 1',
    product: 'منتج 1',
    supervisor: 'مشرف 1',
    produced: 120,
    waste: 5,
    present: 1,
    absent: 1,
    unitCost: 12.35,
    workOrder: 'WO-001',
  },
);

const injectionRows = buildProductionReportExportRows(
  [{
    id: 'injection-report-1',
    date: '2026-07-01',
    lineId: 'injection-line-1',
    productId: 'component-1',
    productNameSnapshot: 'نجمة فاكيوم',
    employeeId: 'sup-1',
    reportType: 'component_injection',
    quantityProduced: 4800,
    workersCount: 1,
    workHours: 8,
  }],
  {
    getLineName: (id) => id,
    getProductName: (_id, reportType, snapshot) => (
      reportType === 'component_injection' ? snapshot || '—' : 'منتج نهائي'
    ),
    getEmployeeName: (id) => id,
  },
);

assert.equal(injectionRows[0]['المنتج'], 'نجمة فاكيوم');

// Deleted lines/supervisors stay distinguishable, and category columns are filled.
const base = {
  date: '2026-01-05', employeeId: 'gone-supervisor', quantityProduced: 10, workersCount: 1, workHours: 8,
};
const deletedRows = buildProductionReportExportRows(
  [
    {
      ...base, id: 'd1', lineId: 'gone-line-1', productId: 'p-seria',
      workerOutputs: [{
        workerId: 'w', workerName: 'ع', productId: 'p-seria', productName: 'م', lineId: 'gone-line-1',
        lineName: 'خارجي 8', dailyTargetQty: 1, outputQty: 1, achievementPercent: 100,
      }],
    },
    { ...base, id: 'd2', lineId: 'gone-line-1', productId: 'p-home' },
    { ...base, id: 'd3', lineId: 'zz9999-line', productId: 'p-none' },
  ] as ProductionReport[],
  {
    getLineName: () => '—',
    getProductName: (id) => id,
    getEmployeeName: () => '—',
    getProductCategory: (id) => ({ 'p-seria': 'منزلي > سرايا', 'p-home': 'الأجهزة المنزلية > خلاطات' }[id] ?? ''),
  },
);
assert.deepEqual(
  deletedRows.map((row) => [row['خط الإنتاج'], row['فئة المنتج'], row['منزلي / سريا']]),
  [
    ['خارجي 8 (محذوف)', 'منزلي > سرايا', 'سريا'],
    ['خارجي 8 (محذوف)', 'الأجهزة المنزلية > خلاطات', 'منزلي'],
    ['خط محذوف (zz9999)', '—', '—'],
  ],
);
assert.equal(deletedRows[0]['الموظف'], 'مشرف محذوف (gone-s)');

assert.equal(resolveCategorySector('عناية'), 'عناية');
assert.equal(resolveCategorySector(''), '—');

console.log('production-report-export-rows.test.ts: ok');

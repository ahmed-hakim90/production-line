import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const routes = readFileSync(new URL('../modules/quality/routes/index.ts', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../config/menu.config.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../modules/quality/pages/QualityPlanReceiving.tsx', import.meta.url), 'utf8');
const reportPage = readFileSync(new URL('../modules/quality/pages/QualityPlanReceivingReport.tsx', import.meta.url), 'utf8');
const reportPrint = readFileSync(new URL('../modules/quality/components/QualityPlanReceivingReportPrint.tsx', import.meta.url), 'utf8');
const rules = readFileSync(new URL('../firestore/production-line.rules.fragment', import.meta.url), 'utf8');
const print = readFileSync(new URL('../modules/quality/components/QualityPlanReceivingPrint.tsx', import.meta.url), 'utf8');

assert.match(routes, /path: '\/plan-receiving\/products'/);
assert.match(routes, /path: '\/plan-receiving\/report'/);
assert.match(routes, /\/quality\/plan-receiving', redirectTo: '\/plan-receiving\/products'/);
assert.match(menu, /key: 'plan-receiving',[\s\S]*label: 'استلام الخطط'/);
assert.match(menu, /key: 'plan-receiving-product-details',[\s\S]*label: 'تفاصيل المنتجات'/);
assert.match(menu, /key: 'plan-receiving-report',[\s\S]*label: 'تقرير استلام الخطة'/);
assert.match(page, /Excel/);
assert.match(page, /تنزيل PDF|downloadPdf/);
assert.match(page, /اسم الجزء/);
assert.match(page, /العدد/);
assert.match(rules, /match \/quality_plan_receiving\/\{docId\}/);
assert.match(print, /تقرير استلام خطة المنتج/);
assert.match(reportPage, /سبب العيب/);
assert.match(reportPage, /كمية العيب/);
assert.match(reportPage, /الأجزاء التي بها عيوب/);
assert.match(reportPage, /استبدال بقطعة أخرى/);
assert.match(reportPage, /ملاحظات الاستبدال/);
assert.match(reportPage, /المتبقي/);
assert.match(reportPage, /إضافة صف/);
assert.match(reportPage, /اختر الخط/);
assert.match(reportPage, /downloadPdf/);
assert.match(reportPrint, /documentType="تقرير استلام خطة"/);

console.log('quality plan receiving contract passed');

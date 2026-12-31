import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync('modules/production/services/reportService.ts', 'utf8');

assert.match(service, /const normalizedLineId = String\(lineId \|\| ''\)\.trim\(\)/);
assert.match(service, /const normalizedProductId = String\(productId \|\| ''\)\.trim\(\)/);
assert.match(service, /if \(!normalizedLineId \|\| !normalizedProductId\) return \[\]/);
assert.match(service, /where\('lineId', '==', normalizedLineId\)/);
assert.match(service, /where\('productId', '==', normalizedProductId\)/);

// Exports must cover the whole range: the capped getByDateRange drops the oldest reports.
const reportsPage = readFileSync('modules/production/pages/Reports.tsx', 'utf8');
const exportHandler = reportsPage.slice(reportsPage.indexOf('const handleExportFilteredReports'));
assert.match(exportHandler.slice(0, 1400), /reportService\.getAllByDateRange\(from, to\)/);
const uncapped = service.slice(service.indexOf('async getAllByDateRange'), service.indexOf('async existsForLineAndDate'));
assert.ok(uncapped.length > 0);
assert.doesNotMatch(uncapped, /REPORT_LIST_MAX_PAGES/);

console.log('report-query-guards.test.ts passed');

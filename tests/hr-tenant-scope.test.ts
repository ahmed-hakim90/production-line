import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * HR rules reject lists that do not constrain tenantId, so an unscoped HR query is a runtime
 * permission error. Every HR collection ref passed to query()/getDocs() must be scoped.
 */
const root = fileURLToPath(new URL('..', import.meta.url));
const HR_REFS = [
  'employees', 'departments', 'jobPositions', 'shifts', 'penaltyRules', 'lateRules', 'allowanceTypes',
  'attendanceRawLogs', 'attendanceLogs', 'attendanceRecords', 'attendanceMonthlySummaries',
  'attendanceImportHistory', 'leaveRequests', 'leaveBalances', 'employeeLoans', 'approvalRequests',
  'approvalDelegations', 'approvalAuditLogs', 'vehicles', 'employeeAllowances', 'employeeDeductions',
  'hrNotifications', 'payrollDistributions', 'employeePerformance', 'hrConfigModules', 'hrConfigAuditLogs',
  'payrollMonths', 'payrollRecords', 'payrollAuditLogs', 'payrollCostSummary', 'productionApprovalRequests',
].join('|');
const rawUse = new RegExp(`\\b(?:query|getDocs|onSnapshot|getCountFromServer)\\(\\s*((?:${HR_REFS})Ref)\\(\\)`, 'g');
const scopedNext = /^\s*,\s*(?:eqTenant\(\)|where\('tenantId', '=='|\.\.\.constraints\))/;

const files = ['modules', 'components', 'config', 'services', 'store', 'hooks', 'shared'].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(dir, name)));

const unscoped: string[] = [];
let checked = 0;
for (const file of files) {
  const source = readFileSync(join(root, file), 'utf8');
  for (const match of source.matchAll(rawUse)) {
    checked += 1;
    if (!scopedNext.test(source.slice(match.index + match[0].length))) unscoped.push(`${file}: ${match[1]}()`);
  }
}
assert.ok(checked > 0, 'expected to find HR queries');
assert.deepEqual(unscoped, [], 'wrap these refs in tenantScoped(...) from lib/tenantFirestore');

// The one spread-constraints query must start from the tenant filter.
assert.match(
  readFileSync(join(root, 'modules/hr/employeeService.ts'), 'utf8'),
  /const constraints: any\[\] = \[eqTenant\(\)\]/,
);

const { indexes } = JSON.parse(readFileSync(join(root, 'firestore.indexes.json'), 'utf8')) as {
  indexes: Array<{ collectionGroup: string; fields: Array<{ fieldPath: string; order?: string }> }>;
};
const available = new Set(indexes.map((index) => `${index.collectionGroup}: ${index.fields
  .map((f) => f.fieldPath + (f.order === 'ASCENDING' ? '+' : f.order === 'DESCENDING' ? '-' : '[]')).join(' ')}`));
for (const needed of [
  'leave_requests: tenantId+ createdAt-',
  'leave_requests: tenantId+ employeeId+ finalStatus+ startDate+',
  'leave_requests: tenantId+ finalStatus+ startDate+',
  'vehicles: tenantId+ createdAt-',
  'employee_allowances: tenantId+ createdAt-',
  'employee_allowances: tenantId+ employeeId+ createdAt-',
  'employee_deductions: tenantId+ createdAt-',
  'employee_deductions: tenantId+ employeeId+ createdAt-',
  'employee_loans: tenantId+ createdAt-',
  'employee_loans: tenantId+ employeeId+ createdAt-',
  'employee_loans: tenantId+ loanType+ createdAt-',
  'employee_loans: tenantId+ finalStatus+ createdAt-',
  'attendance_raw_logs: tenantId+ timestamp+',
  'attendance_raw_logs: tenantId+ timestamp-',
  'attendance_records: tenantId+ date-',
  'attendance_records: tenantId+ employeeId+ date-',
  'attendance_logs: tenantId+ date+',
  'attendance_logs: tenantId+ employeeId+ date-',
  'attendance_import_history: tenantId+ importedAt-',
  'hr_config_audit_logs: tenantId+ timestamp-',
  'hr_config_audit_logs: tenantId+ module+ timestamp-',
  'late_rules: tenantId+ minutesFrom+',
  'payroll_months: tenantId+ status+ month-',
  'payroll_records: tenantId+ payrollMonthId+ employeeName+',
  'payroll_audit_logs: tenantId+ payrollMonthId+ timestamp-',
]) {
  assert.ok(available.has(needed), `missing composite index ${needed}`);
}

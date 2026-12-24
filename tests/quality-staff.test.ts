import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_PERMISSIONS, checkPermission } from '../utils/permissions.ts';
import {
  assertStaffDraft,
  inspectorMayBeSelected,
  selectableInspectors,
  staffAssignmentDocId,
} from '../modules/quality/domain/staff.ts';
import type { QualityStaffAssignment } from '../modules/quality/model.ts';
import { distributeInspectorSampleCounts } from '../modules/quality/domain/samples.ts';

const employee = {
  id: 'emp-1',
  tenantId: 'tenant-a',
  name: 'سما',
  isActive: true,
};

const assignment = (overrides: Partial<QualityStaffAssignment> = {}): QualityStaffAssignment => ({
  id: 'tenant-a__emp-1',
  tenantId: 'tenant-a',
  employeeId: 'emp-1',
  employeeName: 'سما',
  userId: '',
  stationIds: [],
  lineIds: [],
  isActive: true,
  createdByUid: 'uid',
  createdByName: 'مدير',
  updatedByUid: 'uid',
  updatedByName: 'مدير',
  ...overrides,
});

const routes = readFileSync(new URL('../modules/quality/routes/index.ts', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../config/menu.config.ts', import.meta.url), 'utf8');
const domain = readFileSync(new URL('../modules/quality/domain/staff.ts', import.meta.url), 'utf8');
const service = readFileSync(new URL('../modules/quality/services/qualityStaffService.ts', import.meta.url), 'utf8');
assert.doesNotMatch(routes, /QualityStaff/);
assert.match(routes, /path: '\/quality\/staff', redirectTo: '\/quality\/settings'/);
assert.match(routes, /path: '\/quality\/workers', redirectTo: '\/quality\/settings'/);
assert.doesNotMatch(menu, /key: 'quality-staff'/);
assert.equal(domain.includes('responsibility'), false);
assert.equal(service.includes('responsibility'), false);
assert.equal(service.includes('roles.permissions'), false);

const qualityKeys = [
  'quality.pallets.view',
  'quality.pallets.inspect',
  'quality.samples.view',
  'quality.samples.inspect',
  'quality.defects.record',
  'quality.pallets.override',
  'quality.records.reopen',
  'quality.scrap.view',
  'quality.scrap.manage',
  'quality.scrap.full',
  'quality.secondSort.view',
  'quality.secondSort.manage',
  'quality.incoming.view',
  'quality.incoming.manage',
  'quality.photos.view',
  'quality.photos.manage',
  'quality.reports.view',
  'quality.reports.export',
  'quality.print',
  'quality.settings.view',
  'quality.settings.manage',
  'quality.workers.view',
  'quality.workers.manage',
  'quality.records.delete',
] as const;
for (const key of qualityKeys) assert.equal(ALL_PERMISSIONS.includes(key), true, key);
const fullScrapPermissions = { 'quality.scrap.full': true, 'quality.scrap.view': false, 'quality.scrap.manage': false };
assert.equal(checkPermission(fullScrapPermissions, 'quality.scrap.view'), true);
assert.equal(checkPermission(fullScrapPermissions, 'quality.scrap.manage'), true);
assert.equal(checkPermission(fullScrapPermissions, 'quality.records.delete'), false);
assert.equal(checkPermission(fullScrapPermissions, 'quality.reports.export'), false);
assert.equal(checkPermission(fullScrapPermissions, 'quality.print'), false);

assert.equal(staffAssignmentDocId('tenant-a', 'emp-1'), 'tenant-a__emp-1');
const active = assignment();
assert.equal(inspectorMayBeSelected({ tenantId: 'tenant-a', employee, assignment: active }), true);
assert.equal(checkPermission({}, 'quality.pallets.inspect'), false);
assert.equal(inspectorMayBeSelected({
  tenantId: 'tenant-a',
  employee: { ...employee, isActive: false },
  assignment: active,
}), false);
assert.equal(inspectorMayBeSelected({
  tenantId: 'tenant-a',
  employee,
  assignment: assignment({ isActive: false }),
}), false);
assert.equal(checkPermission({ 'quality.pallets.inspect': true }, 'quality.pallets.inspect'), true);
assert.equal(inspectorMayBeSelected({
  tenantId: 'tenant-b',
  employee,
  assignment: active,
}), false);
assert.equal(inspectorMayBeSelected({
  tenantId: 'tenant-a',
  employee,
  assignment: assignment({ stationIds: ['station-1'] }),
  stationId: 'station-2',
}), false);
assert.equal(inspectorMayBeSelected({
  tenantId: 'tenant-a',
  employee,
  assignment: assignment({ lineIds: ['line-1'] }),
  lineId: 'line-1',
}), true);
assert.equal(inspectorMayBeSelected({
  tenantId: 'tenant-a',
  employee,
  assignment: assignment({ stationIds: ['station-1'] }),
  stationIsNew: true,
}), false);
assert.equal(selectableInspectors([employee, { ...employee, id: 'emp-2', name: 'آخر' }], [active], {
  tenantId: 'tenant-a',
}).length, 1);

const historical = { inspectorEmployeeId: 'emp-1', inspectorName: 'سما' };
assert.equal(inspectorMayBeSelected({
  tenantId: 'tenant-a',
  employee,
  assignment: assignment({ isActive: false }),
}), false);
assert.equal(historical.inspectorName, 'سما');

const draft = assertStaffDraft({
  employeeId: 'emp-1',
  stationIds: [],
  lineIds: [],
  isActive: true,
  responsibility: 'manager',
} as never);
assert.equal('responsibility' in draft, false);
assert.throws(() => assertStaffDraft({
  employeeId: 'emp-1',
  stationIds: [],
  lineIds: [],
  isActive: true,
  permissions: { 'quality.workers.manage': true },
} as never), /صلاحيات/);
assert.equal(checkPermission({ 'quality.print': true }, 'quality.pallets.view'), false);
assert.equal(checkPermission({ 'quality.print': true }, 'quality.workers.view'), false);
assert.equal(checkPermission({ 'quality.settings.manage': true }, 'quality.workers.manage'), true);
assert.equal(checkPermission({ 'quality.workers.view': false, 'quality.settings.view': true }, 'quality.workers.view'), false);

assert.deepEqual(distributeInspectorSampleCounts(7, 3), [2, 2, 3]);
assert.deepEqual(distributeInspectorSampleCounts(10, 3), [3, 3, 4]);
assert.deepEqual(distributeInspectorSampleCounts(6, 3), [2, 2, 2]);
assert.throws(() => distributeInspectorSampleCounts(2, 3), /لا يقل عن عدد المراقبين/);

console.log('quality staff checks passed');

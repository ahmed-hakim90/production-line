import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { getBytes, ref, uploadBytes } from 'firebase/storage';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
  throw new Error('Firestore and Storage emulators are required. Run: npm run test:quality-security');
}

const projectId = JSON.parse(readFileSync(new URL('../.firebaserc', import.meta.url), 'utf8')).projects.default;
const firestoreRules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const storageRules = readFileSync(new URL('../storage.rules', import.meta.url), 'utf8');

const testEnv = await initializeTestEnvironment({
  projectId,
  firestore: { rules: firestoreRules },
  storage: { rules: storageRules },
});

await testEnv.withSecurityRulesDisabled(async (context) => {
  const seedDb = context.firestore();
  const set = (coll, id, data) => seedDb.collection(coll).doc(id).set(data);

await set('roles', 'tenantA-inspector', {
  tenantId: 'tenantA',
  permissions: {
    'quality.pallets.view': true,
    'quality.pallets.inspect': true,
    'quality.samples.inspect': true,
    'quality.defects.record': true,
  },
});
await set('roles', 'tenantA-supervisor', {
  tenantId: 'tenantA',
  permissions: {
    'quality.samples.view': true,
    'quality.samples.inspect': true,
    'quality.defects.record': true,
    'quality.records.reopen': true,
  },
});
await set('roles', 'tenantA-legacy-inspect', {
  tenantId: 'tenantA',
  permissions: { 'quality.inspect': true, 'quality.view': true },
});
await set('roles', 'tenantA-no-defects', {
  tenantId: 'tenantA',
  permissions: {
    'quality.pallets.view': true,
    'quality.pallets.inspect': true,
    'quality.defects.record': false,
  },
});
await set('roles', 'tenantA-viewer', {
  tenantId: 'tenantA',
  permissions: { 'quality.pallets.view': true },
});
await set('roles', 'tenantA-scrap-full', {
  tenantId: 'tenantA',
  permissions: { 'quality.scrap.full': true },
});
await set('roles', 'tenantA-scrap-viewer', {
  tenantId: 'tenantA',
  permissions: { 'quality.scrap.view': true },
});
await set('roles', 'tenantA-incoming-viewer', {
  tenantId: 'tenantA',
  permissions: { 'quality.incoming.view': true },
});
await set('roles', 'tenantA-incoming-manager', {
  tenantId: 'tenantA',
  permissions: {
    'quality.incoming.view': true,
    'quality.incoming.manage': true,
    'quality.records.delete': true,
  },
});
await set('roles', 'tenantA-injection-viewer', {
  tenantId: 'tenantA',
  permissions: { 'injection.view': true },
});
await set('roles', 'tenantA-injection-manager', {
  tenantId: 'tenantA',
  permissions: {
    'injection.view': true,
    'injection.settings.manage': true,
    'injection.production.create': true,
    'injection.production.edit': true,
    'injection.production.delete': true,
  },
});
await set('roles', 'tenantA-injection-producer', {
  tenantId: 'tenantA',
  permissions: { 'injection.view': true, 'injection.production.create': true },
});
await set('roles', 'tenantA-injection-editor', {
  tenantId: 'tenantA',
  permissions: { 'injection.view': true, 'injection.production.edit': true },
});
await set('roles', 'tenantA-manager', {
  tenantId: 'tenantA',
  permissions: { 'quality.view': true, 'quality.settings.manage': true },
});
await set('roles', 'tenantA-closer', {
  tenantId: 'tenantA',
  permissions: { 'workOrders.edit': true },
});
await set('roles', 'tenantA-photo', {
  tenantId: 'tenantA',
  permissions: { 'quality.photos.view': true, 'quality.photos.manage': true },
});
await set('roles', 'tenantA-photo-denied', {
  tenantId: 'tenantA',
  permissions: {
    'quality.approve': true,
    'quality.photos.view': true,
    'quality.photos.manage': false,
  },
});
await set('roles', 'tenantA-stranger', {
  tenantId: 'tenantA',
  permissions: { 'products.view': true },
});
await set('roles', 'tenantA-legacy-photo', {
  tenantId: 'tenantA',
  permissions: { 'quality.view': true, 'quality.approve': true },
});
await set('roles', 'tenantB-quality', {
  tenantId: 'tenantB',
  permissions: { 'quality.view': true, 'quality.pallets.view': true, 'quality.photos.view': true },
});

const user = (id, tenantId, roleId) => set('users', id, {
  tenantId,
  isActive: true,
  isSuperAdmin: false,
  roleId,
});
await user('qualityInspector', 'tenantA', 'tenantA-inspector');
await user('qualitySupervisor', 'tenantA', 'tenantA-supervisor');
await user('qualityLegacy', 'tenantA', 'tenantA-legacy-inspect');
await user('qualityNoDefects', 'tenantA', 'tenantA-no-defects');
await user('qualityViewer', 'tenantA', 'tenantA-viewer');
await user('qualityScrapFull', 'tenantA', 'tenantA-scrap-full');
await user('qualityScrapViewer', 'tenantA', 'tenantA-scrap-viewer');
await user('qualityIncomingViewer', 'tenantA', 'tenantA-incoming-viewer');
await user('qualityIncomingManager', 'tenantA', 'tenantA-incoming-manager');
await user('injectionViewer', 'tenantA', 'tenantA-injection-viewer');
await user('injectionManager', 'tenantA', 'tenantA-injection-manager');
await user('injectionProducer', 'tenantA', 'tenantA-injection-producer');
await user('injectionEditor', 'tenantA', 'tenantA-injection-editor');
await user('qualityManager', 'tenantA', 'tenantA-manager');
await user('qualityCloser', 'tenantA', 'tenantA-closer');
await user('qualityPhoto', 'tenantA', 'tenantA-photo');
await user('qualityPhotoDenied', 'tenantA', 'tenantA-photo-denied');
await user('qualityLegacyPhoto', 'tenantA', 'tenantA-legacy-photo');
await user('qualityStranger', 'tenantA', 'tenantA-stranger');
await user('qualityOther', 'tenantB', 'tenantB-quality');

await set('quality_settings', 'tenantA', {
  tenantId: 'tenantA',
  closeRequiresQualityApproval: true,
  qualityTechnicians: [
    {
      id: 'tech-extra',
      tenantId: 'tenantA',
      name: 'مراقب إضافي',
      code: 'Q-10',
      displayOrder: 10,
      isActive: true,
    },
    {
      id: 'tech-inactive',
      tenantId: 'tenantA',
      name: 'فني موقوف',
      code: 'Q-11',
      displayOrder: 11,
      isActive: false,
    },
  ],
});
await set('injection_settings', 'tenantA', {
  tenantId: 'tenantA',
  shifts: [
    { id: 'day', name: 'نهاري', isActive: true },
    { id: 'night', name: 'ليلي', isActive: true },
    { id: 'evening', name: 'مسائي', isActive: true },
  ],
  activeShiftNames: ['نهاري', 'ليلي', 'مسائي'],
});
await set('quality_reason_catalog', 'scratch', {
  tenantId: 'tenantA',
  code: 'DEF-1',
  labelAr: 'خدش',
  isActive: false,
});
await set('quality_pallets', 'historical', {
  tenantId: 'tenantA',
  decisionMode: 'auto',
  inspectionStatus: 'تم الفحص',
  palletDecision: 'مرفوض',
});
await set('quality_scrap_reports', 'scrap-existing', {
  tenantId: 'tenantA',
  reportDate: '2026-12-24',
  quantity: 3,
});
await set('quality_scrap_reasons', 'scrap-reason-existing', {
  tenantId: 'tenantA',
  name: 'خدش',
  nameKey: 'خدش',
});
await set('quality_scrap_responsibles', 'scrap-responsible-existing', {
  tenantId: 'tenantA',
  name: 'مشغل',
  nameKey: 'مشغل',
});
await seedDb.collection('quality_pallets').doc('historical').collection('defects').doc('scratch').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonCode: 'DEF-1',
  reasonLabel: 'خدش',
  count: 1,
});
await set('quality_inspections', 'retired-a', {
  tenantId: 'tenantA',
  moduleSource: 'legacy',
});
await set('work_orders', 'open-a', {
  tenantId: 'tenantA',
  status: 'in_progress',
  actualWorkHours: 2,
});
await set('employees', 'emp-a', { tenantId: 'tenantA', name: 'مراقب', isActive: true });
await set('employees', 'emp-extra', { tenantId: 'tenantA', name: 'مراقب إضافي', isActive: true });
await set('employees', 'emp-off', { tenantId: 'tenantA', name: 'موقوف', isActive: false });
await set('employees', 'emp-b', { tenantId: 'tenantB', name: 'آخر', isActive: true });
await set('roles', 'tenantA-print', { tenantId: 'tenantA', permissions: { 'quality.print': true } });
await user('qualityPrint', 'tenantA', 'tenantA-print');
});

const db = (uid) => testEnv.authenticatedContext(uid).firestore();
const inspector = db('qualityInspector');
const legacy = db('qualityLegacy');
const noDefects = db('qualityNoDefects');
const viewer = db('qualityViewer');
const scrapFull = db('qualityScrapFull');
const scrapViewer = db('qualityScrapViewer');
const incomingViewer = db('qualityIncomingViewer');
const incomingManager = db('qualityIncomingManager');
const injectionViewer = db('injectionViewer');
const injectionManager = db('injectionManager');
const injectionProducer = db('injectionProducer');
const injectionEditor = db('injectionEditor');
const manager = db('qualityManager');
const closer = db('qualityCloser');
const stranger = db('qualityStranger');
const other = db('qualityOther');
const printOnly = db('qualityPrint');
const anon = testEnv.unauthenticatedContext().firestore();

const staffDoc = (employeeId, extra = {}) => ({
  tenantId: 'tenantA',
  employeeId,
  employeeName: 'مراقب',
  userId: '',
  stationIds: [],
  lineIds: [],
  isActive: true,
  createdByUid: 'qualityManager',
  createdByName: 'مدير',
  updatedByUid: 'qualityManager',
  updatedByName: 'مدير',
  ...extra,
});

const waitingPallet = (tenantId) => ({
  tenantId,
  decisionMode: 'auto',
  inspectionStatus: 'في انتظار الفحص',
});

await assertFails(anon.collection('quality_pallets').doc('historical').get());
await assertFails(stranger.collection('quality_pallets').doc('historical').get());
await assertSucceeds(inspector.collection('quality_pallets').doc('new-a').set(waitingPallet('tenantA')));
await assertFails(inspector.collection('quality_pallets').doc('new-b').set(waitingPallet('tenantB')));
await assertFails(viewer.collection('quality_pallets').doc('viewer-write').set(waitingPallet('tenantA')));
await assertSucceeds(inspector.collection('quality_pallets').doc('historical').get());
await assertFails(other.collection('quality_pallets').doc('historical').get());
await assertSucceeds(scrapFull.collection('quality_scrap_reports').where('tenantId', '==', 'tenantA').get());
await assertSucceeds(scrapViewer.collection('quality_scrap_reports').doc('scrap-existing').get());
await assertFails(scrapFull.collection('quality_pallets').doc('historical').get());
await assertFails(scrapViewer.collection('quality_pallets').doc('historical').get());
await assertSucceeds(scrapFull.collection('quality_scrap_reports').doc('scrap-created').set({
  tenantId: 'tenantA',
  reportDate: '2026-12-24',
  quantity: 1,
}));
await assertSucceeds(scrapFull.collection('quality_scrap_reports').doc('scrap-created').update({ quantity: 2 }));
await assertFails(scrapViewer.collection('quality_scrap_reports').doc('scrap-created').delete());
await assertSucceeds(scrapFull.collection('quality_scrap_reports').doc('scrap-created').delete());
await assertSucceeds(scrapFull.collection('quality_scrap_reasons').doc('scrap-reason-new').set({
  tenantId: 'tenantA',
  name: 'كسر',
  nameKey: 'كسر',
}));
await assertSucceeds(scrapFull.collection('quality_scrap_reasons').doc('scrap-reason-new').update({ name: 'كسر جديد', nameKey: 'كسر جديد' }));
await assertSucceeds(scrapFull.collection('quality_scrap_reasons').doc('scrap-reason-new').delete());
await assertSucceeds(scrapFull.collection('quality_scrap_responsibles').doc('scrap-responsible-new').set({
  tenantId: 'tenantA',
  name: 'عامل',
  nameKey: 'عامل',
}));
await assertSucceeds(scrapFull.collection('quality_scrap_responsibles').doc('scrap-responsible-new').update({ name: 'عامل جديد', nameKey: 'عامل جديد' }));
await assertSucceeds(scrapFull.collection('quality_scrap_responsibles').doc('scrap-responsible-new').delete());
await assertFails(scrapFull.collection('quality_scrap_reports').doc('cross-tenant').set({
  tenantId: 'tenantB',
  reportDate: '2026-12-24',
  quantity: 1,
}));

await assertSucceeds(inspector.collection('quality_pallets').doc('new-a').collection('defects').doc('d1').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertSucceeds(legacy.collection('quality_pallets').doc('new-a').collection('defects').doc('d2').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertFails(noDefects.collection('quality_pallets').doc('new-a').collection('defects').doc('d3').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertSucceeds(viewer.collection('quality_pallets').doc('historical').collection('defects').doc('scratch').get());
const historicalDefect = await inspector.collection('quality_pallets').doc('historical').collection('defects').doc('scratch').get();
assert.equal(historicalDefect.data().reasonLabel, 'خدش');
await assertFails(inspector.collection('quality_pallets').doc('historical').collection('defects').doc('late').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertFails(other.collection('quality_pallets').doc('new-a').collection('defects').doc('cross').set({
  tenantId: 'tenantB',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertFails(inspector.collection('quality_pallets').doc('missing').collection('defects').doc('orphan').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertFails(inspector.collection('quality_pallets').doc('new-a').collection('defects').doc('d1').update({
  tenantId: 'tenantB',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 2,
}));
await assertSucceeds(inspector.collection('quality_pallets').doc('new-a').collection('defects').doc('d1').update({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 2,
}));
await assertFails(inspector.collection('quality_pallets').doc('historical').collection('defects').doc('scratch').delete());
await assertSucceeds(inspector.collection('quality_pallets').doc('new-a').collection('defects').doc('d1').delete());

await assertSucceeds(manager.collection('quality_settings').doc('tenantA').update({
  tenantId: 'tenantA',
  closeRequiresQualityApproval: false,
}));
await assertFails(manager.collection('quality_settings').doc('tenantB').set({
  tenantId: 'tenantB',
  closeRequiresQualityApproval: false,
}));
await assertSucceeds(closer.collection('quality_settings').doc('tenantA').get());
await assertFails(closer.collection('quality_pallets').doc('historical').get());
await assertFails(other.collection('quality_settings').doc('tenantA').get());

const injectionRecord = {
  tenantId: 'tenantA',
  moduleSource: 'qms',
  machineNumber: 'ماكينة رقم 1',
  itemName: 'فانوس 47',
  date: '2026-11-25',
  shift: 'ليلي',
  totalQuantity: 840,
  acceptedQuantity: 840,
  rejectedQuantity: 0,
  notes: '',
};
await assertSucceeds(legacy.collection('quality_injection_records').doc('injection-valid').set(injectionRecord));
await assertFails(legacy.collection('quality_injection_records').doc('injection-invalid-total').set({
  ...injectionRecord,
  acceptedQuantity: 839,
}));
await assertFails(legacy.collection('quality_injection_records').doc('injection-other-tenant').set({
  ...injectionRecord,
  tenantId: 'tenantB',
}));
await assertFails(legacy.collection('quality_injection_records').doc('injection-invalid-shift').set({
  ...injectionRecord,
  shift: 'وردية ثالثة',
}));
await assertSucceeds(incomingViewer.collection('quality_injection_records').doc('injection-valid').get());
await assertSucceeds(incomingManager.collection('quality_injection_records').doc('injection-custom-shift').set({
  ...injectionRecord,
  shift: 'مسائي',
}));
await assertFails(incomingViewer.collection('quality_injection_records').doc('injection-valid').update({
  ...injectionRecord,
  totalQuantity: 900,
}));
await assertFails(incomingViewer.collection('quality_injection_records').doc('injection-valid').delete());
await assertSucceeds(incomingManager.collection('quality_injection_records').doc('injection-valid').delete());
await assertFails(stranger.collection('quality_injection_records').doc('injection-valid').get());

const injectionProductionMachine = {
  tenantId: 'tenantA',
  name: 'ماكينة 12',
  nameKey: 'ماكينة 12',
  isActive: true,
};
await assertSucceeds(incomingManager.collection('quality_injection_machines').doc('machine-12').set(injectionProductionMachine));
await assertSucceeds(incomingViewer.collection('quality_injection_machines').doc('machine-12').get());
await assertFails(incomingViewer.collection('quality_injection_machines').doc('machine-13').set({
  ...injectionProductionMachine,
  name: 'ماكينة 13',
  nameKey: 'ماكينة 13',
}));
await assertFails(incomingManager.collection('quality_injection_machines').doc('machine-other-tenant').set({
  ...injectionProductionMachine,
  tenantId: 'tenantB',
}));
await assertSucceeds(incomingManager.collection('quality_injection_machines').doc('machine-12').update({ isActive: false }));
await assertFails(incomingViewer.collection('quality_injection_machines').doc('machine-12').delete());
await assertSucceeds(incomingManager.collection('quality_injection_machines').doc('machine-12').delete());

const injectionItem = {
  tenantId: 'tenantA',
  name: 'فانوس مفرغ',
  nameKey: 'فانوس مفرغ',
  isActive: true,
};
await assertSucceeds(incomingManager.collection('quality_injection_items').doc('item-1').set(injectionItem));
await assertSucceeds(incomingViewer.collection('quality_injection_items').doc('item-1').get());
await assertFails(stranger.collection('quality_injection_items').doc('item-1').get());
await assertFails(incomingViewer.collection('quality_injection_items').doc('item-2').set({
  ...injectionItem,
  name: 'نجمة مفرغة',
  nameKey: 'نجمة مفرغة',
}));
await assertFails(incomingManager.collection('quality_injection_items').doc('item-other-tenant').set({
  ...injectionItem,
  tenantId: 'tenantB',
}));
await assertFails(incomingViewer.collection('quality_injection_items').doc('item-1').delete());
await assertSucceeds(incomingManager.collection('quality_injection_items').doc('item-1').delete());

await assertSucceeds(injectionManager.collection('injection_settings').doc('tenantA').get());
await assertSucceeds(injectionManager.collection('injection_settings').doc('tenantA').update({
  tenantId: 'tenantA',
  shifts: [
    { id: 'day', name: 'نهاري', isActive: true },
    { id: 'night', name: 'ليلي', isActive: true },
  ],
  activeShiftNames: ['نهاري', 'ليلي'],
}));
await assertFails(injectionViewer.collection('injection_settings').doc('tenantA').update({
  tenantId: 'tenantA',
  shifts: [{ id: 'one', name: 'وردية ثالثة', isActive: true }],
  activeShiftNames: ['وردية ثالثة'],
}));
await assertFails(other.collection('injection_settings').doc('tenantA').get());

const injectionMachine = {
  tenantId: 'tenantA',
  name: 'ماكينة حقن 1',
  nameKey: 'ماكينة حقن 1',
  isActive: true,
};
const injectionProductionItem = {
  tenantId: 'tenantA',
  name: 'صنف حقن',
  nameKey: 'صنف حقن',
  isActive: true,
};
await assertSucceeds(injectionManager.collection('quality_injection_machines').doc('injection-machine').set(injectionMachine));
await assertSucceeds(injectionManager.collection('quality_injection_items').doc('injection-item').set(injectionProductionItem));
await assertSucceeds(injectionViewer.collection('quality_injection_machines').doc('injection-machine').get());
await assertSucceeds(injectionViewer.collection('quality_injection_items').doc('injection-item').get());
await assertFails(injectionViewer.collection('quality_injection_machines').doc('unauthorized-machine').set(injectionMachine));
const injectionProductionRecord = {
  tenantId: 'tenantA',
  machineId: 'injection-machine',
  machineName: 'ماكينة حقن 1',
  itemId: 'injection-item',
  itemName: 'صنف حقن',
  date: '2026-11-25',
  shift: 'نهاري',
  totalQuantity: 1250,
  notes: '',
  moduleSource: 'injection',
  createdAt: new Date('2026-11-25T08:00:00.000Z'),
  updatedAt: new Date('2026-11-25T08:00:00.000Z'),
  createdByUid: 'injectionManager',
  createdByName: 'مسؤول الحقن',
  updatedByUid: 'injectionManager',
  updatedByName: 'مسؤول الحقن',
};
await assertSucceeds(injectionManager.collection('injection_production_records').doc('production-a').set(injectionProductionRecord));
await assertSucceeds(injectionManager.collection('injection_production_records').doc('production-b').set(injectionProductionRecord));
await assertSucceeds(injectionManager.collection('injection_production_records').doc('zero-output').set({
  ...injectionProductionRecord,
  totalQuantity: 0,
}));
await assertSucceeds(injectionViewer.collection('injection_production_records').doc('production-a').get());
await assertFails(injectionProducer.collection('injection_production_records').doc('production-a').update({
  ...injectionProductionRecord,
  totalQuantity: 1400,
}));
await assertFails(injectionProducer.collection('injection_production_records').doc('production-a').delete());
await assertSucceeds(injectionManager.collection('quality_injection_machines').doc('injection-machine').update({
  tenantId: 'tenantA',
  name: 'ماكينة حقن 1 مطورة',
  nameKey: 'ماكينة حقن 1 مطورة',
  isActive: false,
}));
await assertSucceeds(injectionManager.collection('injection_production_records').doc('production-a').update({
  ...injectionProductionRecord,
  totalQuantity: 1400,
}));
await assertSucceeds(injectionEditor.collection('injection_production_records').doc('production-b').update({
  ...injectionProductionRecord,
  totalQuantity: 1300,
  updatedByUid: 'injectionEditor',
  updatedByName: 'محرر الحقن',
}));
await assertSucceeds(injectionManager.collection('injection_production_records').doc('production-a').delete());
await assertFails(injectionManager.collection('injection_production_records').doc('wrong-shift').set({
  ...injectionProductionRecord,
  shift: 'وردية غير معرفة',
}));
await assertFails(injectionManager.collection('injection_production_records').doc('inactive-machine').set({
  ...injectionProductionRecord,
  machineName: 'ماكينة حقن 1 مطورة',
}));
await assertFails(injectionManager.collection('injection_production_records').doc('spoofed-machine').set({
  ...injectionProductionRecord,
  machineName: 'ماكينة مزيفة',
}));
await assertFails(injectionManager.collection('injection_production_records').doc('cross-tenant').set({
  ...injectionProductionRecord,
  tenantId: 'tenantB',
}));

await assertSucceeds(viewer.collection('quality_saved_filters').doc('mine').set({
  tenantId: 'tenantA',
  filterType: 'pallets',
  name: 'اليوم',
  createdByUid: 'qualityViewer',
}));
await assertFails(viewer.collection('quality_saved_filters').doc('spoofed').set({
  tenantId: 'tenantA',
  filterType: 'pallets',
  name: 'مزيف',
  createdByUid: 'qualityInspector',
}));
await assertFails(other.collection('quality_saved_filters').doc('mine').get());
await assertSucceeds(viewer.collection('quality_saved_filters').doc('mine').get());

await assertFails(inspector.collection('quality_inspections').doc('new-retired').set({ tenantId: 'tenantA' }));
await assertSucceeds(inspector.collection('quality_inspections').doc('retired-a').get());
await assertFails(other.collection('quality_inspections').doc('retired-a').get());

const photoPath = 'company/tenantA/quality/handover-1/photo.jpg';
const bytes = new Uint8Array([1, 2, 3, 4]);
const storageOf = (uid) => testEnv.authenticatedContext(uid).storage();
await assertSucceeds(uploadBytes(ref(storageOf('qualityPhoto'), photoPath), bytes));
await assertSucceeds(getBytes(ref(storageOf('qualityPhoto'), photoPath)));
await assertFails(uploadBytes(ref(storageOf('qualityViewer'), photoPath), bytes));
await assertFails(uploadBytes(ref(storageOf('qualityPhotoDenied'), photoPath), bytes));
await assertSucceeds(uploadBytes(ref(storageOf('qualityLegacyPhoto'), 'company/tenantA/quality/handover-1/legacy.jpg'), bytes));
await assertSucceeds(getBytes(ref(storageOf('qualityLegacyPhoto'), photoPath)));
await assertFails(getBytes(ref(storageOf('qualityOther'), photoPath)));
await assertFails(getBytes(ref(testEnv.unauthenticatedContext().storage(), photoPath)));
await assertFails(uploadBytes(ref(storageOf('qualityPhoto'), 'company/tenantB/quality/handover-1/photo.jpg'), bytes));

const repairPath = 'company/tenantA/repair_jobs/job-1/photo.jpg';
const logoPath = 'company/tenantA/documents/branding/logo.png';
await assertSucceeds(uploadBytes(ref(storageOf('qualityPhoto'), repairPath), bytes));
await assertSucceeds(getBytes(ref(storageOf('qualityViewer'), repairPath)));
await assertFails(uploadBytes(ref(storageOf('qualityPhoto'), 'company/repair_jobs/tenantA__job-1/photo.jpg'), bytes));
await assertFails(uploadBytes(ref(storageOf('qualityPhoto'), 'print_settings/logo.png'), bytes));
await assertFails(uploadBytes(ref(storageOf('qualityPhoto'), 'branding/logo.png'), bytes));
await assertSucceeds(uploadBytes(ref(storageOf('qualityViewer'), logoPath), bytes));
await assertFails(uploadBytes(ref(storageOf('qualityOther'), repairPath), bytes));
await assertFails(getBytes(ref(storageOf('qualityOther'), repairPath)));

await assertFails(closer.collection('work_orders').doc('open-a').update({
  tenantId: 'tenantA',
  status: 'completed',
}));
await assertFails(inspector.collection('work_orders').doc('closed-direct').set({
  tenantId: 'tenantA',
  status: 'completed',
}));
await assertSucceeds(closer.collection('work_orders').doc('open-a').update({
  tenantId: 'tenantA',
  notes: 'ملاحظة تشغيل',
}));
await assertSucceeds(closer.collection('work_orders').doc('open-a').update({
  tenantId: 'tenantA',
  status: 'paused',
}));

const inspectedPallet = (idSuffix, extra = {}) => ({
  tenantId: 'tenantA',
  decisionMode: 'auto',
  inspectionStatus: 'في انتظار الفحص',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
  ...extra,
});
await assertFails(inspector.collection('quality_pallets').doc('direct-before').set(inspectedPallet('before')));
await assertFails(inspector.collection('quality_hourly_samples').doc('hour-before').set({
  tenantId: 'tenantA',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
}));
await assertSucceeds(manager.collection('quality_workers_assignments').doc('tenantA__emp-a').set(staffDoc('emp-a')));
await assertSucceeds(inspector.collection('quality_pallets').doc('direct-after').set(inspectedPallet('after')));
await assertSucceeds(inspector.collection('quality_hourly_samples').doc('hour-ok').set({
  tenantId: 'tenantA',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
}));
await assertSucceeds(inspector.collection('quality_hourly_samples').doc('hour-ok').collection('defects').doc('scratch').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertFails(other.collection('quality_hourly_samples').doc('hour-ok').collection('defects').doc('cross').set({
  tenantId: 'tenantB',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertSucceeds(inspector.collection('quality_pallets').doc('direct-after').update({
  tenantId: 'tenantA',
  inspectionStatus: 'تم الفحص',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
}));
await assertFails(inspector.collection('quality_pallets').doc('direct-name').set(inspectedPallet('name', { inspectorName: 'اسم آخر' })));
await assertFails(inspector.collection('quality_pallets').doc('direct-other-employee').set(inspectedPallet('other', { inspectorEmployeeId: 'emp-b', inspectorName: 'آخر' })));
await assertSucceeds(manager.collection('quality_workers_assignments').doc('tenantA__emp-a').update({
  lineIds: ['line-1'],
  stationIds: ['station-1'],
  updatedByUid: 'qualityManager',
  updatedByName: 'مدير',
}));
await assertFails(inspector.collection('quality_pallets').doc('direct-line').set(inspectedPallet('line', { lineId: 'line-2' })));
await assertFails(inspector.collection('quality_line_sample_pulls').doc('pull-station').set({
  tenantId: 'tenantA',
  status: 'pending',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
  stationId: 'station-2',
}));
await assertSucceeds(manager.collection('quality_inspection_stations').doc('station-monitor').set({
  tenantId: 'tenantA',
  name: 'محطة اختبار',
  defaultInspectorEmployeeId: 'station-monitor',
  defaultInspectorName: 'مراقب المحطة',
  isActive: true,
}));
await assertSucceeds(manager.collection('quality_line_sample_pulls').doc('pull-manager-station').set({
  tenantId: 'tenantA',
  status: 'pending',
  inspectorEmployeeId: 'station-monitor',
  inspectorName: 'مراقب المحطة',
  lineId: 'line-1',
  stationId: 'station-monitor',
}));
await assertFails(manager.collection('quality_line_sample_pulls').doc('pull-manager-station').update({
  status: 'completed',
}));
await assertFails(manager.collection('quality_pallets').doc('manager-pallet').set(inspectedPallet('manager')));
await assertSucceeds(inspector.collection('quality_line_sample_pulls').doc('pull-station-monitor').set({
  tenantId: 'tenantA',
  status: 'pending',
  inspectorEmployeeId: 'station-monitor',
  inspectorName: 'مراقب المحطة',
  lineId: 'line-1',
  stationId: 'station-monitor',
}));
const pullWithAdditionalInspector = {
  tenantId: 'tenantA',
  status: 'pending',
  inspectorEmployeeId: 'station-monitor',
  inspectorName: 'مراقب المحطة',
  lineId: 'line-1',
  stationId: 'station-monitor',
  additionalInspectorEmployeeId: 'tech-extra',
  additionalInspectorName: 'مراقب إضافي',
  additionalInspectorTechnician: {
    id: 'tech-extra',
    tenantId: 'tenantA',
    name: 'مراقب إضافي',
    code: 'Q-10',
    displayOrder: 10,
    isActive: true,
  },
  additionalInspectors: [{
    employeeId: 'tech-extra',
    employeeName: 'مراقب إضافي',
    sampleCount: 1,
  }],
};
const pullWithoutTechnicianSnapshot = { ...pullWithAdditionalInspector };
delete pullWithoutTechnicianSnapshot.additionalInspectorTechnician;
await assertFails(inspector.collection('quality_line_sample_pulls').doc('pull-extra-no-snapshot').set(pullWithoutTechnicianSnapshot));
await assertSucceeds(inspector.collection('quality_line_sample_pulls').doc('pull-extra-catalog').set(pullWithAdditionalInspector));
await assertFails(inspector.collection('quality_line_sample_pulls').doc('pull-extra-wrong-name').set({
  ...pullWithAdditionalInspector,
  additionalInspectorName: 'اسم مختلف',
}));
await assertFails(inspector.collection('quality_line_sample_pulls').doc('pull-extra-inactive').set({
  ...pullWithAdditionalInspector,
  additionalInspectorEmployeeId: 'tech-inactive',
  additionalInspectorName: 'فني موقوف',
  additionalInspectorTechnician: {
    id: 'tech-inactive',
    tenantId: 'tenantA',
    name: 'فني موقوف',
    code: 'Q-11',
    displayOrder: 11,
    isActive: false,
  },
}));
await assertFails(inspector.collection('quality_line_sample_pulls').doc('pull-station-monitor-wrong-name').set({
  tenantId: 'tenantA',
  status: 'pending',
  inspectorEmployeeId: 'station-monitor',
  inspectorName: 'اسم مختلف',
  lineId: 'line-1',
  stationId: 'station-monitor',
}));
await assertFails(inspector.collection('quality_line_sample_pulls').doc('pull-station-monitor').update({
  tenantId: 'tenantA',
  status: 'pending',
  inspectorEmployeeId: 'station-monitor',
  inspectorName: 'اسم مختلف',
  lineId: 'line-1',
  stationId: 'station-monitor',
}));
await assertSucceeds(inspector.collection('quality_line_sample_pulls').doc('pull-ok').set({
  tenantId: 'tenantA',
  status: 'pending',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
  stationId: 'station-1',
}));
await assertSucceeds(inspector.collection('quality_line_sample_pulls').doc('pull-ok').collection('defects').doc('scratch').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertSucceeds(inspector.collection('quality_line_sample_pulls').doc('pull-ok').update({
  tenantId: 'tenantA',
  status: 'completed',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
  stationId: 'station-1',
}));
await assertFails(inspector.collection('quality_line_sample_pulls').doc('pull-ok').collection('defects').doc('after').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
// Correcting a recorded pull in place: only with the reopen permission, stamped with the editor.
const supervisor = testEnv.authenticatedContext('qualitySupervisor').firestore();
const correctPull = (db, uid, patch = {}) => {
  const pullRef = db.collection('quality_line_sample_pulls').doc('pull-ok');
  const batch = db.batch();
  batch.delete(pullRef.collection('defects').doc('scratch'));
  ['scratch', 'dent'].forEach((reasonId) => batch.set(pullRef.collection('defects').doc(reasonId), {
    tenantId: 'tenantA', reasonId, reasonLabel: reasonId, count: 2,
  }));
  batch.update(pullRef, { defectCount: 4, palletRejected: true, updatedByUid: uid, ...patch });
  return batch.commit();
};
await assertFails(correctPull(inspector, 'qualityInspector'));
await assertFails(correctPull(other, 'qualityOther'));
await assertFails(correctPull(supervisor, 'someone-else'));
await assertFails(correctPull(supervisor, 'qualitySupervisor', { inspectorName: 'اسم مختلف' }));
await assertFails(correctPull(supervisor, 'qualitySupervisor', { tenantId: 'tenantB' }));
await assertSucceeds(correctPull(supervisor, 'qualitySupervisor'));
await assertFails(inspector.collection('quality_line_sample_pulls').doc('pull-transfer-copy').set({
  tenantId: 'tenantA',
  status: 'completed',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-2',
  stationId: 'station-1',
  copiedFromPullId: 'pull-ok',
}));
await assertSucceeds(manager.collection('quality_line_sample_pulls').doc('pull-transfer-copy').set({
  tenantId: 'tenantA',
  status: 'completed',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-2',
  stationId: 'station-1',
  copiedFromPullId: 'pull-ok',
}));
await assertFails(inspector.collection('quality_line_sample_pulls').doc('pull-transfer-copy').collection('defects').doc('scratch-copy').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertSucceeds(manager.collection('quality_line_sample_pulls').doc('pull-transfer-copy').collection('defects').doc('scratch-copy').set({
  tenantId: 'tenantA',
  reasonId: 'scratch',
  reasonLabel: 'خدش',
  count: 1,
}));
await assertFails(manager.collection('quality_line_sample_pulls').doc('pull-transfer-fake').set({
  tenantId: 'tenantA',
  status: 'completed',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-2',
  stationId: 'station-1',
}));
// Moving pulls: a source and its defects go in one batch. Once the source is gone its defects can no longer be deleted.
await testEnv.withSecurityRulesDisabled(async (context) => {
  for (const id of ['pull-move-source', 'pull-move-deleted']) {
    const ref = context.firestore().collection('quality_line_sample_pulls').doc(id);
    if (id === 'pull-move-source') await ref.set({ tenantId: 'tenantA', status: 'completed', defectCount: 1 });
    await ref.collection('defects').doc('scratch').set({ tenantId: 'tenantA', reasonId: 'scratch', reasonLabel: 'خدش', count: 1 });
  }
});
const orphanDefect = manager.collection('quality_line_sample_pulls').doc('pull-move-deleted').collection('defects').doc('scratch');
await assertFails(orphanDefect.delete());
const moveSource = manager.collection('quality_line_sample_pulls').doc('pull-move-source');
const moveBatch = manager.batch();
moveBatch.delete(moveSource.collection('defects').doc('scratch'));
moveBatch.delete(moveSource);
await assertSucceeds(moveBatch.commit());
await assertSucceeds(inspector.collection('quality_line_sample_pulls').doc('pull-ok').get());
await assertSucceeds(manager.collection('quality_workers_assignments').doc('tenantA__emp-a').update({
  lineIds: [],
  stationIds: [],
  updatedByUid: 'qualityManager',
  updatedByName: 'مدير',
}));
await assertSucceeds(manager.collection('quality_workers_assignments').doc('tenantA__emp-a').set(staffDoc('emp-a', { responsibility: 'supervisor' })));
await assertFails(viewer.collection('quality_pallets').doc('after-assignment').set(waitingPallet('tenantA')));
await assertSucceeds(manager.collection('quality_workers_assignments').doc('tenantA__emp-a').update({
  isActive: false,
  updatedByUid: 'qualityManager',
  updatedByName: 'مدير',
}));
await assertFails(inspector.collection('quality_pallets').doc('direct-inactive').set(inspectedPallet('inactive')));
await assertFails(inspector.collection('quality_hourly_samples').doc('hour-inactive').set({
  tenantId: 'tenantA',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
}));
await assertSucceeds(inspector.collection('quality_pallets').doc('historical').get());
await assertSucceeds(inspector.collection('quality_pallets').doc('direct-after').get());
await assertSucceeds(db('qualityLegacyPhoto').collection('quality_pallets').doc('direct-after').update({
  tenantId: 'tenantA',
  inspectionStatus: 'تم الفحص',
  decisionMode: 'manual_accept',
  overrideReason: 'مراجعة',
  overrideByUid: 'qualityLegacyPhoto',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
}));
await assertFails(inspector.collection('quality_pallets').doc('direct-after').update({
  tenantId: 'tenantA',
  inspectionStatus: 'جاري الفحص',
  decisionMode: 'auto',
  reopenReason: 'تصحيح',
  reopenedByUid: 'qualityInspector',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
}));
await assertSucceeds(db('qualityLegacyPhoto').collection('quality_pallets').doc('direct-after').update({
  tenantId: 'tenantA',
  inspectionStatus: 'جاري الفحص',
  decisionMode: 'auto',
  reopenReason: 'تصحيح',
  reopenedByUid: 'qualityLegacyPhoto',
  inspectorEmployeeId: 'emp-a',
  inspectorName: 'مراقب',
  lineId: 'line-1',
}));
await assertFails(viewer.collection('quality_workers_assignments').doc('tenantA__emp-a').set(staffDoc('emp-a', { createdByUid: 'qualityViewer', updatedByUid: 'qualityViewer' })));
await assertFails(inspector.collection('quality_workers_assignments').doc('tenantA__emp-a').set(staffDoc('emp-a', { createdByUid: 'qualityInspector', updatedByUid: 'qualityInspector' })));
await assertFails(manager.collection('quality_workers_assignments').doc('tenantA__emp-a').set(staffDoc('emp-a', { permissions: { 'quality.workers.manage': true } })));
await assertFails(manager.collection('quality_workers_assignments').doc('tenantA__emp-b').set(staffDoc('emp-b')));
await assertFails(manager.collection('quality_workers_assignments').doc('tenantA__emp-off').set(staffDoc('emp-off')));
await assertFails(manager.collection('roles').doc('tenantA-manager').update({
  tenantId: 'tenantA',
  permissions: { 'quality.view': true, 'quality.settings.manage': true, 'roles.manage': true },
}));
await assertFails(printOnly.collection('quality_pallets').doc('historical').get());
await assertFails(printOnly.collection('quality_workers_assignments').doc('tenantA__emp-a').get());
await assertSucceeds(inspector.collection('quality_workers_assignments').doc('tenantA__emp-a').get());


const bypassReport = (tenantId) => ({
  tenantId,
  moduleSource: 'qms',
  from: '2026-12-01',
  to: '2026-12-02',
  status: 'مقبول',
  productName: 'منتج',
  productCode: 'P-1',
  lineName: 'خط 1',
  quantity: 10,
});
await assertSucceeds(manager.collection('quality_acceptance_bypass_reports').doc('bypass-a').set(bypassReport('tenantA')));
await assertFails(manager.collection('quality_acceptance_bypass_reports').doc('bypass-b').set(bypassReport('tenantB')));
await assertFails(viewer.collection('quality_acceptance_bypass_reports').doc('bypass-viewer').set(bypassReport('tenantA')));
await assertSucceeds(viewer.collection('quality_acceptance_bypass_reports')
  .where('tenantId', '==', 'tenantA')
  .where('from', '>=', '2026-12-01')
  .where('from', '<=', '2026-12-31')
  .get());
await assertFails(other.collection('quality_acceptance_bypass_reports').doc('bypass-a').get());
await assertFails(printOnly.collection('quality_acceptance_bypass_reports').doc('bypass-a').get());
await assertSucceeds(manager.collection('quality_acceptance_bypass_reports').doc('bypass-a').update({ status: 'مرفوض' }));
await assertFails(viewer.collection('quality_acceptance_bypass_reports').doc('bypass-a').delete());
await assertSucceeds(manager.collection('quality_acceptance_bypass_reports').doc('bypass-a').delete());

// Saved plan-receiving reports.
const planReport = (uid, tenantId = 'tenantA', extra = {}) => ({
  tenantId, moduleSource: 'qms', planId: 'tenantA__p1', productId: 'p1', productName: 'منتج', productCode: 'P-1',
  date: '2026-12-28', quantity: 10, lineId: 'line-1', lineName: 'خط 1',
  rows: Array.from({ length: 30 }, (_, i) => ({ componentId: `part_${i}`, name: 'قطعة', requiredQuantity: 10, defectQuantity: 0 })),
  createdByUid: uid, createdByName: 'x', updatedByUid: uid, updatedByName: 'x', ...extra,
});
const planUsers = {
  prManage: { 'quality.incoming.view': true, 'quality.incoming.manage': true },
  prInspect: { 'quality.view': true, 'quality.inspect': true },
  prSettings: { 'quality.view': true, 'quality.settings.manage': true },
  prViewer: { 'quality.incoming.view': true, 'quality.incoming.manage': false, 'quality.inspect': true },
  prStranger: { 'products.view': true },
};
await testEnv.withSecurityRulesDisabled(async (context) => {
  const seed = async (uid, tenantId, permissions) => {
    await context.firestore().doc(`roles/${uid}`).set({ tenantId, permissions });
    await context.firestore().doc(`users/${uid}`).set({ tenantId, isActive: true, isSuperAdmin: false, roleId: uid });
  };
  for (const [uid, permissions] of Object.entries(planUsers)) await seed(uid, 'tenantA', permissions);
  await seed('prOther', 'tenantB', planUsers.prManage);
});
const planReports = (uid) => testEnv.authenticatedContext(uid).firestore().collection('quality_plan_receiving_reports');
const planRange = (uid, tenantId) => planReports(uid).where('tenantId', '==', tenantId)
  .where('date', '>=', '2026-12-01').where('date', '<=', '2026-12-31').get();
for (const uid of ['prManage', 'prInspect', 'prSettings']) {
  await assertSucceeds(planReports(uid).doc(uid).set(planReport(uid)));
  await assertSucceeds(planReports(uid).doc(uid).update({ quantity: 12, updatedByUid: uid }));
  await assertFails(planReports(uid).doc(uid).delete());
}
await assertSucceeds(planReports('prInspect').doc('prManage').update({ quantity: 9, updatedByUid: 'prInspect' }));
await assertFails(planReports('prManage').doc('prManage').update({ createdByUid: 'prInspect', updatedByUid: 'prManage' }));
await assertFails(planReports('prManage').doc('prManage').update({ tenantId: 'tenantB', updatedByUid: 'prManage' }));
await assertFails(planReports('prManage').doc('forged').set(planReport('prInspect')));
await assertFails(planReports('prManage').doc('empty').set(planReport('prManage', 'tenantA', { rows: [] })));
await assertFails(planReports('prManage').doc('foreign').set(planReport('prManage', 'tenantB')));
for (const uid of ['prViewer', 'prStranger']) await assertFails(planReports(uid).doc(uid).set(planReport(uid)));
await assertSucceeds(planRange('prViewer', 'tenantA'));
await assertFails(planRange('prStranger', 'tenantA'));
await assertFails(planRange('prOther', 'tenantA'));
await assertFails(planReports('prOther').get());
await assertFails(planReports('prOther').doc('prManage').get());

// Pallet accept/reject reports (تقارير قبول ورفض البلتات).
const palletReport = (uid, tenantId = 'tenantA', extra = {}) => ({
  tenantId, moduleSource: 'qms', reportDate: '2026-12-30', reportTime: '10:00', productionTagId: 'tag-1',
  lineId: 'line-1', lineName: 'خط 1', productId: 'p1', productName: 'منتج', productCode: 'P-1', sector: 'home',
  palletNumber: 1, quantity: 40, decision: 'مقبول', signatureDataUrl: '',
  createdByUid: uid, createdByName: 'x', updatedByUid: uid, updatedByName: 'x', ...extra,
});
const palletUsers = {
  paExport: { 'quality.reports.view': true, 'quality.reports.export': true },
  paPrint: { 'quality.view': true, 'quality.print': true },
  paApprove: { 'quality.reports.view': true, 'quality.approve': true },
  paDelete: { 'quality.reports.view': true, 'quality.records.delete': true },
  paSettings: { 'quality.view': true, 'quality.settings.manage': true },
  paViewer: { 'quality.reports.view': true },
  paStranger: { 'products.view': true },
};
await testEnv.withSecurityRulesDisabled(async (context) => {
  const seed = async (uid, tenantId, permissions) => {
    await context.firestore().doc(`roles/${uid}`).set({ tenantId, permissions });
    await context.firestore().doc(`users/${uid}`).set({ tenantId, isActive: true, isSuperAdmin: false, roleId: uid });
  };
  for (const [uid, permissions] of Object.entries(palletUsers)) await seed(uid, 'tenantA', permissions);
  await seed('paOther', 'tenantB', palletUsers.paExport);
});
const palletReports = (uid) => testEnv.authenticatedContext(uid).firestore().collection('quality_pallet_acceptance_reports');
const palletList = (uid, tenantId) => palletReports(uid).where('tenantId', '==', tenantId)
  .where('reportDate', '>=', '2026-12-01').where('reportDate', '<=', '2026-12-31').get();
for (const uid of ['paExport', 'paPrint', 'paApprove']) {
  await assertSucceeds(palletReports(uid).doc(uid).set(palletReport(uid)));
  await assertSucceeds(palletReports(uid).doc(uid).update({ quantity: 12, updatedByUid: uid }));
  await assertFails(palletReports(uid).doc(uid).delete());
}
await assertFails(palletReports('paExport').doc('paExport').update({ tenantId: 'tenantB' }));
await assertFails(palletReports('paExport').doc('foreign').set(palletReport('paExport', 'tenantB')));
for (const uid of ['paViewer', 'paStranger']) await assertFails(palletReports(uid).doc(uid).set(palletReport(uid)));
await assertSucceeds(palletList('paViewer', 'tenantA'));
await assertFails(palletList('paStranger', 'tenantA'));
await assertFails(palletList('paOther', 'tenantA'));
await assertFails(palletReports('paOther').get());
await assertFails(palletReports('paOther').doc('paExport').get());
await assertFails(palletReports('paOther').doc('paExport').delete());
await assertSucceeds(palletReports('paDelete').doc('paExport').delete());
await assertSucceeds(palletReports('paSettings').doc('paPrint').delete());

await testEnv.cleanup();
console.log(`quality security rules passed on firestore ${process.env.FIRESTORE_EMULATOR_HOST} storage ${process.env.FIREBASE_STORAGE_EMULATOR_HOST}`);

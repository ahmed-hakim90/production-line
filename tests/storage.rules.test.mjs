/** Emulator-only: npm run test:storage-rules */
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { getBytes, ref, uploadBytes } from 'firebase/storage';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const testEnv = await initializeTestEnvironment({
  projectId: JSON.parse(read('.firebaserc')).projects.default,
  firestore: { rules: read('firestore.rules') },
  storage: { rules: read('storage.rules') },
});

// uid -> role permissions (role and user share the uid)
const USERS = {
  photo: { 'quality.photos.manage': true },
  legacyApprove: { 'quality.view': true, 'quality.approve': true },
  photoDenied: { 'quality.approve': true, 'quality.photos.view': true, 'quality.photos.manage': false },
  reportExport: { 'quality.reports.view': true, 'quality.reports.export': true },
  legacyPrint: { 'quality.view': true, 'quality.print': true },
  recordsDelete: { 'quality.records.delete': true },
  viewer: { 'quality.view': true },
  stranger: { 'products.view': true },
};
await testEnv.withSecurityRulesDisabled(async (context) => {
  const db = context.firestore();
  const addUser = async (uid, tenantId, permissions) => {
    await db.doc(`roles/${uid}`).set({ tenantId, permissions });
    await db.doc(`users/${uid}`).set({ tenantId, isActive: true, isSuperAdmin: false, roleId: uid });
  };
  for (const [uid, permissions] of Object.entries(USERS)) await addUser(uid, 'tenantA', permissions);
  await addUser('otherTenant', 'tenantB', { 'quality.approve': true });
  await db.doc('adminUsers/listaAdmin').set({ isActive: true });
  await db.doc('adminUsers/listaInactive').set({ isActive: false });
});

const bytes = new Uint8Array([1, 2, 3, 4]);
const as = (uid, claims) => (uid ? testEnv.authenticatedContext(uid, claims) : testEnv.unauthenticatedContext());
const upload = (uid, path, claims) => uploadBytes(ref(as(uid, claims).storage(), path), bytes);
const download = (uid, path) => getBytes(ref(as(uid).storage(), path));

// Acceptance-bypass photos: whoever may save the report may upload its photos...
const bypassPath = (uid) => `company/tenantA/quality/report-1_defect/${uid}.webp`;
for (const uid of ['photo', 'legacyApprove', 'photoDenied', 'reportExport', 'legacyPrint', 'recordsDelete']) {
  await assertSucceeds(upload(uid, bypassPath(uid)));
}
for (const uid of ['viewer', 'stranger', 'otherTenant', null]) {
  await assertFails(upload(uid, bypassPath(uid)));
}
// ...and may save the report itself in Firestore.
for (const uid of ['photo', 'legacyApprove', 'reportExport', 'legacyPrint', 'recordsDelete']) {
  const doc = as(uid).firestore().doc(`quality_acceptance_bypass_reports/${uid}`);
  await assertSucceeds(doc.set({ tenantId: 'tenantA', from: '2026-12-27', to: '2026-12-27', productName: 'p' }));
  await assertSucceeds(doc.update({ quantity: 6 }));
}
for (const uid of ['viewer', 'stranger']) {
  await assertFails(as(uid).firestore().doc('quality_acceptance_bypass_reports/photo').update({ quantity: 1 }));
}

// Other quality photos keep needing quality.photos.manage.
const palletPath = 'company/tenantA/quality/pallet-1/photo.webp';
await assertSucceeds(upload('photo', palletPath));
await assertSucceeds(upload('legacyApprove', palletPath));
for (const uid of ['photoDenied', 'reportExport', 'recordsDelete', 'viewer', 'otherTenant']) {
  await assertFails(upload(uid, palletPath));
}
await assertSucceeds(download('viewer', palletPath));
await assertFails(download('otherTenant', palletPath));

// Other ERP modules are unchanged.
await assertSucceeds(upload('stranger', 'company/tenantA/repair_jobs/job-1/photo.webp'));
await assertFails(upload('otherTenant', 'company/tenantA/repair_jobs/job-1/photo.webp'));

// Maghrabi Lista (same bucket): public catalog reads, admin-only writes, private chat index.
for (const path of ['s/files/a.pdf', 's/images/a.webp', 'files/a.pdf', 'images/a.webp', 'site/a.webp']) {
  await assertSucceeds(upload('listaAdmin', `magrabi-lista/${path}`));
  await assertSucceeds(upload('claimAdmin', `magrabi-lista/${path}`, { admin: true }));
  await assertFails(upload('listaInactive', `magrabi-lista/${path}`));
  await assertFails(upload('photo', `magrabi-lista/${path}`));
  await assertSucceeds(download(null, `magrabi-lista/${path}`));
}
await assertSucceeds(upload('listaAdmin', 'magrabi-lista/s/chat-index/a.json'));
await assertFails(download('listaAdmin', 'magrabi-lista/s/chat-index/a.json'));

await testEnv.cleanup();
console.log('storage rules passed');

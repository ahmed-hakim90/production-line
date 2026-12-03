import { FieldValue, type DocumentData, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { getDb } from './adminApp.js';
import { buildProductionReportFastUniqueKey } from './productionReportFastCore.js';
import {
  buildLineHistoryPatch,
  buildMovedReportUniqueKey,
  buildQualityPalletId,
  buildQualityPeriodStatusId,
  LINE_HISTORY_COLLECTIONS,
  normalizeUniqueReportType,
  type LineHistoryCollection,
} from './productionLineHistoryTransferCore.js';

const USERS = 'users';
const ROLES = 'roles';
const LINES = 'production_lines';
const REPORT_UNIQUES = 'production_report_uniques';
const SETTINGS = 'quality_settings';
const ACTIVITY_LOGS = 'activity_logs';

type TransferMode = 'preview' | 'transfer';
type Actor = {
  uid: string;
  email: string;
  tenantId: string;
  isSuperAdmin: boolean;
  permissions: Record<string, boolean>;
};
type LineDocument = {
  collectionName: LineHistoryCollection;
  id: string;
  data: DocumentData;
};
type TransferConflicts = {
  pallets: number;
  periodStatuses: number;
  reportUniqueKeys: number;
};
type TransferPreview = {
  sourceLineId: string;
  targetLineId: string;
  targetLineName: string;
  documentCounts: Partial<Record<LineHistoryCollection, number>>;
  totalDocuments: number;
  conflicts: TransferConflicts;
  canTransfer: boolean;
};

const clean = (value: unknown) => String(value ?? '').trim();

async function loadActor(uid: string): Promise<Actor> {
  const db = getDb();
  const userSnap = await db.collection(USERS).doc(uid).get();
  if (!userSnap.exists) throw new HttpsError('permission-denied', 'ليس لديك صلاحية تنفيذ نقل سجلات الخط.');
  const user = userSnap.data() as {
    tenantId?: string;
    email?: string;
    isActive?: boolean;
    isSuperAdmin?: boolean;
    roleId?: string;
  };
  const isSuperAdmin = user.isSuperAdmin === true;
  if (user.isActive !== true && !isSuperAdmin) {
    throw new HttpsError('permission-denied', 'ليس لديك صلاحية تنفيذ نقل سجلات الخط.');
  }
  const tenantId = clean(user.tenantId);
  if (!tenantId) throw new HttpsError('permission-denied', 'تعذر تحديد الشركة الحالية.');

  let permissions: Record<string, boolean> = {};
  const roleId = clean(user.roleId);
  if (roleId) {
    const roleSnap = await db.collection(ROLES).doc(roleId).get();
    const role = roleSnap.data() as { tenantId?: string; permissions?: Record<string, boolean> } | undefined;
    const roleTenantId = clean(role?.tenantId);
    if (!roleSnap.exists || (roleTenantId && roleTenantId !== tenantId)) {
      throw new HttpsError('permission-denied', 'ليس لديك صلاحية تنفيذ نقل سجلات الخط.');
    }
    permissions = role?.permissions || {};
  }
  if (!isSuperAdmin && permissions['quality.settings.manage'] !== true) {
    throw new HttpsError('permission-denied', 'يلزم صلاحية إدارة إعدادات الجودة لنقل سجلات الخط.');
  }
  return {
    uid,
    email: clean(user.email),
    tenantId,
    isSuperAdmin,
    permissions,
  };
}

function parseInput(data: unknown): { mode: TransferMode; fromLineId: string; toLineId: string } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpsError('invalid-argument', 'بيانات نقل الخط غير صالحة.');
  }
  const body = data as Record<string, unknown>;
  const mode = body.mode === 'preview' || body.mode === 'transfer' ? body.mode : null;
  const fromLineId = clean(body.fromLineId);
  const toLineId = clean(body.toLineId);
  if (!mode || !fromLineId || !toLineId || fromLineId.length > 200 || toLineId.length > 200) {
    throw new HttpsError('invalid-argument', 'اختر الخط المصدر والوجهة.');
  }
  if (fromLineId === toLineId) throw new HttpsError('invalid-argument', 'خط المصدر هو نفسه خط الوجهة.');
  return { mode, fromLineId, toLineId };
}

async function getLineDocs(
  tenantId: string,
  lineId: string,
  collectionName: LineHistoryCollection,
): Promise<LineDocument[]> {
  const snap = await getDb().collection(collectionName)
    .where('tenantId', '==', tenantId)
    .where('lineId', '==', lineId)
    .get();
  return snap.docs.map((item) => ({
    collectionName,
    id: item.id,
    data: item.data(),
  }));
}

async function getUniqueDocs(tenantId: string, lineId: string) {
  const snap = await getDb().collection(REPORT_UNIQUES)
    .where('tenantId', '==', tenantId)
    .where('lineId', '==', lineId)
    .get();
  return snap.docs;
}

async function findExistingDocumentIds(collectionName: string, ids: string[]): Promise<Set<string>> {
  const db = getDb();
  const uniqueIds = [...new Set(ids)];
  const existing = new Set<string>();
  for (let offset = 0; offset < uniqueIds.length; offset += 300) {
    const refs = uniqueIds
      .slice(offset, offset + 300)
      .map((id) => db.collection(collectionName).doc(id));
    const snapshots = await db.getAll(...refs);
    snapshots.forEach((snapshot) => {
      if (snapshot.exists) existing.add(snapshot.id);
    });
  }
  return existing;
}

function lineRecordCounts(documents: LineDocument[]): TransferPreview['documentCounts'] {
  const counts: TransferPreview['documentCounts'] = {};
  documents.forEach((item) => {
    counts[item.collectionName] = (counts[item.collectionName] || 0) + 1;
  });
  return counts;
}

function reportUniqueTargetKeys(
  uniqueDocs: QueryDocumentSnapshot<DocumentData>[],
  toLineId: string,
): string[] {
  return uniqueDocs.map((item) => buildMovedReportUniqueKey(item.data(), toLineId));
}

async function prepareTransfer(
  tenantId: string,
  fromLineId: string,
  toLineId: string,
): Promise<{
  preview: TransferPreview;
  targetLineName: string;
  documents: LineDocument[];
  uniqueDocs: QueryDocumentSnapshot<DocumentData>[];
}> {
  const db = getDb();
  const targetLineSnap = await db.collection(LINES).doc(toLineId).get();
  if (!targetLineSnap.exists || clean(targetLineSnap.data()?.tenantId) !== tenantId) {
    throw new HttpsError('failed-precondition', 'خط الوجهة غير موجود ضمن الشركة الحالية.');
  }
  const targetLineName = clean(targetLineSnap.data()?.name);
  if (!targetLineName) throw new HttpsError('failed-precondition', 'اسم خط الوجهة غير متاح.');

  const [documentGroups, sourceUniqueDocs] = await Promise.all([
    Promise.all(LINE_HISTORY_COLLECTIONS.map((collectionName) =>
      getLineDocs(tenantId, fromLineId, collectionName))),
    getUniqueDocs(tenantId, fromLineId),
  ]);
  const documents = documentGroups.flat();
  const sourcePalletIds = documents
    .filter((item) => item.collectionName === 'quality_pallets')
    .map((item) => buildQualityPalletId(
      tenantId,
      toLineId,
      clean(item.data.date),
      Number(item.data.palletNumber),
    ));
  const sourcePeriodStatusIds = documents
    .filter((item) => item.collectionName === 'quality_line_period_statuses')
    .map((item) => buildQualityPeriodStatusId(
      tenantId,
      clean(item.data.date),
      clean(item.data.slotKey),
      toLineId,
    ));

  const sourceUniqueKeys = reportUniqueTargetKeys(sourceUniqueDocs, toLineId);
  const sourceUniqueAliases = sourceUniqueDocs.flatMap((item) => {
    const data = item.data();
    const reportType = normalizeUniqueReportType(data.reportType);
    if (reportType !== 'component_injection' || (clean(data.shift) && clean(data.shift) !== 'morning')) {
      return [];
    }
    return [buildProductionReportFastUniqueKey({
      date: data.date,
      lineId: toLineId,
      employeeId: data.employeeId,
      productId: data.productId,
      reportType,
      workOrderId: data.workOrderId,
    }, false)];
  });
  const targetPalletIds = await findExistingDocumentIds('quality_pallets', sourcePalletIds);
  const targetPeriodStatusIds = await findExistingDocumentIds('quality_line_period_statuses', sourcePeriodStatusIds);
  const targetUniqueIds = await findExistingDocumentIds(
    REPORT_UNIQUES,
    [...sourceUniqueKeys, ...sourceUniqueAliases],
  );
  const uniqueConflictCount = [...sourceUniqueKeys, ...sourceUniqueAliases]
    .filter((key) => targetUniqueIds.has(key)).length
    + sourceUniqueKeys.length - new Set(sourceUniqueKeys).size;
  const conflicts = {
    pallets: targetPalletIds.size,
    periodStatuses: targetPeriodStatusIds.size,
    reportUniqueKeys: uniqueConflictCount,
  };
  const documentCounts = lineRecordCounts(documents);
  return {
    preview: {
      sourceLineId: fromLineId,
      targetLineId: toLineId,
      targetLineName,
      documentCounts,
      totalDocuments: documents.length,
      conflicts,
      canTransfer: Object.values(conflicts).every((count) => count === 0),
    },
    targetLineName,
    documents,
    uniqueDocs: sourceUniqueDocs,
  };
}

async function commitOperationGroups(
  groups: Array<Array<(batch: FirebaseFirestore.WriteBatch) => void>>,
) {
  const db = getDb();
  let batch = db.batch();
  let operationCount = 0;
  let committedBatches = 0;
  const commit = async () => {
    try {
      await batch.commit();
      committedBatches += 1;
    } catch (error) {
      if (committedBatches > 0) {
        throw new HttpsError(
          'internal',
          `توقف النقل بعد حفظ ${committedBatches} دفعة. أعد تنفيذ نفس النقل لاستكمال السجلات المتبقية.`,
        );
      }
      throw error;
    }
  };
  for (const group of groups) {
    if (group.length > 400) {
      throw new HttpsError('resource-exhausted', 'تحتوي إحدى سجلات الجودة على تفاصيل أكثر من الحد الآمن للنقل.');
    }
    if (operationCount > 0 && operationCount + group.length > 400) {
      await commit();
      batch = db.batch();
      operationCount = 0;
    }
    group.forEach((operation) => operation(batch));
    operationCount += group.length;
  }
  if (operationCount > 0) {
    await commit();
  }
}

function buildUniqueDocData(
  data: DocumentData,
  reportId: string,
  lineId: string,
  tenantId: string,
): DocumentData {
  const reportType = normalizeUniqueReportType(data.reportType);
  return {
    ...data,
    tenantId,
    reportId,
    lineId,
    reportType,
    ...(reportType === 'component_injection' ? { shift: clean(data.shift) || 'morning' } : {}),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

async function transferDocuments(
  actor: Actor,
  fromLineId: string,
  toLineId: string,
  targetLineName: string,
  documents: LineDocument[],
  uniqueDocs: QueryDocumentSnapshot<DocumentData>[],
): Promise<void> {
  const db = getDb();
  const transferStamp = {
    lineTransferredFromId: fromLineId,
    lineTransferredAt: FieldValue.serverTimestamp(),
    lineTransferredByUid: actor.uid,
  };
  const operationGroups: Array<Array<(batch: FirebaseFirestore.WriteBatch) => void>> = [];

  for (const item of documents) {
    const patch = buildLineHistoryPatch(item.data, fromLineId, toLineId, targetLineName);
    if (!patch) continue;
    const sourceRef = db.collection(item.collectionName).doc(item.id);
    if (item.collectionName === 'quality_pallets') {
      const targetId = buildQualityPalletId(
        actor.tenantId,
        toLineId,
        clean(item.data.date),
        Number(item.data.palletNumber),
      );
      const targetRef = db.collection(item.collectionName).doc(targetId);
      const movedData = { ...item.data, ...patch, ...transferStamp };
      const defects = await sourceRef.collection('defects').get();
      const group: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [
        (batch) => batch.set(targetRef, movedData),
        (batch) => batch.delete(sourceRef),
      ];
      defects.docs.forEach((defect) => {
        const targetDefect = targetRef.collection('defects').doc(defect.id);
        group.push((batch) => batch.set(targetDefect, defect.data()));
        group.push((batch) => batch.delete(defect.ref));
      });
      operationGroups.push(group);
      continue;
    }
    if (item.collectionName === 'quality_line_period_statuses') {
      const targetId = buildQualityPeriodStatusId(
        actor.tenantId,
        clean(item.data.date),
        clean(item.data.slotKey),
        toLineId,
      );
      const targetRef = db.collection(item.collectionName).doc(targetId);
      operationGroups.push([
        (batch) => batch.set(targetRef, { ...item.data, ...patch, ...transferStamp }),
        (batch) => batch.delete(sourceRef),
      ]);
      continue;
    }
    operationGroups.push([
      (batch) => batch.update(sourceRef, { ...patch, ...transferStamp }),
    ]);
  }

  for (const uniqueDoc of uniqueDocs) {
    const data = uniqueDoc.data();
    const targetKey = buildMovedReportUniqueKey(data, toLineId);
    const targetRef = db.collection(REPORT_UNIQUES).doc(targetKey);
    operationGroups.push([
      (batch) => batch.set(
        targetRef,
        buildUniqueDocData(data, clean(data.reportId), toLineId, actor.tenantId),
        { merge: true },
      ),
      (batch) => batch.delete(uniqueDoc.ref),
    ]);
  }

  await commitOperationGroups(operationGroups);

  const settingsRef = db.collection(SETTINGS).doc(actor.tenantId);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(settingsRef);
    if (!snapshot.exists) return;
    const data = snapshot.data() || {};
    const tags = Array.isArray(data.qualityProductionTags)
      ? data.qualityProductionTags as Array<Record<string, unknown>>
      : [];
    let updated = false;
    const mapped = tags.map((tag) => {
      if (tag.lineId !== fromLineId) return tag;
      updated = true;
      return { ...tag, lineId: toLineId, lineName: targetLineName };
    });
    if (updated) {
      transaction.set(settingsRef, {
        tenantId: actor.tenantId,
        qualityProductionTags: mapped,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
  });

  await db.collection(ACTIVITY_LOGS).add({
    userId: actor.uid,
    userEmail: actor.email || 'unknown@system.local',
    tenantId: actor.tenantId,
    action: 'QUALITY_SET_POLICIES',
    description: 'نقل كل سجلات الإنتاج والجودة من خط إلى خط آخر',
    metadata: {
      fromLineId,
      toLineId,
      toLineName: targetLineName,
      movedDocuments: documents.length,
      movedReportUniqueKeys: uniqueDocs.length,
    },
    timestamp: FieldValue.serverTimestamp(),
  });
}

export async function transferProductionLineHistoryHandler(
  request: CallableRequest,
): Promise<TransferPreview | { ok: true; movedDocuments: number; targetLineId: string; targetLineName: string }> {
  const uid = clean(request.auth?.uid);
  if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول.');
  const input = parseInput(request.data);
  const actor = await loadActor(uid);
  const prepared = await prepareTransfer(actor.tenantId, input.fromLineId, input.toLineId);

  if (input.mode === 'preview') return prepared.preview;
  if (!prepared.preview.canTransfer) {
    throw new HttpsError(
      'failed-precondition',
      'تعذر النقل: توجد سحبات/سجلات فترة أو تقارير مكررة على الخط الوجهة. راجع التعارضات قبل النقل.',
      { conflicts: prepared.preview.conflicts },
    );
  }

  await transferDocuments(
    actor,
    input.fromLineId,
    input.toLineId,
    prepared.targetLineName,
    prepared.documents,
    prepared.uniqueDocs,
  );
  return {
    ok: true,
    movedDocuments: prepared.documents.length,
    targetLineId: input.toLineId,
    targetLineName: prepared.targetLineName,
  };
}

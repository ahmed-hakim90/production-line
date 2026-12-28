import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functionsClient, isConfigured } from '@/services/firebase';
import {
  CHILD_READ_CONCURRENCY,
  activeTenantId,
  assertQualityPermission,
  auditQuality,
  readChildDocs,
  requireQualityDb,
  stampTenant,
} from './qualityGateway';
import { mapLimited } from '../domain/mapLimited';
import { totalLinePullSampleCount } from '../domain/samples';
import type { QualityLinePull } from '../model';

export interface ProductionQualityTransferInput {
  fromLineId: string;
  toLineId: string;
  fromProductId: string;
  toProductId: string;
  fromLineName: string;
  toLineName: string;
  fromProductName: string;
  toProductName: string;
  fromDate?: string;
  toDate?: string;
  deleteSourceLine: boolean;
  deleteSourceProduct: boolean;
}

export interface ProductionQualityTransferResult {
  updatedDocuments: number;
  deletedSourceLine: boolean;
  deletedSourceProduct: boolean;
  targetLineId: string;
  targetProductId: string;
}

export interface QualityPullTransferInput {
  date: string;
  fromLineId: string;
  toLineId: string;
  fromProductId: string;
  toProductId: string;
  fromLineName: string;
  toLineName: string;
  fromProductName: string;
  toProductName: string;
  deleteSource: boolean;
}

export interface QualityPullTransferResult {
  transferredPulls: number;
  transferredSamples: number;
  transferredDefects: number;
  deletedSource: boolean;
}

export interface ProductionLineHistoryTransferPreview {
  sourceLineId: string;
  targetLineId: string;
  targetLineName: string;
  documentCounts: Record<string, number>;
  totalDocuments: number;
  conflicts: {
    pallets: number;
    periodStatuses: number;
    reportUniqueKeys: number;
  };
  canTransfer: boolean;
}

export interface ProductionLineHistoryTransferResult {
  ok: true;
  movedDocuments: number;
  targetLineId: string;
  targetLineName: string;
}

const LINKED_COLLECTIONS = [
  'production_reports',
  'production_plans',
  'work_orders',
  'quality_line_sample_pulls',
  'quality_hourly_samples',
  'quality_pallets',
  'quality_scrap_reports',
  'quality_second_sort_reports',
  'quality_second_sort_returns',
  'quality_injection_records',
  'line_status',
] as const;

async function listTenantDocuments(collectionName: string): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  requireQualityDb();
  const snap = await getDocs(query(
    collection(db, collectionName),
    where('tenantId', '==', activeTenantId()),
  ));
  return snap.docs.map((item) => ({ id: item.id, data: item.data() as Record<string, unknown> }));
}

async function commitInBatches(
  updates: Array<{ collectionName: string; id: string; patch: Record<string, unknown> }>,
  deletes: Array<{ collectionName: string; id: string }>,
) {
  const operations = [
    ...updates.map((item) => ({ type: 'update' as const, ...item })),
    ...deletes.map((item) => ({ type: 'delete' as const, ...item })),
  ];
  for (let offset = 0; offset < operations.length; offset += 400) {
    const batch = writeBatch(db);
    operations.slice(offset, offset + 400).forEach((operation) => {
      const ref = doc(db, operation.collectionName, operation.id);
      if (operation.type === 'delete') batch.delete(ref);
      else batch.update(ref, operation.patch);
    });
    await batch.commit();
  }
}

export const productionQualityLinkService = {
  async previewLineHistoryTransfer(input: {
    fromLineId: string;
    toLineId: string;
  }): Promise<ProductionLineHistoryTransferPreview> {
    assertQualityPermission('quality.settings.manage');
    requireQualityDb();
    if (!isConfigured || !functionsClient) throw new Error('خدمة البيانات غير متاحة.');
    const callable = httpsCallable<
      { mode: 'preview'; fromLineId: string; toLineId: string },
      ProductionLineHistoryTransferPreview
    >(functionsClient, 'transferProductionLineHistory', { timeout: 540_000 });
    const result = await callable({ mode: 'preview', ...input });
    return result.data;
  },

  async transferLineHistory(input: {
    fromLineId: string;
    toLineId: string;
  }): Promise<ProductionLineHistoryTransferResult> {
    assertQualityPermission('quality.settings.manage');
    requireQualityDb();
    if (!isConfigured || !functionsClient) throw new Error('خدمة البيانات غير متاحة.');
    const callable = httpsCallable<
      { mode: 'transfer'; fromLineId: string; toLineId: string },
      ProductionLineHistoryTransferResult
    >(functionsClient, 'transferProductionLineHistory', { timeout: 540_000 });
    const result = await callable({ mode: 'transfer', ...input });
    return result.data;
  },

  async transferQualityPulls(input: QualityPullTransferInput): Promise<QualityPullTransferResult> {
    assertQualityPermission('quality.settings.manage');
    requireQualityDb();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error('اختر تاريخًا صحيحًا.');
    if (!input.fromLineId || !input.toLineId || !input.fromProductId || !input.toProductId) {
      throw new Error('اختر الخط والمنتج المصدرين والوجهة.');
    }
    if (input.fromLineId === input.toLineId && input.fromProductId === input.toProductId) {
      throw new Error('الخط والمنتج المصدران هما نفس وجهة النقل.');
    }

    const tenantId = activeTenantId();
    const pulls = await listTenantDocuments('quality_line_sample_pulls');
    const selected = pulls.filter((row) =>
      row.data.date === input.date
      && row.data.lineId === input.fromLineId
      && row.data.productId === input.fromProductId,
    );
    if (selected.length === 0) throw new Error('لا توجد سحبات عينات مطابقة لهذا اليوم والخط والمنتج.');

    let transferredSamples = 0;
    let transferredDefects = 0;
    for (const pull of selected) {
      transferredSamples += totalLinePullSampleCount(pull.data as unknown as QualityLinePull);
      transferredDefects += Math.max(0, Number(pull.data.defectCount) || 0);
    }

    const defectsBySource = new Map(await mapLimited(selected, CHILD_READ_CONCURRENCY, async (pull) =>
      [pull.id, (await readChildDocs('quality_line_sample_pulls', pull.id, 'defects')).docs] as const));
    const copies: Array<{ sourceId: string; targetId: string }> = [];
    for (let offset = 0; offset < selected.length; offset += 300) {
      const batch = writeBatch(db);
      for (const pull of selected.slice(offset, offset + 300)) {
        const copyRef = doc(collection(db, 'quality_line_sample_pulls'));
        copies.push({ sourceId: pull.id, targetId: copyRef.id });
        batch.set(copyRef, stampTenant({
          ...pull.data,
          lineId: input.toLineId,
          lineName: input.toLineName,
          productId: input.toProductId,
          productName: input.toProductName,
          ...(input.deleteSource
            ? { movedFromPullId: pull.id, movedAt: serverTimestamp() }
            : { copiedFromPullId: pull.id, copiedAt: serverTimestamp() }),
        }));
      }
      await batch.commit();
    }

    // The source goes last: its defects can only be deleted while it still exists, and a failure
    // midway must leave a duplicate rather than a pull without its defects.
    for (const copy of copies) {
      const defects = defectsBySource.get(copy.sourceId) || [];
      if (defects.length > 0) {
        const batch = writeBatch(db);
        defects.forEach((defect) => {
          batch.set(doc(db, 'quality_line_sample_pulls', copy.targetId, 'defects', defect.id), { ...defect.data(), tenantId });
        });
        await batch.commit();
      }
      if (input.deleteSource) {
        const batch = writeBatch(db);
        defects.forEach((defect) => batch.delete(defect.ref));
        batch.delete(doc(db, 'quality_line_sample_pulls', copy.sourceId));
        await batch.commit();
      }
    }

    if (input.deleteSource) {
      await auditQuality('QUALITY_SET_POLICIES', 'نقل عينات وعيوب يومية مع حذف السحبات المصدر', {
        date: input.date,
        tenantId,
        fromLineId: input.fromLineId,
        toLineId: input.toLineId,
        fromProductId: input.fromProductId,
        toProductId: input.toProductId,
        transferredPulls: selected.length,
        transferredSamples,
        transferredDefects,
      });
    } else {
      await auditQuality('QUALITY_SET_POLICIES', 'نسخ ونقل عينات وعيوب يومية مع الاحتفاظ بالسجلات المصدر', {
        date: input.date,
        tenantId,
        fromLineId: input.fromLineId,
        toLineId: input.toLineId,
        fromProductId: input.fromProductId,
        toProductId: input.toProductId,
        transferredPulls: selected.length,
        transferredSamples,
        transferredDefects,
      });
    }

    return {
      transferredPulls: selected.length,
      transferredSamples,
      transferredDefects,
      deletedSource: input.deleteSource,
    };
  },

  async transfer(input: ProductionQualityTransferInput): Promise<ProductionQualityTransferResult> {
    assertQualityPermission('quality.settings.manage');
    requireQualityDb();
    if (!input.fromLineId || !input.toLineId || !input.fromProductId || !input.toProductId) {
      throw new Error('اختر الخط والمنتج المصدرين والوجهة.');
    }
    if (input.fromLineId === input.toLineId && input.fromProductId === input.toProductId) {
      throw new Error('الخط والمنتج المصدران هما نفس وجهة النقل.');
    }
    if ((input.deleteSourceLine || input.deleteSourceProduct) && (input.fromDate || input.toDate)) {
      throw new Error('الحذف بعد الدمج متاح فقط عند نقل كل السجلات، وليس لتاريخ واحد.');
    }

    const tenantId = activeTenantId();
    const updates: Array<{ collectionName: string; id: string; patch: Record<string, unknown> }> = [];

    for (const collectionName of LINKED_COLLECTIONS) {
      const rows = await listTenantDocuments(collectionName);
      for (const row of rows) {
        const lineMatches = input.fromLineId ? row.data.lineId === input.fromLineId : false;
        const productMatches = input.fromProductId ? row.data.productId === input.fromProductId : false;
        if (!lineMatches && !productMatches) continue;

        const date = String(row.data.date || row.data.reportDate || row.data.targetDate || '');
        if (input.fromDate && date && date < input.fromDate) continue;
        if (input.toDate && date && date > input.toDate) continue;

        const patch: Record<string, unknown> = {};
        if (lineMatches) {
          patch.lineId = input.toLineId;
          if ('lineName' in row.data) patch.lineName = input.toLineName;
        }
        if (productMatches) {
          patch.productId = input.toProductId;
          if ('productName' in row.data) patch.productName = input.toProductName;
          if ('productNameSnapshot' in row.data) patch.productNameSnapshot = input.toProductName;
        }
        if (Object.keys(patch).length > 0) {
          updates.push({ collectionName, id: row.id, patch });
        }
      }
    }

    const settingsRef = doc(db, 'quality_settings', tenantId);
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(settingsRef);
      if (!snapshot.exists()) return;
      const data = snapshot.data();
      const tags = Array.isArray(data.qualityProductionTags) ? data.qualityProductionTags as Array<Record<string, unknown>> : [];
      const mapped = tags.map((tag) => {
        const next = { ...tag };
        if (tag.lineId === input.fromLineId) {
          next.lineId = input.toLineId;
          next.lineName = input.toLineName;
        }
        if (tag.productId === input.fromProductId) {
          next.productId = input.toProductId;
          next.productName = input.toProductName;
        }
        return next;
      });
      transaction.set(settingsRef, stampTenant({ qualityProductionTags: mapped, updatedAt: serverTimestamp() }), { merge: true });
    });

    const deletes: Array<{ collectionName: string; id: string }> = [];
    if (input.deleteSourceLine && input.fromLineId !== input.toLineId) {
      deletes.push({ collectionName: 'production_lines', id: input.fromLineId });
    }
    if (input.deleteSourceProduct && input.fromProductId !== input.toProductId) {
      deletes.push({ collectionName: 'products', id: input.fromProductId });
    }

    await commitInBatches(updates, deletes);
    await auditQuality(
      'QUALITY_SET_POLICIES',
      input.deleteSourceLine || input.deleteSourceProduct
        ? 'دمج ونقل ربط الإنتاج والجودة'
        : 'نقل ربط الإنتاج والجودة مع الاحتفاظ بالمصدر',
      {
        fromLineId: input.fromLineId,
        toLineId: input.toLineId,
        fromProductId: input.fromProductId,
        toProductId: input.toProductId,
        fromDate: input.fromDate || '',
        toDate: input.toDate || '',
        deleteSourceLine: input.deleteSourceLine,
        deleteSourceProduct: input.deleteSourceProduct,
        updatedDocuments: updates.length,
      },
    );
    return {
      updatedDocuments: updates.length,
      deletedSourceLine: input.deleteSourceLine,
      deletedSourceProduct: input.deleteSourceProduct,
      targetLineId: input.toLineId,
      targetProductId: input.toProductId,
    };
  },
};

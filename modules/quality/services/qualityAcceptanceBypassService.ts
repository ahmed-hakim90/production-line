import { addDoc, deleteDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { storageService } from '@/services/storageService';
import type { QualityAcceptanceBypassReport, QualityPhotoRef } from '../model';
import {
  QMS_COLLECTIONS,
  activeTenantId,
  assertQualityPermission,
  assertAnyQualityPermission,
  auditQuality,
  currentQualityActor,
  listByTenantDateRange,
  qmsCollection,
  qmsDoc,
  readQualityDoc,
  stampTenant,
} from './qualityGateway';

export interface AcceptanceBypassSaveInput {
  id?: string;
  from: string;
  to: string;
  status: 'مقبول' | 'مرفوض';
  observations: string;
  defectDescription: string;
  notes: string;
  productName: string;
  productCode: string;
  lineName: string;
  workOrderNumber?: string;
  quantity: number;
  palletNumber?: number;
  inspectedQuantity?: number;
  rejectedQuantity?: number;
  overrideReason?: string;
  qualityName?: string;
  productionName?: string;
  handlingName?: string;
  signatures?: Array<{ title: string; name: string }>;
  imageFiles: File[];
  existingImageRefs: QualityPhotoRef[];
  reportImageFiles: File[];
  existingReportImageRefs: QualityPhotoRef[];
  reportReplacements?: Array<{ storagePath: string; file: File; kind: 'defect' | 'report' }>;
  reportRemovedPaths?: string[];
}

const assertDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('التاريخ غير صالح.');
};

export const qualityAcceptanceBypassService = {
  async listRange(from: string, to: string): Promise<QualityAcceptanceBypassReport[]> {
    assertQualityPermission('quality.reports.view');
    assertDate(from);
    assertDate(to);
    if (to < from) throw new Error('نطاق التاريخ غير صالح.');
    return listByTenantDateRange<QualityAcceptanceBypassReport>(
      QMS_COLLECTIONS.ACCEPTANCE_BYPASS_REPORTS,
      activeTenantId(),
      'from',
      from,
      to,
    );
  },

  async save(input: AcceptanceBypassSaveInput): Promise<string> {
    assertAnyQualityPermission([
      'quality.photos.manage',
      'quality.reports.export',
      'quality.records.delete',
      'quality.approve',
    ]);
    assertDate(input.from);
    assertDate(input.to);
    if (input.to < input.from) throw new Error('تاريخ النهاية يجب ألا يسبق تاريخ البداية.');
    if (!input.productName.trim()) throw new Error('اسم المنتج مطلوب.');
    if (!input.lineName.trim()) throw new Error('الخط مطلوب.');
    if (!Number.isFinite(input.quantity) || input.quantity < 0) throw new Error('الكمية غير صالحة.');

    const tenantId = activeTenantId();
    const reportId = input.id || `bypass_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const uploadPhotos = async (files: File[], existing: QualityPhotoRef[], kind: 'defect' | 'report') =>
      Promise.all(files.map((file) => storageService.uploadImage(
        file,
        'quality',
        `${reportId}_${kind}`,
        { companyId: tenantId },
      ))).then((uploaded) => [
        ...existing,
        ...uploaded.map((item) => ({
          storagePath: item.storagePath,
          imageUrl: item.imageUrl,
          createdAt: item.createdAt,
        })),
      ]);

    const replacementPaths = new Set((input.reportReplacements || []).map((item) => item.storagePath));
    const imageExisting = input.existingImageRefs.filter((item) => !replacementPaths.has(item.storagePath));
    const reportExisting = input.existingReportImageRefs.filter((item) => !replacementPaths.has(item.storagePath));
    const imageRefs = await uploadPhotos(input.imageFiles, imageExisting, 'defect');
    const reportImageRefs = await uploadPhotos(input.reportImageFiles, reportExisting, 'report');
    for (const replacement of input.reportReplacements || []) {
      const uploaded = await storageService.uploadImage(
        replacement.file,
        'quality',
        `${reportId}_${replacement.kind}`,
        { companyId: tenantId },
      );
      const nextRef = { storagePath: uploaded.storagePath, imageUrl: uploaded.imageUrl, createdAt: uploaded.createdAt };
      if (replacement.kind === 'defect') imageRefs.push(nextRef);
      else reportImageRefs.push(nextRef);
    }
    const actor = currentQualityActor();

    const payload = stampTenant({
      moduleSource: 'qms',
      from: input.from,
      to: input.to,
      status: input.status,
      observations: input.observations.trim(),
      defectDescription: input.defectDescription.trim(),
      notes: input.notes.trim(),
      productName: input.productName.trim(),
      productCode: input.productCode.trim(),
      lineName: input.lineName.trim(),
      workOrderNumber: input.workOrderNumber?.trim() || '',
      quantity: input.quantity,
      palletNumber: input.palletNumber ?? null,
      inspectedQuantity: input.inspectedQuantity ?? null,
      rejectedQuantity: input.rejectedQuantity ?? null,
      overrideReason: input.overrideReason?.trim() || '',
      qualityName: input.qualityName?.trim() || '',
      productionName: input.productionName?.trim() || '',
      handlingName: input.handlingName?.trim() || '',
      signatures: (input.signatures || []).slice(0, 8).map((signature) => ({
        title: signature.title.trim() || 'توقيع',
        name: signature.name.trim(),
      })),
      imageRefs,
      reportImageRefs,
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.name,
    });

    if (input.id) {
      await readQualityDoc(QMS_COLLECTIONS.ACCEPTANCE_BYPASS_REPORTS, input.id);
      await updateDoc(qmsDoc(QMS_COLLECTIONS.ACCEPTANCE_BYPASS_REPORTS, input.id), payload);
    } else {
      await addDoc(qmsCollection(QMS_COLLECTIONS.ACCEPTANCE_BYPASS_REPORTS), {
        ...payload,
        createdAt: serverTimestamp(),
        createdByUid: actor.uid,
        createdByName: actor.name,
      });
    }
    // Only after the report is saved, so a failed save never leaves it pointing at deleted photos.
    for (const path of new Set([...replacementPaths, ...(input.reportRemovedPaths || [])])) {
      try {
        await storageService.deleteFile(path);
      } catch {
        // Storage cleanup is best-effort; the document reference is removed regardless.
      }
    }
    await auditQuality('QUALITY_EXPORT_DOCUMENT', input.id ? 'تعديل تقرير قبول بتجاوز' : 'إضافة تقرير قبول بتجاوز', {
      reportId,
      productCode: input.productCode,
      imageCount: imageRefs.length,
      reportImageCount: reportImageRefs.length,
    });
    return reportId;
  },

  async remove(id: string): Promise<void> {
    assertQualityPermission('quality.records.delete');
    await readQualityDoc(QMS_COLLECTIONS.ACCEPTANCE_BYPASS_REPORTS, id);
    await deleteDoc(qmsDoc(QMS_COLLECTIONS.ACCEPTANCE_BYPASS_REPORTS, id));
    await auditQuality('QUALITY_EXPORT_DOCUMENT', 'حذف تقرير قبول بتجاوز', { reportId: id });
  },
};

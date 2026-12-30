import { addDoc, deleteDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import type { QualitySector } from '../domain/sector';
import {
  QMS_COLLECTIONS,
  assertAnyQualityPermission,
  assertQualityPermission,
  auditQuality,
  currentQualityActor,
  qmsCollection,
  qmsDoc,
  listByTenantDateRange,
  activeTenantId,
  stampTenant,
} from './qualityGateway';

export interface PalletAcceptanceReportSaveInput {
  id?: string;
  reportDate: string;
  reportTime: string;
  productionTagId: string;
  lineId: string;
  lineName: string;
  productId: string;
  productName: string;
  productCode: string;
  sector: QualitySector;
  palletNumber: number;
  quantity: number;
  decision: 'مقبول' | 'مرفوض';
  signatureDataUrl: string;
}

export interface PalletAcceptanceReportRow extends PalletAcceptanceReportSaveInput {
  id: string;
  tenantId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const qualityPalletAcceptanceReportService = {
  async listRange(from: string, to: string): Promise<PalletAcceptanceReportRow[]> {
    assertQualityPermission('quality.reports.view');
    if (!from || !to) throw new Error('اختر تاريخ البداية والنهاية.');
    if (to < from) throw new Error('نطاق التاريخ غير صالح.');
    return listByTenantDateRange<PalletAcceptanceReportRow>(
      QMS_COLLECTIONS.PALLET_ACCEPTANCE_REPORTS,
      activeTenantId(),
      'reportDate',
      from,
      to,
    );
  },
  async save(input: PalletAcceptanceReportSaveInput): Promise<string> {
    assertAnyQualityPermission(['quality.reports.export', 'quality.print', 'quality.approve']);
    if (!input.productionTagId || !input.lineName.trim() || !input.productName.trim()) {
      throw new Error('الوسم والخط والمنتج مطلوبة.');
    }
    if (!Number.isInteger(input.palletNumber) || input.palletNumber < 1) throw new Error('رقم البلته غير صالح.');
    if (!Number.isFinite(input.quantity) || input.quantity < 0) throw new Error('كمية البلته غير صالحة.');
    const actor = currentQualityActor();
    const payload = {
      ...stampTenant({}),
      moduleSource: 'qms',
      reportDate: input.reportDate,
      reportTime: input.reportTime,
      productionTagId: input.productionTagId,
      lineId: input.lineId,
      lineName: input.lineName,
      productId: input.productId,
      productName: input.productName,
      productCode: input.productCode,
      sector: input.sector,
      palletNumber: input.palletNumber,
      quantity: input.quantity,
      decision: input.decision,
      signatureDataUrl: input.signatureDataUrl,
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.name,
    };
    if (input.id) {
      await updateDoc(qmsDoc(QMS_COLLECTIONS.PALLET_ACCEPTANCE_REPORTS, input.id), payload);
      await auditQuality('QUALITY_EXPORT_DOCUMENT', 'تحديث تقرير قبول ورفض بلته', { reportId: input.id });
      return input.id;
    }
    const ref = await addDoc(qmsCollection(QMS_COLLECTIONS.PALLET_ACCEPTANCE_REPORTS), {
      ...payload,
      createdAt: serverTimestamp(),
      createdByUid: actor.uid,
      createdByName: actor.name,
    });
    await auditQuality('QUALITY_EXPORT_DOCUMENT', 'حفظ تقرير قبول ورفض بلته', { reportId: ref.id });
    return ref.id;
  },

  async remove(id: string): Promise<void> {
    assertAnyQualityPermission(['quality.records.delete', 'quality.settings.manage']);
    await deleteDoc(qmsDoc(QMS_COLLECTIONS.PALLET_ACCEPTANCE_REPORTS, id));
    await auditQuality('QUALITY_EXPORT_DOCUMENT', 'حذف تقرير قبول ورفض بلته', { reportId: id });
  },
};

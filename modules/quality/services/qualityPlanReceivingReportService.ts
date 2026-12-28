import { addDoc, updateDoc } from 'firebase/firestore';
import type { QualityPlanReceivingReportData, QualityPlanReceivingReportRow } from '../components/QualityPlanReceivingReportPrint';
import {
  QMS_COLLECTIONS,
  activeTenantId,
  assertAnyQualityPermission,
  auditQuality,
  currentQualityActor,
  listByTenantDateRange,
  qmsCollection,
  qmsDoc,
  qualityTimestamps,
  readQualityDoc,
  stampTenant,
} from './qualityGateway';

/** A saved receiving report. It is a record only: it never moves stock. */
export interface QualityPlanReceivingSavedReport extends QualityPlanReceivingReportData {
  id: string;
  tenantId: string;
  planId: string;
  productId: string;
  lineId: string;
  createdByUid: string;
  createdByName: string;
  updatedByUid: string;
  updatedByName: string;
}

export interface QualityPlanReceivingReportSaveInput extends QualityPlanReceivingReportData {
  /** Present when correcting a saved report. */
  id?: string;
  planId: string;
  productId: string;
  lineId: string;
}

const assertDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('اختر تاريخ التقرير.');
};

const assertCount = (value: number, label: string, row: QualityPlanReceivingReportRow) => {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} للقطعة «${row.name}» غير صالحة.`);
};

export const qualityPlanReceivingReportService = {
  async listRange(from: string, to: string): Promise<QualityPlanReceivingSavedReport[]> {
    assertAnyQualityPermission(['quality.incoming.view', 'quality.settings.view', 'quality.settings.manage']);
    assertDate(from);
    assertDate(to);
    if (to < from) throw new Error('نطاق التاريخ غير صالح.');
    const reports = await listByTenantDateRange<QualityPlanReceivingSavedReport>(
      QMS_COLLECTIONS.PLAN_RECEIVING_REPORTS,
      activeTenantId(),
      'date',
      from,
      to,
    );
    return reports.sort((a, b) => b.date.localeCompare(a.date));
  },

  async save(input: QualityPlanReceivingReportSaveInput): Promise<string> {
    assertAnyQualityPermission(['quality.incoming.manage', 'quality.settings.manage']);
    assertDate(input.date);
    if (!input.productId || !input.planId) throw new Error('اختر المنتج.');
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) throw new Error('اكتب الكمية المستلمة.');
    if (!input.lineId) throw new Error('اختر الخط.');
    if (!input.rows.length) throw new Error('أضف قطعة واحدة على الأقل.');
    for (const row of input.rows) {
      assertCount(row.defectQuantity, 'كمية العيب', row);
      if (row.replacementMode === 'normal' || row.replacementMode === 'other') {
        assertCount(row.replacementQuantity, 'كمية البديل', row);
        if (row.replacementQuantity < 1) throw new Error(`كمية بديل القطعة «${row.name}» يجب أن تكون أكبر من صفر.`);
      }
      if (row.replacementMode === 'other') {
        if (!row.replacementComponentName.trim()) throw new Error(`اكتب اسم أو كود قطعة البديل للقطعة «${row.name}».`);
      }
    }

    const payload = {
      moduleSource: 'qms',
      planId: input.planId,
      productId: input.productId,
      productName: input.productName.trim(),
      productCode: input.productCode.trim(),
      date: input.date,
      quantity: input.quantity,
      lineId: input.lineId,
      lineName: input.lineName.trim(),
      rows: input.rows,
      ...qualityTimestamps(currentQualityActor(), !input.id),
    };

    let id = input.id;
    if (id) {
      await readQualityDoc(QMS_COLLECTIONS.PLAN_RECEIVING_REPORTS, id);
      await updateDoc(qmsDoc(QMS_COLLECTIONS.PLAN_RECEIVING_REPORTS, id), stampTenant(payload));
    } else {
      id = (await addDoc(qmsCollection(QMS_COLLECTIONS.PLAN_RECEIVING_REPORTS), stampTenant(payload))).id;
    }
    await auditQuality('QUALITY_INCOMING_RECEIPT', input.id ? 'تعديل تقرير استلام خطة' : 'حفظ تقرير استلام خطة', {
      reportId: id,
      planId: input.planId,
      date: input.date,
      quantity: input.quantity,
    });
    return id;
  },
};

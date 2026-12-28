import { getDocs, query, where } from 'firebase/firestore';
import { collection } from 'firebase/firestore';
import { db } from '@/services/firebase';
import { activeTenantId, assertAnyQualityPermission, assertQualityPermission, requireQualityDb } from './qualityGateway';
import type { QualityLinePull } from '../model';
import { qualitySampleService } from './qualitySampleService';
import { buildProductionQualityContext, type ProductionQuantityRow } from '../domain/productionQuantity';

export const qualityProductionQuery = {
  async quantitiesAll(): Promise<ProductionQuantityRow[]> {
    assertAnyQualityPermission(['quality.reports.view', 'reports.view']);
    requireQualityDb();
    const snap = await getDocs(query(
      collection(db, 'production_reports'),
      where('tenantId', '==', activeTenantId()),
    ));
    return snap.docs.map((item) => {
      const data = item.data();
      return {
        date: String(data.date || ''),
        lineId: String(data.lineId || ''),
        productId: String(data.productId || ''),
        productName: String(data.productNameSnapshot || ''),
        productCode: String(data.productCodeSnapshot || ''),
        quantityProduced: Number(data.quantityProduced || 0),
      };
    });
  },

  async quantitiesForDate(date: string): Promise<ProductionQuantityRow[]> {
    assertAnyQualityPermission(['quality.reports.view', 'reports.view']);
    requireQualityDb();
    const snap = await getDocs(query(
      collection(db, 'production_reports'),
      where('tenantId', '==', activeTenantId()),
      where('date', '==', date),
    ));
    return snap.docs.map((item) => {
      const data = item.data();
      return {
        date: String(data.date || ''),
        lineId: String(data.lineId || ''),
        productId: String(data.productId || ''),
        productName: String(data.productNameSnapshot || ''),
        productCode: String(data.productCodeSnapshot || ''),
        quantityProduced: Number(data.quantityProduced || 0),
      };
    });
  },

  async quantitiesForRange(from: string, to: string): Promise<ProductionQuantityRow[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) {
      throw new Error('نطاق التاريخ غير صالح.');
    }
    const rows = await this.quantitiesAll();
    return rows.filter((row) => row.date >= from && row.date <= to);
  },

  async contextForReport(date: string, lineId: string, productId: string) {
    assertQualityPermission('quality.reports.view');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !lineId || !productId) {
      throw new Error('بيانات الإنتاج والجودة غير مكتملة.');
    }
    const [reports, pulls] = await Promise.all([
      this.quantitiesForDate(date),
      qualitySampleService.listPulls(date),
    ]);
    const completed = pulls.filter((row) =>
      row.status === 'completed'
      && row.lineId === lineId
      && row.productId === productId,
    );
    const detailed = completed.length > 0
      ? await qualitySampleService.withPullDefects(completed)
      : [];
    const detailedById = new Map(detailed.map((row) => [row.id, row]));
    const withDefects: QualityLinePull[] = pulls.map((row) => ({
      ...row,
      defects: detailedById.get(row.id)?.defects || row.defects || [],
    }));
    return buildProductionQualityContext({
      reports,
      pulls: withDefects,
      date,
      lineId,
      productId,
    });
  },
};

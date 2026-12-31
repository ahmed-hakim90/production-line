import type { ProductionReport, WorkOrder } from '../../../types';
import { getReportWaste } from '../../../utils/calculations';
import { summarizeWorkerPresenceDays } from './workerPresence';

export interface ProductionReportExportRow {
  'كود التقرير': string;
  التاريخ: string;
  'خط الإنتاج': string;
  المنتج: string;
  'فئة المنتج'?: string;
  'منزلي / سريا'?: string;
  الموظف: string;
  'الكمية المنتجة': number;
  الهالك: number;
  'نسبة الهالك %': string;
  'عدد العمال': number;
  'عمالة الإنتاج'?: number;
  'عمالة التعبئة'?: number;
  'عمالة الجودة'?: number;
  'عمالة الصيانة'?: number;
  'عمالة خارجية'?: number;
  'أيام حضور'?: number;
  'أيام غياب'?: number;
  'ساعات العمل': number;
  'تكلفة الوحدة'?: number | string;
  'أمر الشغل'?: string;
  'كمية أمر الشغل'?: number | string;
  'عمالة أمر الشغل'?: number | string;
}

export interface ProductionReportExportLookupFns {
  getLineName: (id: string) => string;
  getProductName: (
    id: string,
    reportType?: ProductionReport['reportType'],
    productNameSnapshot?: string,
  ) => string;
  getEmployeeName: (id: string) => string;
  getWorkOrder?: (id: string) => WorkOrder | undefined;
  /** Full category path of the product, e.g. "parent > child". */
  getProductCategory?: (productId: string) => string;
}

const MISSING_NAME = '—';
const text = (value: unknown): string => String(value ?? '').trim();
const shortId = (id: string): string => id.slice(0, 6);

/** Home-appliance vs seria split, read from the category path; other trees (e.g. عناية) keep their top name. */
export const resolveCategorySector = (categoryPath: string): string => {
  if (/سريا|سرايا/.test(categoryPath)) return 'سريا';
  if (/منزل/.test(categoryPath)) return 'منزلي';
  return text(categoryPath.split('>')[0]) || MISSING_NAME;
};

/** Line names saved inside worker outputs; they survive deleting the line itself. */
const collectSavedLineNames = (reports: ProductionReport[]): Map<string, string> => {
  const names = new Map<string, string>();
  reports.forEach((report) => (report.workerOutputs ?? []).forEach((row) => {
    const id = text(row.lineId);
    const name = text(row.lineName);
    if (id && name && name !== MISSING_NAME && name !== id && !names.has(id)) names.set(id, name);
  }));
  return names;
};

/** Wraps name lookups so a deleted line/supervisor stays identifiable instead of '—'. */
export const withDeletedNames = (
  reports: ProductionReport[],
  lookups: Pick<ProductionReportExportLookupFns, 'getLineName' | 'getEmployeeName'>,
): Pick<ProductionReportExportLookupFns, 'getLineName' | 'getEmployeeName'> => {
  const savedLineNames = collectSavedLineNames(reports);
  return {
    getLineName: (id) => {
      const current = lookups.getLineName(id);
      if (!id || (current && current !== MISSING_NAME)) return current;
      const saved = savedLineNames.get(id);
      return saved ? `${saved} (محذوف)` : `خط محذوف (${shortId(id)})`;
    },
    getEmployeeName: (id) => {
      const current = lookups.getEmployeeName(id);
      if (!id || (current && current !== MISSING_NAME)) return current;
      return `مشرف محذوف (${shortId(id)})`;
    },
  };
};

const categoryColumns = (path: string) => ({
  'فئة المنتج': path || MISSING_NAME,
  'منزلي / سريا': resolveCategorySector(path),
});

export const buildProductionReportExportRows = (
  reports: ProductionReport[],
  lookups: ProductionReportExportLookupFns,
  costMap?: Map<string, number>,
): ProductionReportExportRow[] => {
  const hasWO = lookups.getWorkOrder && reports.some((r) => r.workOrderId);
  const hasCosts = costMap && costMap.size > 0;
  const { getLineName: resolveLine, getEmployeeName: resolveEmployee } = withDeletedNames(reports, lookups);
  return reports.map((r) => {
    const wasteQuantity = getReportWaste(r);
    const presence = summarizeWorkerPresenceDays((r.workerOutputs ?? []).map((row) => ({
      workerId: row.workerId,
      date: r.date,
      isPresent: row.isPresent,
    })));
    const total = (r.quantityProduced || 0) + wasteQuantity;
    const wasteRatio = total > 0 ? ((wasteQuantity / total) * 100).toFixed(1) : '0';
    const row: ProductionReportExportRow = {
      'كود التقرير': r.reportCode || '—',
      التاريخ: r.date,
      'خط الإنتاج': resolveLine(r.lineId),
      المنتج: lookups.getProductName(r.productId, r.reportType, r.productNameSnapshot),
      ...(lookups.getProductCategory ? categoryColumns(lookups.getProductCategory(r.productId)) : {}),
      الموظف: resolveEmployee(r.employeeId),
      'الكمية المنتجة': r.quantityProduced || 0,
      الهالك: wasteQuantity,
      'نسبة الهالك %': `${wasteRatio}%`,
      'عدد العمال': r.workersCount || 0,
      'عمالة الإنتاج': r.workersProductionCount || 0,
      'عمالة التعبئة': r.workersPackagingCount || 0,
      'عمالة الجودة': r.workersQualityCount || 0,
      'عمالة الصيانة': r.workersMaintenanceCount || 0,
      'عمالة خارجية': r.workersExternalCount || 0,
      'أيام حضور': presence.presentDays,
      'أيام غياب': presence.absentDays,
      'ساعات العمل': r.workHours || 0,
    };
    if (hasCosts) {
      const cost = r.id ? costMap.get(r.id) : undefined;
      row['تكلفة الوحدة'] = cost != null && cost > 0 ? Number(cost.toFixed(2)) : '—';
    }
    if (hasWO) {
      const wo = r.workOrderId && lookups.getWorkOrder ? lookups.getWorkOrder(r.workOrderId) : undefined;
      row['أمر الشغل'] = wo ? wo.workOrderNumber : '—';
      row['كمية أمر الشغل'] = wo ? wo.quantity : '—';
      row['عمالة أمر الشغل'] = wo ? wo.maxWorkers : '—';
    }
    return row;
  });
};

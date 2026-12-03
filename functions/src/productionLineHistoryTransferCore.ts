import { buildProductionReportFastUniqueKey } from './productionReportFastCore.js';

export const LINE_HISTORY_COLLECTIONS = [
  'production_reports',
  'production_plans',
  'work_orders',
  'production_issue_orders',
  'production_attendance_records',
  'quality_line_sample_pulls',
  'quality_hourly_samples',
  'quality_pallets',
  'quality_line_period_statuses',
  'quality_scrap_reports',
  'quality_second_sort_reports',
  'quality_second_sort_returns',
  'quality_injection_records',
] as const;

export type LineHistoryCollection = typeof LINE_HISTORY_COLLECTIONS[number];

export function buildLineHistoryPatch(
  data: Record<string, unknown>,
  fromLineId: string,
  toLineId: string,
  toLineName: string,
): Record<string, unknown> | null {
  if (data.lineId !== fromLineId) return null;
  return {
    lineId: toLineId,
    ...('lineName' in data ? { lineName: toLineName } : {}),
  };
}

export function buildQualityPalletId(
  tenantId: string,
  lineId: string,
  date: string,
  palletNumber: number,
): string {
  return [tenantId, lineId, date, String(palletNumber)]
    .map((part) => part.replace(/[^A-Za-z0-9_-]/g, '_'))
    .join('__');
}

export function buildQualityPeriodStatusId(
  tenantId: string,
  date: string,
  slotKey: string,
  lineId: string,
): string {
  return [tenantId, date, slotKey, lineId]
    .map((part) => part.replace(/[^A-Za-z0-9_-]/g, '_'))
    .join('__');
}

export function normalizeUniqueReportType(value: unknown): string {
  const reportType = String(value || '').trim();
  return ['finished_product', 'component_injection', 'packaging', 'component_waste'].includes(reportType)
    ? reportType
    : 'finished_product';
}

export function buildMovedReportUniqueKey(
  data: Record<string, unknown>,
  toLineId: string,
): string {
  return buildProductionReportFastUniqueKey({
    date: data.date,
    lineId: toLineId,
    employeeId: data.employeeId,
    productId: data.productId,
    reportType: normalizeUniqueReportType(data.reportType),
    shift: data.shift,
    workOrderId: data.workOrderId,
  });
}

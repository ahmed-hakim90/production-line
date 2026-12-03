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
];
export function buildLineHistoryPatch(data, fromLineId, toLineId, toLineName) {
    if (data.lineId !== fromLineId)
        return null;
    return {
        lineId: toLineId,
        ...('lineName' in data ? { lineName: toLineName } : {}),
    };
}
export function buildQualityPalletId(tenantId, lineId, date, palletNumber) {
    return [tenantId, lineId, date, String(palletNumber)]
        .map((part) => part.replace(/[^A-Za-z0-9_-]/g, '_'))
        .join('__');
}
export function buildQualityPeriodStatusId(tenantId, date, slotKey, lineId) {
    return [tenantId, date, slotKey, lineId]
        .map((part) => part.replace(/[^A-Za-z0-9_-]/g, '_'))
        .join('__');
}
export function normalizeUniqueReportType(value) {
    const reportType = String(value || '').trim();
    return ['finished_product', 'component_injection', 'packaging', 'component_waste'].includes(reportType)
        ? reportType
        : 'finished_product';
}
export function buildMovedReportUniqueKey(data, toLineId) {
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

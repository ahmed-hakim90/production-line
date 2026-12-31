
import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileUp,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Save,
  Search,
  Share2,
  Trash2,
  User,
  UserPlus,
  UserX,
  Users,
  WalletCards,
  X,
  Ban,
  CalendarCheck2,
  ChevronsUpDown,
  Filter,
  SlidersHorizontal,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { usePrintEngine } from '@/utils/printManager';
import { Card, Button, Badge, SearchableSelect } from '../components/UI';
import { VoucherItemCombobox } from '@/modules/inventory/components/VoucherItemCombobox';
import { buildCodeVoucherPicker } from '@/modules/inventory/lib/materialVoucherPicker';
import { useEnsureStoreData } from '@/hooks/useEnsureStoreData';
import { formatNumber, getOperationalDateString, getTodayDateString } from '../../../utils/calculations';
import {
  buildShareStandardVarianceBanner,
  computeProductionReportStandardQtyVariance,
  shareVarianceTailwindToneClass,
} from '../../../utils/productionReportStandardVariance';
import {
  buildReportsCosts,
  buildSupervisorHourlyRatesMap,
  estimateReportCost,
  formatCost,
  getProductionReportCostBreakdown,
  type ProductionReportCostBreakdown,
} from '../../../utils/costCalculations';
import {
  ProductionReport,
  LineWorkerAssignment,
  WorkOrder,
  QualityStatus,
  ReportComponentScrapItem,
  ProductionLineStatus,
  type FirestoreProductionLine,
  type PackagingReportLine,
  type ProductionReportWorkerOutput,
  type ProductionReportShift,
} from '../../../types';
import { DEFAULT_PRODUCTION_WORKER_SETTINGS } from '../../../types';
import { ReportWorkerOutputsSection } from '../components/ReportWorkerOutputsSection';
import {
  computeAchievementPercent,
  getProductAssemblyMode,
  hasLineSpecificWorkerTarget,
} from '../selectors/workerTargetSelector';
import { usePermission } from '../../../utils/permissions';
import {
  getShareResultFeedbackMessage,
  type ShareResult,
  waitForExportPaint,
} from '../../../utils/reportExport';
import {
  formatBulkProductionReportsShareCaption,
} from '../../../utils/productionReportShareCaption';
import type {
  ImportResult,
  ParsedReportRow,
  ReportDateUpdateImportResult,
} from '../../../utils/importExcel';
import type { ReportsTemplateLookups } from '../../../utils/downloadTemplates';
import { lineAssignmentService } from '../../../services/lineAssignmentService';
import { productionWorkerService } from '../services/productionWorkerService';
import {
  buildWorkersCountAutoFillFromAssignments,
  countOperatorsFromAssignments,
  shouldApplyWorkersCountAutoFill,
  sumWorkersCountPatch,
} from '../utils/lineAssignmentWorkersCount';
import { getPresenceLabel, summarizeWorkerPresenceDays, summarizeWorkerPresenceRows } from '../utils/workerPresence';
import { withDeletedNames } from '@/modules/production/utils/productionReportExportRows';
import { resolveProductCategoryLabel } from '@/modules/catalog/lib/resolveProductCategory';
import { reportService, type FirestoreCursor, REPORT_LIST_MAX_PAGES } from '@/modules/production/services/reportService';
import {
  buildReportRangeLoadKey,
  matchesProductionReportSearchQuery,
  shouldLoadFullRangeForClientSearch,
} from '@/modules/production/lib/productionReportSearch';
import { filterProductionProducts } from '@/modules/production/utils/isProductionProduct';
import { supplyCycleService } from '@/modules/production/services/supplyCycleService';
import {
  DAILY_WORKER_ASSIGNMENT_PATHS,
  PRODUCTION_REPORT_CREATE_PATHS,
  PRODUCTION_REPORT_DELETE_PATHS,
  PRODUCTION_REPORT_OPERATION_KEYS,
  PRODUCTION_REPORT_RECONCILE_PATHS,
  PRODUCTION_REPORT_UPDATE_PATHS,
  isOperationPathEnabled,
} from '@/modules/system/lib/operationPathSettings';
import { Link, useLocation, useParams } from 'react-router-dom';
import { transferApprovalService } from '@/modules/inventory/services/transferApprovalService';
import type { InventoryTransferRequest } from '@/modules/inventory/types';
import { withTenantPath } from '@/lib/tenantPaths';
import { useTenantNavigate } from '@/lib/useTenantNavigate';
import {
  ProductionReportPrint,
  SingleReportPrint,
  mapReportsToPrintRows,
  computePrintTotals,
  ReportPrintRow,
  buildPackagingPrintLinesFromReport,
  formatPackagingLineDisplay,
} from '../components/ProductionReportPrint';
import { ProductionReportShareCardTarget } from '../components/ProductionReportShareCardTarget';
import { SelectableTable } from '../components/SelectableTable';
import { DataPaginationFooter } from '@/src/components/erp/DataPaginationFooter';
import type { TableColumn, TableBulkAction } from '../components/SelectableTable';
import { useJobsStore } from '../../../components/background-jobs/useJobsStore';
import { getExportImportPageControl } from '../../../utils/exportImportControls';
import { useGlobalModalManager } from '../../../components/modal-manager/GlobalModalManager';
import { MODAL_KEYS } from '../../../components/modal-manager/modalKeys';
import { OpsMoreActionsMenu } from '@/modules/dashboards/components/OpsMoreActionsMenu';
import { ModuleOpsPageShell } from '@/modules/dashboards/components/ModuleOpsPageShell';
import { ManagedModalPortal } from '@/components/modal-manager/ManagedModalPortal';
import { OpsDashPanel } from '@/modules/dashboards/components/OperationsDashboardBoard';
import { toast } from '../../../components/Toast';
import { getReportDuplicateMessage } from '../utils/reportDuplicateError';
import {
  getInjectionShiftLabel,
  INJECTION_SHIFT_OPTIONS,
  isInjectionShiftSelected,
  normalizeInjectionShift,
} from '../utils/injectionReportShift';
import {
  isInjectionMaterial,
  parseInjectionCategoryTokens,
} from '../utils/injectionMaterialFilter';
import { resolveReportBehaviorSettings } from '../lib/reportBehaviorSettings';
import {
  buildProductionReportCategoryOptions,
  matchesProductionReportProductCategory,
} from '../lib/productionReportCategoryFilter';
import {
  REPORT_SAVE_PENDING_MESSAGE,
  REPORT_SAVE_SUCCESS_MESSAGE,
  REPORT_SAVE_TOAST_ID,
  SAVE_ERROR_TOAST_DURATION_MS,
  describeMissingReportSaveFields,
  describeSelectedWorkOrderMismatch,
} from '../lib/reportSaveFeedback';
import { countsTowardFinishedGoodsProduction, effectivePackagingPieces, isPackagingLineId, isPackagingThroughputReport } from '../utils/packagingLine';
import { effectivePlanReportType, resolveReportType, workOrderMatchesReportType } from '../utils/reportTypes';
import {
  getDateRangeForCalendarMonth,
  getMonthInputValueFromDate,
} from '../utils/factoryGeneralMonthlyRange';
import {
  buildProductionReportShareRow,
  getProductionReportShareKey,
  shareProductionReportCardToWhatsApp,
} from '../utils/productionReportShare';
import type { StockItemBalance, Warehouse } from '../../inventory/types';
import { SmartFilterBar } from '@/src/components/erp/SmartFilterBar';
import { supervisorLineAssignmentService } from '../services/supervisorLineAssignmentService';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { hideZeroForInput } from '@/lib/inputDisplayValue';
import { useAppDirection } from '@/src/shared/ui/layout/useAppDirection';
import { qualityProductionQuery } from '@/modules/quality/services/qualityProductionQuery';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { showAppToast } from '@/src/shared/ui/feedback/appToast';

type ReportKindFilter = 'production' | 'packaging' | 'injection' | 'all';

const REPORT_KIND_FILTER_OPTIONS: { value: ReportKindFilter; label: string }[] = [
  { value: 'all', label: 'الكل' },
  { value: 'production', label: 'إنتاج' },
  { value: 'packaging', label: 'تغليف' },
  { value: 'injection', label: 'حقن' },
];

function matchesReportKindFilter(
  report: ProductionReport,
  kind: ReportKindFilter,
  lines: Pick<FirestoreProductionLine, 'id' | 'isPackagingLine'>[],
): boolean {
  if (kind === 'all') return true;
  if (kind === 'packaging') return isPackagingThroughputReport(report, lines);
  if (kind === 'injection') return resolveReportType(report.reportType) === 'component_injection';
  return countsTowardFinishedGoodsProduction(report, lines);
}

function reportKindFilterLabel(kind: ReportKindFilter): string {
  return REPORT_KIND_FILTER_OPTIONS.find((option) => option.value === kind)?.label ?? 'الكل';
}

const newEmptyPackagingLine = (): PackagingReportLine => ({
  productId: '',
  quantityPieces: 0,
  quantityCartons: 0,
  remainderPieces: 0,
});

const emptyForm = {
  reportType: 'finished_product' as NonNullable<ProductionReport['reportType']>,
  employeeId: '',
  productId: '',
  lineId: '',
  workOrderId: '',
  date: getOperationalDateString(),
  shift: '' as ProductionReportShift | '',
  quantityProduced: 0,
  workersCount: 0,
  workersProductionCount: 0,
  workersPackagingCount: 0,
  workersQualityCount: 0,
  workersMaintenanceCount: 0,
  workersExternalCount: 0,
  presentAssignments: 0,
  absentAssignments: 0,
  workHours: 0,
  notes: '',
  componentScrapItems: [] as ReportComponentScrapItem[],
  packagingLines: [] as PackagingReportLine[],
  workerOutputs: [] as ProductionReportWorkerOutput[],
};

const deriveReportWaste = (report: Pick<ProductionReport, 'componentScrapItems'>): number =>
  (report.componentScrapItems || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0);

const normalizeReportWorkerOutputs = (
  rows: ProductionReportWorkerOutput[] = [],
  lineId: string,
  productId: string,
  context?: {
    lineName?: string;
    productName?: string;
  },
): ProductionReportWorkerOutput[] => rows
  .map((row) => ({
    ...row,
    productId: row.productId || productId,
    productName: row.productName || context?.productName || productId,
    lineId: row.lineId || lineId,
    lineName: row.lineName || context?.lineName || lineId,
  }))
  .filter((row) => row.productId === productId && row.lineId === lineId)
  .map((row) => {
    const isPresent = row.isPresent ?? true;
    const outputQty = isPresent ? Number(row.outputQty || 0) : 0;
    return {
      ...row,
      isPresent,
      outputQty,
      achievementPercent: computeAchievementPercent(outputQty, row.dailyTargetQty),
    };
  });

const countPresentReportWorkerOutputs = (report: Pick<ProductionReport, 'workerOutputs' | 'lineId' | 'productId'>): number | null => {
  const rows = normalizeReportWorkerOutputs(report.workerOutputs || [], report.lineId, report.productId);
  if (rows.length === 0) return null;
  return rows.reduce((sum, row) => (row.isPresent === false ? sum : sum + 1), 0);
};
const NOTE_PREVIEW_LENGTH = 10;


const BY_QTY_SCOPE_LABELS: Record<'all' | 'category' | 'selected', string> = {
  all: 'كل المنتجات',
  category: 'حسب فئة المنتج',
  selected: 'منتجات محددة',
};

function ReportCostBreakdownPanel({
  breakdown,
  noCostSettings,
  report,
}: {
  breakdown: ProductionReportCostBreakdown | null;
  noCostSettings: boolean;
  report?: ProductionReport | null;
}) {
  if (noCostSettings) {
    return (
      <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
        لا تتوفر إعدادات تكلفة كافية لعرض التفصيل (يُشترط أجر ساعة للعمال أو مراكز تكلفة غير مباشرة).
      </p>
    );
  }
  if (!breakdown) {
    return (
      <p className="text-sm text-[var(--color-text-muted)]">تعذر حساب تفصيل التكلفة لهذا التقرير.</p>
    );
  }
  const indirectFormula =
    breakdown.lineDateTotalQty > 0
      ? `${formatCost(breakdown.lineDailyIndirect)} × (${formatNumber(breakdown.quantityProduced)} ÷ ${formatNumber(breakdown.lineDateTotalQty)})`
      : '—';
  const hasFullManufacturingCost = Number(report?.fullManufacturingCostSnapshot || 0) > 0;
  return (
    <div className="space-y-3 text-sm">
      {report?.manufacturingCostPostingState === 'pending' ? (
        <div className="rounded-[var(--border-radius-lg)] border border-[rgb(var(--color-warning)/0.25)] bg-[rgb(var(--color-warning)/0.1)] p-3 text-xs font-bold text-[rgb(var(--color-warning))]">
          جاري تجهيز تكلفة التصنيع الكاملة لهذا التقرير.
        </div>
      ) : null}
      {report?.manufacturingCostPostingState === 'failed' ? (
        <div className="rounded-[var(--border-radius-lg)] border border-[rgb(var(--color-danger)/0.25)] bg-[rgb(var(--color-danger)/0.1)] p-3 text-xs text-[rgb(var(--color-danger))]">
          <strong className="block mb-1">فشل تجهيز تكلفة التصنيع الكاملة</strong>
          {report.manufacturingCostPostingError || 'أعد حفظ التقرير أو راجع إعدادات التكلفة.'}
        </div>
      ) : null}
      {hasFullManufacturingCost && report ? (
        <div className="rounded-[var(--border-radius-lg)] border-2 border-primary/20 bg-primary/5 overflow-hidden">
          <div className="px-3 py-2.5 flex items-center justify-between gap-2 border-b border-primary/15">
            <div>
              <p className="font-black text-[var(--color-text)]">تكلفة التصنيع الكاملة</p>
              <p className="text-[10px] text-[var(--color-text-muted)] mt-0.5">
                إصدار {report.manufacturingCostRevision || 1} · {report.manufacturingCostVersion || 'full-manufacturing-v1'}
              </p>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${report.manufacturingCostStatus === 'actual' ? 'bg-[rgb(var(--color-success)/0.1)] text-[rgb(var(--color-success))]' : 'bg-[rgb(var(--color-warning)/0.1)] text-[rgb(var(--color-warning))]'}`}>
              {report.manufacturingCostStatus === 'actual' ? 'فعلية' : 'مبدئية'}
            </span>
          </div>
          <div className="grid grid-cols-2 divide-x divide-x-reverse divide-primary/10 border-b border-primary/10">
            <div className="p-3">
              <span className="block text-[11px] text-[var(--color-text-muted)]">الخامات</span>
              <strong className="tabular-nums">{formatCost(report.materialCostSnapshot || 0)} ج.م</strong>
            </div>
            <div className="p-3">
              <span className="block text-[11px] text-[var(--color-text-muted)]">التعبئة والتغليف</span>
              <strong className="tabular-nums">{formatCost(report.packagingCostSnapshot || 0)} ج.م</strong>
            </div>
            <div className="p-3 border-t border-primary/10">
              <span className="block text-[11px] text-[var(--color-text-muted)]">العمالة المباشرة</span>
              <strong className="tabular-nums">{formatCost(report.directLaborCostSnapshot || 0)} ج.م</strong>
            </div>
            <div className="p-3 border-t border-primary/10">
              <span className="block text-[11px] text-[var(--color-text-muted)]">التكاليف الصناعية</span>
              <strong className="tabular-nums">{formatCost(report.factoryOverheadCostSnapshot || 0)} ج.م</strong>
            </div>
            <div className="p-3 border-t border-primary/10 col-span-2">
              <span className="block text-[11px] text-[var(--color-text-muted)]">الإهلاك</span>
              <strong className="tabular-nums">{formatCost(report.depreciationCostSnapshot || 0)} ج.م</strong>
            </div>
          </div>
          <div className="px-3 py-3 flex items-end justify-between gap-3">
            <div>
              <span className="block text-[11px] text-[var(--color-text-muted)]">إجمالي التقرير</span>
              <strong className="text-base tabular-nums text-primary">{formatCost(report.fullManufacturingCostSnapshot || 0)} ج.م</strong>
            </div>
            <div className="text-left">
              <span className="block text-[11px] text-[var(--color-text-muted)]">تكلفة الوحدة</span>
              <strong className="text-lg tabular-nums text-[rgb(var(--color-secondary))]">{formatCost(report.fullManufacturingUnitCostSnapshot || 0)} ج.م</strong>
            </div>
          </div>
          {report.manufacturingCostSourceQualitySnapshot ? (
            <p className="px-3 pb-3 text-[10px] text-[var(--color-text-muted)]">
              المصادر: {report.manufacturingCostSourceQualitySnapshot.actualLines} فعلي · {' '}
              {report.manufacturingCostSourceQualitySnapshot.estimatedLines} تقديري · {' '}
              {report.manufacturingCostSourceQualitySnapshot.scheduledLines} مجدول
              {report.manufacturingCostSourceQualitySnapshot.missingAmountLines > 0
                ? ` · ${report.manufacturingCostSourceQualitySnapshot.missingAmountLines} مصدر يحتاج تسعير`
                : ''}
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="text-xs font-black text-[var(--color-text-muted)]">
        {hasFullManufacturingCost ? 'تفصيل تكلفة التحويل للمطابقة مع النظام السابق' : 'تكلفة التحويل الحالية (لا تشمل الخامات)'}
      </p>
      <div className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] overflow-hidden divide-y divide-[var(--color-border)]">
        <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[var(--color-text-muted)] font-medium">تكلفة العمالة</span>
          <span className="font-black tabular-nums text-[var(--color-text)]">{formatCost(breakdown.laborCostTotal)} ج.م</span>
        </div>
        <p className="px-3 py-2 text-[11px] text-[var(--color-text-muted)] bg-[var(--color-bg)]/80 dark:bg-[var(--color-surface-hover)] leading-relaxed">
          {breakdown.workersCount} عامل × {formatNumber(breakdown.workHours)} ساعة × {formatCost(breakdown.hourlyRate)} ج.م/ساعة
        </p>
        <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[var(--color-text-muted)] font-medium">نصيب التكاليف غير المباشرة (الخط)</span>
          <span className="font-black tabular-nums text-[var(--color-text)]">{formatCost(breakdown.indirectShareTotal)} ج.م</span>
        </div>
        <p className="px-3 py-2 text-[11px] text-[var(--color-text-muted)] bg-[var(--color-bg)]/80 dark:bg-[var(--color-surface-hover)] leading-relaxed">
          التكلفة اليومية للخط: {formatCost(breakdown.lineDailyIndirect)} ج.م | إجمالي إنتاج الخط في نفس اليوم: {formatNumber(breakdown.lineDateTotalQty)} | {indirectFormula}
        </p>
        <div className="px-3 py-2 border-t border-[var(--color-border)] bg-[var(--color-bg)] dark:bg-[var(--color-surface-hover)]">
          <p className="text-[11px] font-bold text-[var(--color-text-muted)] mb-2">
            مراكز التكلفة غير المباشرة (موزّعة على الخط ثم على التقرير بنسبة الإنتاج اليومي)
          </p>
          {breakdown.indirectCenters.length === 0 ? (
            <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed">
              لا توجد مراكز غير مباشرة مفعّلة أو موزّعة على هذا الخط للشهر الحالي في البيانات المعروضة.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-[var(--border-radius-base)] border border-[var(--color-border)]">
              <table className="w-full text-xs text-right border-collapse min-w-[280px]">
                <thead>
                  <tr className="bg-[var(--color-bg)] dark:bg-[var(--color-surface-hover)] border-b border-[var(--color-border)]">
                    <th className="px-2 py-1.5 font-bold text-[var(--color-text-muted)]">مركز التكلفة</th>
                    <th className="px-2 py-1.5 font-bold text-[var(--color-text-muted)] text-center">نسبة الخط</th>
                    <th className="px-2 py-1.5 font-bold text-[var(--color-text-muted)] text-center">يومي للخط</th>
                    <th className="px-2 py-1.5 font-bold text-primary text-center">نصيب التقرير</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {breakdown.indirectCenters.map((row) => (
                    <tr key={row.costCenterId} className="hover:bg-[var(--color-bg)]/60">
                      <td className="px-2 py-1.5 font-medium max-w-[140px] truncate" title={row.costCenterName}>
                        {row.costCenterName}
                      </td>
                      <td className="px-2 py-1.5 text-center tabular-nums">{formatNumber(row.linePercentage)}%</td>
                      <td className="px-2 py-1.5 text-center tabular-nums text-[var(--color-text-muted)]">
                        {formatCost(row.dailyAllocatedToLine)}
                      </td>
                      <td className="px-2 py-1.5 text-center tabular-nums font-bold text-[var(--color-text)]">
                        {formatCost(row.shareForThisReport)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[10px] text-[var(--color-text-muted)] mt-2 leading-relaxed">
            التوزيع على المنتج يتم ضمنياً: كل تقرير يأخذ من نصيب الخط اليومي بنسبة كميته من إجمالي إنتاج الخط في نفس اليوم (وليس بنسبة مئوية منفصلة لكل منتج في هذا العرض).
          </p>
        </div>
        <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[var(--color-text-muted)] font-medium">نصيب التكاليف غير المباشرة (حسب كمية الإنتاج)</span>
          <span className="font-black tabular-nums text-[var(--color-text)]">{formatCost(breakdown.byQtyShareTotal)} ج.م</span>
        </div>
        <div className="px-3 py-2 border-t border-[var(--color-border)] bg-[var(--color-bg)] dark:bg-[var(--color-surface-hover)]">
          <p className="text-[11px] font-bold text-[var(--color-text-muted)] mb-2">
            مراكز التكلفة غير المباشرة (أساس التوزيع: الكمية — all / فئة / منتجات محددة)
          </p>
          {breakdown.byQtyCenters.length === 0 ? (
            <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed">
              لا توجد مراكز موزّعة حسب الكمية تنطبق على هذا المنتج في الشهر المعروض.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-[var(--border-radius-base)] border border-[var(--color-border)]">
              <table className="w-full text-xs text-right border-collapse min-w-[300px]">
                <thead>
                  <tr className="bg-[var(--color-bg)] dark:bg-[var(--color-surface-hover)] border-b border-[var(--color-border)]">
                    <th className="px-2 py-1.5 font-bold text-[var(--color-text-muted)]">مركز التكلفة</th>
                    <th className="px-2 py-1.5 font-bold text-[var(--color-text-muted)] text-center">نطاق التوزيع</th>
                    <th className="px-2 py-1.5 font-bold text-[var(--color-text-muted)] text-center">الدفعة الشهرية (النطاق)</th>
                    <th className="px-2 py-1.5 font-bold text-[var(--color-text-muted)] text-center">كمية المقسوم عليها</th>
                    <th className="px-2 py-1.5 font-bold text-primary text-center">نصيب التقرير</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {breakdown.byQtyCenters.map((row) => (
                    <tr key={row.costCenterId} className="hover:bg-[var(--color-bg)]/60">
                      <td className="px-2 py-1.5 font-medium max-w-[120px] truncate" title={row.costCenterName}>
                        {row.costCenterName}
                      </td>
                      <td className="px-2 py-1.5 text-center text-[var(--color-text-muted)]">
                        {BY_QTY_SCOPE_LABELS[row.productScope]}
                      </td>
                      <td className="px-2 py-1.5 text-center tabular-nums text-[var(--color-text-muted)]">
                        {formatCost(row.monthlyPoolForScope)}
                      </td>
                      <td className="px-2 py-1.5 text-center tabular-nums text-[var(--color-text-muted)]">
                        {formatNumber(row.scopeDenominatorQty)}
                      </td>
                      <td className="px-2 py-1.5 text-center tabular-nums font-bold text-[var(--color-text)]">
                        {formatCost(row.shareForThisReport)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[var(--color-text-muted)] font-medium">نصيب المشرف (غير مباشر)</span>
          <span className="font-black tabular-nums text-[var(--color-text)]">{formatCost(breakdown.supervisorIndirectTotal)} ج.م</span>
        </div>
        <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-primary/5">
          <span className="font-bold text-[var(--color-text)]">إجمالي تكلفة التحويل</span>
          <span className="font-black tabular-nums text-primary">{formatCost(breakdown.totalCost)} ج.م</span>
        </div>
        <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[var(--color-text-muted)] font-medium">الكمية المنتجة</span>
          <span className="font-bold tabular-nums">{formatNumber(breakdown.quantityProduced)}</span>
        </div>
        <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 border-t-2 border-primary/20">
          <span className="font-bold text-[var(--color-text)]">تكلفة التحويل للوحدة</span>
          <span className="font-black tabular-nums text-[rgb(var(--color-secondary))] text-base">{formatCost(breakdown.costPerUnit)} ج.م</span>
        </div>
      </div>
    </div>
  );
}

type ReportGroupBy = 'none' | 'supervisor' | 'line' | 'product';

type FactoryGeneralRow = {
  key: string;
  lineId: string;
  supervisorId: string;
  productId: string;
  reportType: ProductionReport['reportType'];
  lineName: string;
  supervisorName: string;
  productName: string;
  productCodeSnapshot?: string;
  totalProducedQty: number;
  productionWorkers: number;
  avgWorkersPerReport: number;
  totalCost: number;
  unitCost: number;
  totalDays: number;
  reportsCount: number;
  decomposedBalance: number;
  finishedBalance: number;
  finalProductBalance: number;
};

/** PDF and WhatsApp capture one tall image; browsers fail on very tall canvases. */
const MAX_CAPTURED_REPORT_ROWS = 200;

type FactoryGeneralSortKey =
  | 'lineName'
  | 'supervisorName'
  | 'productName'
  | 'totalProducedQty'
  | 'productionWorkers'
  | 'avgWorkersPerReport'
  | 'unitCost'
  | 'totalDays'
  | 'reportsCount'
  | 'decomposedBalance'
  | 'finishedBalance'
  | 'finalProductBalance';

const REPORT_ICON_MAP: Record<string, LucideIcon> = {
  refresh: Loader2,
  search: Search,
  close: X,
  groups: Users,
  assignment: FileText,
  share: Share2,
  print: Printer,
  edit: Pencil,
  delete: Trash2,
  warning: AlertTriangle,
  arrow_forward: ArrowLeft,
  unfold_more: ChevronsUpDown,
  arrow_upward: ArrowUp,
  arrow_downward: ArrowDown,
  check_circle: CheckCircle2,
  open_in_new: ExternalLink,
  price_check: WalletCards,
  event_available: CalendarCheck2,
  block: Ban,
  save: Save,
  add: Plus,
  delete_forever: Trash2,
  delete_sweep: Trash2,
  upload_file: FileUp,
  download: Download,
  description: FileText,
  error: AlertCircle,
  content_copy: ClipboardCopy,
  person_add: UserPlus,
  person_off: UserX,
  person: User,
};

const ReportIcon = ({
  name,
  ...iconProps
}: {
  name: string;
} & React.ComponentProps<'svg'>) => {
  const Icon = REPORT_ICON_MAP[name] ?? AlertCircle;
  return <Icon {...iconProps} />;
};

const normalizeWarehouseName = (value: string): string =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه');

const toDateInputValue = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const addDaysToDateInputValue = (dateValue: string, days: number): string => {
  const [year, month, day] = dateValue.split('-').map(Number);
  if (!year || !month || !day) return dateValue;
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return toDateInputValue(date);
};

const getPreviousOperationalDateString = (startHour = 8): string =>
  addDaysToDateInputValue(getOperationalDateString(startHour), -1);

export const Reports: React.FC = () => {
  const referenceDataLoading = useEnsureStoreData([
    'products',
    'lines',
    'employees',
    'workOrders',
  ]);
  const { dir } = useAppDirection();
  const { openModal } = useGlobalModalManager();
  const location = useLocation();
  const navigate = useTenantNavigate();
  const todayReports = useAppStore((s) => s.todayReports);
  const productionReports = useAppStore((s) => s.productionReports);
  const employees = useAppStore((s) => s.employees);
  const _rawProducts = useAppStore((s) => s._rawProducts);
  const productCategories = useAppStore((s) => s._productCategories);
  const _rawLines = useAppStore((s) => s._rawLines);
  const _rawEmployees = useAppStore((s) => s._rawEmployees);
  const lineStatuses = useAppStore((s) => s.lineStatuses);
  const uid = useAppStore((s) => s.uid);
  const saveErrorFromStore = useAppStore((s) => s.error);
  const queueReportCreate = useAppStore((s) => s.queueReportCreate);
  const retryQueuedReportCreate = useAppStore((s) => s.retryQueuedReportCreate);
  const updateReport = useAppStore((s) => s.updateReport);
  const deleteReport = useAppStore((s) => s.deleteReport);
  const reapplyReportInventory = useAppStore((s) => s.reapplyReportInventory);
  const fetchReportsFromStore = useAppStore((s) => s.fetchReports);
  const syncMissingProductionEntryTransfers = useAppStore((s) => s.syncMissingProductionEntryTransfers);
  const backfillUnlinkedReportsWorkOrders = useAppStore((s) => s.backfillUnlinkedReportsWorkOrders);
  const unlinkReportsWorkOrdersInRange = useAppStore((s) => s.unlinkReportsWorkOrdersInRange);
  const reportsLoading = useAppStore((s) => s.reportsLoading);
  const userDisplayName = useAppStore((s) => s.userDisplayName);
  const addJob = useJobsStore((s) => s.addJob);
  const startJob = useJobsStore((s) => s.startJob);
  const setJobProgress = useJobsStore((s) => s.setJobProgress);
  const completeJob = useJobsStore((s) => s.completeJob);
  const failJob = useJobsStore((s) => s.failJob);

  const costCenters = useAppStore((s) => s.costCenters);
  const costCenterValues = useAppStore((s) => s.costCenterValues);
  const costAllocations = useAppStore((s) => s.costAllocations);
  const laborSettings = useAppStore((s) => s.laborSettings);
  const systemSettings = useAppStore((s) => s.systemSettings);
  const reportBehavior = useMemo(() => resolveReportBehaviorSettings(systemSettings), [systemSettings]);
  const reportsPageCreateEnabled = isOperationPathEnabled(
    systemSettings,
    PRODUCTION_REPORT_OPERATION_KEYS.create,
    PRODUCTION_REPORT_CREATE_PATHS.reportsPage,
  );
  const reportsModalCreateEnabled = isOperationPathEnabled(
    systemSettings,
    PRODUCTION_REPORT_OPERATION_KEYS.create,
    PRODUCTION_REPORT_CREATE_PATHS.globalModal,
  );
  const reportsImportEnabled = isOperationPathEnabled(
    systemSettings,
    PRODUCTION_REPORT_OPERATION_KEYS.create,
    PRODUCTION_REPORT_CREATE_PATHS.reportsImport,
  );
  const reportsReconcileEnabled = isOperationPathEnabled(
    systemSettings,
    PRODUCTION_REPORT_OPERATION_KEYS.reconcile,
    PRODUCTION_REPORT_RECONCILE_PATHS.reportsPage,
  );
  const reportsUpdateEnabled = isOperationPathEnabled(
    systemSettings,
    PRODUCTION_REPORT_OPERATION_KEYS.update,
    PRODUCTION_REPORT_UPDATE_PATHS.reportsPage,
  );
  const reportsDeleteEnabled = isOperationPathEnabled(
    systemSettings,
    PRODUCTION_REPORT_OPERATION_KEYS.delete,
    PRODUCTION_REPORT_DELETE_PATHS.reportsPage,
  );
  const reportsBulkDeleteEnabled = isOperationPathEnabled(
    systemSettings,
    PRODUCTION_REPORT_OPERATION_KEYS.delete,
    PRODUCTION_REPORT_DELETE_PATHS.bulkDelete,
  );
  const printTemplate = systemSettings.printTemplate;
  const exportImportSettings = systemSettings.exportImport;
  const productionPlans = useAppStore((s) => s.productionPlans);
  const workOrders = useAppStore((s) => s.workOrders);
  const planSettings = systemSettings.planSettings;
  const productionWorkerSettings = useAppStore(
    (s) => s.systemSettings.productionWorkerSettings ?? DEFAULT_PRODUCTION_WORKER_SETTINGS,
  );
  const costMonthlyWorkingDays = useAppStore((s) => s.systemSettings.costMonthlyWorkingDays);
  const lineProductConfigs = useAppStore((s) => s.lineProductConfigs);
  const routingVarianceBasisSecondsByProduct = useAppStore((s) => s.routingVarianceBasisSecondsByProduct);
  const routingPlanTargetUnitSecondsByProduct = useAppStore((s) => s.routingTargetUnitSecondsByProduct);
  const routingProductTargetUnitSecondsByProduct = useAppStore((s) => s.routingProductTargetUnitSecondsByProduct);

  const { can, isPackagingOnly } = usePermission();
  const canViewCosts = can('reports.viewCost');
  const canCreateFinishedReportsBase = can('reports.create');
  const canCreateForAnySupervisor = can('reports.createForAnySupervisor');
  const canCreatePackagingReports = can('reports.create') || can('reports.packaging.create');
  const forcePackagingOnly = isPackagingOnly;
  const forceInjectionOnly = can('reports.componentInjection.only') && !canCreateFinishedReportsBase;
  const canCreateFinishedReports = can('reports.create') && !forceInjectionOnly;
  const canManageComponentInjectionReports = can('reports.componentInjection.manage') || forceInjectionOnly;
  const availableReportTypes = useMemo((): NonNullable<ProductionReport['reportType']>[] => {
    if (forcePackagingOnly) return ['packaging'];
    const types: NonNullable<ProductionReport['reportType']>[] = [];
    if (canCreateFinishedReports) types.push('finished_product');
    if (canManageComponentInjectionReports) types.push('component_injection');
    if (canCreatePackagingReports) types.push('packaging');
    return types;
  }, [forcePackagingOnly, canCreateFinishedReports, canManageComponentInjectionReports, canCreatePackagingReports]);
  const canChooseReportType = availableReportTypes.length > 1;
  const pageControl = useMemo(
    () => getExportImportPageControl(exportImportSettings, 'reports'),
    [exportImportSettings]
  );
  const canExportFromPage = can('export') && pageControl.exportEnabled;
  const canImportFromPage = can('import') && pageControl.importEnabled;

  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [laborOnlyEdit, setLaborOnlyEdit] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const formWorkersTotal = useMemo(() => (
    (form.workersProductionCount || 0)
    + (form.workersPackagingCount || 0)
    + (form.workersQualityCount || 0)
    + (form.workersMaintenanceCount || 0)
    + (form.workersExternalCount || 0)
  ), [
    form.workersProductionCount,
    form.workersPackagingCount,
    form.workersQualityCount,
    form.workersMaintenanceCount,
    form.workersExternalCount,
  ]);
  const effectiveFormWorkersCount = form.reportType === 'component_injection'
    ? Number(form.workersCount || 0)
    : form.reportType === 'packaging'
      ? Number(form.workersCount || 0)
      : formWorkersTotal;

  const isPackagingLineForm = useMemo(
    () => _rawLines.some((l) => l.id === form.lineId && l.isPackagingLine),
    [_rawLines, form.lineId],
  );
  const selectedFormProduct = useMemo(
    () => _rawProducts.find((p) => p.id === form.productId) ?? null,
    [_rawProducts, form.productId],
  );
  const formAssemblyMode = getProductAssemblyMode(selectedFormProduct);
  // Team products: no per-worker output/share table (plan achievement only + daily labor counts).
  const formIndividualWorkerOutputsEnabled = form.reportType === 'finished_product'
    && formAssemblyMode === 'individual'
    && hasLineSpecificWorkerTarget(lineProductConfigs, form.lineId, form.productId);
  const formWorkerOutputsEnabled = formIndividualWorkerOutputsEnabled;
  const formWorkerOutputEntryEnabled = formWorkerOutputsEnabled
    && productionWorkerSettings.performance.productionWorkerOutputEnabled;
  const formWorkerOutputTotal = useMemo(
    () => (form.workerOutputs || [])
      .filter((row) => row.productId === form.productId && row.lineId === form.lineId)
      .reduce((sum, row) => (
        row.isPresent === false ? sum : sum + Number(row.outputQty || 0)
      ), 0),
    [form.workerOutputs, form.productId, form.lineId],
  );
  const hasPositiveFormWorkerOutput = formWorkerOutputTotal > 0;
  const formQuantityDerivedFromWorkerOutputs = form.reportType === 'finished_product'
    && formAssemblyMode === 'individual'
    && formWorkerOutputEntryEnabled
    && (!editId || hasPositiveFormWorkerOutput);
  const effectiveFormQuantityProduced = formQuantityDerivedFromWorkerOutputs
    ? formWorkerOutputTotal
    : Number(form.quantityProduced || 0);
  const formHasContextWorkerOutputs = (form.workerOutputs || []).some((row) => (
    row.productId === form.productId && row.lineId === form.lineId
  ));
  const formWorkerOutputAssignmentDate = editId && formHasContextWorkerOutputs
    ? form.date
    : getTodayDateString();
  const formWorkerOutputsContextKey = `${form.reportType}|${form.productId}|${form.lineId}|${form.date}|${formAssemblyMode}|${formWorkerOutputsEnabled}`;
  const lastFormWorkerOutputsContextRef = useRef(formWorkerOutputsContextKey);

  const formStandardVariancePreview = useMemo(() => {
    if (!showModal) return null;
    if (!form.lineId?.trim() || !form.productId?.trim()) return null;
    if (!form.workHours || form.workHours <= 0) return null;
    if (!effectiveFormQuantityProduced || effectiveFormQuantityProduced <= 0) return null;
    const variance = computeProductionReportStandardQtyVariance({
      productId: form.productId,
      lineId: form.lineId,
      quantityProduced: effectiveFormQuantityProduced,
      workersCount: effectiveFormWorkersCount,
      workHours: form.workHours,
      lineProductConfigs,
      routingVarianceBasisSecondsByProduct,
      routingPlanTargetUnitSecondsByProduct,
      routingProductTargetUnitSecondsByProduct,
    });
    return buildShareStandardVarianceBanner(variance);
  }, [
    showModal,
    form.lineId,
    form.productId,
    form.workHours,
    effectiveFormQuantityProduced,
    lineProductConfigs,
    routingVarianceBasisSecondsByProduct,
    routingPlanTargetUnitSecondsByProduct,
    routingProductTargetUnitSecondsByProduct,
  ]);

  const [saving, setSaving] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [reapplyingReportInventoryId, setReapplyingReportInventoryId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const setShareToast = useCallback((message: string | null) => {
    if (message) showAppToast('info', message, { duration: 8000 });
  }, []);
  const saveToastTypeRef = useRef<'success' | 'error'>('success');
  const setSaveToastType = useCallback((type: 'success' | 'error') => {
    saveToastTypeRef.current = type;
  }, []);
  const setSaveToast = useCallback((message: string | null) => {
    if (!message) return;
    showAppToast(saveToastTypeRef.current, message, {
      duration: saveToastTypeRef.current === 'error' ? SAVE_ERROR_TOAST_DURATION_MS : 3500,
    });
  }, []);
  const [syncingMissingTransfers, setSyncingMissingTransfers] = useState(false);
  const [backfillingUnlinkedReports, setBackfillingUnlinkedReports] = useState(false);
  const [unlinkingReportWorkOrders, setUnlinkingReportWorkOrders] = useState(false);
  const [expandedNoteRows, setExpandedNoteRows] = useState<Set<string>>(new Set());

  // Import from Excel state
  const [showImportModal, setShowImportModal] = useState(false);
  const [importMode, setImportMode] = useState<'create' | 'updateDate'>('create');
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importDateUpdateResult, setImportDateUpdateResult] = useState<ReportDateUpdateImportResult | null>(null);
  const [importParsing, setImportParsing] = useState(false);
  const [importSaving, setImportSaving] = useState(false);
  const [importProgress, setImportProgress] = useState({ done: 0, total: 0 });
  const [importFileName, setImportFileName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Single-report print state
  const shareCardRef = useRef<HTMLDivElement>(null);
  const [shareCardRow, setShareCardRow] = useState<ReportPrintRow | null>(null);
  const [sharingReportId, setSharingReportId] = useState<string | null>(null);
  const [bulkSinglePrintRows, setBulkSinglePrintRows] = useState<ReportPrintRow[] | null>(null);
  const bulkSinglePrintRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Bulk print ref
  const bulkPrintRef = useRef<HTMLDivElement>(null);
  /** Blocks duplicate shareToWhatsApp (rapid taps / menu + row action). */
  const shareWhatsAppLockRef = useRef(false);
  const [bulkDeleteItems, setBulkDeleteItems] = useState<ProductionReport[] | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Line workers for auto-fill and viewing
  const [formLineWorkers, setFormLineWorkers] = useState<LineWorkerAssignment[]>([]);
  const [viewWorkersData, setViewWorkersData] = useState<{
    lineId: string;
    date: string;
    productId?: string;
    workerOutputs?: ProductionReportWorkerOutput[];
    workers: LineWorkerAssignment[];
    report?: Pick<
      ProductionReport,
      | 'id'
      | 'workersCount'
      | 'workersProductionCount'
      | 'workersPackagingCount'
      | 'workersQualityCount'
      | 'workersMaintenanceCount'
      | 'workersExternalCount'
      | 'workHours'
    >;
  } | null>(null);
  const [viewWorkersLoading, setViewWorkersLoading] = useState(false);
  const [viewWorkersPickerId, setViewWorkersPickerId] = useState('');
  const [viewWorkersBusy, setViewWorkersBusy] = useState(false);
  const [viewWorkersError, setViewWorkersError] = useState<string | null>(null);
  const [viewWorkersEmployeeOutputs, setViewWorkersEmployeeOutputs] = useState<
    Map<string, ProductionReportWorkerOutput>
  >(new Map());
  const getOperatorsCount = useCallback(
    (workers: LineWorkerAssignment[], supervisorId?: string) =>
      countOperatorsFromAssignments(workers, supervisorId),
    [],
  );
  const lastAutoFilledWorkersCountRef = useRef<number | null>(null);
  const toReportDateWorkerTemplate = useCallback((workers: LineWorkerAssignment[], reportDate: string) => (
    workers.map((worker) => ({
      ...worker,
      id: undefined,
      date: reportDate,
      assignedAt: undefined,
      assignedBy: undefined,
    }))
  ), []);
  const loadWorkersForReportDate = useCallback(async (
    lineId: string,
    reportDate: string,
    assignmentSourceDate: string = getTodayDateString(),
  ) => {
    // Default roster source = calendar today so a backdated report can reuse today's
    // distribution when the past day was never assigned. Edit flows may pass reportDate.
    const sourceWorkers = await lineAssignmentService.getByLineAndDate(lineId, assignmentSourceDate);
    if (assignmentSourceDate === reportDate) return sourceWorkers;

    const reportDayRows = (await lineAssignmentService.getByDate(reportDate))
      .filter((row) => row.lineId === lineId && row.employeeId);
    const reportDayByEmployeeId = new Map(reportDayRows.map((row) => [row.employeeId, row]));

    return toReportDateWorkerTemplate(sourceWorkers, reportDate).map((worker) => {
      const reportDay = reportDayByEmployeeId.get(worker.employeeId);
      if (!reportDay) return worker;
      return {
        ...worker,
        id: reportDay.id,
        laborRole: reportDay.laborRole || worker.laborRole,
        isPresent: reportDay.isPresent ?? worker.isPresent,
        assignedAt: reportDay.assignedAt,
        assignedBy: reportDay.assignedBy,
      };
    });
  }, [toReportDateWorkerTemplate]);

  // Work order detail popup
  const [viewWOReport, setViewWOReport] = useState<ProductionReport | null>(null);
  const [viewQualityReport, setViewQualityReport] = useState<ProductionReport | null>(null);
  const [productionQualityContext, setProductionQualityContext] = useState<
    Awaited<ReturnType<typeof qualityProductionQuery.contextForReport>> | null
  >(null);
  const [productionQualityContextLoading, setProductionQualityContextLoading] = useState(false);
  const [productionQualityContextError, setProductionQualityContextError] = useState('');
  const [selectedReportDrawer, setSelectedReportDrawer] = useState<ProductionReport | null>(null);
  const [linkedReportTransfers, setLinkedReportTransfers] = useState<InventoryTransferRequest[]>([]);
  const [reportDrawerTab, setReportDrawerTab] = useState<'summary' | 'cost' | 'notes'>('summary');
  const { tenantSlug } = useParams<{ tenantSlug?: string }>();

  useEffect(() => {
    let cancelled = false;
    if (!viewQualityReport) {
      setProductionQualityContext(null);
      setProductionQualityContextError('');
      setProductionQualityContextLoading(false);
      return;
    }
    if (!can('quality.reports.view')) {
      setProductionQualityContext(null);
      setProductionQualityContextError('ليس لديك صلاحية عرض بيانات الجودة.');
      setProductionQualityContextLoading(false);
      return;
    }
    setProductionQualityContextLoading(true);
    setProductionQualityContextError('');
    void qualityProductionQuery.contextForReport(
      viewQualityReport.date,
      viewQualityReport.lineId,
      viewQualityReport.productId,
    ).then((context) => {
      if (!cancelled) setProductionQualityContext(context);
    }).catch((error: unknown) => {
      if (!cancelled) {
        setProductionQualityContext(null);
        setProductionQualityContextError(error instanceof Error ? error.message : 'تعذر تحميل ربط الإنتاج بالجودة.');
      }
    }).finally(() => {
      if (!cancelled) setProductionQualityContextLoading(false);
    });
    return () => { cancelled = true; };
  }, [viewQualityReport, can]);
  const [costDetailReport, setCostDetailReport] = useState<ProductionReport | null>(null);

  useEffect(() => {
    const reportId = selectedReportDrawer?.id;
    if (!reportId) {
      setLinkedReportTransfers([]);
      return;
    }
    let cancelled = false;
    void transferApprovalService.getBySourceReportId(reportId).then((rows) => {
      if (!cancelled) setLinkedReportTransfers(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedReportDrawer?.id]);

  // Date range filter
  const [startDate, setStartDate] = useState(getOperationalDateString(reportBehavior.operationalDayStartHour));
  const [endDate, setEndDate] = useState(getOperationalDateString(reportBehavior.operationalDayStartHour));
  const [viewMode, setViewMode] = useState<'today' | 'range' | 'general'>('today');
  const [rangeCursor, setRangeCursor] = useState<FirestoreCursor>(null);
  const [rangeHasMore, setRangeHasMore] = useState(false);
  const [rangePage, setRangePage] = useState(1);
  const rangePageCacheRef = useRef<Array<{ items: ProductionReport[]; nextCursor: FirestoreCursor; hasMore: boolean }>>([]);
  const [rangeLoading, setRangeLoading] = useState(false);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [generalMonthlyDialogOpen, setGeneralMonthlyDialogOpen] = useState(false);
  const [generalMonthlyPickerValue, setGeneralMonthlyPickerValue] = useState(() =>
    getMonthInputValueFromDate(new Date()),
  );
  const [generalMonthlyReportKind, setGeneralMonthlyReportKind] = useState<ReportKindFilter>('all');
  const [factorySearch, setFactorySearch] = useState('');
  const [factorySortKey, setFactorySortKey] = useState<FactoryGeneralSortKey>('totalProducedQty');
  const [factorySortDirection, setFactorySortDirection] = useState<'asc' | 'desc'>('desc');
  const reportsUiReferenceCache = useAppStore((s) => s.reportsUiReferenceCache);
  const ensureReportsUiReferenceData = useAppStore((s) => s.ensureReportsUiReferenceData);
  const fetchProductionPlans = useAppStore((s) => s.fetchProductionPlans);
  const fetchWorkOrders = useAppStore((s) => s.fetchWorkOrders);

  useEffect(() => {
    void Promise.all([fetchProductionPlans(), fetchWorkOrders()]).catch(() => undefined);
  }, [fetchProductionPlans, fetchWorkOrders]);

  const stockBalances: StockItemBalance[] = reportsUiReferenceCache?.stockBalances ?? [];
  const warehouses: Warehouse[] = reportsUiReferenceCache?.warehouses ?? [];
  const rawMaterialOptions = reportsUiReferenceCache?.rawMaterialOptions ?? [];
  const injectionCategoryTokens = useMemo(
    () => parseInjectionCategoryTokens(planSettings.injectionRawMaterialCategoryKeywords),
    [planSettings.injectionRawMaterialCategoryKeywords],
  );

  const injectionRawMaterialOptions = useMemo(
    () => rawMaterialOptions.filter((row) => isInjectionMaterial(row, injectionCategoryTokens)),
    [rawMaterialOptions, injectionCategoryTokens],
  );


  // Line & supervisor filters
  const [filterLineId, setFilterLineId] = useState('');
  const [filterReportKind, setFilterReportKind] = useState<ReportKindFilter>('production');
  const [filterProductCategory, setFilterProductCategory] = useState('');
  const [filterEmployeeId, setFilterEmployeeId] = useState('');
  const [reportGroupBy, setReportGroupBy] = useState<ReportGroupBy>('none');
  const [highlightReportId, setHighlightReportId] = useState<string | null>(null);
  const [assignedLineIds, setAssignedLineIds] = useState<Set<string>>(new Set());
  const reportCodesBackfilledRef = useRef(false);
  const currentEmployee = useMemo(
    () => _rawEmployees.find((s) => s.userId === uid) ?? null,
    [_rawEmployees, uid],
  );
  const isSupervisorReporter = currentEmployee?.level === 2;
  const shouldLockEmployeeToCurrent = Boolean(currentEmployee?.id)
    && !canCreateForAnySupervisor
    && (isSupervisorReporter || forceInjectionOnly || forcePackagingOnly);
  const shouldRestrictSupervisorLines = isSupervisorReporter && !editId;

  const openCreate = useCallback(() => {
    setEditId(null);
    setLaborOnlyEdit(false);
    setSaveToast(null);
    setForm({
      ...emptyForm,
      date: getOperationalDateString(reportBehavior.operationalDayStartHour),
      reportType: forcePackagingOnly ? 'packaging' : 'finished_product',
      packagingLines: forcePackagingOnly ? [newEmptyPackagingLine()] : [],
    });
    setShowModal(true);
  }, [forcePackagingOnly, reportBehavior.operationalDayStartHour]);

  const openCreateComponent = useCallback(() => {
    openModal(MODAL_KEYS.REPORTS_CREATE, { source: 'reports.page', reportType: 'component_injection' });
  }, [openModal]);

  const openImport = useCallback(() => {
    openModal(MODAL_KEYS.REPORTS_IMPORT, { source: 'reports.page' });
  }, [openModal]);

  // Employee-only filter: basic employees see only their own reports
  const myEmployeeId = useMemo(() => {
    if (can('reports.edit')) return null;
    const linked = _rawEmployees.find((s) => s.userId === uid);
    return linked?.id ?? null;
  }, [_rawEmployees, uid, can]);

  useEffect(() => {
    if (!showModal || !form.lineId || !form.date) { setFormLineWorkers([]); return; }
    loadWorkersForReportDate(form.lineId, form.date, formWorkerOutputAssignmentDate)
      .then(setFormLineWorkers)
      .catch(() => setFormLineWorkers([]));
  }, [showModal, form.lineId, form.date, formWorkerOutputAssignmentDate, loadWorkersForReportDate]);

  useEffect(() => {
    lastAutoFilledWorkersCountRef.current = null;
  }, [form.lineId, form.date, editId]);

  useEffect(() => {
    if (!showModal || editId || !form.lineId || !form.date) return;

    const reportType = form.reportType === 'packaging'
      ? 'packaging'
      : form.reportType === 'component_injection'
        ? 'component_injection'
        : 'finished_product';
    const patch = buildWorkersCountAutoFillFromAssignments(
      formLineWorkers,
      { reportType, isPackagingLine: isPackagingLineForm },
      form.employeeId,
    );
    if (Object.keys(patch).length === 0) return;

    setForm((prev) => {
      const currentTotal = prev.reportType === 'component_injection' || prev.reportType === 'packaging'
        ? Number(prev.workersCount || 0)
        : (
          (prev.workersProductionCount || 0)
          + (prev.workersPackagingCount || 0)
          + (prev.workersQualityCount || 0)
          + (prev.workersMaintenanceCount || 0)
          + (prev.workersExternalCount || 0)
        );

      if (!shouldApplyWorkersCountAutoFill(currentTotal, lastAutoFilledWorkersCountRef.current)) {
        return prev;
      }

      lastAutoFilledWorkersCountRef.current = sumWorkersCountPatch(patch);
      return { ...prev, ...patch };
    });
  }, [
    showModal,
    editId,
    form.lineId,
    form.date,
    form.employeeId,
    form.reportType,
    formLineWorkers,
    isPackagingLineForm,
  ]);

  useEffect(() => {
    if (!showModal) return;
    setForm((prev) => {
      const rows = prev.workerOutputs || [];
      const contextChanged = lastFormWorkerOutputsContextRef.current !== formWorkerOutputsContextKey;
      lastFormWorkerOutputsContextRef.current = formWorkerOutputsContextKey;
      if (contextChanged) {
        return rows.length === 0 ? prev : { ...prev, workerOutputs: [] };
      }
      if (
        formWorkerOutputsEnabled
        && rows.every((row) => row.productId === prev.productId && row.lineId === prev.lineId)
      ) {
        return prev;
      }
      return rows.length === 0 ? prev : { ...prev, workerOutputs: [] };
    });
  }, [
    showModal,
    form.productId,
    form.lineId,
    form.date,
    formAssemblyMode,
    formWorkerOutputsEnabled,
    formWorkerOutputsContextKey,
  ]);

  useEffect(() => {
    if (!showModal || !shouldLockEmployeeToCurrent || !currentEmployee?.id) return;
    setForm((prev) => (
      prev.employeeId === currentEmployee.id
        ? prev
        : { ...prev, employeeId: currentEmployee.id }
    ));
  }, [showModal, shouldLockEmployeeToCurrent, currentEmployee?.id, form.reportType]);

  useEffect(() => {
    let mounted = true;
    if (!showModal || !shouldRestrictSupervisorLines || !currentEmployee?.id) {
      setAssignedLineIds(new Set());
      return () => { mounted = false; };
    }
    supervisorLineAssignmentService.getActiveByDate(form.date)
      .then((rows) => {
        if (!mounted) return;
        const ids = new Set(
          rows
            .filter((row) => String(row.supervisorId || '').trim() === currentEmployee.id)
            .map((row) => String(row.lineId || '').trim())
            .filter(Boolean),
        );
        setAssignedLineIds(ids);
      })
      .catch(() => {
        if (!mounted) return;
        setAssignedLineIds(new Set());
      });
    return () => {
      mounted = false;
    };
  }, [showModal, shouldRestrictSupervisorLines, currentEmployee?.id, form.date]);

  useEffect(() => {
    if (reportCodesBackfilledRef.current) return;
    if (!can('reports.edit')) return;
    reportCodesBackfilledRef.current = true;

    reportService.backfillMissingReportCodes()
      .then(async (updated) => {
        if (updated <= 0) return;
        if (viewMode === 'range') {
          await fetchReportsFromStore(startDate, endDate);
        }
      })
      .catch(() => {
        // Silent fallback to keep page usable.
      });
  }, [can, fetchReportsFromStore, startDate, endDate, viewMode]);

  useEffect(() => {
    let scheduleId: number | undefined;
    let usedIdleCallback = false;
    const run = () => {
      void ensureReportsUiReferenceData();
    };
    if (typeof requestIdleCallback !== 'undefined') {
      usedIdleCallback = true;
      scheduleId = requestIdleCallback(run, { timeout: 5000 });
    } else {
      scheduleId = window.setTimeout(run, 350);
    }
    return () => {
      if (scheduleId !== undefined) {
        if (usedIdleCallback) cancelIdleCallback(scheduleId);
        else window.clearTimeout(scheduleId);
      }
    };
  }, [ensureReportsUiReferenceData]);

  const loadRangeReports = useCallback(
    async (from: string, to: string, append: boolean) => {
      setRangeLoading(true);
      if (!append) setRangeError(null);
      try {
        const employeeIdForQuery = myEmployeeId ?? (filterEmployeeId.trim() || undefined);
        const pageLimit = from === to ? 500 : 50;
        const page = await reportService.listByDateRangePaged({
          startDate: from,
          endDate: to,
          limit: pageLimit,
          cursor: append ? rangeCursor : null,
          lineId: filterLineId.trim() || undefined,
          employeeId: employeeIdForQuery,
        });
        useAppStore.setState({ productionReports: page.items });
        setRangeCursor(page.nextCursor);
        setRangeHasMore(page.hasMore);
        if (append) {
          const nextPageNumber = rangePage + 1;
          rangePageCacheRef.current = [
            ...rangePageCacheRef.current.slice(0, nextPageNumber - 1),
            { items: page.items, nextCursor: page.nextCursor, hasMore: page.hasMore },
          ];
          setRangePage(nextPageNumber);
        } else {
          rangePageCacheRef.current = [{ items: page.items, nextCursor: page.nextCursor, hasMore: page.hasMore }];
          setRangePage(1);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'تعذر تحميل التقارير للفترة المحددة.';
        setRangeError(message);
      } finally {
        setRangeLoading(false);
      }
    },
    [rangeCursor, rangePage, filterLineId, filterEmployeeId, myEmployeeId],
  );

  /** Load every page for a date range so general/monthly summaries are complete. */
  const loadFullRangeReports = useCallback(
    async (
      from: string,
      to: string,
      options?: { lineId?: string; employeeId?: string },
    ) => {
      setRangeLoading(true);
      setRangeError(null);
      try {
        const lineIdForQuery = options?.lineId !== undefined
          ? (options.lineId.trim() || undefined)
          : (filterLineId.trim() || undefined);
        const employeeIdForQuery = myEmployeeId ?? (
          options?.employeeId !== undefined
            ? (options.employeeId.trim() || undefined)
            : (filterEmployeeId.trim() || undefined)
        );

        const all: ProductionReport[] = [];
        let cursor: FirestoreCursor = null;
        let hasMore = true;
        for (let page = 0; page < REPORT_LIST_MAX_PAGES && hasMore; page += 1) {
          const result = await reportService.listByDateRangePaged({
            startDate: from,
            endDate: to,
            limit: 500,
            cursor,
            lineId: lineIdForQuery,
            employeeId: employeeIdForQuery,
          });
          all.push(...result.items);
          hasMore = Boolean(result.hasMore && result.nextCursor);
          cursor = result.nextCursor;
          if (!hasMore) break;
        }

        useAppStore.setState({ productionReports: all });
        setRangeCursor(hasMore ? cursor : null);
        setRangeHasMore(hasMore);
        setRangePage(1);
        rangePageCacheRef.current = [];
        if (hasMore) setRangeError('الفترة كبيرة جدًا للمعاينة. قلّل نطاق التاريخ أو استخدم التصدير.');
      } catch (error) {
        const message = error instanceof Error ? error.message : 'تعذر تحميل التقارير للفترة المحددة.';
        setRangeError(message);
      } finally {
        setRangeLoading(false);
      }
    },
    [filterLineId, filterEmployeeId, myEmployeeId],
  );

  const fetchReports = useCallback(
    async (from: string, to: string) => {
      await loadRangeReports(from, to, false);
    },
    [loadRangeReports],
  );

  const skipNextRangeFilterEffectRef = useRef(false);
  const searchRangeLoadKeyRef = useRef('');
  const loadFullRangeReportsRef = useRef(loadFullRangeReports);
  loadFullRangeReportsRef.current = loadFullRangeReports;
  useEffect(() => {
    if (viewMode !== 'range' && viewMode !== 'general') return;
    if (skipNextRangeFilterEffectRef.current) {
      skipNextRangeFilterEffectRef.current = false;
      return;
    }
    if (!startDate || !endDate || startDate > endDate) return;

    // Every filter change works against the complete date range. The short delay
    // batches paired date edits and avoids duplicate Firestore reads while picking.
    const timer = window.setTimeout(() => {
      void loadFullRangeReportsRef.current(startDate, endDate);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    startDate,
    endDate,
    filterLineId,
    filterEmployeeId,
    filterReportKind,
    filterProductCategory,
    viewMode,
  ]);

  const allReports = viewMode === 'today' ? todayReports : productionReports;
  const productCategoryOptions = useMemo(() => {
    return buildProductionReportCategoryOptions(_rawProducts, productCategories);
  }, [_rawProducts, productCategories]);
  const productByProductId = useMemo(() => {
    const map = new Map<string, (typeof _rawProducts)[number]>();
    _rawProducts.forEach((p: any) => {
      if (!p?.id) return;
      map.set(String(p.id), p);
    });
    return map;
  }, [_rawProducts]);
  const linkedReportId = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('reportId');
  }, [location.search]);

  const linkedWorkOrderIdFilter = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return String(params.get('workOrderId') || '').trim();
  }, [location.search]);

  const linkedProductionPlanIdFilter = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return String(params.get('productionPlanId') || '').trim();
  }, [location.search]);

  const applyReportFilters = useCallback((source: ProductionReport[]) => {
    let list = myEmployeeId
      ? source.filter((r) => r.employeeId === myEmployeeId)
      : source;
    if (filterLineId) list = list.filter((r) => r.lineId === filterLineId);
    list = list.filter((r) => matchesReportKindFilter(r, filterReportKind, _rawLines));
    if (filterProductCategory) {
      list = list.filter((r) => matchesProductionReportProductCategory(
        productByProductId.get(r.productId),
        filterProductCategory,
        productCategories,
      ));
    }
    if (filterEmployeeId) list = list.filter((r) => r.employeeId === filterEmployeeId);
    if (linkedWorkOrderIdFilter) {
      list = list.filter((r) => String(r.workOrderId || '').trim() === linkedWorkOrderIdFilter);
    }
    if (linkedProductionPlanIdFilter) {
      list = list.filter((r) => String(r.productionPlanId || '').trim() === linkedProductionPlanIdFilter);
    }
    return list;
  }, [myEmployeeId, filterLineId, filterReportKind, filterProductCategory, filterEmployeeId, productByProductId, productCategories, _rawLines, linkedWorkOrderIdFilter, linkedProductionPlanIdFilter]);

  const sortReports = useCallback((source: ProductionReport[]) => {
    const getRegisteredAtMs = (report: ProductionReport): number => {
      const createdAt = report.createdAt as any;
      if (createdAt?.toDate) return createdAt.toDate().getTime();
      if (typeof createdAt?.seconds === 'number') return createdAt.seconds * 1000;
      if (createdAt) {
        const parsed = new Date(createdAt).getTime();
        if (!Number.isNaN(parsed)) return parsed;
      }
      const dateOnlyMs = new Date(report.date).getTime();
      return Number.isNaN(dateOnlyMs) ? 0 : dateOnlyMs;
    };

    return [...source].sort((a, b) => {
      const byCreatedAt = getRegisteredAtMs(b) - getRegisteredAtMs(a);
      if (byCreatedAt !== 0) return byCreatedAt;
      return (b.date || '').localeCompare(a.date || '');
    });
  }, []);

  const displayedReports = useMemo(
    () => sortReports(applyReportFilters(allReports)),
    [allReports, applyReportFilters, sortReports],
  );

  const categoryUsageCount = useMemo(() => {
    const counts = new Map<string, number>();
    const scoped = myEmployeeId
      ? allReports.filter((r) => r.employeeId === myEmployeeId)
      : allReports;
    const filteredByLineAndEmployee = scoped.filter((r) => {
      if (filterLineId && r.lineId !== filterLineId) return false;
      if (filterEmployeeId && r.employeeId !== filterEmployeeId) return false;
      if (!matchesReportKindFilter(r, filterReportKind, _rawLines)) return false;
      return true;
    });
    filteredByLineAndEmployee.forEach((report) => {
      productCategoryOptions.forEach((option) => {
        if (!matchesProductionReportProductCategory(productByProductId.get(report.productId), option.value, productCategories)) return;
        counts.set(option.value, (counts.get(option.value) || 0) + 1);
      });
    });
    return counts;
  }, [allReports, myEmployeeId, filterLineId, filterEmployeeId, filterReportKind, productCategoryOptions, productByProductId, productCategories, _rawLines]);

  useEffect(() => {
    if (!linkedReportId) return;
    let cancelled = false;

    const loadLinkedReport = async () => {
      const existsNow = displayedReports.some((r) => r.id === linkedReportId);
      if (existsNow) return;

      const linkedReport = await reportService.getById(linkedReportId);
      if (!linkedReport || cancelled) return;

      setStartDate(linkedReport.date);
      setEndDate(linkedReport.date);
      setFilterLineId('');
      setFilterReportKind('all');
      setFilterEmployeeId('');
      await fetchReports(linkedReport.date, linkedReport.date);
      if (cancelled) return;
      setViewMode('range');
    };

    loadLinkedReport().catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [linkedReportId, displayedReports, fetchReports]);

  useEffect(() => {
    if (!linkedReportId) return;
    const existsNow = displayedReports.some((r) => r.id === linkedReportId);
    if (!existsNow) return;

    setHighlightReportId(linkedReportId);
    const rowEl = document.querySelector(`[data-row-id="${linkedReportId}"]`) as HTMLElement | null;
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const timer = setTimeout(() => setHighlightReportId(null), 5000);
    return () => clearTimeout(timer);
  }, [linkedReportId, displayedReports]);

  useEffect(() => {
    if (!linkedWorkOrderIdFilter) return;
    let cancelled = false;
    const loadLinkedWorkOrderReports = async () => {
      const rows = await reportService.getByWorkOrderId(linkedWorkOrderIdFilter);
      if (cancelled || rows.length === 0) return;
      const dates = rows.map((r) => String(r.date || '').trim()).filter(Boolean).sort();
      if (dates.length === 0) return;
      const from = dates[0];
      const to = dates[dates.length - 1];
      setStartDate(from);
      setEndDate(to);
      setViewMode('range');
      await fetchReports(from, to);
    };
    loadLinkedWorkOrderReports().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [linkedWorkOrderIdFilter, fetchReports]);

  const supervisorHourlyRates = useMemo(
    () => buildSupervisorHourlyRatesMap(_rawEmployees),
    [_rawEmployees]
  );

  const productCategoryById = useMemo(() => {
    const m = new Map<string, string>();
    _rawProducts.forEach((prod) => {
      if (prod.id) m.set(String(prod.id), String(prod.category || ''));
    });
    return m;
  }, [_rawProducts]);

  const buildCostsFor = useCallback((source: ProductionReport[]) => {
    if (!canViewCosts) return new Map<string, number>();
    const hourlyRate = laborSettings?.hourlyRate ?? 0;
    const conversionCosts = buildReportsCosts(
      source,
      hourlyRate,
      costCenters,
      costCenterValues,
      costAllocations,
      supervisorHourlyRates,
      costMonthlyWorkingDays,
      productCategoryById,
    );
    source.forEach((report) => {
      if (!report.id) return;
      const fullUnitCost = Number(report.fullManufacturingUnitCostSnapshot || 0);
      if (fullUnitCost > 0) conversionCosts.set(report.id, fullUnitCost);
    });
    return conversionCosts;
  }, [canViewCosts, laborSettings, costCenters, costCenterValues, costAllocations, supervisorHourlyRates, costMonthlyWorkingDays, productCategoryById]);
  const reportCosts = useMemo(() => buildCostsFor(displayedReports), [buildCostsFor, displayedReports]);

  const hourlyRateForCosts = laborSettings?.hourlyRate ?? 0;
  const noCostSettingsForBreakdown = hourlyRateForCosts <= 0 && costCenters.length === 0;

  const costDetailBreakdown = useMemo(() => {
    if (!costDetailReport || !canViewCosts) return null;
    return getProductionReportCostBreakdown(
      costDetailReport,
      displayedReports,
      hourlyRateForCosts,
      costCenters,
      costCenterValues,
      costAllocations,
      supervisorHourlyRates,
      costMonthlyWorkingDays,
      productCategoryById,
    );
  }, [
    costDetailReport,
    canViewCosts,
    displayedReports,
    hourlyRateForCosts,
    costCenters,
    costCenterValues,
    costAllocations,
    supervisorHourlyRates,
    costMonthlyWorkingDays,
    productCategoryById,
  ]);

  const drawerCostBreakdown = useMemo(() => {
    if (!selectedReportDrawer || !canViewCosts) return null;
    return getProductionReportCostBreakdown(
      selectedReportDrawer,
      displayedReports,
      hourlyRateForCosts,
      costCenters,
      costCenterValues,
      costAllocations,
      supervisorHourlyRates,
      costMonthlyWorkingDays,
      productCategoryById,
    );
  }, [
    selectedReportDrawer,
    canViewCosts,
    displayedReports,
    hourlyRateForCosts,
    costCenters,
    costCenterValues,
    costAllocations,
    supervisorHourlyRates,
    costMonthlyWorkingDays,
    productCategoryById,
  ]);

  const warehouseBuckets = useMemo(() => {
    const decomposed = new Set<string>();
    const finished = new Set<string>();
    const finalProduct = new Set<string>();

    // Prefer explicit warehouse IDs from system settings for 100% accuracy.
    const decomposedId = String(planSettings?.decomposedSourceWarehouseId || '').trim();
    const finishedId = String(planSettings?.finishedReceiveWarehouseId || '').trim();
    const finalProductId = String(planSettings?.finalProductWarehouseId || '').trim();
    if (decomposedId) decomposed.add(decomposedId);
    if (finishedId) finished.add(finishedId);
    if (finalProductId) finalProduct.add(finalProductId);

    // Fallback by warehouse name only when any ID is missing.
    const needsNameFallback = !decomposedId || !finishedId || !finalProductId;
    if (!needsNameFallback) {
      return { decomposed, finished, finalProduct };
    }

    warehouses.forEach((wh) => {
      const id = String(wh.id || '');
      const name = normalizeWarehouseName(wh.name);
      if (!id || !name) return;
      if (!decomposedId && (name.includes('مفكك') || name.includes('decomposed'))) decomposed.add(id);
      if (!finishedId && (name.includes('تم الصنع') || name.includes('finished'))) finished.add(id);
      if (!finalProductId && (name.includes('منتج تام') || name.includes('منتج نهائي') || name.includes('final product'))) finalProduct.add(id);
    });
    return { decomposed, finished, finalProduct };
  }, [warehouses, planSettings?.decomposedSourceWarehouseId, planSettings?.finishedReceiveWarehouseId, planSettings?.finalProductWarehouseId]);

  const productBalanceByWarehouseBucket = useMemo(() => {
    const map = new Map<string, { decomposed: number; finished: number; finalProduct: number }>();
    stockBalances.forEach((row) => {
      const productId = String(row.itemId || '');
      if (!productId) return;
      const current = map.get(productId) || { decomposed: 0, finished: 0, finalProduct: 0 };
      if (warehouseBuckets.decomposed.has(row.warehouseId)) current.decomposed += Number(row.quantity || 0);
      if (warehouseBuckets.finished.has(row.warehouseId)) current.finished += Number(row.quantity || 0);
      if (warehouseBuckets.finalProduct.has(row.warehouseId)) current.finalProduct += Number(row.quantity || 0);
      map.set(productId, current);
    });
    return map;
  }, [stockBalances, warehouseBuckets]);

  // â”€â”€ Template lookups (for dynamic Excel template) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  const templateLookups = useMemo<ReportsTemplateLookups>(() => ({
    lines: _rawLines.map((l) => ({ name: l.name })),
    products: _rawProducts.map((p) => ({ name: p.name, code: p.code })),
    employees: employees.filter((e) => e.level === 2).map((e) => ({ name: e.name, code: e.code ?? '' })),
  }), [_rawLines, _rawProducts, employees]);

  // â”€â”€ Lookups â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  const getProductName = useCallback(
    (
      pid: string,
      reportType?: ProductionReport['reportType'],
      productNameSnapshot?: string,
    ) => {
      if (reportType === 'component_injection') {
        return rawMaterialOptions.find((m) => m.id === pid)?.name
          || String(productNameSnapshot || '').trim()
          || '—';
      }
      return _rawProducts.find((p) => p.id === pid)?.name
        || String(productNameSnapshot || '').trim()
        || '—';
    },
    [_rawProducts, rawMaterialOptions],
  );
  const getLineName = useCallback(
    (lid: string) => _rawLines.find((l) => l.id === lid)?.name ?? '—',
    [_rawLines]
  );
  const getEmployeeName = useCallback(
    (sid: string) => employees.find((s) => s.id === sid)?.name ?? '—',
    [employees]
  );

  const getUnitsPerCarton = useCallback((productId: string) => {
    const n = Number(_rawProducts.find((p) => p.id === productId)?.unitsPerCarton ?? 0);
    return n > 0 ? n : undefined;
  }, [_rawProducts]);

  const hasValidPackagingReportLine = useMemo(
    () => form.reportType !== 'packaging' || (form.packagingLines || []).some(
      (line) => String(line.productId || '').trim() && effectivePackagingPieces(line, getUnitsPerCarton) > 0,
    ),
    [form.reportType, form.packagingLines, getUnitsPerCarton],
  );

  /** جدول التقارير + التجميع: يطبّق نص البحث على كود التقرير والمنتج والخط والمشرف والكود والكمية… */
  const applyReportSearch = useCallback((source: ProductionReport[]) => {
    const q = factorySearch.trim();
    if (!q) return source;
    return source.filter((r) => {
      const catalog = r.reportType === 'component_injection'
        ? rawMaterialOptions.find((x) => x.id === r.productId)
        : _rawProducts.find((x) => x.id === r.productId);
      return matchesProductionReportSearchQuery(q, [
        r.reportCode,
        r.productId,
        r.productCodeSnapshot,
        r.productNameSnapshot,
        r.notes,
        r.quantityProduced,
        r.workHours,
        getLineName(r.lineId),
        getEmployeeName(r.employeeId),
        getProductName(r.productId, r.reportType, r.productNameSnapshot),
        catalog?.code,
        catalog?.id,
      ]);
    });
  }, [
    factorySearch,
    getLineName,
    getEmployeeName,
    getProductName,
    _rawProducts,
    rawMaterialOptions,
  ]);
  const searchFilteredReports = useMemo(
    () => applyReportSearch(displayedReports),
    [applyReportSearch, displayedReports],
  );

  /** Names for a set of reports; deleted lines/supervisors stay identifiable once the lists are loaded. */
  const getReportNameLookups = useCallback((source: ProductionReport[]) => (
    _rawLines.length > 0 && employees.length > 0
      ? withDeletedNames(source, { getLineName, getEmployeeName })
      : { getLineName, getEmployeeName }
  ), [_rawLines, employees, getLineName, getEmployeeName]);

  const groupedReports = useMemo(() => {
    if (reportGroupBy === 'none') return [];

    const groups = new Map<string, {
      key: string;
      label: string;
      reports: ProductionReport[];
      produced: number;
      waste: number;
    }>();

    searchFilteredReports.forEach((report) => {
      let key = 'unknown';
      let label = 'غير محدد';

      if (reportGroupBy === 'supervisor') {
        const supervisorId = String(report.employeeId || '');
        key = supervisorId || 'supervisor_unknown';
        label = employees.find((s) => s.id === supervisorId)?.name ?? 'بدون مشرف';
      } else if (reportGroupBy === 'line') {
        const lineId = String(report.lineId || '');
        key = lineId || 'line_unknown';
        label = _rawLines.find((line) => line.id === lineId)?.name ?? '—';
      } else if (reportGroupBy === 'product') {
        const productId = String(report.productId || '');
        key = productId || 'product_unknown';
        if (report.reportType === 'component_injection') {
          label = rawMaterialOptions.find((m) => m.id === productId)?.name
            || String(report.productNameSnapshot || '').trim()
            || '—';
        } else {
          label = _rawProducts.find((p) => p.id === productId)?.name
            || String(report.productNameSnapshot || '').trim()
            || '—';
        }
      }

      const current = groups.get(key) || {
        key,
        label,
        reports: [],
        produced: 0,
        waste: 0,
      };
      current.reports.push(report);
      current.produced += Number(report.quantityProduced || 0);
      current.waste += Number(deriveReportWaste(report) || 0);
      groups.set(key, current);
    });

    return Array.from(groups.values()).sort((a, b) => a.label.localeCompare(b.label, 'ar'));
  }, [reportGroupBy, searchFilteredReports, employees, _rawLines, rawMaterialOptions, _rawProducts]);

  const buildFactoryGeneralRows = useCallback((
    source: ProductionReport[],
    costs: Map<string, number>,
  ): FactoryGeneralRow[] => {
    const names = getReportNameLookups(source);
    const grouped = new Map<string, {
      lineId: string;
      supervisorId: string;
      productId: string;
      productNameSnapshot?: string;
      productCodeSnapshot?: string;
      reportType: ProductionReport['reportType'];
      totalProducedQty: number;
      totalProductionWorkers: number;
      totalWorkersCount: number;
      reportsCount: number;
      dates: Set<string>;
      totalCost: number;
    }>();

    source.forEach((report) => {
      const lineId = String(report.lineId || '');
      const supervisorId = String(report.employeeId || '');
      const productId = String(report.productId || '');
      const reportType = resolveReportType(report.reportType);
      const key = `${lineId}__${supervisorId}__${productId}__${reportType}`;
      const current = grouped.get(key) || {
        lineId,
        supervisorId,
        productId,
        productNameSnapshot: report.productNameSnapshot,
        productCodeSnapshot: report.productCodeSnapshot,
        reportType,
        totalProducedQty: 0,
        totalProductionWorkers: 0,
        totalWorkersCount: 0,
        reportsCount: 0,
        dates: new Set<string>(),
        totalCost: 0,
      };

      const produced = Number(report.quantityProduced || 0);
      const productionWorkers = countPresentReportWorkerOutputs(report)
        ?? Number(report.workersProductionCount || report.workersCount || 0);
      const workersCount = Number(report.workersCount || 0);
      const unitCost = report.id ? Number(costs.get(report.id) || 0) : 0;
      current.totalProducedQty += produced;
      current.totalProductionWorkers += productionWorkers;
      current.totalWorkersCount += workersCount;
      current.reportsCount += 1;
      if (report.date) current.dates.add(report.date);
      current.totalCost += produced * unitCost;
      if (!current.productCodeSnapshot && report.productCodeSnapshot) {
        current.productCodeSnapshot = report.productCodeSnapshot;
      }
      grouped.set(key, current);
    });

    const rows = Array.from(grouped.values()).map((row) => {
      const balances = productBalanceByWarehouseBucket.get(row.productId) || {
        decomposed: 0,
        finished: 0,
        finalProduct: 0,
      };
      const unitCost = row.totalProducedQty > 0 ? row.totalCost / row.totalProducedQty : 0;
      return {
        key: `${row.lineId}__${row.supervisorId}__${row.productId}__${row.reportType || 'finished_product'}`,
        lineId: row.lineId,
        supervisorId: row.supervisorId,
        productId: row.productId,
        reportType: row.reportType,
        lineName: names.getLineName(row.lineId),
        supervisorName: names.getEmployeeName(row.supervisorId),
        productName: getProductName(row.productId, row.reportType, row.productNameSnapshot),
        productCodeSnapshot: row.productCodeSnapshot,
        totalProducedQty: row.totalProducedQty,
        productionWorkers: row.totalProductionWorkers,
        avgWorkersPerReport: row.reportsCount > 0 ? row.totalWorkersCount / row.reportsCount : 0,
        totalCost: row.totalCost,
        unitCost,
        totalDays: row.dates.size,
        reportsCount: row.reportsCount,
        decomposedBalance: balances.decomposed,
        finishedBalance: balances.finished,
        finalProductBalance: balances.finalProduct,
      };
    });

    const query = factorySearch.trim();
    const filtered = !query
      ? rows
      : rows.filter((row) =>
          matchesProductionReportSearchQuery(query, [
            row.lineName,
            row.supervisorName,
            row.productName,
            row.productId,
            row.productCodeSnapshot,
          ])
        );

    return filtered;
  }, [
    productBalanceByWarehouseBucket,
    getReportNameLookups,
    getProductName,
    factorySearch,
  ]);
  const factoryGeneralRows = useMemo(
    () => buildFactoryGeneralRows(displayedReports, reportCosts),
    [buildFactoryGeneralRows, displayedReports, reportCosts],
  );

  const sortFactoryGeneralRows = useCallback((source: FactoryGeneralRow[]) => {
    const rows = [...source];
    rows.sort((a, b) => {
      const aVal = a[factorySortKey];
      const bVal = b[factorySortKey];
      let result = 0;
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        result = aVal - bVal;
      } else {
        result = String(aVal ?? '').localeCompare(String(bVal ?? ''), 'ar');
      }
      return factorySortDirection === 'asc' ? result : -result;
    });
    return rows;
  }, [factorySortKey, factorySortDirection]);
  const factoryGeneralSortedRows = useMemo(
    () => sortFactoryGeneralRows(factoryGeneralRows),
    [sortFactoryGeneralRows, factoryGeneralRows],
  );

  const buildFactoryGeneralExportRows = useCallback(
    (rows: FactoryGeneralRow[]) =>
      sortFactoryGeneralRows(rows).map((row) => ({
        'الخط': row.lineName,
        'المشرف': row.supervisorName,
        'الصنف': row.productName,
        'الصنف المحقق': Number(row.totalProducedQty.toFixed(2)),
        'عمال الإنتاج': Number(row.productionWorkers.toFixed(2)),
        'متوسط العمال/تقرير': Number(row.avgWorkersPerReport.toFixed(2)),
        'تكلفة الوحدة': canViewCosts ? Number(row.unitCost.toFixed(2)) : '—',
        'إجمالي التكلفة': canViewCosts ? Number(row.totalCost.toFixed(2)) : '—',
        'إجمالي الأيام': row.totalDays,
        'عدد التقارير': row.reportsCount,
        'رصيد المفكك': Number(row.decomposedBalance.toFixed(2)),
        'رصيد تم الصنع': Number(row.finishedBalance.toFixed(2)),
        'رصيد منتج تام': Number(row.finalProductBalance.toFixed(2)),
      })),
    [sortFactoryGeneralRows, canViewCosts],
  );

  const woMap = useMemo(() => {
    const m = new Map<string, WorkOrder>();
    workOrders.forEach((wo) => { if (wo.id) m.set(wo.id, wo); });
    return m;
  }, [workOrders]);

  const getWorkOrder = useCallback(
    (id: string) => woMap.get(id),
    [woMap]
  );
  const qualityStatusMeta = useCallback((status?: QualityStatus) => {
    const normalized = status ?? 'pending';
    const map: Record<QualityStatus, { label: string; className: string }> = {
      pending: { label: 'قيد المراجعة', className: 'bg-[rgb(var(--color-warning)/0.1)] text-[rgb(var(--color-warning))]' },
      approved: { label: 'معتمد', className: 'bg-[rgb(var(--color-success)/0.1)] text-[rgb(var(--color-success))]' },
      rejected: { label: 'مرفوض', className: 'bg-[rgb(var(--color-danger)/0.1)] text-[rgb(var(--color-danger))]' },
      not_required: { label: 'غير مطلوب', className: 'bg-[var(--color-surface-hover)] text-[var(--color-text)]' },
    };
    return map[normalized];
  }, []);
  const getQualityReportCode = useCallback((workOrder?: WorkOrder, reportCode?: string) => {
    if (workOrder?.qualityReportCode) return workOrder.qualityReportCode;
    if (!workOrder?.qualityStatus && !workOrder?.qualitySummary) return null;
    return reportCode ? `QR-${reportCode}` : 'QR';
  }, []);

  const getProductCategory = useCallback((productId: string) => {
    const product = productByProductId.get(String(productId));
    return product ? resolveProductCategoryLabel(product, productCategories) : '';
  }, [productByProductId, productCategories]);

  const lookups = useMemo(
    () => ({ getLineName, getProductName, getEmployeeName, getWorkOrder, getUnitsPerCarton, getProductCategory }),
    [getLineName, getProductName, getEmployeeName, getWorkOrder, getUnitsPerCarton, getProductCategory]
  );

  // â”€â”€ Bulk print data â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  const printRows = useMemo(
    () => mapReportsToPrintRows(
      searchFilteredReports,
      { ...lookups, ...getReportNameLookups(searchFilteredReports) },
      canViewCosts ? reportCosts : undefined,
    ),
    [searchFilteredReports, lookups, getReportNameLookups, canViewCosts, reportCosts]
  );
  const printTotals = useMemo(() => computePrintTotals(printRows), [printRows]);
  const { printDocument } = usePrintEngine();
  const bulkPrintTitle = viewMode === 'today'
    ? `تقارير إنتاج اليوم — ${getOperationalDateString(reportBehavior.operationalDayStartHour)}`
    : `تقارير الإنتاج — ${startDate} إلى ${endDate}`;

  const buildReportRow = useCallback(
    (report: ProductionReport | typeof emptyForm): ReportPrintRow => {
      const woId = (report as ProductionReport).workOrderId;
      const wo = woId ? woMap.get(woId) : undefined;
      const rid = (report as ProductionReport).id;
      const asSaved = report as ProductionReport;
      const presence = summarizeWorkerPresenceDays((asSaved.workerOutputs ?? []).map((row) => ({
        workerId: row.workerId,
        date: asSaved.date,
        isPresent: row.isPresent,
      })));
      return {
        reportId: rid,
        reportCode: asSaved.reportCode,
        sourceReportType: resolveReportType(asSaved.reportType),
        shift: asSaved.shift,
        date: report.date,
        lineName: getLineName(report.lineId),
        productName: getProductName(report.productId, report.reportType, asSaved.productNameSnapshot),
        employeeName: getEmployeeName(report.employeeId),
        quantityProduced: report.quantityProduced || 0,
        wasteQuantity: deriveReportWaste(asSaved),
        workersCount: report.workersCount || 0,
        workersProductionCount: report.workersProductionCount || 0,
        workersPackagingCount: report.workersPackagingCount || 0,
        workersQualityCount: report.workersQualityCount || 0,
        workersMaintenanceCount: report.workersMaintenanceCount || 0,
        workersExternalCount: report.workersExternalCount || 0,
        presentAssignments: report.presentAssignments ?? presence.presentDays,
        absentAssignments: report.absentAssignments ?? presence.absentDays,
        workHours: report.workHours || 0,
        notes: report.notes,
        costPerUnit: rid && canViewCosts ? reportCosts.get(rid) : undefined,
        workOrderNumber: wo?.workOrderNumber,
        unitsPerCarton: report.productId ? getUnitsPerCarton(report.productId) : undefined,
        packagingPrintLines: buildPackagingPrintLinesFromReport(asSaved, { getProductName, getUnitsPerCarton }),
      };
    },
    [getLineName, getProductName, getEmployeeName, getUnitsPerCarton, woMap, canViewCosts, reportCosts]
  );

  const triggerSinglePrint = useCallback(
    (report: ProductionReport) => {
      const row = buildReportRow(report);
      printDocument({
        documentTitle: row.reportCode || 'تقرير-إنتاج',
        printSettings: printTemplate,
        render: (ref) => (
          <SingleReportPrint ref={ref} report={row} printSettings={printTemplate} />
        ),
      });
    },
    [buildReportRow, printDocument, printTemplate]
  );

  /** Print/PDF/WhatsApp use the loaded preview, so refuse when it is partial or too long to capture. */
  const canOutputPreview = useCallback((maxRows?: number) => {
    if (viewMode !== 'today' && rangeHasMore) {
      toast.error('الفترة أكبر من المعروض على الشاشة، والملف هيطلع ناقص. قلّل نطاق التاريخ أو استخدم تصدير Excel.');
      return false;
    }
    if (maxRows && printRows.length > maxRows) {
      toast.error(`عدد التقارير ${printRows.length}، والحد هنا ${maxRows}. قلّل نطاق التاريخ أو استخدم الطباعة أو تصدير Excel.`);
      return false;
    }
    return true;
  }, [viewMode, rangeHasMore, printRows.length]);

  const triggerBulkPrint = useCallback(() => {
    if (!canOutputPreview()) return;
    printDocument({
      documentTitle: 'تقارير-الإنتاج',
      printSettings: printTemplate,
      render: (ref) => (
        <ProductionReportPrint
          ref={ref}
          title={bulkPrintTitle}
          subtitle={`${printRows.length} تقرير`}
          rows={printRows}
          totals={printTotals}
          printSettings={printTemplate}
        />
      ),
    });
  }, [canOutputPreview, bulkPrintTitle, printDocument, printRows, printTemplate, printTotals]);

  const showShareFeedback = useCallback((result: ShareResult) => {
    const msg = getShareResultFeedbackMessage(result, { downloadEntityLabel: 'التقرير' });
    if (!msg) return;
    setShareToast(msg);
    setTimeout(() => setShareToast(null), 8000);
  }, []);

  const triggerSingleShare = useCallback(
    async (report: ProductionReport) => {
      if (shareWhatsAppLockRef.current) return;
      shareWhatsAppLockRef.current = true;
      const sharingId = getProductionReportShareKey(report);
      setExporting(true);
      setSharingReportId(sharingId);
      const row = buildProductionReportShareRow(report, buildReportRow(report), {
        lineProductConfigs,
        routingVarianceBasisSecondsByProduct,
        routingPlanTargetUnitSecondsByProduct,
        routingProductTargetUnitSecondsByProduct,
      });
      flushSync(() => {
        setShareCardRow(row);
      });
      try {
        if (!shareCardRef.current) {
          toast.error('تعذر تجهيز صورة التقرير للمشاركة. حاول مرة أخرى.');
          return;
        }
        const result = await shareProductionReportCardToWhatsApp({
          node: shareCardRef.current,
          row,
          printSettings: printTemplate,
        });
        showShareFeedback(result);
      } catch (error: unknown) {
        const err = error as { name?: string; message?: string };
        if (err?.name !== 'AbortError') {
          toast.error(
            err?.message === 'capture_timeout'
              ? 'استغرق تجهيز الصورة وقتاً طويلاً. حاول مرة أخرى.'
              : 'تعذر تجهيز صورة التقرير للمشاركة. حاول مرة أخرى.',
          );
        }
      } finally {
        setExporting(false);
        setSharingReportId(null);
        setShareCardRow(null);
        shareWhatsAppLockRef.current = false;
      }
    },
    [
      buildReportRow,
      lineProductConfigs,
      routingVarianceBasisSecondsByProduct,
      routingPlanTargetUnitSecondsByProduct,
      routingProductTargetUnitSecondsByProduct,
      printTemplate,
      showShareFeedback,
    ]
  );

  // â”€â”€ CRUD handlers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  const resetPeriodFilters = useCallback(() => {
    setFactorySearch('');
    setFilterLineId('');
    setFilterReportKind('all');
    setFilterProductCategory('');
    setFilterEmployeeId('');
    setRangeError(null);
    setRangeHasMore(false);
    setRangeCursor(null);
    setRangePage(1);
    rangePageCacheRef.current = [];
  }, []);

  const handleShowToday = () => {
    setViewMode('today');
    setStartDate(getOperationalDateString(reportBehavior.operationalDayStartHour));
    setEndDate(getOperationalDateString(reportBehavior.operationalDayStartHour));
    resetPeriodFilters();
  };

  const handleShowYesterday = async () => {
    const yesterday = getPreviousOperationalDateString(reportBehavior.operationalDayStartHour);
    skipNextRangeFilterEffectRef.current = true;
    resetPeriodFilters();
    setStartDate(yesterday);
    setEndDate(yesterday);
    await fetchReports(yesterday, yesterday);
    setViewMode('range');
  };

  const handleShowWeekly = async () => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - 6);
    const startStr = toDateInputValue(start);
    const endStr = toDateInputValue(end);
    skipNextRangeFilterEffectRef.current = true;
    resetPeriodFilters();
    setStartDate(startStr);
    setEndDate(endStr);
    await fetchReports(startStr, endStr);
    setViewMode('range');
  };

  const handleShowMonthly = async () => {
    const end = new Date();
    const start = new Date(end.getFullYear(), end.getMonth(), 1);
    const startStr = toDateInputValue(start);
    const endStr = toDateInputValue(end);
    skipNextRangeFilterEffectRef.current = true;
    resetPeriodFilters();
    setStartDate(startStr);
    setEndDate(endStr);
    setViewMode('range');
    searchRangeLoadKeyRef.current = buildReportRangeLoadKey({
      startDate: startStr,
      endDate: endStr,
      lineId: '',
      employeeId: myEmployeeId ?? '',
    });
    await loadFullRangeReports(startStr, endStr, { lineId: '', employeeId: '' });
  };

  const openGeneralMonthlyDialog = useCallback(() => {
    const defaultYm =
      viewMode === 'general' && startDate.length >= 7
        ? startDate.slice(0, 7)
        : getMonthInputValueFromDate(new Date());
    setGeneralMonthlyPickerValue(defaultYm);
    setGeneralMonthlyReportKind(viewMode === 'general' ? filterReportKind : 'all');
    setGeneralMonthlyDialogOpen(true);
  }, [viewMode, startDate, filterReportKind]);

  const applyGeneralMonthlyForMonth = useCallback(
    async (ym: string, reportKind: ReportKindFilter = generalMonthlyReportKind) => {
      const range = getDateRangeForCalendarMonth(ym);
      if (!range) {
        toast.error('لا يمكن اختيار شهر مستقبلي.');
        return;
      }
      // Batch view/filter updates before await so the filter effect consumes the skip once.
      skipNextRangeFilterEffectRef.current = true;
      setFilterLineId('');
      setFilterReportKind(reportKind);
      setFilterProductCategory('');
      setFilterEmployeeId('');
      setStartDate(range.startStr);
      setEndDate(range.endStr);
      setViewMode('general');
      setGeneralMonthlyPickerValue(ym);
      setGeneralMonthlyReportKind(reportKind);
      setGeneralMonthlyDialogOpen(false);
      // Pass empty line/employee filters explicitly — setState above is not yet visible here.
      await loadFullRangeReports(range.startStr, range.endStr, { lineId: '', employeeId: '' });
    },
    [loadFullRangeReports, generalMonthlyReportKind],
  );

  const prevViewModeRef = useRef(viewMode);
  useEffect(() => {
    const enteredGeneral = prevViewModeRef.current !== 'general' && viewMode === 'general';
    prevViewModeRef.current = viewMode;
    if (!enteredGeneral || startDate.length < 7) return;
    setGeneralMonthlyPickerValue(startDate.slice(0, 7));
    setGeneralMonthlyReportKind(filterReportKind);
  }, [viewMode, startDate, filterReportKind]);

  const handleBackToReports = () => {
    setViewMode('range');
  };

  const reportPeriod = useMemo(() => {
    const todayValue = getOperationalDateString(reportBehavior.operationalDayStartHour);
    if (viewMode === 'today') return 'today';
    if (viewMode === 'general') return 'all';
    if (startDate === endDate && startDate !== todayValue) return 'yesterday';
    if (endDate === todayValue) {
      const now = new Date();
      const monthlyStart = toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1));
      if (startDate === monthlyStart) return 'month';
      const weeklyStartDate = new Date();
      weeklyStartDate.setDate(weeklyStartDate.getDate() - 6);
      if (startDate === toDateInputValue(weeklyStartDate)) return 'week';
    }
    return 'all';
  }, [viewMode, startDate, endDate, reportBehavior.operationalDayStartHour]);
  const handleLoadMoreRange = async () => {
    if (viewMode !== 'range' || rangeLoading || !rangeHasMore) return;
    const cached = rangePageCacheRef.current[rangePage];
    if (cached) {
      useAppStore.setState({ productionReports: cached.items });
      setRangePage((value) => value + 1);
      setRangeCursor(cached.nextCursor);
      setRangeHasMore(cached.hasMore);
      return;
    }
    await loadRangeReports(startDate, endDate, true);
  };

  const handlePreviousRange = () => {
    if (viewMode !== 'range' || rangeLoading || rangePage <= 1) return;
    const previous = rangePageCacheRef.current[rangePage - 2];
    if (!previous) return;
    useAppStore.setState({ productionReports: previous.items });
    setRangePage((value) => value - 1);
    setRangeCursor(previous.nextCursor);
    setRangeHasMore(previous.hasMore);
  };

  useEffect(() => {
    const rangeKey = buildReportRangeLoadKey({
      startDate,
      endDate,
      lineId: filterLineId,
      employeeId: myEmployeeId ?? filterEmployeeId,
    });
    if (!shouldLoadFullRangeForClientSearch({
      viewMode,
      query: factorySearch,
      hasMore: rangeHasMore,
      loading: rangeLoading,
      alreadyLoadedKey: searchRangeLoadKeyRef.current,
      rangeKey,
    })) {
      return;
    }
    searchRangeLoadKeyRef.current = rangeKey;
    void loadFullRangeReports(startDate, endDate);
  }, [
    viewMode,
    factorySearch,
    rangeHasMore,
    rangeLoading,
    startDate,
    endDate,
    filterLineId,
    filterEmployeeId,
    myEmployeeId,
    loadFullRangeReports,
  ]);

  const reportsFilterBar = (
    <SmartFilterBar
      pageId="production-reports"
      searchPlaceholder="ابحث: كود التقرير، كود/اسم المنتج، الخط، المشرف، الكمية، الساعات…"
      searchValue={factorySearch}
      onSearchChange={setFactorySearch}
      periods={[
        { label: 'اليوم', value: 'today' },
        { label: 'أمس', value: 'yesterday' },
        { label: 'أسبوعي', value: 'week' },
        { label: 'شهري', value: 'month' },
        { label: 'الكل', value: 'all' },
      ]}
      activePeriod={reportPeriod}
      onPeriodChange={(value) => {
        if (value === 'today') void handleShowToday();
        if (value === 'yesterday') void handleShowYesterday();
        if (value === 'week') void handleShowWeekly();
        if (value === 'month') void handleShowMonthly();
        if (value === 'all') openGeneralMonthlyDialog();
      }}
      quickFilters={[
        {
          key: 'lineId',
          placeholder: 'كل الخطوط',
          options: _rawLines.map((line) => ({
            value: line.id || '',
            label: line.isPackagingLine ? `${line.name} (تغليف)` : line.name,
          })),
          width: 'w-[160px]',
        },
        {
          key: 'reportKind',
          placeholder: 'إنتاج',
          options: [
            { value: 'packaging', label: 'تغليف' },
            { value: 'injection', label: 'حقن' },
            { value: 'every', label: 'كله' },
          ],
          width: 'w-[150px]',
        },
      ]}
      quickFilterValues={{
        lineId: filterLineId || 'all',
        reportKind: filterReportKind === 'production' ? 'all' : filterReportKind === 'all' ? 'every' : filterReportKind,
      }}
      onQuickFilterChange={(key, value) => {
        if (key === 'lineId') setFilterLineId(value === 'all' ? '' : value);
        if (key === 'reportKind') {
          if (value === 'all') setFilterReportKind('production');
          else if (value === 'every') setFilterReportKind('all');
          else if (value === 'packaging') setFilterReportKind('packaging');
          else if (value === 'injection') setFilterReportKind('injection');
        }
      }}
      advancedFilters={[
        {
          key: 'category',
          label: 'الفئة',
          placeholder: 'كل الفئات',
          options: productCategoryOptions.map((category) => ({
            value: category.value,
            label: `${category.label} (${categoryUsageCount.get(category.value) || 0})`,
          })),
          width: 'w-[170px]',
        },
        ...(!myEmployeeId
          ? [{
            key: 'employeeId',
            label: 'المشرف',
            placeholder: 'كل المشرفين',
            options: employees.filter((employee) => employee.level === 2).map((employee) => ({
              value: employee.id || '',
              label: employee.name,
            })),
            width: 'w-[170px]',
          }]
          : []),
        {
          key: 'groupBy',
          label: 'تجميع',
          placeholder: 'بدون تجميع',
          options: [
            { value: 'supervisor', label: 'تجميع بالمشرف' },
            { value: 'line', label: 'تجميع بالخط' },
            { value: 'product', label: 'تجميع بالمنتج' },
          ],
        },
        { key: 'dateFrom', label: 'من تاريخ', placeholder: '', options: [], type: 'date', width: 'w-[150px]' },
        { key: 'dateTo', label: 'إلى تاريخ', placeholder: '', options: [], type: 'date', width: 'w-[150px]' },
      ]}
      advancedFilterValues={{
        category: filterProductCategory || 'all',
        employeeId: filterEmployeeId || 'all',
        groupBy: reportGroupBy === 'none' ? 'all' : reportGroupBy,
        dateFrom: startDate,
        dateTo: endDate,
      }}
      onAdvancedFilterChange={(key, value) => {
        if (key === 'category') setFilterProductCategory(value === 'all' ? '' : value);
        if (key === 'employeeId') setFilterEmployeeId(value === 'all' ? '' : value);
        if (key === 'groupBy') setReportGroupBy(value === 'all' ? 'none' : (value as ReportGroupBy));
        if (key === 'dateFrom') {
          setStartDate(value);
          setViewMode('range');
        }
        if (key === 'dateTo') {
          setEndDate(value);
          setViewMode('range');
        }
      }}
      className="mb-0 border-0 rounded-none"
    />
  );

  const openEdit = (report: ProductionReport) => {
    const rt = resolveReportType(report.reportType);
    const canOpenEdit = reportsUpdateEnabled && (
      can('reports.edit') || (rt === 'packaging' && can('reports.packaging.create'))
    );
    if (!canOpenEdit) {
      setSaveToastType('error');
      setSaveToast('غير مصرح لك بتعديل التقارير');
      setTimeout(() => setSaveToast(null), 3000);
      return;
    }
    const inventoryState = report as ProductionReport & {
      inventoryAppliedAt?: unknown;
      inventoryPostingState?: string;
    };
    const hasAppliedInventory = Boolean(inventoryState.inventoryAppliedAt)
      || ['applying', 'applied', 'reversing'].includes(String(inventoryState.inventoryPostingState || ''));
    setEditId(report.id!);
    setLaborOnlyEdit(rt === 'finished_product' && hasAppliedInventory);
    setSaveToast(null);
    const editLineName = _rawLines.find((line) => line.id === report.lineId)?.name ?? report.lineId;
    const editProductName = _rawProducts.find((product) => product.id === report.productId)?.name ?? report.productId;
    const normalizedWorkerOutputs = normalizeReportWorkerOutputs(
      Array.isArray(report.workerOutputs) ? report.workerOutputs : [],
      report.lineId,
      report.productId,
      { lineName: editLineName, productName: editProductName },
    );
    const savedDetailedWorkersTotal =
      Number(report.workersProductionCount || 0)
      + Number(report.workersPackagingCount || 0)
      + Number(report.workersQualityCount || 0)
      + Number(report.workersMaintenanceCount || 0)
      + Number(report.workersExternalCount || 0);
    const presentWorkerOutputCount = normalizedWorkerOutputs.length > 0
      ? normalizedWorkerOutputs.reduce((sum, row) => (row.isPresent === false ? sum : sum + 1), 0)
      : null;
    const fallbackProductionWorkersCount = rt === 'finished_product' && savedDetailedWorkersTotal <= 0
      ? (presentWorkerOutputCount ?? Number(report.workersCount || 0))
      : Number(report.workersProductionCount || 0);
    setForm({
      reportType: rt,
      employeeId: report.employeeId,
      productId: report.productId,
      lineId: report.lineId,
      workOrderId: report.workOrderId ?? '',
      date: report.date,
      shift: rt === 'component_injection'
        ? normalizeInjectionShift(report.shift)
        : '',
      quantityProduced: report.quantityProduced,
      workersCount: report.workersCount,
      workersProductionCount: fallbackProductionWorkersCount,
      workersPackagingCount: report.workersPackagingCount || 0,
      workersQualityCount: report.workersQualityCount || 0,
      workersMaintenanceCount: report.workersMaintenanceCount || 0,
      workersExternalCount: report.workersExternalCount || 0,
      presentAssignments: report.presentAssignments || 0,
      absentAssignments: report.absentAssignments || 0,
      workHours: report.workHours,
      notes: report.notes ?? '',
      componentScrapItems: Array.isArray(report.componentScrapItems) ? report.componentScrapItems : [],
      packagingLines: rt === 'packaging' && Array.isArray(report.packagingLines) && report.packagingLines.length > 0
        ? report.packagingLines.map((l) => {
          const pid = String(l.productId || '').trim();
          const q = Math.max(0, Number(l.quantityPieces || 0));
          const upc = Math.floor(Number(_rawProducts.find((p) => p.id === pid)?.unitsPerCarton ?? 0));
          if (upc > 0) {
            return {
              productId: pid,
              quantityPieces: q,
              quantityCartons: Math.floor(q / upc),
              remainderPieces: q % upc,
            };
          }
          return { productId: pid, quantityPieces: q };
        })
        : rt === 'packaging'
          ? (() => {
            const pid = String(report.productId || '').trim();
            const q = Number(report.quantityProduced || 0);
            const upc = Math.floor(Number(_rawProducts.find((p) => p.id === pid)?.unitsPerCarton ?? 0));
            if (upc > 0) {
              return [{
                productId: pid,
                quantityPieces: q,
                quantityCartons: Math.floor(q / upc),
                remainderPieces: q % upc,
              }];
            }
            return [{ productId: pid, quantityPieces: q }];
          })()
          : [],
      workerOutputs: normalizedWorkerOutputs,
    });
    // Pre-seed the worker-outputs context so the reset effect does not wipe the
    // saved per-worker production when the edit modal first opens.
    const editProduct = _rawProducts.find((p) => p.id === report.productId) ?? null;
    const editAssemblyMode = getProductAssemblyMode(editProduct);
    const editPlanDailyTarget = Math.max(0, Number(
      productionPlans.find(
        (p) => p.lineId === report.lineId
          && p.productId === report.productId
          && (p.status === 'in_progress' || p.status === 'planned'),
      )?.avgDailyTarget || 0,
    ));
    const editWorkerOutputsEnabled = rt === 'finished_product' && (
      (editAssemblyMode === 'individual'
        && hasLineSpecificWorkerTarget(lineProductConfigs, report.lineId, report.productId))
      || (editAssemblyMode === 'team' && editPlanDailyTarget > 0)
    );
    lastFormWorkerOutputsContextRef.current = `${rt}|${report.productId}|${report.lineId}|${report.date}|${editAssemblyMode}|${editWorkerOutputsEnabled}`;
    setShowModal(true);
  };

  const totalComponentScrapQty = useMemo(
    () => (form.componentScrapItems || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    [form.componentScrapItems],
  );

  const injectionLineIds = useMemo(
    () => {
      const ids = new Set<string>();
      _rawLines.forEach((line) => {
        if (line.id && line.status === ProductionLineStatus.INJECTION) ids.add(line.id);
      });
      lineStatuses.forEach((status) => {
        if (status.isInjectionLine && status.lineId) ids.add(status.lineId);
      });
      return ids;
    },
    [_rawLines, lineStatuses],
  );

  const selectableLines = useMemo(() => {
    const base = shouldRestrictSupervisorLines
      ? _rawLines.filter((line) => line.id && assignedLineIds.has(String(line.id)))
      : _rawLines;
    if (form.reportType === 'component_injection') {
      return base.filter((line) => line.id && injectionLineIds.has(line.id));
    }
    if (form.reportType === 'packaging') {
      return reportBehavior.restrictPackagingReportsToPackagingLines
        ? base.filter((line) => line.id && line.isPackagingLine)
        : base;
    }
    return base;
  }, [form.reportType, _rawLines, injectionLineIds, shouldRestrictSupervisorLines, assignedLineIds, reportBehavior.restrictPackagingReportsToPackagingLines]);

  const selectableProducts = useMemo(
    () => (
      form.reportType === 'component_injection'
        ? injectionRawMaterialOptions.map((m) => ({
            value: m.id,
            label: m.code ? `${m.name} (${m.code})` : m.name,
            name: m.name,
            code: m.code,
            barcode: (m as { barcode?: string }).barcode,
            stockItemType: 'material' as const,
          }))
        : filterProductionProducts(_rawProducts).map((p) => ({
            value: p.id!,
            label: p.code ? `${p.name} (${p.code})` : p.name,
            name: p.name,
            code: p.code,
            barcode: p.barcode,
            stockItemType: 'finished_good' as const,
          }))
    ),
    [form.reportType, injectionRawMaterialOptions, _rawProducts],
  );

  const selectableProductPicker = useMemo(
    () => buildCodeVoucherPicker(selectableProducts),
    [selectableProducts],
  );

  useEffect(() => {
    if (form.reportType !== 'component_injection') return;
    if (form.lineId && !injectionLineIds.has(form.lineId)) {
      setForm((prev) => ({ ...prev, lineId: '', workOrderId: '' }));
    }
  }, [form.reportType, form.lineId, injectionLineIds]);

  useEffect(() => {
    if (form.reportType !== 'packaging') return;
    if (form.lineId && !_rawLines.some((l) => l.id === form.lineId && l.isPackagingLine)) {
      setForm((prev) => ({ ...prev, lineId: '', workOrderId: '' }));
    }
  }, [form.reportType, form.lineId, _rawLines]);

  useEffect(() => {
    if (!showModal || form.reportType !== 'packaging') return;
    const valid = Boolean(form.lineId) && selectableLines.some((l) => l.id === form.lineId);
    if (valid) return;
    if (selectableLines.length !== 1) return;
    const only = selectableLines[0];
    if (!only?.id) return;
    setForm((prev) => ({ ...prev, lineId: only.id! }));
  }, [showModal, form.reportType, form.lineId, selectableLines]);

  useEffect(() => {
    if (form.reportType !== 'component_injection' || !form.productId) return;
    const isAllowed = injectionRawMaterialOptions.some((item) => item.id === form.productId);
    if (isAllowed) return;
    setForm((prev) => ({ ...prev, productId: '', workOrderId: '' }));
  }, [form.reportType, form.productId, injectionRawMaterialOptions]);

  useEffect(() => {
    if (!showModal || !shouldRestrictSupervisorLines || !form.lineId) return;
    const isAllowed = selectableLines.some((line) => line.id === form.lineId);
    if (isAllowed) return;
    setForm((prev) => ({ ...prev, lineId: '', workOrderId: '' }));
  }, [showModal, shouldRestrictSupervisorLines, form.lineId, selectableLines]);

  const hasDuplicateLineSupervisorReport = useCallback(
    async (
      payload: Pick<typeof emptyForm, 'date' | 'lineId' | 'employeeId' | 'productId' | 'workOrderId' | 'reportType' | 'shift'>,
      excludeReportId?: string | null,
    ) => {
      if (resolveReportType(payload.reportType) === 'packaging') return false;
      const reportType = resolveReportType(payload.reportType);
      return reportService.hasConflictingUniqueKey(
        {
          date: payload.date,
          lineId: payload.lineId,
          employeeId: payload.employeeId,
          productId: payload.productId,
          workOrderId: payload.workOrderId,
          reportType,
          shift: reportType === 'component_injection' && isInjectionShiftSelected(payload.shift)
            ? payload.shift
            : undefined,
        },
        excludeReportId,
      );
    },
    [],
  );

  const handleSave = async (printAfterSave = false) => {
    const requiresWorkers = form.reportType !== 'component_injection';
    const packagingLaborOptional =
      reportBehavior.allowPackagingLaborOptional
      && (
        form.reportType === 'packaging'
        || (form.reportType === 'finished_product' && isPackagingLineForm)
      );
    const workersRequired = reportBehavior.requireLaborForFinishedReports && requiresWorkers && effectiveFormWorkersCount <= 0 && !packagingLaborOptional;
    const packagingLinesValid = (form.packagingLines || []).filter(
      (l) => String(l.productId || '').trim() && effectivePackagingPieces(l, getUnitsPerCarton) > 0,
    );
    const missingFieldsMessage = describeMissingReportSaveFields({
      missingLine: !form.lineId,
      missingEmployee: !form.employeeId,
      missingProduct: form.reportType !== 'packaging' && !form.productId,
      packagingLinesMissing: form.reportType === 'packaging' && packagingLinesValid.length === 0,
      missingQuantity: reportBehavior.requirePositiveQuantityOnReports && form.reportType !== 'packaging' && !effectiveFormQuantityProduced,
      missingHours: reportBehavior.requireWorkHoursOnReports && !form.workHours,
      missingLabor: workersRequired,
      missingShift: form.reportType === 'component_injection' && reportBehavior.requireInjectionShift && !isInjectionShiftSelected(form.shift),
    });
    if (missingFieldsMessage) {
      setSaveToastType('error');
      setSaveToast(missingFieldsMessage);
      return;
    }
    const selectedWorkOrder = String(form.workOrderId || '').trim()
      ? workOrders.find((row) => row.id === form.workOrderId) ?? null
      : null;
    if (selectedWorkOrder) {
      const mismatch = describeSelectedWorkOrderMismatch({
        workOrderSupervisorId: selectedWorkOrder.supervisorId,
        workOrderLineId: selectedWorkOrder.lineId,
        workOrderProductId: selectedWorkOrder.productId,
        employeeId: form.employeeId,
        lineId: form.lineId,
        productId: form.reportType === 'packaging'
          ? packagingLinesValid[0]?.productId || form.productId
          : form.productId,
      });
      if (mismatch) {
        setSaveToastType('error');
        setSaveToast(mismatch);
        return;
      }
    }
    if (forcePackagingOnly && form.reportType !== 'packaging') {
      setSaveToastType('error');
      setSaveToast('هذا المستخدم مخصص لتقارير التغليف فقط');
      setTimeout(() => setSaveToast(null), 3500);
      return;
    }
    if (form.reportType === 'packaging' && !canCreatePackagingReports) {
      setSaveToastType('error');
      setSaveToast('غير مصرح بإنشاء أو تعديل تقرير تغليف');
      setTimeout(() => setSaveToast(null), 3500);
      return;
    }
    if (form.reportType === 'finished_product' && forceInjectionOnly) {
      setSaveToastType('error');
      setSaveToast('هذا المستخدم مخصص لتقارير الحقن فقط');
      setTimeout(() => setSaveToast(null), 3500);
      return;
    }
    if (form.reportType === 'component_injection' && !canManageComponentInjectionReports) {
      setSaveToastType('error');
      setSaveToast('غير مصرح بإنشاء أو تعديل تقرير مكون الحقن');
      setTimeout(() => setSaveToast(null), 3500);
      return;
    }
    /** ربط التوريد التلقائي عند الإنشاء يُنفَّذ داخل createReport؛ هنا فقط عند تعديل تقرير لتحديث/إزالة الربط */
    let autoSupplyCycleId: string | null = null;
    const linkProductIdForSupply = form.reportType === 'packaging' && packagingLinesValid[0]
      ? packagingLinesValid[0].productId
      : form.productId;
    if (editId) {
      try {
        autoSupplyCycleId = await supplyCycleService.findAutoLinkForReport({
          productId: linkProductIdForSupply,
          date: form.date,
          reportType: effectivePlanReportType(resolveReportType(form.reportType)),
        });
      } catch {
        autoSupplyCycleId = null;
      }
    }

    const reportWorkerOutputs = normalizeReportWorkerOutputs(
      form.workerOutputs || [],
      form.lineId,
      form.productId,
    );
    const appliedWorkerOutputs = formWorkerOutputsEnabled ? reportWorkerOutputs : [];
    const workerOutputPresence = summarizeWorkerPresenceDays(appliedWorkerOutputs.map((row) => ({
      workerId: row.workerId,
      date: form.date,
      isPresent: row.isPresent,
    })));
    const hasAppliedWorkerOutputRows = appliedWorkerOutputs.length > 0;

    const payload = {
      ...form,
      ...(form.reportType === 'packaging' && packagingLinesValid.length > 0
        ? {
          packagingLines: packagingLinesValid,
          productId: packagingLinesValid[0].productId,
          quantityProduced: packagingLinesValid.reduce(
            (s, l) => s + effectivePackagingPieces(l, getUnitsPerCarton),
            0,
          ),
        }
        : form.reportType === 'packaging'
          ? { packagingLines: [] as PackagingReportLine[] }
          : formQuantityDerivedFromWorkerOutputs
            ? { quantityProduced: effectiveFormQuantityProduced }
            : {}),
      ...(resolveReportType(form.reportType) === 'component_injection' && isInjectionShiftSelected(form.shift)
        ? { shift: form.shift }
        : { shift: undefined }),
      workersCount: effectiveFormWorkersCount,
      presentAssignments: hasAppliedWorkerOutputRows
        ? workerOutputPresence.presentDays
        : form.presentAssignments || effectiveFormWorkersCount,
      absentAssignments: hasAppliedWorkerOutputRows
        ? workerOutputPresence.absentDays
        : form.absentAssignments || 0,
      assemblyModeSnapshot: formAssemblyMode,
      workerTargetsApplied: formWorkerOutputsEnabled,
      workerTargetSource: formIndividualWorkerOutputsEnabled ? 'line_product' : 'none',
      laborAssignmentSource: effectiveFormWorkersCount > 0 || hasAppliedWorkerOutputRows
        ? 'line_worker_assignments'
        : 'none',
    } as Omit<ProductionReport, 'id' | 'createdAt'> & { supplyCycleId?: string };
    payload.workerOutputs = appliedWorkerOutputs.filter((row) => row.productId === payload.productId && row.lineId === payload.lineId);
    if (editId) {
      payload.supplyCycleId = autoSupplyCycleId || '';
    }
    // Duplicate check only on edit — create path relies on createReport inside the queue.
    if (editId && reportBehavior.preventDuplicateReports) {
      const duplicated = await hasDuplicateLineSupervisorReport(
        {
          date: payload.date,
          lineId: payload.lineId,
          employeeId: payload.employeeId,
          productId: payload.productId,
          workOrderId: payload.workOrderId || '',
          reportType: resolveReportType(payload.reportType),
          shift: resolveReportType(payload.reportType) === 'component_injection' && isInjectionShiftSelected(payload.shift)
            ? payload.shift
            : '',
        },
        editId,
      );
      if (duplicated) {
        setSaveToastType('error');
        setSaveToast(
          resolveReportType(payload.reportType) === 'component_injection'
            ? 'هذا التقرير مسجل من قبل لنفس اليوم والخط والمكون والوردية'
            : 'هذا التقرير مسجل من قبل لنفس اليوم والخط والمشرف',
        );
        return;
      }
    }
    if (
      productionWorkerSettings.performance.productionWorkerOutputMustMatchReportQty
      && form.reportType === 'finished_product'
      && formIndividualWorkerOutputsEnabled
      && !formQuantityDerivedFromWorkerOutputs
      && form.quantityProduced > 0
      && (form.workerOutputs || []).length > 0
      && formWorkerOutputTotal !== Number(form.quantityProduced)
    ) {
      setSaveToastType('error');
      setSaveToast('مجموع إنتاج العمال يجب أن يطابق كمية التقرير');
      return;
    }
    setSaving(true);
    setSaveToastType('success');

    if (editId) {
      try {
        const updatePayload: Partial<ProductionReport> = laborOnlyEdit
          ? {
            workersCount: effectiveFormWorkersCount,
            workersProductionCount: Number(form.workersProductionCount || 0),
            workersPackagingCount: Number(form.workersPackagingCount || 0),
            workersQualityCount: Number(form.workersQualityCount || 0),
            workersMaintenanceCount: Number(form.workersMaintenanceCount || 0),
            workersExternalCount: Number(form.workersExternalCount || 0),
            workHours: Number(form.workHours || 0),
          }
          : payload;
        await updateReport(editId, updatePayload, { path: PRODUCTION_REPORT_UPDATE_PATHS.reportsPage });
        setSaving(false);
        setSaveToastType('success');
        setSaveToast('تم حفظ التعديلات بنجاح');
        if (printAfterSave && can('print')) {
          await triggerSinglePrint({ ...payload, id: editId });
        }
      } catch (error) {
        setSaving(false);
        setSaveToastType('error');
        setSaveToast((error as Error)?.message || 'تعذر حفظ التعديلات');
      }
    } else {
      const queued = queueReportCreate(payload, { path: PRODUCTION_REPORT_CREATE_PATHS.reportsPage });
      showAppToast('loading', REPORT_SAVE_PENDING_MESSAGE, { id: REPORT_SAVE_TOAST_ID });
      void queued.completion.then(async (createdId) => {
        if (!createdId) {
          setSaving(false);
          showAppToast(
            'error',
            getReportDuplicateMessage(useAppStore.getState().error || saveErrorFromStore, 'تعذر حفظ التقرير'),
            { id: REPORT_SAVE_TOAST_ID, duration: SAVE_ERROR_TOAST_DURATION_MS },
          );
          return;
        }
        setForm({
          ...emptyForm,
          reportType: resolveReportType(form.reportType),
          date: form.date,
          lineId: form.lineId,
          packagingLines: form.reportType === 'packaging' ? [newEmptyPackagingLine()] : [],
        });
        setShowModal(false);
        setEditId(null);
        setLaborOnlyEdit(false);
        setSaving(false);
        showAppToast('success', REPORT_SAVE_SUCCESS_MESSAGE, { id: REPORT_SAVE_TOAST_ID });
        if (printAfterSave && can('print')) {
          await triggerSinglePrint({
            ...payload,
            id: createdId,
          });
        }
      }).catch((error) => {
        setSaving(false);
        showAppToast(
          'error',
          getReportDuplicateMessage(error, 'تعذر حفظ التقرير'),
          { id: REPORT_SAVE_TOAST_ID, duration: SAVE_ERROR_TOAST_DURATION_MS },
        );
      });
    }
  };

  const handleDelete = async (id: string) => {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await deleteReport(id, { path: PRODUCTION_REPORT_DELETE_PATHS.reportsPage });
      showAppToast('success', 'تم حذف التقرير بنجاح');
      setDeleteConfirmId(null);
    } catch (error: any) {
      const message = error?.message || 'تعذر حذف التقرير الآن.';
      showAppToast('error', message, { duration: 5000 });
      setDeleteError(message);
      // Keep confirmation open so user can re-try after resolving dependency issue.
    } finally {
      setDeleteBusy(false);
    }
  };

  const requestDeleteReport = useCallback((report: ProductionReport) => {
    const reportId = (report.id || '').trim();
    if (!reportId) {
      const code = report.reportCode || 'بدون كود';
      setSaveToastType('error');
      setSaveToast(`تعذر حذف السند ${code}: معرف التقرير غير متوفر.`);
      setTimeout(() => setSaveToast(null), 5000);
      return;
    }
    setDeleteError(null);
    setDeleteConfirmId(reportId);
  }, []);

  const handleReapplyReportInventory = useCallback(async (report: ProductionReport) => {
    const reportId = String(report.id || '').trim();
    if (!reportId) {
      setSaveToastType('error');
      setSaveToast('معرف التقرير غير متوفر.');
      return;
    }
    if (!can('inventory.transactions.create')) {
      setSaveToastType('error');
      setSaveToast('غير مصرح لك بإنشاء حركات مخزون.');
      return;
    }
    const confirmed = window.confirm(
      'سيتم إعادة ترحيل هذا التقرير على المخزون: خصم المكونات وتسجيل دخول/تحويل المنتج حسب إعدادات المخزون. هل تريد المتابعة؟',
    );
    if (!confirmed) return;

    setReapplyingReportInventoryId(reportId);
    try {
      await reapplyReportInventory(reportId);
      setSaveToastType('success');
      setSaveToast('تم ترحيل مخزون التقرير بنجاح.');
      setSelectedReportDrawer(null);
    } catch (error: any) {
      setSaveToastType('error');
      setSaveToast(error?.message || 'تعذر إعادة ترحيل مخزون التقرير.');
    } finally {
      setReapplyingReportInventoryId(null);
    }
  }, [can, reapplyReportInventory, setSaveToast, setSaveToastType]);

  const handleViewWorkers = async (report: ProductionReport) => {
    const { lineId, date, productId } = report;
    const assignmentSourceDate = report.id ? date : getTodayDateString();
    setViewWorkersLoading(true);
    setViewWorkersError(null);
    setViewWorkersPickerId('');
    setViewWorkersEmployeeOutputs(new Map());
    setViewWorkersData({
      lineId,
      date,
      productId,
      workerOutputs: normalizeReportWorkerOutputs(
        report.workerOutputs || [],
        lineId,
        productId || '',
        {
          lineName: getLineName(lineId),
          productName: getProductName(productId, report.reportType, report.productNameSnapshot),
        },
      ),
      workers: [],
      report: {
        id: report.id,
        workersCount: report.workersCount || 0,
        workersProductionCount: report.workersProductionCount || 0,
        workersPackagingCount: report.workersPackagingCount || 0,
        workersQualityCount: report.workersQualityCount || 0,
        workersMaintenanceCount: report.workersMaintenanceCount || 0,
        workersExternalCount: report.workersExternalCount || 0,
        workHours: report.workHours || 0,
      },
    });
    try {
      const reportWorkers = await loadWorkersForReportDate(lineId, date, assignmentSourceDate);
      setViewWorkersData((prev) => (
        prev
          ? { ...prev, lineId, date, workers: reportWorkers }
          : null
      ));
    } catch {
      setViewWorkersData(null);
    } finally {
      setViewWorkersLoading(false);
    }
  };

  const refreshWorkersForLineDate = useCallback(async (lineId: string, date: string) => {
    const assignmentSourceDate = showModal && !editId ? getTodayDateString() : date;
    const workers = await loadWorkersForReportDate(lineId, date, assignmentSourceDate);
    setViewWorkersData((prev) => (
      prev
        ? { ...prev, lineId, date, workers }
        : { lineId, date, workers }
    ));
    if (showModal && form.lineId === lineId && form.date === date) {
      setFormLineWorkers(workers);
    }
  }, [showModal, editId, form.lineId, form.date, loadWorkersForReportDate]);

  const addWorkerToLineDate = useCallback(async () => {
    if (!viewWorkersData || !viewWorkersPickerId) return;
    const selected = _rawEmployees.find((e) => e.id === viewWorkersPickerId);
    if (!selected) return;

    setViewWorkersBusy(true);
    setViewWorkersError(null);
    try {
      const dayAssignments = await lineAssignmentService.getByDate(viewWorkersData.date);
      const onSameLine = dayAssignments.find(
        (a) => a.employeeId === selected.id && a.lineId === viewWorkersData.lineId,
      );
      if (onSameLine) {
        setViewWorkersError('العامل مسجل بالفعل على هذا الخط في نفس اليوم.');
        return;
      }
      const onOtherLine = dayAssignments.find(
        (a) => a.employeeId === selected.id && a.lineId !== viewWorkersData.lineId,
      );
      if (onOtherLine) {
        setViewWorkersError(`العامل مسجل على خط آخر في نفس اليوم (${getLineName(onOtherLine.lineId)}).`);
        return;
      }

      await lineAssignmentService.create({
        lineId: viewWorkersData.lineId,
        employeeId: selected.id!,
        employeeCode: selected.code || '',
        employeeName: selected.name,
        date: viewWorkersData.date,
        assignedBy: uid || '',
      }, { path: DAILY_WORKER_ASSIGNMENT_PATHS.reportsWorkersModal });
      setViewWorkersPickerId('');
      await refreshWorkersForLineDate(viewWorkersData.lineId, viewWorkersData.date);
    } catch {
      setViewWorkersError('تعذر إضافة العامل الآن. حاول مرة أخرى.');
    } finally {
      setViewWorkersBusy(false);
    }
  }, [viewWorkersData, viewWorkersPickerId, _rawEmployees, getLineName, uid, refreshWorkersForLineDate]);

  const removeWorkerFromLineDate = useCallback(async (assignmentId?: string) => {
    if (!viewWorkersData || !assignmentId) return;
    setViewWorkersBusy(true);
    setViewWorkersError(null);
    try {
      await lineAssignmentService.delete(
        assignmentId,
        { path: DAILY_WORKER_ASSIGNMENT_PATHS.reportsWorkersModal },
      );
      await refreshWorkersForLineDate(viewWorkersData.lineId, viewWorkersData.date);
    } catch {
      setViewWorkersError('تعذر حذف العامل الآن. حاول مرة أخرى.');
    } finally {
      setViewWorkersBusy(false);
    }
  }, [viewWorkersData, refreshWorkersForLineDate]);

  useEffect(() => {
    if (!viewWorkersData) {
      setViewWorkersEmployeeOutputs(new Map());
      return;
    }

    let cancelled = false;
    void (async () => {
      const outputs = viewWorkersData.workerOutputs || [];
      if (outputs.length === 0) {
        if (!cancelled) setViewWorkersEmployeeOutputs(new Map());
        return;
      }

      const productionWorkers = await productionWorkerService.getAll();
      if (cancelled) return;

      const byWorkerId = new Map(outputs.map((row) => [row.workerId, row]));
      const byEmployeeId = new Map<string, ProductionReportWorkerOutput>();

      for (const worker of productionWorkers) {
        if (!worker.employeeId || !worker.id) continue;
        const row = byWorkerId.get(worker.id);
        if (row) byEmployeeId.set(worker.employeeId, row);
      }

      for (const assignment of viewWorkersData.workers) {
        if (!assignment.employeeId || byEmployeeId.has(assignment.employeeId)) continue;
        const normalizedName = assignment.employeeName.trim();
        const byName = outputs.find((row) => row.workerName.trim() === normalizedName);
        if (byName) byEmployeeId.set(assignment.employeeId, byName);
      }

      setViewWorkersEmployeeOutputs(byEmployeeId);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    viewWorkersData?.lineId,
    viewWorkersData?.date,
    viewWorkersData?.productId,
    viewWorkersData?.workerOutputs,
    viewWorkersData?.workers,
  ]);

  const availableWorkersForModal = useMemo(
    () => {
      if (!viewWorkersData) return [];
      const assignedIds = new Set(viewWorkersData.workers.map((w) => w.employeeId));
      return _rawEmployees
        .filter((e) => e.isActive !== false && !assignedIds.has(e.id!))
        .map((e) => ({
          value: e.id!,
          label: e.code ? `${e.name} (${e.code})` : e.name,
        }));
    },
    [viewWorkersData, _rawEmployees],
  );

  const handlePDF = async () => {
    if (!bulkPrintRef.current || !canOutputPreview(MAX_CAPTURED_REPORT_ROWS)) return;
    setExporting(true);
    try {
      await waitForExportPaint(150);
      const { exportToPDF } = await import('../../../utils/reportExport');
      await exportToPDF(bulkPrintRef.current, `تقارير-الإنتاج-${startDate}`, {
        paperSize: printTemplate?.paperSize,
        orientation: printTemplate?.orientation,
        copies: printTemplate?.copies,
      });
    } finally {
      setExporting(false);
    }
  };

  const handleWhatsApp = async () => {
    if (!bulkPrintRef.current || !canOutputPreview(MAX_CAPTURED_REPORT_ROWS)) return;
    if (shareWhatsAppLockRef.current) return;
    shareWhatsAppLockRef.current = true;
    setExporting(true);
    try {
      await waitForExportPaint(150);
      const { shareToWhatsApp } = await import('../../../utils/reportExport');
      const result = await shareToWhatsApp(bulkPrintRef.current, `تقارير الإنتاج ${startDate}`, {
        caption: formatBulkProductionReportsShareCaption({
          title:
            viewMode === 'today'
              ? `تقارير إنتاج اليوم — ${getOperationalDateString(reportBehavior.operationalDayStartHour)}`
              : `تقارير الإنتاج — ${startDate} إلى ${endDate}`,
          subtitle: `${printRows.length} تقرير`,
          totals: printTotals,
          decimalPlaces: printTemplate?.decimalPlaces,
        }),
      });
      showShareFeedback(result);
    } finally {
      shareWhatsAppLockRef.current = false;
      setExporting(false);
    }
  };

  const handleSyncMissingTransfers = useCallback(async () => {
    if (syncingMissingTransfers) return;
    setSyncingMissingTransfers(true);
    try {
      const summary = await syncMissingProductionEntryTransfers(startDate, endDate);
      toast.success(
        `تمت المزامنة بنجاح.\n` +
        `تم الفحص: ${summary.processed}\n` +
        `تم الإنشاء: ${summary.created}\n` +
        `تم التخطي: ${summary.skipped}\n` +
        `فشل: ${summary.failed}`,
      );
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنفيذ مزامنة التحويلات الناقصة.');
    } finally {
      setSyncingMissingTransfers(false);
    }
  }, [syncMissingProductionEntryTransfers, startDate, endDate, syncingMissingTransfers]);

  const handleBackfillUnlinkedReports = useCallback(async () => {
    if (backfillingUnlinkedReports) return;
    const confirmed = window.confirm(
      `سيتم ربط التقارير غير المربوطة بأوامر الشغل خلال الفترة:\n${startDate} إلى ${endDate}\n` +
      `ثم إعادة حساب كميات أوامر الشغل من مجموع التقارير (بدون مضاعفة).\n\nهل تريد المتابعة؟`,
    );
    if (!confirmed) return;

    const jobId = addJob({
      fileName: `reports-backfill-${startDate}-to-${endDate}`,
      jobType: 'Reports WorkOrder Backfill',
      totalRows: 1,
      startedBy: userDisplayName || 'Current User',
    });
    startJob(jobId, 'جاري فحص التقارير غير المربوطة...');

    setBackfillingUnlinkedReports(true);
    try {
      const summary = await backfillUnlinkedReportsWorkOrders(startDate, endDate, {
        onStart: (totalCandidates) => {
          setJobProgress(jobId, {
            processedRows: 0,
            totalRows: Math.max(1, totalCandidates),
            statusText: totalCandidates === 0
              ? 'لا توجد تقارير غير مربوطة في الفترة المحددة.'
              : `تم العثور على ${totalCandidates} تقرير غير مرتبط.`,
            status: 'processing',
          });
        },
        onProgress: ({ processed, total, linked, skipped, failed }) => {
          setJobProgress(jobId, {
            processedRows: processed,
            totalRows: Math.max(1, total),
            statusText: `جاري الربط... ربط: ${linked} | تخطي: ${skipped} | فشل: ${failed}`,
            status: 'processing',
          });
        },
      });

      if (summary.processed === 0) {
        completeJob(jobId, {
          addedRows: 0,
          failedRows: 0,
          statusText: 'لا توجد تقارير غير مربوطة.',
        });
      } else if (summary.linked === 0 && summary.failed > 0) {
        failJob(jobId, 'تعذر ربط كل التقارير المرشحة.', 'Failed');
      } else {
        completeJob(jobId, {
          addedRows: summary.linked,
          failedRows: summary.failed,
          statusText: `Completed (Skipped: ${summary.skipped})`,
        });
      }

      toast.success(
        `تمت معالجة الربط بنجاح.\n` +
        `تم الفحص: ${summary.processed}\n` +
        `تم الربط: ${summary.linked}\n` +
        `تم التخطي: ${summary.skipped}\n` +
        `فشل: ${summary.failed}`,
      );
    } catch (error: any) {
      failJob(jobId, error?.message || 'تعذر تنفيذ ربط التقارير القديمة.', 'Failed');
      toast.error(error?.message || 'تعذر تنفيذ ربط التقارير القديمة.');
    } finally {
      setBackfillingUnlinkedReports(false);
    }
  }, [
    addJob,
    backfillUnlinkedReportsWorkOrders,
    backfillingUnlinkedReports,
    completeJob,
    endDate,
    failJob,
    setJobProgress,
    startDate,
    startJob,
    userDisplayName,
  ]);

  const handleUnlinkReportWorkOrders = useCallback(async () => {
    if (unlinkingReportWorkOrders) return;
    const confirmed = window.confirm(
      `تحذير: سيتم فك ربط أوامر الشغل من كل التقارير المربوطة في الفترة:\n${startDate} إلى ${endDate}\n\nوسيتم خصم الكميات من أوامر الشغل.\n\nهل تريد المتابعة؟`,
    );
    if (!confirmed) return;

    const jobId = addJob({
      fileName: `reports-unlink-${startDate}-to-${endDate}`,
      jobType: 'Reports WorkOrder Unlink',
      totalRows: 1,
      startedBy: userDisplayName || 'Current User',
    });
    startJob(jobId, 'جاري فحص التقارير المربوطة...');

    setUnlinkingReportWorkOrders(true);
    try {
      const summary = await unlinkReportsWorkOrdersInRange(startDate, endDate, {
        onStart: (totalCandidates) => {
          setJobProgress(jobId, {
            processedRows: 0,
            totalRows: Math.max(1, totalCandidates),
            statusText: totalCandidates === 0
              ? 'لا توجد تقارير مربوطة في الفترة المحددة.'
              : `تم العثور على ${totalCandidates} تقرير مربوط.`,
            status: 'processing',
          });
        },
        onProgress: ({ processed, total, unlinked, skipped, failed }) => {
          setJobProgress(jobId, {
            processedRows: processed,
            totalRows: Math.max(1, total),
            statusText: `جاري فك الربط... مفكوك: ${unlinked} | تخطي: ${skipped} | فشل: ${failed}`,
            status: 'processing',
          });
        },
      });

      if (summary.processed === 0) {
        completeJob(jobId, {
          addedRows: 0,
          failedRows: 0,
          statusText: 'لا توجد تقارير مربوطة.',
        });
      } else if (summary.unlinked === 0 && summary.failed > 0) {
        failJob(jobId, 'تعذر فك الربط لكل التقارير المرشحة.', 'Failed');
      } else {
        completeJob(jobId, {
          addedRows: summary.unlinked,
          failedRows: summary.failed,
          statusText: `Completed (Skipped: ${summary.skipped})`,
        });
      }

      toast.success(
        `تم تنفيذ فك الربط.\n` +
        `تم الفحص: ${summary.processed}\n` +
        `تم فك الربط: ${summary.unlinked}\n` +
        `تم التخطي: ${summary.skipped}\n` +
        `فشل: ${summary.failed}`,
      );
    } catch (error: any) {
      failJob(jobId, error?.message || 'تعذر تنفيذ فك الربط.', 'Failed');
      toast.error(error?.message || 'تعذر تنفيذ فك الربط.');
    } finally {
      setUnlinkingReportWorkOrders(false);
    }
  }, [
    addJob,
    completeJob,
    endDate,
    failJob,
    setJobProgress,
    startDate,
    startJob,
    unlinkReportsWorkOrdersInRange,
    unlinkingReportWorkOrders,
    userDisplayName,
  ]);

  // â”€â”€ Import from Excel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  function resetImportState() {
    setImportResult(null);
    setImportDateUpdateResult(null);
    setImportMode('create');
  }

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setImportFileName(file.name);
    setImportParsing(true);
    setShowImportModal(true);
    resetImportState();
    let dateUpdateTemplateDetected = false;
    try {
      const { parseReportDateUpdateExcelFile, parseExcelFile } = await import('../../../utils/importExcel');
      const dateUpdateResult = await parseReportDateUpdateExcelFile(file);
      if (dateUpdateResult.detectedTemplate) {
        dateUpdateTemplateDetected = true;
        setImportMode('updateDate');
        setImportDateUpdateResult(dateUpdateResult);
        return;
      }

      const result = await parseExcelFile(file, {
        products: _rawProducts,
        lines: _rawLines,
        employees: _rawEmployees,
        existingReports: displayedReports,
      });
      setImportResult(result);
    } catch {
      if (dateUpdateTemplateDetected) {
        setImportDateUpdateResult({ rows: [], totalRows: 0, validCount: 0, errorCount: 0, detectedTemplate: true });
      } else {
        setImportResult({ rows: [], totalRows: 0, validCount: 0, errorCount: 0, warningCount: 0, duplicateCount: 0 });
      }
    } finally {
      setImportParsing(false);
    }
  };

  const handleImportSave = async () => {
    if (importMode === 'updateDate') {
      if (!importDateUpdateResult) return;
      const validRows = importDateUpdateResult.rows.filter((r) => r.errors.length === 0);
      if (validRows.length === 0) return;

      const jobId = addJob({
        fileName: importFileName || 'reports-bulk-update.xlsx',
        jobType: 'Reports Bulk Update Import',
        totalRows: validRows.length,
        startedBy: userDisplayName || 'Current User',
      });

      setImportSaving(true);
      setImportProgress({ done: 0, total: validRows.length });
      startJob(jobId, 'Updating report fields...');
      setShowImportModal(false);
      resetImportState();
      setImportFileName('');

      let done = 0;
      let failed = 0;
      for (const row of validRows) {
        try {
          const existingReport = await reportService.getByReportCode(row.reportCode);
          if (!existingReport?.id) {
            throw new Error('تعذر العثور على التقرير بواسطة الكود.');
          }
          await updateReport(existingReport.id, {
            ...(row.date ? { date: row.date } : {}),
            ...(row.quantityProduced !== undefined ? { quantityProduced: row.quantityProduced } : {}),
            ...(row.workersCount !== undefined ? { workersCount: row.workersCount } : {}),
            ...(row.workHours !== undefined ? { workHours: row.workHours } : {}),
          }, {
            path: PRODUCTION_REPORT_UPDATE_PATHS.importUpdate,
          });
        } catch {
          failed++;
        }
        done++;
        setImportProgress({ done, total: validRows.length });
        setJobProgress(jobId, {
          processedRows: done,
          totalRows: validRows.length,
          statusText: 'Updating report fields...',
          status: 'processing',
        });
      }

      const updatedRows = Math.max(0, done - failed);
      if (updatedRows === 0 && failed > 0) {
        failJob(jobId, 'All rows failed during update', 'Failed');
      } else {
        completeJob(jobId, {
          addedRows: updatedRows,
          failedRows: failed,
          statusText: 'Completed',
        });
      }
      setImportSaving(false);
      return;
    }

    if (!importResult) return;
    const validRows = importResult.rows.filter((r) => r.errors.length === 0);
    if (validRows.length === 0) return;
    const jobId = addJob({
      fileName: importFileName || 'reports.xlsx',
      jobType: 'Reports Import',
      totalRows: validRows.length,
      startedBy: userDisplayName || 'Current User',
    });

    setImportSaving(true);
    setImportProgress({ done: 0, total: validRows.length });
    startJob(jobId, 'Saving to database...');
    // Close preview immediately; import continues in background jobs panel.
    setShowImportModal(false);
    resetImportState();
    setImportFileName('');

    const { toReportData } = await import('../../../utils/importExcel');
    let done = 0;
    let failed = 0;
    for (const row of validRows) {
      try {
        const queued = queueReportCreate(toReportData(row), {
          path: PRODUCTION_REPORT_CREATE_PATHS.reportsImport,
        });
        const created = await queued.completion;
        if (!created) failed++;
      } catch {
        failed++;
      }
      done++;
      setImportProgress({ done, total: validRows.length });
      setJobProgress(jobId, {
        processedRows: done,
        totalRows: validRows.length,
        statusText: 'Saving to database...',
        status: 'processing',
      });
    }

    const addedRows = Math.max(0, done - failed);
    if (addedRows === 0 && failed > 0) {
      failJob(jobId, 'All rows failed during save', 'Failed');
    } else {
      completeJob(jobId, {
        addedRows,
        failedRows: failed,
        statusText: 'Completed',
      });
    }
    setImportSaving(false);
  };

  // â”€â”€ SelectableTable config â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  const reportColumns = useMemo<TableColumn<ProductionReport>[]>(() => {
    const getNoteRowKey = (r: ProductionReport) =>
      r.id ?? `${r.date}-${r.lineId}-${r.productId}-${r.employeeId}-${normalizeInjectionShift(r.shift)}`;

    const cols: TableColumn<ProductionReport>[] = [
      {
        header: 'كود التقرير',
        render: (r) => {
          const wo = r.workOrderId ? woMap.get(r.workOrderId) : undefined;
          const hasQuality = !!wo?.qualitySummary || !!wo?.qualityStatus || !!wo?.qualityReportCode;
          const clientLabel = r.clientSaveState === 'saving'
            ? 'جارٍ الحفظ'
            : r.clientSaveState === 'failed'
              ? 'فشل الحفظ'
              : r.processingState === 'pending' || r.processingState === 'processing'
                ? 'جاري الترحيل'
                : r.processingState === 'failed'
                  ? 'تعذر الترحيل'
                  : null;
          const codeEl = !can('quality.reports.view') || !hasQuality ? (
            <span className="font-mono text-xs font-bold text-primary">
              {r.reportCode || '—'}
            </span>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setViewQualityReport(r);
              }}
              className="font-mono text-xs font-bold text-primary hover:underline"
              title="عرض تقرير الجودة المرتبط"
            >
              {r.reportCode || '—'}
            </button>
          );
          return (
            <div className="flex flex-col gap-1 items-start">
              {codeEl}
              {clientLabel ? (
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    r.clientSaveState === 'failed' || r.processingState === 'failed'
                      ? 'bg-[rgb(var(--color-danger)/0.12)] text-[rgb(var(--color-danger))]'
                      : 'bg-[rgb(var(--color-warning)/0.12)] text-[rgb(var(--color-warning))]'
                  }`}
                  title={r.clientSaveError || r.processingError || undefined}
                >
                  {clientLabel}
                </span>
              ) : null}
            </div>
          );
        },
      },
      { header: 'التاريخ', render: (r) => <span className="font-bold text-[var(--color-text)]">{r.date}</span> },
      {
        header: 'الوردية',
        headerClassName: 'text-center',
        className: 'text-center',
        render: (r) => (
          resolveReportType(r.reportType) === 'component_injection'
            ? (
              <span className="px-2 py-0.5 rounded-[var(--border-radius-base)] bg-[rgb(var(--color-primary)/0.1)] text-[rgb(var(--color-primary))] text-xs font-bold ring-1 ring-[rgb(var(--color-primary))]/20">
                {getInjectionShiftLabel(r.shift)}
              </span>
            )
            : <span className="text-[var(--color-text-muted)]">—</span>
        ),
      },
      {
        header: 'خط الإنتاج',
        render: (r) => {
          const lineName = getLineName(r.lineId);
          return (
            <span className="block max-w-[130px] truncate font-medium" title={lineName}>
              {lineName}
            </span>
          );
        },
      },
      {
        header: 'المنتج',
        render: (r) => {
          const productName = getProductName(r.productId, r.reportType, r.productNameSnapshot);
          return (
            <span className="block max-w-[210px] truncate font-medium" title={productName}>
              {productName}
            </span>
          );
        },
      },
      {
        header: 'المشرف',
        render: (r) => {
          const employeeName = getEmployeeName(r.employeeId);
          return (
            <span className="block max-w-[140px] truncate font-medium" title={employeeName}>
              {employeeName}
            </span>
          );
        },
      },
      {
        header: 'الكمية المنتجة',
        headerClassName: 'text-center',
        className: 'text-center',
        render: (r) => (
          <span className="px-2.5 py-1 rounded-[var(--border-radius-base)] bg-[rgb(var(--color-success)/0.1)] text-[rgb(var(--color-success))] text-sm font-bold ring-1 ring-[rgb(var(--color-success))]/20">
            {formatNumber(r.quantityProduced)}
          </span>
        ),
      },
      {
        header: 'هالك المكونات',
        headerClassName: 'text-center',
        className: 'text-center text-[rgb(var(--color-danger))] font-bold',
        render: (r) => <>{formatNumber(deriveReportWaste(r))}</>,
      },
      {
        id: 'notes',
        header: 'ملاحظات',
        hideable: true,
        render: (r) => {
          const note = r.notes?.trim() || '';
          if (!note) return <span className="text-[var(--color-text-muted)]">—</span>;

          const rowKey = getNoteRowKey(r);
          const isExpanded = expandedNoteRows.has(rowKey);
          const shouldTruncate = note.length > NOTE_PREVIEW_LENGTH;
          const preview = shouldTruncate ? `${note.slice(0, NOTE_PREVIEW_LENGTH)} ...` : note;

          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (!shouldTruncate) return;
                setExpandedNoteRows((prev) => {
                  const next = new Set(prev);
                  if (next.has(rowKey)) next.delete(rowKey);
                  else next.add(rowKey);
                  return next;
                });
              }}
              className={`text-sm text-right block max-w-[220px] ${isExpanded ? 'whitespace-normal' : 'truncate whitespace-nowrap'} ${shouldTruncate ? 'text-primary hover:underline cursor-pointer' : 'text-[var(--color-text-muted)] cursor-default'}`}
              title={shouldTruncate ? (isExpanded ? 'اضغط للإخفاء' : 'اضغط للعرض') : note}
            >
              {isExpanded ? note : preview}
            </button>
          );
        },
        sortKey: (r) => r.notes ?? '',
      },
      {
        header: 'عمال',
        headerClassName: 'text-center',
        className: 'text-center font-bold',
        render: (r) => (
          <button
            onClick={(e) => { e.stopPropagation(); handleViewWorkers(r); }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--border-radius-base)] hover:bg-primary/10 text-primary transition-colors"
            title="عرض العمالة"
          >
            {r.workersCount}
            <ReportIcon name="groups" className="text-xs" />
          </button>
        ),
      },
      {
        header: 'تفصيل العمالة',
        render: (r) => (
          <span className="inline-block whitespace-nowrap text-[11px] font-bold text-[var(--color-text-muted)]">
            إ:{r.workersProductionCount ?? 0} | ت:{r.workersPackagingCount ?? 0} | ج:{r.workersQualityCount ?? 0} | ص:{r.workersMaintenanceCount ?? 0} | خ:{r.workersExternalCount ?? 0}
            {' '}| غ:{r.absentAssignments ?? 0}
          </span>
        ),
      },
      { header: 'ساعات', headerClassName: 'text-center', className: 'text-center font-bold', render: (r) => <>{r.workHours}</> },
      {
        id: 'routeVariance',
        header: 'انحراف (مسار)',
        headerClassName: 'text-center',
        className: 'text-center',
        hideable: true,
        render: (r) => {
          const v = computeProductionReportStandardQtyVariance({
            productId: r.productId,
            lineId: r.lineId,
            quantityProduced: r.quantityProduced || 0,
            workersCount: r.workersCount || 0,
            workHours: r.workHours || 0,
            lineProductConfigs,
            routingVarianceBasisSecondsByProduct,
            routingPlanTargetUnitSecondsByProduct,
            routingProductTargetUnitSecondsByProduct,
          });
          if (v.kind === 'no_standard') {
            return (
              <span className="text-[10px] font-bold text-[var(--color-text-muted)]" title="يلزم مسار نشط أو تارجت منتج/مسار لاحتساب المتوقع">
                لا مرجع
              </span>
            );
          }
          if (v.kind === 'no_labor') {
            return <span className="text-[10px] text-[var(--color-text-muted)]">—</span>;
          }
          const tip = `متوقع ≈ ${v.expectedQty} — فعلي ${v.actualQty} — ${v.sourceLabel}`;
          if (v.direction === 'on') {
            return (
              <span className="text-xs font-bold text-[var(--color-text-muted)] tabular-nums" title={tip}>
                متوازن
              </span>
            );
          }
          if (v.direction === 'above') {
            return (
              <span className="text-xs font-black text-[rgb(var(--color-success))] tabular-nums" title={tip}>
                +{v.diff}
              </span>
            );
          }
          return (
            <span className="text-xs font-black text-[rgb(var(--color-danger))] tabular-nums" title={tip}>
              {v.diff}
            </span>
          );
        },
        sortKey: (r) => {
          const v = computeProductionReportStandardQtyVariance({
            productId: r.productId,
            lineId: r.lineId,
            quantityProduced: r.quantityProduced || 0,
            workersCount: r.workersCount || 0,
            workHours: r.workHours || 0,
            lineProductConfigs,
            routingVarianceBasisSecondsByProduct,
            routingPlanTargetUnitSecondsByProduct,
            routingProductTargetUnitSecondsByProduct,
          });
          if (v.kind !== 'comparable') return -999999;
          return v.diff;
        },
      },
      {
        header: 'أمر شغل',
        headerClassName: 'text-center',
        className: 'text-center',
        render: (r) => {
          if (!r.workOrderId) return <span className="text-sm text-[var(--color-text-muted)]">—</span>;
          const wo = woMap.get(r.workOrderId);
          if (!wo) return <span className="text-sm text-[var(--color-text-muted)]">—</span>;
          return (
            <button
              onClick={(e) => { e.stopPropagation(); setViewWOReport(r); }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--border-radius-base)] hover:bg-primary/10 text-primary transition-colors text-sm font-bold"
              title="عرض تفاصيل أمر الشغل"
            >
              {wo.workOrderNumber}
              <ReportIcon name="assignment" className="text-xs" />
            </button>
          );
        },
      },
      {
        header: 'تقرير الجودة',
        render: (r) => {
          const wo = r.workOrderId ? woMap.get(r.workOrderId) : undefined;
          const hasQuality = !!wo?.qualitySummary || !!wo?.qualityStatus || !!wo?.qualityReportCode;
          if (!hasQuality) return <span className="text-xs text-[var(--color-text-muted)]">—</span>;
          const qm = qualityStatusMeta(wo.qualityStatus);
          const qualityCode = getQualityReportCode(wo, r.reportCode);
          const qualityTitle = wo.qualitySummary
            ? `عرض تقرير الجودة — ${qualityCode || '—'} — فحص: ${formatNumber(wo.qualitySummary.inspectedUnits)} | فاشل: ${formatNumber(wo.qualitySummary.failedUnits)}`
            : `عرض تقرير الجودة — ${qualityCode || '—'}`;
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setViewQualityReport(r);
              }}
              className="inline-flex items-center gap-1.5 hover:bg-primary/5 rounded-[var(--border-radius-base)] px-2 py-1 transition-colors whitespace-nowrap"
              title={qualityTitle}
            >
              <span className={`inline-flex text-xs font-bold px-2 py-0.5 rounded-full ${qm.className}`}>
                {qm.label}
              </span>
              <span className="text-[11px] font-bold text-[var(--color-text-muted)]">
                {qualityCode || '—'}
              </span>
            </button>
          );
        },
      },
    ];
    if (canViewCosts) {
      cols.push({
        header: 'تكلفة الوحدة',
        headerClassName: 'text-center',
        className: 'text-center',
        render: (r) => {
          const uc = r.id ? reportCosts.get(r.id) : undefined;
          if (!r.id || uc == null || uc <= 0) {
            return <span className="text-sm text-[var(--color-text-muted)]">—</span>;
          }
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCostDetailReport(r);
              }}
              className="text-sm font-bold text-primary hover:underline"
              title="تفاصيل التكلفة"
            >
              <span className="block">{formatCost(uc)} ج.م</span>
              <small className={`block font-sans text-[9px] no-underline ${r.fullManufacturingUnitCostSnapshot ? (r.manufacturingCostStatus === 'actual' ? 'text-[rgb(var(--color-success))]' : 'text-[rgb(var(--color-warning))]') : 'text-[var(--color-text-muted)]'}`}>
                {r.fullManufacturingUnitCostSnapshot
                  ? (r.manufacturingCostStatus === 'actual' ? 'كاملة فعلية' : 'كاملة مبدئية')
                  : 'تكلفة تحويل'}
              </small>
            </button>
          );
        },
      });
    }
    return cols;
  }, [
    canViewCosts,
    expandedNoteRows,
    getLineName,
    getProductName,
    getEmployeeName,
    reportCosts,
    woMap,
    can,
    qualityStatusMeta,
    getQualityReportCode,
    lineProductConfigs,
    routingVarianceBasisSecondsByProduct,
    routingPlanTargetUnitSecondsByProduct,
    routingProductTargetUnitSecondsByProduct,
  ]);

  const handleBulkPrintSelected = useCallback((items: ProductionReport[]) => {
    const rows = mapReportsToPrintRows(items, lookups, canViewCosts ? reportCosts : undefined);
    const totals = computePrintTotals(rows);
    printDocument({
      documentTitle: 'تقارير-الإنتاج',
      printSettings: printTemplate,
      render: (ref) => (
        <ProductionReportPrint
          ref={ref}
          title={bulkPrintTitle}
          subtitle={`${rows.length} تقرير`}
          rows={rows}
          totals={totals}
          printSettings={printTemplate}
        />
      ),
    });
  }, [bulkPrintTitle, canViewCosts, lookups, printDocument, printTemplate, reportCosts]);

  const handleBulkPrintSelectedAsSinglePagesPdf = useCallback(async (items: ProductionReport[]) => {
    if (!items.length) return;
    const rows = items.map((item) => buildReportRow(item));
    bulkSinglePrintRefs.current = [];
    setBulkSinglePrintRows(rows);
    setExporting(true);
    try {
      await waitForExportPaint(150);
      const printableElements = bulkSinglePrintRefs.current
        .slice(0, rows.length)
        .filter((el): el is HTMLDivElement => !!el);
      if (!printableElements.length) return;
      const { exportElementsToSinglePDF } = await import('../../../utils/reportExport');
      await exportElementsToSinglePDF(
        printableElements,
        `تقارير-الإنتاج-منفصلة-${startDate}`,
        {
          paperSize: printTemplate?.paperSize,
          orientation: printTemplate?.orientation,
          copies: 1,
        },
      );
    } finally {
      setExporting(false);
      setBulkSinglePrintRows(null);
      bulkSinglePrintRefs.current = [];
    }
  }, [buildReportRow, printTemplate?.paperSize, printTemplate?.orientation, startDate]);

  const handleBulkShareWhatsAppSelected = useCallback(
    async (items: ProductionReport[]) => {
      if (items.length === 0) return;
      if (items.length > 1) {
        toast.error('اختر تقريراً واحداً فقط لمشاركة واتساب مع تفاصيل النص.');
        return;
      }
      await triggerSingleShare(items[0]);
    },
    [triggerSingleShare],
  );

  const handleBulkDeleteConfirmed = useCallback(async () => {
    if (!bulkDeleteItems) return;
    setBulkDeleting(true);
    let deletedCount = 0;
    const failedMessages: string[] = [];
    for (const item of bulkDeleteItems) {
      if (!item.id) continue;
      try {
        await deleteReport(item.id, { path: PRODUCTION_REPORT_DELETE_PATHS.bulkDelete });
        deletedCount += 1;
      } catch (error: any) {
        const code = item.reportCode || item.id;
        failedMessages.push(`${code}: ${error?.message || 'تعذر الحذف'}`);
      }
    }
    setBulkDeleting(false);
    setBulkDeleteItems(null);
    if (failedMessages.length === 0) {
      setSaveToastType('success');
      setSaveToast(`تم حذف ${deletedCount} تقرير بنجاح`);
      setTimeout(() => setSaveToast(null), 3500);
      return;
    }

    setSaveToastType('error');
    if (deletedCount > 0) {
      setSaveToast(`تم حذف ${deletedCount} تقرير، وتعذر حذف ${failedMessages.length}.`);
    } else {
      setSaveToast(`تعذر حذف ${failedMessages.length} تقرير. ${failedMessages[0]}`);
    }
    setTimeout(() => setSaveToast(null), 6000);
  }, [bulkDeleteItems, deleteReport]);

  const reportBulkActions = useMemo<TableBulkAction<ProductionReport>[]>(() => {
    const actions: TableBulkAction<ProductionReport>[] = [
      { label: 'طباعة المحدد', icon: 'print', action: handleBulkPrintSelected, permission: 'print' },
      {
        label: 'مشاركة واتساب',
        icon: 'share',
        action: handleBulkShareWhatsAppSelected,
        permission: 'print',
      },
      { label: 'طباعة منفصلة PDF', icon: 'picture_as_pdf', action: handleBulkPrintSelectedAsSinglePagesPdf, permission: 'print' },
    ];
    if (reportsBulkDeleteEnabled) {
      actions.push({
        label: 'حذف المحدد',
        icon: 'delete',
        action: (items) => setBulkDeleteItems(items),
        permission: 'reports.delete',
        variant: 'danger',
      });
    }
    if (canExportFromPage) {
      actions.splice(1, 0, {
        label: 'تصدير التقارير المحددة (Excel)',
        icon: 'download',
        action: (items) => {
          void (async () => {
            const { exportReportsByDateRange } = await import('../../../utils/exportExcel');
            exportReportsByDateRange(items, startDate, endDate, lookups, canViewCosts ? reportCosts : undefined);
          })();
        },
        permission: 'export',
      });
    }
    return actions;
  }, [
    handleBulkPrintSelected,
    handleBulkShareWhatsAppSelected,
    handleBulkPrintSelectedAsSinglePagesPdf,
    reportsBulkDeleteEnabled,
    canExportFromPage,
    startDate,
    endDate,
    lookups,
    canViewCosts,
    reportCosts,
  ]);

  const renderReportActions = (report: ProductionReport) => {
    const sharingId = report.id || report.reportCode || `${report.date}-${report.lineId}-${report.productId}`;
    const isPreparingShareImage = sharingReportId === sharingId;
    const canRetryClientSave = report.clientSaveState === 'failed' && Boolean(report.id);
    return (
    <div className="flex min-w-[170px] flex-nowrap items-center gap-1 justify-end sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
      {canRetryClientSave ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void retryQueuedReportCreate(String(report.id)).then((createdId) => {
              if (!createdId) {
                showAppToast('error', getReportDuplicateMessage(useAppStore.getState().error, 'تعذر إعادة حفظ التقرير'));
                return;
              }
              showAppToast('success', 'تم تأكيد حفظ التقرير، والترحيل مستمر في الخلفية.');
            });
          }}
          className="inline-flex min-h-9 items-center justify-center gap-1 px-2 text-[10px] font-bold text-[rgb(var(--color-warning))] hover:bg-[rgb(var(--color-warning)/0.12)] rounded-[var(--border-radius-base)] transition-all"
          title={report.clientSaveError || 'إعادة المحاولة'}
        >
          إعادة المحاولة
        </button>
      ) : null}
      {can("print") && !report.clientSaveState && (
        <>
          <button onClick={() => triggerSingleShare(report)} className="inline-flex min-h-9 items-center justify-center gap-1.5 px-2 text-[var(--color-text-muted)] hover:text-[rgb(var(--color-success))] hover:bg-[rgb(var(--color-success)/0.1)] dark:hover:bg-[rgb(var(--color-success))]/10 rounded-[var(--border-radius-base)] transition-all disabled:opacity-60" title={isPreparingShareImage ? 'جاري تجهيز الصورة...' : 'مشاركة عبر واتساب'} disabled={exporting || Boolean(sharingReportId)}>
            {isPreparingShareImage ? (
              <span className="whitespace-nowrap text-xs font-bold">جاري تجهيز الصورة...</span>
            ) : (
              <ReportIcon name="share" className="text-lg" />
            )}
          </button>
        </>
      )}
      {reportsUpdateEnabled && can("reports.edit") && !report.clientSaveState && (
        <button onClick={() => openEdit(report)} className="p-2 text-[var(--color-text-muted)] hover:text-primary hover:bg-primary/5 rounded-[var(--border-radius-base)] transition-all" title="تعديل التقرير">
          <ReportIcon name="edit" className="text-lg" />
        </button>
      )}
      {reportsDeleteEnabled && can("reports.delete") && !report.clientSaveState && (
        <button type="button" onClick={() => requestDeleteReport(report)} className="p-2 text-[var(--color-text-muted)] hover:text-[rgb(var(--color-danger))] hover:bg-[rgb(var(--color-danger)/0.1)] dark:hover:bg-[rgb(var(--color-danger))]/10 rounded-[var(--border-radius-base)] transition-all" title="حذف التقرير">
          <ReportIcon name="delete" className="text-lg" />
        </button>
      )}
    </div>
    );
  };

  /** Every report of the selected period, not just the loaded preview. Null means nothing to export. */
  const runExcelExport = useCallback(async (
    save: (reports: ProductionReport[], from: string, to: string) => Promise<void>,
  ) => {
    if (!canExportFromPage) return;
    // Without these lists every name would be exported as deleted.
    if (_rawLines.length === 0 || employees.length === 0 || _rawProducts.length === 0) {
      toast.error('بيانات الخطوط والمشرفين والمنتجات لم تُحمّل بعد. انتظر قليلًا ثم أعد التصدير.');
      return;
    }
    const today = getOperationalDateString(reportBehavior.operationalDayStartHour);
    const from = viewMode === 'today' ? today : startDate;
    const to = viewMode === 'today' ? today : endDate;
    setExporting(true);
    try {
      const allRangeReports = await reportService.getAllByDateRange(from, to);
      const filtered = sortReports(applyReportFilters(allRangeReports));
      if (filtered.length === 0) {
        toast.error('لا توجد بيانات مطابقة للتصدير');
        return;
      }
      await save(filtered, from, to);
    } catch (error) {
      toast.error((error as Error)?.message || 'تعذر التصدير. حاول مرة أخرى.');
    } finally {
      setExporting(false);
    }
  }, [
    canExportFromPage,
    _rawLines,
    employees,
    _rawProducts,
    reportBehavior.operationalDayStartHour,
    viewMode,
    startDate,
    endDate,
    sortReports,
    applyReportFilters,
  ]);

  const handleExportFilteredReports = useCallback(() => runExcelExport(async (reports, from, to) => {
    const matching = applyReportSearch(reports);
    if (matching.length === 0) {
      toast.error('لا توجد بيانات مطابقة للتصدير');
      return;
    }
    const { exportReportsByDateRange } = await import('../../../utils/exportExcel');
    // Costs come from the whole filtered set so a search does not change them.
    exportReportsByDateRange(matching, from, to, lookups, canViewCosts ? buildCostsFor(reports) : undefined);
  }), [runExcelExport, applyReportSearch, lookups, canViewCosts, buildCostsFor]);

  const handleExportFactoryGeneral = useCallback(() => runExcelExport(async (reports, from, to) => {
    const rows = buildFactoryGeneralExportRows(buildFactoryGeneralRows(reports, buildCostsFor(reports)));
    if (rows.length === 0) {
      toast.error('لا توجد بيانات مطابقة للتصدير');
      return;
    }
    const { exportFactoryGeneralReport } = await import('../../../utils/exportExcel');
    exportFactoryGeneralReport(rows, from, to);
  }), [runExcelExport, buildFactoryGeneralExportRows, buildFactoryGeneralRows, buildCostsFor]);

  const reportsListEmptyTitle = rangeLoading
    ? 'جاري تحميل التقارير…'
    : factorySearch.trim()
      ? 'لا توجد تقارير مطابقة للبحث'
      : `لا توجد تقارير${viewMode === 'today' ? ' لهذا اليوم' : ' في هذه الفترة'}`;
  const reportsListEmptySubtitle = rangeLoading
    ? ''
    : factorySearch.trim()
      ? 'امسح البحث أو غيّر الفترة. البحث يطابق كود المنتج واسمه داخل الفترة المحددة.'
      : (reportsPageCreateEnabled && can('reports.create') ? 'اضغط "إنشاء تقرير" لإضافة تقرير جديد' : 'لا توجد تقارير لعرضها حالياً');

  const reportTableFooter = (
    <div className="px-6 py-4 bg-[var(--color-bg)]/50 border-t border-[var(--color-border)] flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm text-[var(--color-text-muted)] font-bold">
        إجمالي <span className="text-primary">{searchFilteredReports.length}</span> تقرير
        {factorySearch.trim() && displayedReports.length !== searchFilteredReports.length ? (
          <span className="text-[11px] font-semibold text-[var(--color-text-muted)] ms-1">
            (من {displayedReports.length} بعد التصفية)
          </span>
        ) : null}
      </span>
      {searchFilteredReports.length > 0 && (
        <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
          <span className="text-[rgb(var(--color-success))]">
            إنتاج (بدون تغليف):{' '}
            {formatNumber(
              searchFilteredReports
                .filter((r) => !isPackagingThroughputReport(r, _rawLines))
                .reduce((s, r) => s + r.quantityProduced, 0),
            )}
          </span>
          <span className="text-[rgb(var(--color-secondary))]">
            تغليف:{' '}
            {formatNumber(
              searchFilteredReports
                .filter((r) => isPackagingThroughputReport(r, _rawLines))
                .reduce((s, r) => s + r.quantityProduced, 0),
            )}
          </span>
          <span className="text-[rgb(var(--color-danger))]">هالك: {formatNumber(searchFilteredReports.reduce((s, r) => s + deriveReportWaste(r), 0))}</span>
        </div>
      )}
    </div>
  );

  const factoryGeneralSummary = useMemo(() => {
    const totals = factoryGeneralRows.reduce(
      (acc, row) => {
        acc.produced += row.totalProducedQty;
        acc.productionWorkers += row.productionWorkers;
        acc.totalCost += row.totalCost;
        acc.reports += row.reportsCount;
        return acc;
      },
      { produced: 0, productionWorkers: 0, totalCost: 0, reports: 0 },
    );
    const avgUnitCost = totals.produced > 0 ? totals.totalCost / totals.produced : 0;
    return { ...totals, avgUnitCost };
  }, [factoryGeneralRows]);

  const toggleFactorySort = useCallback((key: FactoryGeneralSortKey) => {
    if (key === factorySortKey) {
      setFactorySortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setFactorySortKey(key);
    setFactorySortDirection('asc');
  }, [factorySortKey]);

  const renderFactorySortHeader = useCallback((label: string, key: FactoryGeneralSortKey, centered = false) => {
    const isActive = factorySortKey === key;
    const icon = !isActive ? 'unfold_more' : (factorySortDirection === 'asc' ? 'arrow_upward' : 'arrow_downward');
    return (
      <button
        type="button"
        className={`w-full flex items-center gap-1 ${centered ? 'justify-center' : 'justify-start'} hover:text-primary transition-colors`}
        onClick={() => toggleFactorySort(key)}
        title={`فرز حسب ${label}`}
      >
        <span>{label}</span>
        <ReportIcon name={icon} className={`text-sm ${isActive ? 'text-primary' : 'text-[var(--color-text-muted)]'}`} />
      </button>
    );
  }, [factorySortKey, factorySortDirection, toggleFactorySort]);

  const importValidCount = importMode === 'updateDate'
    ? (importDateUpdateResult?.validCount ?? 0)
    : (importResult?.validCount ?? 0);
  const hasImportPreview = importMode === 'updateDate' ? !!importDateUpdateResult : !!importResult;

  return (
    <ModuleOpsPageShell
      eyebrow="تقارير الإنتاج"
      rangeLabel="إنشاء ومراجعة تقارير الإنتاج اليومية"
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          {can('reports.edit') ? (
            <Button variant="secondary" onClick={() => { openGeneralMonthlyDialog(); }} disabled={rangeLoading}>
              <ReportIcon name="insights" className="text-sm" />
              عرض التقرير العام الشهري
            </Button>
          ) : null}
          {reportsPageCreateEnabled && (canCreateFinishedReports || can('reports.packaging.create')) ? (
            <Button onClick={openCreate} data-modal-key="reports.create">
              <ReportIcon name="add" className="text-sm" />
              إنشاء تقرير
            </Button>
          ) : null}
          <OpsMoreActionsMenu
            items={[
          {
            label: exporting ? 'جاري التصدير...' : 'التقارير التفصيلية (Excel)',
            icon: 'table_chart',
            group: 'تصدير Excel',
            hidden: !canExportFromPage || searchFilteredReports.length === 0,
            disabled: exporting,
            onClick: () => { void handleExportFilteredReports(); },
          },
          {
            label: 'ملخص المصنع العام (Excel)',
            icon: 'analytics',
            group: 'تصدير Excel',
            hidden: !canExportFromPage || factoryGeneralRows.length === 0,
            disabled: exporting,
            onClick: () => { void handleExportFactoryGeneral(); },
          },
          {
            label: 'طباعة التقارير',
            icon: 'print',
            group: 'طباعة ومشاركة',
            hidden: !canExportFromPage || searchFilteredReports.length === 0,
            disabled: exporting,
            onClick: triggerBulkPrint,
          },
          {
            label: 'تنزيل PDF',
            icon: 'picture_as_pdf',
            group: 'طباعة ومشاركة',
            hidden: !canExportFromPage || searchFilteredReports.length === 0,
            disabled: exporting,
            onClick: handlePDF,
          },
          {
            label: 'مشاركة عبر واتساب',
            icon: 'share',
            group: 'طباعة ومشاركة',
            hidden: !canExportFromPage || searchFilteredReports.length === 0,
            disabled: exporting,
            onClick: handleWhatsApp,
          },
          {
            label: 'إنشاء تقرير مكون حقن',
            icon: 'add_circle',
            group: 'التقارير',
            hidden: !canManageComponentInjectionReports || !reportsModalCreateEnabled,
            onClick: openCreateComponent,
          },
          {
            label: 'تحميل قالب استيراد التقارير (Excel)',
            icon: 'file_download',
            group: 'استيراد',
            hidden: !canImportFromPage || !reportsImportEnabled,
            onClick: () =>
              void import('../../../utils/downloadTemplates').then(({ downloadReportsTemplate }) =>
                downloadReportsTemplate(templateLookups),
              ),
          },
          {
            label: 'استيراد تقارير من Excel',
            icon: 'upload_file',
            group: 'استيراد',
            hidden: !canImportFromPage || !reportsImportEnabled,
            onClick: () => fileInputRef.current?.click(),
          },
          {
            label: 'تقارير الجودة',
            icon: 'verified',
            hidden: !can('quality.reports.view'),
            onClick: () => { navigate('/quality/reports'); },
          },
          {
            label: syncingMissingTransfers ? 'جاري المزامنة...' : 'مزامنة تحويلات ناقصة',
            icon: 'sync',
            group: 'أدوات',
            hidden: !can('reports.edit') || !reportsReconcileEnabled,
            disabled: syncingMissingTransfers,
            onClick: handleSyncMissingTransfers,
          },
          {
            label: backfillingUnlinkedReports ? 'جاري الربط...' : 'ربط التقارير القديمة',
            icon: 'auto_fix_high',
            group: 'أدوات',
            hidden: !can('reports.edit') || !reportsReconcileEnabled,
            disabled: backfillingUnlinkedReports,
            onClick: handleBackfillUnlinkedReports,
          },
          {
            label: unlinkingReportWorkOrders ? 'جاري فك الربط...' : 'فك ربط أوامر الشغل',
            icon: 'link_off',
            group: 'أدوات',
            hidden: !can('reports.edit') || !reportsReconcileEnabled,
            disabled: unlinkingReportWorkOrders,
            onClick: handleUnlinkReportWorkOrders,
          },
        ]}
      />
        </div>
      )}
    >
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={handleFileSelect}
      />

      <Dialog open={generalMonthlyDialogOpen} onOpenChange={setGeneralMonthlyDialogOpen}>
        <DialogContent className="sm:max-w-md" dir={dir}>
          <DialogHeader>
            <DialogTitle>التقرير العام الشهري</DialogTitle>
            <DialogDescription>
              اختر نوع التقرير والشهر لعرض إجمالي المصنع كاملاً في تلك الفترة.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-1">
            <div className="flex flex-col gap-2">
              <label htmlFor="general-monthly-report-kind" className="text-sm font-medium text-[var(--color-text)]">
                نوع التقرير
              </label>
              <select
                id="general-monthly-report-kind"
                className="w-full rounded-[var(--border-radius-lg)] border border-[var(--color-border)] px-3 py-2.5 bg-[var(--color-card)] text-[var(--color-text)]"
                value={generalMonthlyReportKind}
                onChange={(e) => setGeneralMonthlyReportKind(e.target.value as ReportKindFilter)}
              >
                {REPORT_KIND_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="general-monthly-picker" className="text-sm font-medium text-[var(--color-text)]">
                الشهر
              </label>
              <input
                id="general-monthly-picker"
                type="month"
                className="w-full rounded-[var(--border-radius-lg)] border border-[var(--color-border)] px-3 py-2.5 bg-[var(--color-card)] text-[var(--color-text)]"
                value={generalMonthlyPickerValue}
                max={getMonthInputValueFromDate(new Date())}
                onChange={(e) => setGeneralMonthlyPickerValue(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter className="flex flex-row-reverse gap-2 sm:space-x-0">
            <Button
              type="button"
              onClick={() => void applyGeneralMonthlyForMonth(generalMonthlyPickerValue, generalMonthlyReportKind)}
              disabled={rangeLoading}
            >
              {rangeLoading ? 'جاري التحميل...' : 'عرض'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setGeneralMonthlyDialogOpen(false)}
              disabled={rangeLoading}
            >
              إلغاء
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {(linkedWorkOrderIdFilter || linkedProductionPlanIdFilter) && (
        <div className="mb-4 rounded-[var(--border-radius-lg)] border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-[var(--color-text)]">
          {linkedWorkOrderIdFilter
            ? `عرض التقارير المربوطة بأمر الشغل المحدد (${displayedReports.length} تقرير في الفترة الحالية).`
            : `عرض التقارير المربوطة بالخطة المحددة (${displayedReports.length} تقرير في الفترة الحالية).`}
          {' '}
          وسّع فترة التاريخ إن لم تظهر كل التقارير.
        </div>
      )}

      {/* Reports Table */}
      {rangeError && (viewMode === 'range' || viewMode === 'general') && (
        <div className="erp-alert erp-alert-warning">
          <ReportIcon name="warning" className="text-[18px] shrink-0" />
          <span>{rangeError}</span>
        </div>
      )}
      {viewMode === 'general' ? (
        <OpsDashPanel
          accent="production"
          bodyClassName="p-0 overflow-hidden"
          loading={rangeLoading}
          loadingLabel="جاري تحميل التقرير العام…"
        >
          <div className="p-4 border-b border-[var(--color-border)] bg-[var(--color-bg)]/40 flex flex-col gap-3">
            <div className="flex flex-col md:flex-row md:items-center gap-3">
              <Button variant="secondary" onClick={handleBackToReports}>
                <ReportIcon name="arrow_forward" className="text-sm" />
                رجوع إلى التقارير
              </Button>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label htmlFor="general-month-inline-kind" className="text-xs font-bold text-[var(--color-text-muted)] whitespace-nowrap">
                  نوع التقرير
                </label>
                <select
                  id="general-month-inline-kind"
                  className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] px-3 py-2 text-sm bg-[var(--color-card)] min-w-[8rem]"
                  value={generalMonthlyReportKind}
                  onChange={(e) => {
                    const nextKind = e.target.value as ReportKindFilter;
                    setGeneralMonthlyReportKind(nextKind);
                    setFilterReportKind(nextKind);
                  }}
                >
                  {REPORT_KIND_FILTER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <label htmlFor="general-month-inline-month" className="text-xs font-bold text-[var(--color-text-muted)] whitespace-nowrap">
                  الشهر
                </label>
                <input
                  id="general-month-inline-month"
                  type="month"
                  className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] px-3 py-2 text-sm bg-[var(--color-card)] min-w-[10rem]"
                  value={generalMonthlyPickerValue}
                  max={getMonthInputValueFromDate(new Date())}
                  onChange={(e) => setGeneralMonthlyPickerValue(e.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="h-9 text-xs"
                  onClick={() => void applyGeneralMonthlyForMonth(generalMonthlyPickerValue, generalMonthlyReportKind)}
                  disabled={rangeLoading}
                >
                  {rangeLoading ? 'جاري التحميل...' : 'تطبيق'}
                </Button>
                {canExportFromPage && (
                  <Button
                    type="button"
                    className="h-9 text-xs"
                    onClick={handleExportFactoryGeneral}
                    disabled={rangeLoading || factoryGeneralRows.length === 0}
                    title="تصدير ملخص المصنع العام Excel"
                  >
                    <ReportIcon name="download" className="text-sm" />
                    تصدير Excel
                  </Button>
                )}
              </div>
              <input
                className="w-full md:max-w-md rounded-[var(--border-radius-lg)] border border-[var(--color-border)] px-3 py-2.5 bg-[var(--color-card)]"
                value={factorySearch}
                onChange={(e) => setFactorySearch(e.target.value)}
                placeholder="بحث بالخط أو المشرف أو الصنف"
              />
              <div className="text-xs md:mr-auto font-bold text-[var(--color-text-muted)]">
                {reportKindFilterLabel(filterReportKind)} | إجمالي {factoryGeneralRows.length} صف | إنتاج {formatNumber(factoryGeneralSummary.produced)} | تقارير {formatNumber(factoryGeneralSummary.reports)}
                {rangeHasMore ? ' | توجد صفحة تالية' : ''}
              </div>
            </div>
          </div>
          {rangeLoading ? (
            <div className="py-16 text-center text-[var(--color-text-muted)]">
              جاري تحميل التقرير العام بالكامل...
            </div>
          ) : factoryGeneralSortedRows.length === 0 ? (
            <div className="py-16 text-center text-[var(--color-text-muted)]">
              لا توجد بيانات كافية للتقرير العام في هذه الفترة.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="erp-table w-full text-right border-collapse">
                <thead className="erp-thead">
                  <tr>
                    <th className="erp-th">{renderFactorySortHeader('الخط', 'lineName')}</th>
                    <th className="erp-th">{renderFactorySortHeader('المشرف', 'supervisorName')}</th>
                    <th className="erp-th">{renderFactorySortHeader('الصنف', 'productName')}</th>
                    <th className="erp-th text-center">{renderFactorySortHeader('الصنف المحقق', 'totalProducedQty', true)}</th>
                    <th className="erp-th text-center">{renderFactorySortHeader('عمال الإنتاج', 'productionWorkers', true)}</th>
                    <th className="erp-th text-center">{renderFactorySortHeader('متوسط العمال/تقرير', 'avgWorkersPerReport', true)}</th>
                    <th className="erp-th text-center">{renderFactorySortHeader('تكلفة الوحدة', 'unitCost', true)}</th>
                    <th className="erp-th text-center">{renderFactorySortHeader('إجمالي الأيام', 'totalDays', true)}</th>
                    <th className="erp-th text-center">{renderFactorySortHeader('عدد التقارير', 'reportsCount', true)}</th>
                    <th className="erp-th text-center">{renderFactorySortHeader('رصيد المفكك', 'decomposedBalance', true)}</th>
                    <th className="erp-th text-center">{renderFactorySortHeader('رصيد تم الصنع', 'finishedBalance', true)}</th>
                    <th className="erp-th text-center">{renderFactorySortHeader('رصيد منتج تام', 'finalProductBalance', true)}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {factoryGeneralSortedRows.map((row) => (
                    <tr key={row.key} className="hover:bg-[var(--color-bg)]/70/40">
                      <td className="px-4 py-3 text-sm font-bold">{row.lineName}</td>
                      <td className="px-4 py-3 text-sm">{row.supervisorName}</td>
                      <td className="px-4 py-3 text-sm">{row.productName}</td>
                      <td className="px-4 py-3 text-sm text-center font-bold tabular-nums">{formatNumber(row.totalProducedQty)}</td>
                      <td className="px-4 py-3 text-sm text-center tabular-nums">{formatNumber(row.productionWorkers)}</td>
                      <td className="px-4 py-3 text-sm text-center tabular-nums">{formatNumber(row.avgWorkersPerReport)}</td>
                      <td className="px-4 py-3 text-sm text-center tabular-nums">
                        {canViewCosts ? formatCost(row.unitCost) : '—'}
                      </td>
                      <td className="px-4 py-3 text-sm text-center tabular-nums">{formatNumber(row.totalDays)}</td>
                      <td className="px-4 py-3 text-sm text-center tabular-nums">{formatNumber(row.reportsCount)}</td>
                      <td className="px-4 py-3 text-sm text-center tabular-nums">{formatNumber(row.decomposedBalance)}</td>
                      <td className="px-4 py-3 text-sm text-center tabular-nums">{formatNumber(row.finishedBalance)}</td>
                      <td className="px-4 py-3 text-sm text-center tabular-nums">{formatNumber(row.finalProductBalance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[var(--color-bg)] font-bold">
                    <td className="px-4 py-3 text-sm" colSpan={3}>الإجمالي</td>
                    <td className="px-4 py-3 text-sm text-center tabular-nums">{formatNumber(factoryGeneralSummary.produced)}</td>
                    <td className="px-4 py-3 text-sm text-center tabular-nums">{formatNumber(factoryGeneralSummary.productionWorkers)}</td>
                    <td className="px-4 py-3 text-sm text-center">—</td>
                    <td className="px-4 py-3 text-sm text-center tabular-nums">{canViewCosts ? formatCost(factoryGeneralSummary.avgUnitCost) : '—'}</td>
                    <td className="px-4 py-3 text-sm text-center">—</td>
                    <td className="px-4 py-3 text-sm text-center tabular-nums">{formatNumber(factoryGeneralSummary.reports)}</td>
                    <td className="px-4 py-3 text-sm text-center">—</td>
                    <td className="px-4 py-3 text-sm text-center">—</td>
                    <td className="px-4 py-3 text-sm text-center">—</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </OpsDashPanel>
      ) : (
        <div className="space-y-4">
          <OpsDashPanel
            accent="production"
            bodyClassName="p-0 overflow-hidden"
            loading={referenceDataLoading}
            loadingLabel="جاري تحميل الفلاتر…"
          >
            {reportsFilterBar}
          </OpsDashPanel>
          {reportGroupBy !== 'none' ? (
            <>
              {groupedReports.length === 0 ? (
                <OpsDashPanel
                  accent="production"
                  loading={rangeLoading}
                  loadingLabel="جاري تحميل التقارير…"
                >
                  <div className="py-16 text-center text-[var(--color-text-muted)]">
                    {reportsListEmptyTitle}
                  </div>
                </OpsDashPanel>
              ) : groupedReports.map((group) => (
                <OpsDashPanel
                  key={group.key}
                  accent="production"
                  bodyClassName="p-0 overflow-hidden"
                  loading={rangeLoading}
                  loadingLabel="جاري التحديث…"
                >
                  <div className="px-4 py-3 border-b border-[var(--color-border)] bg-[var(--color-bg)]/60 flex flex-wrap items-center gap-3">
                    <span className="text-sm font-black text-[var(--color-text)]">{group.label || 'غير محدد'}</span>
                    <span className="text-xs font-bold text-[var(--color-text-muted)]">{group.reports.length} تقرير</span>
                    <span className="text-xs font-bold text-[rgb(var(--color-success))]">إنتاج: {formatNumber(group.produced)}</span>
                    <span className="text-xs font-bold text-[rgb(var(--color-danger))]">هالك: {formatNumber(group.waste)}</span>
                  </div>
                  <SelectableTable<ProductionReport>
                    tableId={`production-reports-${reportGroupBy}-${group.key}`}
                    data={group.reports}
                    columns={reportColumns}
                    selectAllScope="filtered"
                    enableColumnVisibility
                    enableSearch={false}
                    highlightRowId={highlightReportId}
                    getId={(r) => r.id || r.reportCode || `${r.date}-${r.lineId}-${r.employeeId}-${r.productId}`}
                    bulkActions={reportBulkActions}
                    renderActions={renderReportActions}
                    onRowClick={(row) => {
                      setSelectedReportDrawer(row);
                      setReportDrawerTab('summary');
                    }}
                    emptyIcon="bar_chart"
                    emptyTitle={reportsListEmptyTitle}
                    emptySubtitle={reportsListEmptySubtitle}
                  />
                </OpsDashPanel>
              ))}
              {reportTableFooter}
            </>
          ) : (
            <OpsDashPanel
              accent="production"
              bodyClassName="p-0 overflow-hidden"
              loading={rangeLoading}
              loadingLabel={rangeLoading ? 'جاري تحميل التقارير…' : 'جاري التحديث…'}
            >
            <SelectableTable<ProductionReport>
              tableId="production-reports-main"
              data={searchFilteredReports}
              columns={reportColumns}
              selectAllScope="filtered"
              enableColumnVisibility
              enableSearch={false}
              highlightRowId={highlightReportId}
              getId={(r) => r.id || r.reportCode || `${r.date}-${r.lineId}-${r.employeeId}-${r.productId}`}
              bulkActions={reportBulkActions}
              renderActions={renderReportActions}
              onRowClick={(row) => {
                setSelectedReportDrawer(row);
                setReportDrawerTab('summary');
              }}
              emptyIcon="bar_chart"
              emptyTitle={reportsListEmptyTitle}
              emptySubtitle={reportsListEmptySubtitle}
              footer={reportTableFooter}
            />
            </OpsDashPanel>
          )}
        </div>
      )}
      {viewMode === 'range' && (
        <DataPaginationFooter
          page={rangePage}
          itemCount={productionReports.length}
          itemLabel="تقرير"
          hasPrevious={rangePage > 1}
          hasNext={rangeHasMore}
          onPrevious={handlePreviousRange}
          onNext={() => void handleLoadMoreRange()}
          loading={rangeLoading}
        />
      )}

      {/* Fixed-size WhatsApp share image render target */}
      <ProductionReportShareCardTarget
        row={shareCardRow}
        targetRef={shareCardRef}
        printSettings={printTemplate}
      />

      {/* Hidden print components (parked off-screen — never use right:0 + z-index:-1; it shows through page gaps) */}
      <div
        aria-hidden
        style={{
          position: 'fixed',
          left: '-9999px',
          top: 0,
          pointerEvents: 'none',
          direction: 'rtl',
          width: 'max-content',
          minWidth: 640,
          maxWidth: 'none',
          overflow: 'visible',
        }}
      >
        <ProductionReportPrint
          ref={bulkPrintRef}
          title={bulkPrintTitle}
          subtitle={`${printRows.length} تقرير`}
          rows={printRows}
          totals={printTotals}
          printSettings={printTemplate}
        />
        {bulkSinglePrintRows?.map((row, idx) => (
          <SingleReportPrint
            key={`${row.reportId || row.date}-${idx}`}
            ref={(el) => {
              bulkSinglePrintRefs.current[idx] = el;
            }}
            report={row}
            printSettings={printTemplate}
          />
        ))}
      </div>

      {/* Unit cost breakdown modal */}
      {costDetailReport && canViewCosts && (
        <ManagedModalPortal>
        <div
          className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setCostDetailReport(null)}
        >
          <div
            className="relative bg-[var(--color-card)] rounded-[var(--border-radius-xl)] shadow-2xl w-full max-w-md border border-[var(--color-border)] max-h-[90vh] overflow-y-auto flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--color-border)] flex items-start justify-between gap-2 shrink-0">
              <div>
                <h3 className="font-black text-[var(--color-text)] text-base">تفصيل تكلفة الوحدة</h3>
                <p className="text-xs text-[var(--color-text-muted)] mt-1 font-mono font-bold">
                  {costDetailReport.reportCode || '—'}{' '}
                  <span className="font-sans font-bold">| {costDetailReport.date}</span>
                </p>
                <p className="text-sm font-bold mt-2 text-[var(--color-text)]">
                  {getProductName(
                    costDetailReport.productId,
                    costDetailReport.reportType,
                    costDetailReport.productNameSnapshot,
                  )}
                </p>
                <p className="text-xs text-[var(--color-text-muted)]">{getLineName(costDetailReport.lineId)}</p>
              </div>
              <button
                type="button"
                onClick={() => setCostDetailReport(null)}
                className="p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text)] shrink-0"
                aria-label="إغلاق"
              >
                <ReportIcon name="close" />
              </button>
            </div>
            <div className="p-5">
              <ReportCostBreakdownPanel
                breakdown={costDetailBreakdown}
                noCostSettings={noCostSettingsForBreakdown}
                report={costDetailReport}
              />
            </div>
          </div>
        </div>
        </ManagedModalPortal>
      )}

      {/* Report Drawer */}
      {selectedReportDrawer && (() => {
        const row = selectedReportDrawer;
        const linkedWo = row.workOrderId ? woMap.get(row.workOrderId) : null;
        const packagingDrawerLines = row.reportType === 'packaging' && Array.isArray(row.packagingLines) && row.packagingLines.length > 0
          ? row.packagingLines
            .map((l) => ({
              productId: String(l?.productId || '').trim(),
              quantityPieces: Math.max(0, Number(l?.quantityPieces || 0)),
            }))
            .filter((l) => l.productId && l.quantityPieces > 0)
          : [];
        const isMultiPackaging = packagingDrawerLines.length > 0;
        const reportTypeLabel = row.reportType === 'component_injection'
          ? 'تقرير حقن مكونات'
          : row.reportType === 'packaging'
            ? 'تقرير تغليف'
            : 'تقرير منتج نهائي';
        const reapplyingInventory = Boolean(row.id && reapplyingReportInventoryId === row.id);
        return (
          <ManagedModalPortal>
          <div className="fixed inset-0 z-[10050]">
            <div
              className="absolute inset-0 bg-black/35"
              onClick={() => setSelectedReportDrawer(null)}
            />
            <aside
              className="absolute top-0 right-0 h-full w-[min(460px,96vw)] bg-[var(--color-card)] border-l border-[var(--color-border)] shadow-2xl overflow-y-auto flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between">
                <div>
                  <h3 className="font-black text-[var(--color-text)] text-sm">
                    {row.reportCode || '—'} <span className="text-[var(--color-text-muted)]">| {row.date}</span>
                  </h3>
                  <p className="text-xs text-[var(--color-text-muted)] mt-1">{reportTypeLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedReportDrawer(null)}
                  className="p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                >
                  <ReportIcon name="close" />
                </button>
              </div>

              <div className="px-4 py-3 border-b border-[var(--color-border)]">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <span className="text-xs text-[var(--color-text-muted)] block mb-1">الخط</span>
                    <span className="font-bold">{getLineName(row.lineId)}</span>
                  </div>
                  <div>
                    <span className="text-xs text-[var(--color-text-muted)] block mb-1">
                      {row.reportType === 'packaging' ? 'مشرف التغليف' : 'المشرف'}
                    </span>
                    <span className="font-bold">{getEmployeeName(row.employeeId)}</span>
                  </div>
                  {row.reportType === 'component_injection' && (
                    <div>
                      <span className="text-xs text-[var(--color-text-muted)] block mb-1">الوردية</span>
                      <span className="font-bold">{getInjectionShiftLabel(row.shift)}</span>
                    </div>
                  )}
                </div>
                {row.reportType === 'packaging' && isMultiPackaging ? (
                  <div className="mt-3">
                    <span className="text-xs text-[var(--color-text-muted)] block mb-2">المنتجات المغلفة</span>
                    <ul className="space-y-2">
                      {packagingDrawerLines.map((line) => {
                        const upc = Number(_rawProducts.find((p) => p.id === line.productId)?.unitsPerCarton ?? 0);
                        const unitsPerCarton = upc > 0 ? upc : undefined;
                        return (
                          <li
                            key={`${line.productId}-${line.quantityPieces}`}
                            className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-2.5 bg-[var(--color-bg)]/50"
                          >
                            <div className="font-bold text-sm">{getProductName(line.productId, row.reportType)}</div>
                            <div className="text-xs text-[var(--color-text-muted)] mt-1 font-semibold">
                              {formatPackagingLineDisplay(line.quantityPieces, unitsPerCarton)}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : (
                  <div className="mt-3">
                    <span className="text-xs text-[var(--color-text-muted)] block mb-1">المنتج</span>
                    <span className="font-bold text-sm">
                      {getProductName(row.productId, row.reportType, row.productNameSnapshot)}
                    </span>
                  </div>
                )}
              </div>

              <div className="px-4 pt-3">
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { label: 'summary', text: 'الملخص' },
                    { label: 'cost', text: 'التكلفة' },
                    { label: 'notes', text: 'ملاحظات' },
                  ] as const).map((tab) => (
                    <button
                      key={tab.label}
                      type="button"
                      onClick={() => setReportDrawerTab(tab.label)}
                      className={`h-8 rounded-[var(--border-radius-base)] text-xs font-bold border ${
                        reportDrawerTab === tab.label
                          ? 'border-primary/30 bg-primary/10 text-primary'
                          : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
                      }`}
                    >
                      {tab.text}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 flex-1">
                {reportDrawerTab === 'summary' && (
                  <div className="space-y-3 text-sm">
                    <div className={`grid gap-3 ${row.reportType === 'packaging' ? 'grid-cols-1' : 'grid-cols-2'}`}>
                      <div className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-3">
                        <span className="text-xs text-[var(--color-text-muted)] block mb-1">
                          {row.reportType === 'packaging' ? 'الكمية المغلفة (قطع)' : 'الكمية المنتجة'}
                        </span>
                        <span className="font-black text-[rgb(var(--color-success))]">{formatNumber(row.quantityProduced)}</span>
                        {row.reportType === 'packaging' && isMultiPackaging ? (
                          <p className="text-[11px] text-[var(--color-text-muted)] mt-1 font-semibold leading-relaxed">
                            مجموع القطع عبر المنتجات المسجّلة في التقرير.
                          </p>
                        ) : null}
                      </div>
                      {row.reportType !== 'packaging' && (
                        <div className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-3">
                          <span className="text-xs text-[var(--color-text-muted)] block mb-1">هالك</span>
                          <span className="font-black text-[rgb(var(--color-danger))]">{formatNumber(deriveReportWaste(row))}</span>
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-3">
                        <span className="text-xs text-[var(--color-text-muted)] block mb-1">
                          {row.reportType === 'packaging' ? 'إجمالي العمالة (اختياري)' : 'عدد العمال'}
                        </span>
                        <span className="font-bold">{formatNumber(row.workersCount)}</span>
                      </div>
                      <div className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-3">
                        <span className="text-xs text-[var(--color-text-muted)] block mb-1">ساعات العمل</span>
                        <span className="font-bold">{formatNumber(row.workHours)}</span>
                      </div>
                    </div>
                    {row.reportType !== 'packaging' && (
                      <div className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-3 text-xs font-bold text-[var(--color-text-muted)]">
                        إ:{row.workersProductionCount ?? 0} | ت:{row.workersPackagingCount ?? 0} | ج:{row.workersQualityCount ?? 0} | ص:{row.workersMaintenanceCount ?? 0} | خ:{row.workersExternalCount ?? 0}
                        {' '}| غ:{row.absentAssignments ?? 0}
                      </div>
                    )}
                    <div className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-3">
                      <span className="text-xs text-[var(--color-text-muted)] block mb-2 font-bold">تحويلات مرتبطة</span>
                      {linkedReportTransfers.length === 0 ? (
                        <p className="text-xs text-[var(--color-text-muted)]">لا توجد تحويلات مرتبطة بهذا التقرير.</p>
                      ) : (
                        <ul className="space-y-2">
                          {linkedReportTransfers.map((tr) => (
                            <li key={tr.id} className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-mono font-bold">{tr.referenceNo}</span>
                              <span>{tr.status === 'approved' ? 'معتمد' : tr.status === 'pending' ? 'معلق' : tr.status}</span>
                              <Link
                                to={withTenantPath(tenantSlug, '/inventory/transfer-approvals')}
                                className="text-primary font-bold hover:underline"
                              >
                                عرض
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {reportDrawerTab === 'cost' && (
                  <div className="space-y-3 text-sm">
                    {canViewCosts ? (
                      <ReportCostBreakdownPanel
                        breakdown={drawerCostBreakdown}
                        noCostSettings={noCostSettingsForBreakdown}
                        report={row}
                      />
                    ) : (
                      <div className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-3 text-sm text-[var(--color-text-muted)]">
                        لا تملك صلاحية عرض التكلفة.
                      </div>
                    )}
                  </div>
                )}

                {reportDrawerTab === 'notes' && (
                  <div className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-3 text-sm">
                    {row.notes?.trim() ? row.notes : 'لا توجد ملاحظات.'}
                  </div>
                )}
              </div>

              <div className="sticky bottom-10 bg-[var(--color-card)] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-[var(--color-border)] grid grid-cols-4 gap-2">
                <Button
                  type="button"
                  onClick={() => {
                    triggerSinglePrint(row);
                  }}
                  className="h-9 rounded-[var(--border-radius-base)] border border-[var(--color-border)] text-xs font-bold"
                >
                  طباعة
                </Button>
                <Button
                  type="button"
                  onClick={() => void handleReapplyReportInventory(row)}
                  disabled={reapplyingInventory || !row.id || !can('inventory.transactions.create')}
                  className="h-9 rounded-[var(--border-radius-base)] border border-[var(--color-border)] text-xs font-bold disabled:opacity-50"
                >
                  {reapplyingInventory ? 'جاري...' : 'ترحيل'}
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    const rt = resolveReportType(row.reportType);
                    const canEditHere = reportsUpdateEnabled && (
                      can('reports.edit') || (rt === 'packaging' && can('reports.packaging.create'))
                    );
                    if (!canEditHere) {
                      setSaveToastType('error');
                      setSaveToast('غير مصرح لك بتعديل التقارير');
                      setTimeout(() => setSaveToast(null), 3000);
                      return;
                    }
                    openEdit(row);
                    setSelectedReportDrawer(null);
                  }}
                  disabled={!reportsUpdateEnabled || (
                    !can('reports.edit')
                    && !(resolveReportType(row.reportType) === 'packaging' && can('reports.packaging.create'))
                  )}
                  className="h-9 rounded-[var(--border-radius-base)] border border-[var(--color-border)] text-xs font-bold"
                >
                  تعديل
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    if (linkedWo) {
                      setViewWOReport(row);
                      setSelectedReportDrawer(null);
                    }
                  }}
                  disabled={!linkedWo}
                  className="h-9 rounded-[var(--border-radius-base)] border border-[var(--color-border)] text-xs font-bold disabled:opacity-50"
                >
                  أمر الشغل
                </Button>
              </div>
            </aside>
          </div>
          </ManagedModalPortal>
        );
      })()}

      {/* Create / Edit Report Modal */}
      {showModal && (canCreateFinishedReports || can('reports.packaging.create') || can('reports.edit') || canManageComponentInjectionReports) && (
        <ManagedModalPortal>
        <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4">
          <div
            className="relative flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[var(--border-radius-xl)] border border-[var(--color-border)] bg-[var(--color-card)] shadow-2xl sm:rounded-[var(--border-radius-xl)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3 sm:px-6 sm:py-5">
              <h3 className="min-w-0 truncate text-base font-bold sm:text-lg">
                {editId
                  ? (form.reportType === 'component_injection'
                    ? 'تعديل تقرير مكون حقن'
                    : form.reportType === 'packaging'
                      ? 'تعديل تقرير تغليف'
                      : 'تعديل تقرير إنتاج')
                  : (form.reportType === 'component_injection'
                    ? 'إنشاء تقرير مكون حقن'
                    : form.reportType === 'packaging'
                      ? 'إنشاء تقرير تغليف'
                      : 'إنشاء تقرير إنتاج')}
              </h3>
              <button onClick={() => { setShowModal(false); setEditId(null); setLaborOnlyEdit(false); setSaveToast(null); }} className="text-[var(--color-text-muted)] hover:text-[var(--color-text-muted)] transition-colors">
                <ReportIcon name="close" />
              </button>
            </div>
            <div className="p-4 sm:p-6 space-y-5 overflow-y-auto">
              {laborOnlyEdit ? (
                <>
                  <div className="rounded-[var(--border-radius-lg)] border border-primary/20 bg-primary/5 p-3 text-xs font-semibold leading-relaxed text-[var(--color-text-muted)]">
                    لهذا التقرير حركة مخزون مرتبطة؛ المتاح هنا تعديل العمالة وساعات العمل فقط.
                  </div>
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                    <div className="col-span-2 flex items-center justify-between gap-3 rounded-[var(--border-radius-lg)] border border-primary/20 bg-primary/5 px-3 py-2.5 lg:col-span-1">
                      <span className="text-xs font-bold text-[var(--color-text-muted)]">إجمالي العمالة</span>
                      <output className="text-lg font-black tabular-nums text-primary" aria-label="إجمالي العمالة">
                        {formWorkersTotal || 0}
                      </output>
                    </div>
                    {[
                      ['عمالة إنتاج', 'workersProductionCount'],
                      ['عمالة تغليف', 'workersPackagingCount'],
                      ['عمالة جودة', 'workersQualityCount'],
                      ['عمالة صيانة', 'workersMaintenanceCount'],
                      ['عمالة خارجية', 'workersExternalCount'],
                    ].map(([label, field]) => (
                      <div key={field} className="space-y-1">
                        <label className="block text-xs font-bold text-[var(--color-text-muted)]">{label}</label>
                        <input
                          type="number"
                          min={0}
                          className="w-full rounded-[var(--border-radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-sm font-medium outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                          value={Number(form[field as keyof typeof form] || 0) || ''}
                          onChange={(event) => setForm((prev) => ({
                            ...prev,
                            [field]: Number(event.target.value || 0),
                          }))}
                          placeholder="0"
                        />
                      </div>
                    ))}
                    <div className="col-span-2 space-y-1 lg:col-span-1">
                      <label className="block text-xs font-bold text-[var(--color-text-muted)]">ساعات العمل *</label>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        className="w-full rounded-[var(--border-radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-sm font-medium outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                        value={form.workHours || ''}
                        onChange={(event) => setForm((prev) => ({ ...prev, workHours: Number(event.target.value || 0) }))}
                        placeholder="0"
                      />
                    </div>
                  </div>
                </>
              ) : (
              <>
              {canChooseReportType && (
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[var(--color-text-muted)]">نوع التقرير</label>
                  <Select
                    value={form.reportType}
                    onValueChange={(value) => {
                      const nextType = resolveReportType(value as ProductionReport['reportType']);
                      if (!availableReportTypes.includes(nextType)) return;
                      if (nextType === 'component_injection' && !canManageComponentInjectionReports) return;
                      if (nextType === 'finished_product' && forceInjectionOnly) return;
                      setForm({
                        ...form,
                        reportType: nextType,
                        workOrderId: '',
                        lineId: '',
                        ...(nextType === 'component_injection' ? { shift: '' as ProductionReportShift | '' } : {}),
                        ...(nextType === 'packaging'
                          ? {
                            packagingLines: form.packagingLines?.length
                              ? form.packagingLines
                              : [newEmptyPackagingLine()],
                            productId: '',
                            quantityProduced: 0,
                          }
                          : { packagingLines: [] }),
                      });
                    }}
                  >
                    <SelectTrigger className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm p-3.5 font-medium">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {availableReportTypes.includes('finished_product') && (
                        <SelectItem value="finished_product">تقرير إنتاج عادي</SelectItem>
                      )}
                      {availableReportTypes.includes('component_injection') && (
                        <SelectItem value="component_injection">تقرير مكون حقن</SelectItem>
                      )}
                      {availableReportTypes.includes('packaging') && (
                        <SelectItem value="packaging">تقرير تغليف</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {/* Work Order Selector */}
              {!editId && (can('workOrders.view') || canCreateForAnySupervisor) && (() => {
                const activeWOs = workOrders.filter((w) => {
                  if (w.status !== 'pending' && w.status !== 'in_progress' && w.status !== 'paused') return false;
                  if (!workOrderMatchesReportType(w, resolveReportType(form.reportType))) return false;
                  if (!shouldLockEmployeeToCurrent || !currentEmployee?.id) return true;
                  return w.supervisorId === currentEmployee.id;
                });
                const workOrderOptions = [
                  { value: '', label: 'بدون أمر شغل' },
                  ...activeWOs.map((wo) => {
                    const pName = _rawProducts.find((p) => p.id === wo.productId)?.name ?? '';
                    const lName = _rawLines.find((l) => l.id === wo.lineId)?.name ?? '';
                    const remaining = wo.quantity - (wo.producedQuantity || 0);
                    const orderNumber = String(wo.workOrderNumber || '').trim();
                    return {
                      value: wo.id!,
                      label: `${orderNumber ? `${orderNumber} — ` : ''}${pName} — ${lName} — متبقي: ${remaining} وحدة`,
                      keywords: [orderNumber, pName, lName, wo.id].filter(Boolean).join(' '),
                    };
                  }),
                ];
                return (
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[var(--color-text-muted)]">
                      <ReportIcon name="assignment" className="text-sm align-middle ml-1 text-primary inline" />
                      أمر شغل (اختياري)
                    </label>
                    <SearchableSelect
                      options={workOrderOptions}
                      value={form.workOrderId}
                      onChange={(value) => {
                        if (!value) {
                          setForm({ ...form, workOrderId: '' });
                          return;
                        }
                        const wo = activeWOs.find((w) => w.id === value);
                        if (!wo) {
                          setForm({ ...form, workOrderId: '' });
                          return;
                        }
                        setForm({
                          ...form,
                          workOrderId: wo.id ?? '',
                          lineId: wo.lineId,
                          productId: wo.productId,
                          reportType: wo.workOrderType === 'component_injection' ? 'component_injection' : resolveReportType(form.reportType),
                          employeeId: shouldLockEmployeeToCurrent && currentEmployee?.id ? currentEmployee.id : wo.supervisorId,
                        });
                      }}
                      placeholder="بدون أمر شغل"
                      searchPlaceholder="ابحث برقم أمر الشغل أو الصنف أو الخط"
                      className="w-full"
                    />
                    <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
                      أمر الشغل اختياري. يمكن الحفظ بدون اختيار أمر شغل.
                    </p>
                  </div>
                );
              })()}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[var(--color-text-muted)]">التاريخ *</label>
                  <input
                    type="date"
                    className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                  />
                </div>
                {form.reportType === 'component_injection' ? (
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[var(--color-text-muted)]">الوردية *</label>
                    <Select
                      value={form.shift || undefined}
                      onValueChange={(value) => setForm({
                        ...form,
                        shift: value as ProductionReportShift,
                      })}
                    >
                      <SelectTrigger className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm p-3.5 font-medium">
                        <SelectValue placeholder="اختر الوردية" />
                      </SelectTrigger>
                      <SelectContent>
                        {INJECTION_SHIFT_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[var(--color-text-muted)]">
                    {form.reportType === 'packaging' ? 'مشرف التغليف *' : 'المشرف *'}
                  </label>
                  {shouldLockEmployeeToCurrent && currentEmployee ? (
                    <input
                      type="text"
                      readOnly
                      value={currentEmployee.name}
                      className="w-full border border-[var(--color-border)] bg-[var(--color-surface-hover)]/70 rounded-[var(--border-radius-lg)] text-sm p-3.5 outline-none font-bold text-[var(--color-text-muted)]"
                    />
                  ) : (
                    <SearchableSelect
                      placeholder="اختر المشرف"
                      options={employees.filter((s) => s.level === 2).map((s) => ({ value: s.id, label: s.name }))}
                      value={form.employeeId}
                      onChange={(v) => setForm({ ...form, employeeId: v })}
                    />
                  )}
                </div>
                )}
              </div>
              {form.reportType === 'component_injection' && (
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[var(--color-text-muted)]">المشرف *</label>
                  {shouldLockEmployeeToCurrent && currentEmployee ? (
                    <input
                      type="text"
                      readOnly
                      value={currentEmployee.name}
                      className="w-full border border-[var(--color-border)] bg-[var(--color-surface-hover)]/70 rounded-[var(--border-radius-lg)] text-sm p-3.5 outline-none font-bold text-[var(--color-text-muted)]"
                    />
                  ) : (
                    <SearchableSelect
                      placeholder="اختر المشرف"
                      options={employees.filter((s) => s.level === 2).map((s) => ({ value: s.id, label: s.name }))}
                      value={form.employeeId}
                      onChange={(v) => setForm({ ...form, employeeId: v })}
                    />
                  )}
                </div>
              )}
              <div className={`grid gap-4 ${form.reportType === 'packaging' ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[var(--color-text-muted)]">
                    {form.reportType === 'component_injection'
                      ? 'الخط *'
                      : (form.reportType === 'packaging' || isPackagingLineForm ? 'خط التغليف *' : 'خط الإنتاج *')}
                  </label>
                  <SearchableSelect
                    placeholder="اختر الخط"
                    options={selectableLines.map((l) => ({
                      value: l.id!,
                      label: l.isPackagingLine ? `${l.name} (تغليف)` : l.name,
                    }))}
                    value={form.lineId}
                    onChange={(v) => setForm({ ...form, lineId: v, workOrderId: '' })}
                  />
                </div>
                {form.reportType !== 'packaging' && (
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[var(--color-text-muted)]">
                    {form.reportType === 'component_injection' ? 'اسم المكون *' : 'المنتج *'}
                  </label>
                  <VoucherItemCombobox
                    placeholder={form.reportType === 'component_injection' ? 'ابحث أو امسح كود المكون' : 'ابحث بالاسم أو امسح الباركود'}
                    options={selectableProductPicker.options}
                    catalog={selectableProductPicker.catalog}
                    value={form.productId}
                    onChange={(v) => setForm({ ...form, productId: v, workOrderId: '' })}
                  />
                </div>
                )}
              </div>
              {form.reportType === 'packaging' && (
                <div className="space-y-3 rounded-[var(--border-radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)]/50 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <label className="block text-sm font-bold text-[var(--color-text-muted)]">المنتجات المغلفة *</label>
                      <p className="text-[11px] font-medium leading-relaxed text-[var(--color-text-muted)]">
                        نوع خانة الكمية يُحدَّد تلقائيًا من بطاقة المنتج وليس اختيارًا يدويًا: إن وُجد «قطع لكل كرتونة» يظهر إدخال الكراتين فقط؛ وإلا يظهر إدخال القطع فقط — دون خلط الاثنين في خانة واحدة.
                      </p>
                    </div>
                    <Button
                      type="button"
                      title="إضافة صف منتج جديد. بعد اختيار المنتج تظهر خانة الكمية المناسبة تلقائيًا حسب بطاقة المنتج."
                      className="shrink-0 inline-flex items-center gap-1 rounded-[var(--border-radius-lg)] border border-primary/25 bg-primary/5 px-3 py-2 text-xs font-bold text-primary hover:bg-primary/10 transition-colors"
                      onClick={() => setForm((prev) => ({
                        ...prev,
                        packagingLines: [...(prev.packagingLines || []), newEmptyPackagingLine()],
                      }))}
                    >
                      إضافة منتج
                    </Button>
                  </div>
                  {(form.packagingLines || []).map((row, idx) => {
                    const hasProduct = Boolean(String(row.productId || '').trim());
                    const upc = hasProduct
                      ? Math.floor(Number(getUnitsPerCarton(row.productId) ?? 0))
                      : 0;
                    const cartonMode = upc > 0;
                    const productSpan = !hasProduct
                      ? 'sm:col-span-6'
                      : cartonMode
                        ? (upc > 1 ? 'sm:col-span-5' : 'sm:col-span-6')
                        : 'sm:col-span-6';
                    const cartonSpan = upc > 1 ? 'sm:col-span-3' : 'sm:col-span-4';
                    return (
                      <div key={idx} className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                        <div className={cn('space-y-1', productSpan)}>
                          <span className="text-[11px] font-bold text-[var(--color-text-muted)]">المنتج</span>
                          <VoucherItemCombobox
                            placeholder="ابحث بالاسم أو امسح الباركود"
                            options={selectableProductPicker.options}
                            catalog={selectableProductPicker.catalog}
                            value={row.productId}
                            onChange={(v) => setForm((prev) => {
                              const next = [...(prev.packagingLines || [])];
                              next[idx] = { ...newEmptyPackagingLine(), productId: v };
                              return { ...prev, packagingLines: next };
                            })}
                          />
                        </div>
                        {!hasProduct ? (
                          <div className="sm:col-span-4 space-y-1">
                            <span className="text-[11px] font-bold text-[var(--color-text-muted)]">الكمية</span>
                            <p className="text-[10px] font-medium leading-relaxed text-[var(--color-text-muted)]">
                              اختر المنتج أولًا. بعدها يظهر إما حقل كراتين فقط (إن وُجد «قطع لكل كرتونة» في بطاقة المنتج) أو حقل قطع فقط — لا يُدخل الاثنان معًا في خانة واحدة.
                            </p>
                          </div>
                        ) : cartonMode ? (
                          <>
                            <div className={cn('space-y-1', cartonSpan)}>
                              <span className="text-[11px] font-bold text-[var(--color-text-muted)]">الكراتين *</span>
                              <p className="text-[10px] font-medium leading-relaxed text-[var(--color-text-muted)]">
                                {`كل كرتونة = ${upc} قطعة — أدخل عدد الكراتين الكاملة هنا فقط (وليس إجمالي القطع).`}
                              </p>
                              <input
                                type="number"
                                min={0}
                                className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3 outline-none font-medium transition-all"
                                value={hideZeroForInput(row.quantityCartons ?? 0) as number | string}
                                onChange={(e) => setForm((prev) => {
                                  const next = [...(prev.packagingLines || [])];
                                  const raw = e.target.value === '' ? 0 : Number(e.target.value);
                                  next[idx] = {
                                    ...next[idx],
                                    quantityCartons: Math.max(0, Math.floor(Number.isFinite(raw) ? raw : 0)),
                                  };
                                  return { ...prev, packagingLines: next };
                                })}
                                placeholder="0"
                              />
                            </div>
                            {upc > 1 ? (
                              <div className="sm:col-span-2 space-y-1">
                                <span className="text-[11px] font-bold text-[var(--color-text-muted)]">
                                  {`متبقي (قطع، حتى ${upc - 1})`}
                                </span>
                                <p className="text-[10px] font-medium leading-relaxed text-[var(--color-text-muted)]">
                                  قطع أقل من كرتونة كاملة؛ تُحسب مع الكراتين لإجمالي القطع.
                                </p>
                                <input
                                  type="number"
                                  min={0}
                                  max={upc - 1}
                                  className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3 outline-none font-medium transition-all"
                                  value={hideZeroForInput(row.remainderPieces ?? 0) as number | string}
                                  onChange={(e) => setForm((prev) => {
                                    const next = [...(prev.packagingLines || [])];
                                    const num = e.target.value === '' ? 0 : Number(e.target.value);
                                    const raw = Math.floor(num);
                                    const rem = Math.max(0, Math.min(upc - 1, Number.isFinite(raw) ? raw : 0));
                                    next[idx] = { ...next[idx], remainderPieces: rem };
                                    return { ...prev, packagingLines: next };
                                  })}
                                  placeholder="0"
                                />
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <div className="sm:col-span-4 space-y-1">
                            <span className="text-[11px] font-bold text-[var(--color-text-muted)]">الكمية (قطعة) *</span>
                            <p className="text-[10px] font-medium leading-relaxed text-[var(--color-text-muted)]">
                              لا يوجد في بطاقة هذا المنتج «قطع لكل كرتونة» — أدخل إجمالي القطع فقط (وليس عدد الكراتين).
                            </p>
                            <input
                              type="number"
                              min={0}
                              className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3 outline-none font-medium transition-all"
                              value={row.quantityPieces || ''}
                              onChange={(e) => setForm((prev) => {
                                const next = [...(prev.packagingLines || [])];
                                next[idx] = { ...next[idx], quantityPieces: Number(e.target.value) };
                                return { ...prev, packagingLines: next };
                              })}
                              placeholder="0"
                            />
                          </div>
                        )}
                        <div className={cn('flex sm:justify-end', cartonMode && upc > 1 ? 'sm:col-span-2' : 'sm:col-span-2')}>
                          <Button
                            type="button"
                            disabled={(form.packagingLines || []).length <= 1}
                            className="text-sm font-bold text-[rgb(var(--color-danger))] disabled:opacity-40 disabled:cursor-not-allowed px-2 py-2"
                            onClick={() => setForm((prev) => ({
                              ...prev,
                              packagingLines: (prev.packagingLines || []).filter((_, i) => i !== idx),
                            }))}
                          >
                            حذف
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                  <div className="flex justify-center border-t border-[var(--color-border)] pt-3 mt-1">
                    <Button
                      type="button"
                      title="إضافة صف منتج جديد. بعد اختيار المنتج تظهر خانة الكمية المناسبة تلقائيًا حسب بطاقة المنتج."
                      className="inline-flex items-center gap-1 rounded-[var(--border-radius-lg)] border border-primary/25 bg-primary/5 px-3 py-2 text-xs font-bold text-primary hover:bg-primary/10 transition-colors"
                      onClick={() => setForm((prev) => ({
                        ...prev,
                        packagingLines: [...(prev.packagingLines || []), newEmptyPackagingLine()],
                      }))}>
                    إضافة منتج
                  </Button>
                  </div>
                  <p className="text-[11px] font-semibold text-[var(--color-text-muted)] leading-relaxed">
                    تقرير تغليف: الكميات للتتبع فقط ولا تُحسب في إنجاز أمر الشغل. إن وُجد «قطع لكل كرتونة» للمنتج يُدخل الكراتين والمتبقي حسب الحقول؛ وإلا القطع فقط. يمكن إدخال إجمالي العمالة اختياريًا أدناه. يمكن تسجيل أكثر من تقرير تغليف لنفس المنتج في اليوم.
                  </p>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {form.reportType !== 'packaging' && (
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[var(--color-text-muted)]">
                    {isPackagingLineForm ? 'الكمية المغلفة *' : 'الكمية المنتجة *'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formQuantityDerivedFromWorkerOutputs ? formWorkerOutputTotal || '' : form.quantityProduced || ''}
                    onChange={(e) => setForm({ ...form, quantityProduced: Number(e.target.value) })}
                    readOnly={formQuantityDerivedFromWorkerOutputs}
                    className={cn(
                      'w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none transition-all',
                      formQuantityDerivedFromWorkerOutputs ? 'bg-[var(--color-surface-hover)]/70 font-black text-primary' : 'font-medium',
                    )}
                    placeholder="0"
                  />
                  {formQuantityDerivedFromWorkerOutputs ? (
                    <p className="text-[11px] font-semibold text-[var(--color-text-muted)] leading-relaxed">
                      تُحسب الكمية تلقائيًا من إجمالي إنتاج العمالة أدناه ولا تُدخل يدويًا لهذا المنتج الفردي.
                    </p>
                  ) : null}
                  {isPackagingLineForm && form.reportType === 'finished_product' ? (
                    <p className="text-[11px] font-semibold text-[var(--color-text-muted)] leading-relaxed">
                      خط تغليف: الكمية للتتبع فقط ولا تُحسب في إنجاز أمر الشغل عند الربط. لا يلزم إدخال تفاصيل العمالة.
                    </p>
                  ) : null}
                </div>
                )}
                {form.reportType === 'component_injection' && (
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[var(--color-text-muted)]">هالك المكونات</label>
                    <input
                      type="number"
                      min={0}
                      className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                      value={totalComponentScrapQty || ''}
                      onChange={(e) => {
                        const qty = Number(e.target.value || 0);
                        if (qty > 0) {
                          setForm((prev) => ({
                            ...prev,
                            componentScrapItems: [{ materialId: '__total__', materialName: 'هالك مكونات', quantity: qty }],
                          }));
                          return;
                        }
                        setForm((prev) => ({ ...prev, componentScrapItems: [] }));
                      }}
                      placeholder="0"
                    />
                  </div>
                )}
              </div>
              {form.reportType === 'component_injection' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[var(--color-text-muted)]">إجمالي العمالة</label>
                    <input
                      type="number"
                      min={0}
                      className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                      value={form.workersCount || ''}
                      onChange={(e) => setForm({ ...form, workersCount: Number(e.target.value) })}
                      placeholder="0"
                    />
                    {formLineWorkers.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          handleViewWorkers({
                            ...form,
                            id: editId || undefined,
                          } as ProductionReport)
                        }
                        className="text-xs text-primary font-bold hover:underline flex items-center gap-1"
                      >
                        <ReportIcon name="groups" className="text-xs" />
                        {getOperatorsCount(formLineWorkers, form.employeeId)} عامل مسجل على الخط — اضغط لتسجيل الحضور والغياب
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[var(--color-text-muted)]">ساعات العمل *</label>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                      value={form.workHours || ''}
                      onChange={(e) => setForm({ ...form, workHours: Number(e.target.value) })}
                      placeholder="0"
                    />
                  </div>
                </div>
              ) : (isPackagingLineForm || form.reportType === 'packaging') ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {form.reportType === 'packaging' && (
                    <div className="space-y-2">
                      <label className="block text-sm font-bold text-[var(--color-text-muted)]">إجمالي العمالة (اختياري)</label>
                      <input
                        type="number"
                        min={0}
                        className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                        value={form.workersCount || ''}
                        onChange={(e) => setForm({ ...form, workersCount: Number(e.target.value) })}
                        placeholder="0"
                      />
                    </div>
                  )}
                  <div className={`space-y-2 ${form.reportType === 'packaging' ? '' : 'sm:col-span-2'}`}>
                    <label className="block text-sm font-bold text-[var(--color-text-muted)]">ساعات العمل *</label>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                      value={form.workHours || ''}
                      onChange={(e) => setForm({ ...form, workHours: Number(e.target.value) })}
                      placeholder="0"
                    />
                  </div>
                  {formLineWorkers.length > 0 && (
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleViewWorkers({
                            ...form,
                            id: editId || undefined,
                          } as ProductionReport)
                        }
                        className="text-xs text-primary font-bold hover:underline flex items-center gap-1"
                      >
                        <ReportIcon name="groups" className="text-xs" />
                        {getOperatorsCount(formLineWorkers, form.employeeId)} عامل مسجل على الخط — اضغط لتسجيل الحضور والغياب
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="block text-sm font-bold text-[var(--color-text-muted)]">إجمالي العمالة (محسوب) *</label>
                      <input
                        type="number"
                        readOnly
                        className="w-full border border-[var(--color-border)] bg-[var(--color-surface-hover)]/70 rounded-[var(--border-radius-lg)] text-sm p-3.5 outline-none font-black text-primary"
                        value={formWorkersTotal || ''}
                        placeholder="0"
                      />
                      {formLineWorkers.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            handleViewWorkers({
                              ...form,
                              workersCount: formWorkersTotal,
                              id: editId || undefined,
                            } as ProductionReport)
                          }
                          className="text-xs text-primary font-bold hover:underline flex items-center gap-1"
                        >
                          <ReportIcon name="groups" className="text-xs" />
                          {getOperatorsCount(formLineWorkers, form.employeeId)} عامل مسجل على الخط — اضغط لتسجيل الحضور والغياب
                        </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      <label className="block text-sm font-bold text-[var(--color-text-muted)]">ساعات العمل *</label>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                        value={form.workHours || ''}
                        onChange={(e) => setForm({ ...form, workHours: Number(e.target.value) })}
                        placeholder="0"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <label className="block text-sm font-bold text-[var(--color-text-muted)]">عمالة إنتاج</label>
                      <input
                        type="number"
                        min={0}
                        className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                        value={form.workersProductionCount || ''}
                        onChange={(e) => setForm({ ...form, workersProductionCount: Number(e.target.value) })}
                        placeholder="0"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="block text-sm font-bold text-[var(--color-text-muted)]">عمالة تغليف</label>
                      <input
                        type="number"
                        min={0}
                        className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                        value={form.workersPackagingCount || ''}
                        onChange={(e) => setForm({ ...form, workersPackagingCount: Number(e.target.value) })}
                        placeholder="0"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="block text-sm font-bold text-[var(--color-text-muted)]">عمالة جودة</label>
                      <input
                        type="number"
                        min={0}
                        className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                        value={form.workersQualityCount || ''}
                        onChange={(e) => setForm({ ...form, workersQualityCount: Number(e.target.value) })}
                        placeholder="0"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="block text-sm font-bold text-[var(--color-text-muted)]">عمالة صيانة</label>
                      <input
                        type="number"
                        min={0}
                        className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                        value={form.workersMaintenanceCount || ''}
                        onChange={(e) => setForm({ ...form, workersMaintenanceCount: Number(e.target.value) })}
                        placeholder="0"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="block text-sm font-bold text-[var(--color-text-muted)]">عمالة خارجية</label>
                      <input
                        type="number"
                        min={0}
                        className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all"
                        value={form.workersExternalCount || ''}
                        onChange={(e) => setForm({ ...form, workersExternalCount: Number(e.target.value) })}
                        placeholder="0"
                      />
                    </div>
                  </div>
                </>
              )}
              {form.reportType === 'finished_product'
                && form.lineId && form.productId && form.date
                && formWorkerOutputsEnabled
                && productionWorkerSettings.performance.productionWorkerOutputEnabled ? (
                <ReportWorkerOutputsSection
                  lineId={form.lineId}
                  productId={form.productId}
                  date={form.date}
                  assignmentDate={formWorkerOutputAssignmentDate}
                  lineName={_rawLines.find((l) => l.id === form.lineId)?.name ?? form.lineId}
                  productName={_rawProducts.find((p) => p.id === form.productId)?.name ?? form.productId}
                  products={_rawProducts}
                  reportQty={effectiveFormQuantityProduced}
                  planDailyTarget={0}
                  settings={productionWorkerSettings}
                  value={form.workerOutputs || []}
                  onChange={(workerOutputs) => setForm((prev) => ({ ...prev, workerOutputs }))}
                  disabled={saving}
                />
              ) : form.reportType === 'finished_product'
                && form.lineId && form.productId && form.date
                && formWorkerOutputsEnabled ? (
                <div className="rounded-[var(--border-radius-lg)] border border-[rgb(var(--color-warning)/0.25)] bg-[rgb(var(--color-warning)/0.1)] dark:bg-[rgb(var(--color-warning)/0.15)] dark:border-[rgb(var(--color-warning)/0.25)] p-4 space-y-2">
                  <p className="text-sm font-bold text-[rgb(var(--color-warning))] dark:text-[rgb(var(--color-warning))]">إنتاج العمال غير مفعّل</p>
                  <p className="text-xs text-[rgb(var(--color-warning))] dark:text-[rgb(var(--color-warning))] leading-relaxed">
                    لإظهار قائمة العمال وإدخال إنتاج كل عامل وقياس الإنجاز على الهدف، فعّل
                    {' '}
                    <strong>«تفعيل إدخال إنتاج العمال في تقرير الإنتاج»</strong>
                    {' '}
                    من الإعدادات ← إعدادات عمال الإنتاج.
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-xs font-bold text-primary h-auto p-0"
                    onClick={() => navigate('/settings')}
                  >
                    فتح الإعدادات
                  </Button>
                </div>
              ) : null}
              <div className="space-y-2">
                <label className="block text-sm font-bold text-[var(--color-text-muted)]">ملاحظات</label>
                <textarea
                  rows={3}
                  className="w-full border border-[var(--color-border)] rounded-[var(--border-radius-lg)] text-sm focus:border-primary focus:ring-primary/20 p-3.5 outline-none font-medium transition-all resize-y"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="اكتب أي ملاحظات إضافية للتقرير..."
                />
              </div>
              </>
              )}
            </div>
            {formStandardVariancePreview && (
              <div
                className={cn(
                  'mx-4 sm:mx-6 mb-2 rounded-[var(--border-radius-lg)] border-2 p-3',
                  shareVarianceTailwindToneClass[formStandardVariancePreview.tone],
                )}
              >
                <p className="text-xs font-bold mb-1">{formStandardVariancePreview.headline}</p>
                {formStandardVariancePreview.lines.map((line, i) => (
                  <p key={i} className="text-[11px] font-semibold leading-relaxed opacity-95">
                    {line}
                  </p>
                ))}
              </div>
            )}
            {canViewCosts && effectiveFormWorkersCount > 0 && form.workHours > 0 && effectiveFormQuantityProduced > 0 && form.lineId && (
              (() => {
                const selectedSupervisorRate = supervisorHourlyRates.get(form.employeeId) ?? 0;
                const est = estimateReportCost(
                  effectiveFormWorkersCount, form.workHours, effectiveFormQuantityProduced,
                  laborSettings?.hourlyRate ?? 0,
                  selectedSupervisorRate > 0 ? selectedSupervisorRate : (laborSettings?.hourlyRate ?? 0),
                  form.lineId,
                  form.date,
                  costCenters, costCenterValues, costAllocations
                );
                return (
                  <div className="mx-4 sm:mx-6 mb-2 bg-primary/5 border border-primary/10 rounded-[var(--border-radius-lg)] p-4 flex flex-wrap items-center gap-4 sm:gap-6">
                    <div className="flex items-center gap-2">
                      <ReportIcon name="price_check" className="text-primary text-lg" />
                      <span className="text-xs font-bold text-[var(--color-text-muted)]">تكلفة تقديرية:</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs font-bold">
                      <span className="text-[var(--color-text-muted)]">عمالة: <span className="text-[var(--color-text)]">{formatCost(est.laborCost)} ج.م</span></span>
                      <span className="text-[var(--color-text-muted)]">غير مباشرة: <span className="text-[var(--color-text)]">{formatCost(est.indirectCost)} ج.م</span></span>
                      <span className="text-primary font-black">الوحدة: {formatCost(est.costPerUnit)} ج.م</span>
                    </div>
                  </div>
                );
              })()
            )}
            {/* Linked plan info */}
            {form.lineId && form.productId && (() => {
              const linked = productionPlans.find(
                (p) => p.lineId === form.lineId && p.productId === form.productId && (p.status === 'in_progress' || p.status === 'planned')
              );
              const linkedPlanAcceptsDirectReports = linked?.acceptsProductionFromReports !== false;
              const noActivePlan = !linked;
              const blockWithoutPlan = !planSettings?.allowReportWithoutPlan && noActivePlan && !editId;
              const overProduced = linkedPlanAcceptsDirectReports && linked && !planSettings?.allowOverProduction && (linked.producedQuantity ?? 0) >= linked.plannedQuantity;

              return (
                <>
                  {linked && (
                    <div className="mx-4 sm:mx-6 mb-2 bg-[rgb(var(--color-success)/0.1)] dark:bg-[rgb(var(--color-success)/0.15)] border border-[rgb(var(--color-success)/0.25)] rounded-[var(--border-radius-lg)] p-3 flex items-center gap-3">
                      <ReportIcon name="event_available" className="text-[rgb(var(--color-success))] text-lg" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-[rgb(var(--color-success))]">خطة إنتاج نشطة</p>
                        <p className="text-[11px] text-[rgb(var(--color-success))] dark:text-[rgb(var(--color-success))]">
                          {formatNumber(linked.producedQuantity ?? 0)} / {formatNumber(linked.plannedQuantity)} —
                          {' '}{Math.min(Math.round(((linked.producedQuantity ?? 0) / linked.plannedQuantity) * 100), 100)}%
                        </p>
                      </div>
                    </div>
                  )}
                  {linked && !linkedPlanAcceptsDirectReports && form.reportType !== 'packaging' && !form.workOrderId && (
                    <div className="mx-4 sm:mx-6 mb-2 bg-[var(--color-bg)] dark:bg-[var(--color-surface-hover)] border border-[var(--color-border)] rounded-[var(--border-radius-lg)] p-3 flex items-center gap-3">
                      <ReportIcon name="info" className="text-[var(--color-text-muted)] text-lg" />
                      <p className="text-xs font-bold text-[var(--color-text-muted)]">هذه الخطة لا تستقبل إنتاجًا مباشرًا من التقارير غير المرتبطة.</p>
                    </div>
                  )}
                  {blockWithoutPlan && (
                    <div className="mx-4 sm:mx-6 mb-2 bg-[rgb(var(--color-danger)/0.1)] dark:bg-[rgb(var(--color-danger)/0.15)] border border-[rgb(var(--color-danger)/0.25)] rounded-[var(--border-radius-lg)] p-3 flex items-center gap-3">
                      <ReportIcon name="block" className="text-[rgb(var(--color-danger))] text-lg" />
                      <p className="text-xs font-bold text-[rgb(var(--color-danger))]">لا يوجد خطة إنتاج نشطة لهذا المنتج — التقارير بدون خطة غير مسموحة</p>
                    </div>
                  )}
                  {overProduced && (
                    <div className="mx-4 sm:mx-6 mb-2 bg-[rgb(var(--color-warning)/0.1)] dark:bg-[rgb(var(--color-warning)/0.15)] border border-[rgb(var(--color-warning)/0.25)] rounded-[var(--border-radius-lg)] p-3 flex items-center gap-3">
                      <ReportIcon name="warning" className="text-[rgb(var(--color-warning))] text-lg" />
                      <p className="text-xs font-bold text-[rgb(var(--color-warning))]">تم الوصول للكمية المخططة — الإنتاج الزائد غير مسموح</p>
                    </div>
                  )}
                </>
              );
            })()}
            <div className="grid shrink-0 gap-3 border-t border-[var(--color-border)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex sm:flex-row sm:items-center sm:justify-end sm:px-6 sm:py-4">
              {/* {can('print') && (
                <Button
                  variant="outline"
                  onClick={() => handleSave(true)}
                  disabled={saving || !form.lineId || !form.productId || !form.employeeId || !form.quantityProduced || !form.workHours || (form.reportType !== 'component_injection' && formWorkersTotal <= 0)}
                >
                  {saving && <ReportIcon name="refresh" className="animate-spin text-sm" />}
                  <ReportIcon name="print" className="text-sm" />
                  حفظ وطباعة
                </Button>
              )} */}
              <Button
                variant="primary"
                onClick={() => handleSave(false)}
                disabled={
                  saving
                  || !form.lineId
                  || !form.employeeId
                  || (form.reportType === 'packaging'
                    ? !hasValidPackagingReportLine
                    : (!form.productId || (reportBehavior.requirePositiveQuantityOnReports && !effectiveFormQuantityProduced)))
                  || (reportBehavior.requireWorkHoursOnReports && !form.workHours)
                  || (reportBehavior.requireInjectionShift && form.reportType === 'component_injection' && !isInjectionShiftSelected(form.shift))
                  || (
                    reportBehavior.requireLaborForFinishedReports
                    &&
                    form.reportType !== 'component_injection'
                    && formWorkersTotal <= 0
                    && !(
                      reportBehavior.allowPackagingLaborOptional
                      && (form.reportType === 'packaging' || (form.reportType === 'finished_product' && isPackagingLineForm))
                    )
                  )
                }
              >
                {saving && <ReportIcon name="refresh" className="animate-spin text-sm" />}
                <ReportIcon name={editId ? 'save' : 'add'} className="text-sm" />
                {editId ? 'حفظ التعديلات' : 'حفظ التقرير'}
              </Button>
            </div>
          </div>
        </div>
        </ManagedModalPortal>
      )}

      {/* Delete Confirmation */}
      {deleteConfirmId && can("reports.delete") && (
        <ManagedModalPortal>
        <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => { if (!deleteBusy) setDeleteConfirmId(null); }}>
          <div className="bg-[var(--color-card)] rounded-[var(--border-radius-xl)] shadow-2xl w-full max-w-sm border border-[var(--color-border)] p-6 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="w-16 h-16 bg-[rgb(var(--color-danger)/0.1)] rounded-full flex items-center justify-center mx-auto mb-4">
              <ReportIcon name="delete_forever" className="text-[rgb(var(--color-danger))] text-3xl" />
            </div>
            <h3 className="text-lg font-bold mb-2">تأكيد حذف التقرير</h3>
            <p className="text-sm text-[var(--color-text-muted)] mb-6">هل أنت متأكد من حذف هذا التقرير؟</p>
            {deleteError && (
              <div className="mb-4 rounded-[var(--border-radius-base)] border border-[rgb(var(--color-danger)/0.25)] bg-[rgb(var(--color-danger)/0.1)] text-[rgb(var(--color-danger))] text-xs font-semibold px-3 py-2">
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-center gap-3">
              <Button variant="outline" onClick={() => setDeleteConfirmId(null)} disabled={deleteBusy}>إلغاء</Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => handleDelete(deleteConfirmId)}
                disabled={deleteBusy}
              >
                {deleteBusy ? 'جاري الحذف...' : 'نعم، احذف'}
              </Button>
            </div>
          </div>
        </div>
        </ManagedModalPortal>
      )}

      {/* Bulk Delete Confirmation */}
      {bulkDeleteItems && can("reports.delete") && (
        <ManagedModalPortal>
        <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => { if (!bulkDeleting) setBulkDeleteItems(null); }}>
          <div className="bg-[var(--color-card)] rounded-[var(--border-radius-xl)] shadow-2xl w-full max-w-sm border border-[var(--color-border)] p-6 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="w-16 h-16 bg-[rgb(var(--color-danger)/0.1)] rounded-full flex items-center justify-center mx-auto mb-4">
              <ReportIcon name="delete_sweep" className="text-[rgb(var(--color-danger))] text-3xl" />
            </div>
            <h3 className="text-lg font-bold mb-2">حذف {bulkDeleteItems.length} تقرير</h3>
            <p className="text-sm text-[var(--color-text-muted)] mb-6">هل أنت متأكد من حذف التقارير المحددة؟ لا يمكن التراجع عن هذا الإجراء.</p>
            <div className="flex items-center justify-center gap-3">
              <Button
                variant="outline"
                onClick={() => setBulkDeleteItems(null)}
                disabled={bulkDeleting}
              >
                إلغاء
              </Button>
              <Button
                variant="danger"
                onClick={handleBulkDeleteConfirmed}
                disabled={bulkDeleting}
              >
                {bulkDeleting ? 'جاري الحذف...' : `حذف ${bulkDeleteItems.length} تقرير`}
              </Button>
            </div>
          </div>
        </div>
        </ManagedModalPortal>
      )}

      {/* Import from Excel Modal */}
      {showImportModal && (
        <ManagedModalPortal>
        <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => { setShowImportModal(false); resetImportState(); }}>
          <div className="bg-[var(--color-card)] rounded-[var(--border-radius-xl)] shadow-2xl w-full max-w-3xl border border-[var(--color-border)] max-h-[92dvh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="px-5 sm:px-6 py-5 border-b border-[var(--color-border)] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-[rgb(var(--color-success)/0.1)] rounded-[var(--border-radius-base)] flex items-center justify-center">
                  <ReportIcon name="upload_file" className="text-[rgb(var(--color-success))]" />
                </div>
                <div>
                  <div className="flex items-center gap-3">
                    <h3 className="text-lg font-bold">استيراد تقارير من Excel</h3>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        void import('../../../utils/downloadTemplates').then(({ downloadReportsTemplate }) =>
                          downloadReportsTemplate(templateLookups),
                        )
                      }
                      className="text-primary hover:text-primary/80 text-xs font-bold flex items-center gap-1 underline h-auto p-0"
                    >
                      تحميل نموذج
                    </Button>
                  </div>
                  {importMode === 'create' && importResult && (
                    <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                      {importResult.totalRows} صف — {importResult.validCount} صالح — {importResult.errorCount} أخطاء
                    </p>
                  )}
                  {importMode === 'updateDate' && importDateUpdateResult && (
                    <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                      وضع تحديث الحقول: {importDateUpdateResult.totalRows} صف — {importDateUpdateResult.validCount} صالح — {importDateUpdateResult.errorCount} أخطاء
                    </p>
                  )}
                </div>
              </div>
                <button
                  onClick={() => { setShowImportModal(false); resetImportState(); }}
                  className="text-[var(--color-text-muted)] hover:text-[var(--color-text-muted)] transition-colors"
                >
                <ReportIcon name="close" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {importParsing ? (
                <div className="text-center py-12">
                  <ReportIcon name="refresh" className="text-4xl text-primary animate-spin block mb-3" />
                  <p className="font-bold text-[var(--color-text-muted)]">جاري قراءة الملف...</p>
                </div>
              ) : importMode === 'create' && importResult && importResult.rows.length === 0 ? (
                <div className="text-center py-12">
                  <ReportIcon name="warning" className="text-5xl text-[var(--color-text-muted)] block mb-3" />
                  <p className="font-bold text-[var(--color-text-muted)]">لا توجد بيانات في الملف</p>
                  <p className="text-sm text-[var(--color-text-muted)] mt-1">تأكد أن الملف يحتوي على أعمدة: التاريخ، خط الإنتاج، المنتج، المشرف، الكمية المنتجة، الهالك، عدد العمال، ساعات العمل</p>
                  <Button
                  variant="ghost"
                  onClick={() =>
                    void import('../../../utils/downloadTemplates').then(({ downloadReportsTemplate }) =>
                      downloadReportsTemplate(templateLookups),
                    )
                  }
                  className="text-primary hover:text-primary/80 text-sm font-bold flex items-center gap-1 underline mt-3 mx-auto h-auto p-0"
                >
                    تحميل نموذج التقارير
                  </Button>
                </div>
              ) : importMode === 'updateDate' && importDateUpdateResult && importDateUpdateResult.rows.length === 0 ? (
                <div className="text-center py-12">
                  <ReportIcon name="warning" className="text-5xl text-[var(--color-text-muted)] block mb-3" />
                  <p className="font-bold text-[var(--color-text-muted)]">لا توجد بيانات صالحة للتحديث</p>
                  <p className="text-sm text-[var(--color-text-muted)] mt-1">استخدم ملف يحتوي على كود التقرير + واحد أو أكثر من: تاريخ جديد، الكمية المنتجة، الهالك، عدد العمال، ساعات العمل</p>
                </div>
              ) : importMode === 'updateDate' && importDateUpdateResult ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[rgb(var(--color-primary)/0.1)] dark:bg-[rgb(var(--color-primary)/0.15)] rounded-[var(--border-radius-base)] text-xs font-bold text-[rgb(var(--color-primary))]">
                      <ReportIcon name="description" className="text-sm" />
                      {importDateUpdateResult.totalRows} صف
                    </div>
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[rgb(var(--color-success)/0.1)] rounded-[var(--border-radius-base)] text-xs font-bold text-[rgb(var(--color-success))]">
                      <ReportIcon name="check_circle" className="text-sm" />
                      {importDateUpdateResult.validCount} صالح
                    </div>
                    {importDateUpdateResult.errorCount > 0 && (
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[rgb(var(--color-danger)/0.1)] rounded-[var(--border-radius-base)] text-xs font-bold text-[rgb(var(--color-danger))]">
                        <ReportIcon name="error" className="text-sm" />
                        {importDateUpdateResult.errorCount} أخطاء
                      </div>
                    )}
                  </div>

                  <div className="md:hidden space-y-2">
                    {importDateUpdateResult.rows.map((row) => {
                      const isValid = row.errors.length === 0;
                      return (
                        <div
                          key={row.rowIndex}
                          className={`rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-3 ${
                            isValid ? 'bg-[var(--color-card)]' : 'bg-[rgb(var(--color-danger)/0.1)]/50 dark:bg-[rgb(var(--color-danger))]/5'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs text-[var(--color-text-muted)]">صف #{row.rowIndex}</p>
                              <p className={`font-mono text-xs mt-1 ${row.reportCode ? '' : 'text-[rgb(var(--color-danger))]'}`}>
                                كود التقرير: {row.reportCode || '—'}
                              </p>
                            </div>
                            {isValid ? (
                              <ReportIcon name="check_circle" className="text-[rgb(var(--color-success))] text-sm shrink-0" />
                            ) : (
                              <span title={row.errors.join('\n')}>
                                <ReportIcon name="error" className="text-[rgb(var(--color-danger))] text-sm shrink-0" />
                              </span>
                            )}
                          </div>
                          <div className={`mt-2 text-sm ${row.updatedFieldsCount > 0 ? '' : 'text-[rgb(var(--color-danger))]'}`}>
                            {row.updatedFieldsCount > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {row.date && <span className="px-2 py-0.5 rounded bg-[rgb(var(--color-primary)/0.1)] text-[rgb(var(--color-primary))] dark:bg-[rgb(var(--color-primary)/0.15)] dark:text-[rgb(var(--color-primary))] text-xs">تاريخ: {row.date}</span>}
                                {row.quantityProduced !== undefined && <span className="px-2 py-0.5 rounded bg-[rgb(var(--color-success)/0.1)] text-[rgb(var(--color-success))] text-xs">إنتاج: {row.quantityProduced}</span>}
                                {row.workersCount !== undefined && <span className="px-2 py-0.5 rounded bg-[rgb(var(--color-secondary)/0.1)] text-[rgb(var(--color-secondary))] dark:bg-[rgb(var(--color-secondary)/0.15)] dark:text-[rgb(var(--color-secondary))] text-xs">عمال: {row.workersCount}</span>}
                                {row.workHours !== undefined && <span className="px-2 py-0.5 rounded bg-[rgb(var(--color-warning)/0.1)] text-[rgb(var(--color-warning))] text-xs">ساعات: {row.workHours}</span>}
                              </div>
                            ) : (
                              '—'
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="hidden md:block overflow-x-auto border border-[var(--color-border)] rounded-[var(--border-radius-lg)]">
                    <table className="erp-table w-full text-right border-collapse text-sm">
                      <thead className="erp-thead">
                        <tr>
                          <th className="erp-th">#</th>
                          <th className="erp-th">الحالة</th>
                          <th className="erp-th">كود التقرير</th>
                          <th className="erp-th">التحديثات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-border)]">
                        {importDateUpdateResult.rows.map((row) => {
                          const isValid = row.errors.length === 0;
                          return (
                            <tr key={row.rowIndex} className={isValid ? '' : 'bg-[rgb(var(--color-danger)/0.1)]/50 dark:bg-[rgb(var(--color-danger))]/5'}>
                              <td className="px-3 py-2 text-[var(--color-text-muted)] font-mono text-xs">{row.rowIndex}</td>
                              <td className="px-3 py-2">
                                {isValid ? (
                                  <ReportIcon name="check_circle" className="text-[rgb(var(--color-success))] text-sm" />
                                ) : (
                                  <span title={row.errors.join('\n')}>
                                    <ReportIcon name="error" className="text-[rgb(var(--color-danger))] text-sm" />
                                  </span>
                                )}
                              </td>
                              <td className={`px-3 py-2 font-mono text-xs ${row.reportCode ? '' : 'text-[rgb(var(--color-danger))]'}`}>{row.reportCode || '—'}</td>
                              <td className={`px-3 py-2 text-sm ${row.updatedFieldsCount > 0 ? '' : 'text-[rgb(var(--color-danger))]'}`}>
                                {row.updatedFieldsCount > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {row.date && <span className="px-2 py-0.5 rounded bg-[rgb(var(--color-primary)/0.1)] text-[rgb(var(--color-primary))] dark:bg-[rgb(var(--color-primary)/0.15)] dark:text-[rgb(var(--color-primary))] text-xs">تاريخ: {row.date}</span>}
                                    {row.quantityProduced !== undefined && <span className="px-2 py-0.5 rounded bg-[rgb(var(--color-success)/0.1)] text-[rgb(var(--color-success))] text-xs">إنتاج: {row.quantityProduced}</span>}
                                    {row.workersCount !== undefined && <span className="px-2 py-0.5 rounded bg-[rgb(var(--color-secondary)/0.1)] text-[rgb(var(--color-secondary))] dark:bg-[rgb(var(--color-secondary)/0.15)] dark:text-[rgb(var(--color-secondary))] text-xs">عمال: {row.workersCount}</span>}
                                    {row.workHours !== undefined && <span className="px-2 py-0.5 rounded bg-[rgb(var(--color-warning)/0.1)] text-[rgb(var(--color-warning))] text-xs">ساعات: {row.workHours}</span>}
                                  </div>
                                ) : (
                                  '—'
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {importDateUpdateResult.errorCount > 0 && (
                    <div className="bg-[rgb(var(--color-danger)/0.1)] dark:bg-[rgb(var(--color-danger)/0.15)] border border-[rgb(var(--color-danger)/0.25)] rounded-[var(--border-radius-lg)] p-4">
                      <p className="text-sm font-bold text-[rgb(var(--color-danger))] mb-2">
                        <ReportIcon name="error" className="text-sm align-middle ml-1 inline" />
                        الصفوف التالية تحتاج تعديل ولن يتم تحديثها:
                      </p>
                      <div className="space-y-1 max-h-32 overflow-y-auto">
                        {importDateUpdateResult.rows.filter((r) => r.errors.length > 0).map((row) => (
                          <p key={row.rowIndex} className="text-xs text-[rgb(var(--color-danger))]">
                            صف {row.rowIndex}: {row.errors.join(' ؛ ')}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : importResult ? (
                <div className="space-y-4">
                  {/* Summary Badges */}
                  <div className="flex flex-wrap gap-2">
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[rgb(var(--color-primary)/0.1)] dark:bg-[rgb(var(--color-primary)/0.15)] rounded-[var(--border-radius-base)] text-xs font-bold text-[rgb(var(--color-primary))]">
                      <ReportIcon name="description" className="text-sm" />
                      {importResult.totalRows} صف
                    </div>
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[rgb(var(--color-success)/0.1)] rounded-[var(--border-radius-base)] text-xs font-bold text-[rgb(var(--color-success))]">
                      <ReportIcon name="check_circle" className="text-sm" />
                      {importResult.validCount} صالح
                    </div>
                    {importResult.errorCount > 0 && (
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[rgb(var(--color-danger)/0.1)] rounded-[var(--border-radius-base)] text-xs font-bold text-[rgb(var(--color-danger))]">
                        <ReportIcon name="error" className="text-sm" />
                        {importResult.errorCount} أخطاء
                      </div>
                    )}
                    {importResult.warningCount > 0 && (
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[rgb(var(--color-warning)/0.1)] rounded-[var(--border-radius-base)] text-xs font-bold text-[rgb(var(--color-warning))]">
                        <ReportIcon name="warning" className="text-sm" />
                        {importResult.warningCount} تحذير
                      </div>
                    )}
                    {importResult.duplicateCount > 0 && (
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[rgb(var(--color-warning)/0.1)] dark:bg-[rgb(var(--color-warning)/0.15)] rounded-[var(--border-radius-base)] text-xs font-bold text-[rgb(var(--color-warning))] dark:text-[rgb(var(--color-warning))]">
                        <ReportIcon name="content_copy" className="text-sm" />
                        {importResult.duplicateCount} مكرر
                      </div>
                    )}
                  </div>

                  {/* Preview Table */}
                  <div className="md:hidden space-y-2">
                    {importResult.rows.map((row) => {
                      const isValid = row.errors.length === 0;
                      const hasWarnings = row.warnings.length > 0;
                      const cardBg = !isValid
                        ? 'bg-[rgb(var(--color-danger)/0.1)]/50 dark:bg-[rgb(var(--color-danger))]/5'
                        : row.isDuplicate
                          ? 'bg-[rgb(var(--color-warning)/0.1)]/50 dark:bg-[rgb(var(--color-warning))]/5'
                          : hasWarnings
                            ? 'bg-[rgb(var(--color-warning)/0.1)]/30 dark:bg-[rgb(var(--color-warning))]/5'
                            : 'bg-[var(--color-card)]';

                      return (
                        <div key={row.rowIndex} className={`rounded-[var(--border-radius-lg)] border border-[var(--color-border)] p-3 ${cardBg}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs text-[var(--color-text-muted)]">صف #{row.rowIndex}</p>
                              <p className="text-sm font-medium mt-1">{row.date}</p>
                            </div>
                            {!isValid ? (
                              <span title={row.errors.join('\n')}>
                                <ReportIcon name="error" className="text-[rgb(var(--color-danger))] text-sm shrink-0" />
                              </span>
                            ) : row.isDuplicate ? (
                              <span title="تقرير مكرر">
                                <ReportIcon name="content_copy" className="text-[rgb(var(--color-warning))] text-sm shrink-0" />
                              </span>
                            ) : hasWarnings ? (
                              <span title={row.warnings.join('\n')}>
                                <ReportIcon name="warning" className="text-[rgb(var(--color-warning))] text-sm shrink-0" />
                              </span>
                            ) : (
                              <ReportIcon name="check_circle" className="text-[rgb(var(--color-success))] text-sm shrink-0" />
                            )}
                          </div>

                          <div className="mt-2 space-y-1 text-xs">
                            <p className={row.lineId ? '' : 'text-[rgb(var(--color-danger))]'}>خط الإنتاج: {row.lineName || '—'}</p>
                            <p className={row.productId ? '' : 'text-[rgb(var(--color-danger))]'}>المنتج: {row.productName || '—'}</p>
                            <p className={row.employeeId ? '' : 'text-[rgb(var(--color-danger))]'}>المشرف: {row.employeeName || '—'}</p>
                            <p className="text-[var(--color-text-muted)] font-mono">الكود: {row.employeeCode || '—'}</p>
                          </div>

                          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded bg-[rgb(var(--color-success)/0.1)]/80 px-2 py-1">
                              <span className="text-[var(--color-text-muted)]">الكمية: </span>
                              <span className="font-bold">{row.quantityProduced}</span>
                            </div>
                            <div className="rounded bg-[var(--color-bg)] px-2 py-1">
                              <span className="text-[var(--color-text-muted)]">عمال: </span>
                              <span className="font-bold">{row.workersCount}</span>
                            </div>
                            <div className="rounded bg-[rgb(var(--color-warning)/0.1)]/80 px-2 py-1">
                              <span className="text-[var(--color-text-muted)]">ساعات: </span>
                              <span className="font-bold">{row.workHours}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="hidden md:block overflow-x-auto border border-[var(--color-border)] rounded-[var(--border-radius-lg)]">
                    <table className="erp-table w-full text-right border-collapse text-sm">
                      <thead className="erp-thead">
                        <tr>
                          <th className="erp-th">#</th>
                          <th className="erp-th">الحالة</th>
                          <th className="erp-th">التاريخ</th>
                          <th className="erp-th">خط الإنتاج</th>
                          <th className="erp-th">المنتج</th>
                          <th className="erp-th">المشرف</th>
                          <th className="erp-th">الكود</th>
                          <th className="erp-th text-center">الكمية</th>
                          <th className="erp-th text-center">عمال</th>
                          <th className="erp-th text-center">ساعات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-border)]">
                        {importResult.rows.map((row) => {
                          const isValid = row.errors.length === 0;
                          const hasWarnings = row.warnings.length > 0;
                          const rowBg = !isValid
                            ? 'bg-[rgb(var(--color-danger)/0.1)]/50 dark:bg-[rgb(var(--color-danger))]/5'
                            : row.isDuplicate
                              ? 'bg-[rgb(var(--color-warning)/0.1)]/50 dark:bg-[rgb(var(--color-warning))]/5'
                              : hasWarnings
                                ? 'bg-[rgb(var(--color-warning)/0.1)]/30 dark:bg-[rgb(var(--color-warning))]/5'
                                : '';
                          return (
                            <tr key={row.rowIndex} className={rowBg}>
                              <td className="px-3 py-2 text-[var(--color-text-muted)] font-mono text-xs">{row.rowIndex}</td>
                              <td className="px-3 py-2">
                                {!isValid ? (
                                  <span title={row.errors.join('\n')}>
                                    <ReportIcon name="error" className="text-[rgb(var(--color-danger))] text-sm" />
                                  </span>
                                ) : row.isDuplicate ? (
                                  <span title="تقرير مكرر">
                                    <ReportIcon name="content_copy" className="text-[rgb(var(--color-warning))] text-sm" />
                                  </span>
                                ) : hasWarnings ? (
                                  <span title={row.warnings.join('\n')}>
                                    <ReportIcon name="warning" className="text-[rgb(var(--color-warning))] text-sm" />
                                  </span>
                                ) : (
                                  <ReportIcon name="check_circle" className="text-[rgb(var(--color-success))] text-sm" />
                                )}
                              </td>
                              <td className="px-3 py-2 font-medium">{row.date}</td>
                              <td className={`px-3 py-2 ${row.lineId ? '' : 'text-[rgb(var(--color-danger))]'}`}>{row.lineName || '—'}</td>
                              <td className={`px-3 py-2 ${row.productId ? '' : 'text-[rgb(var(--color-danger))]'}`}>{row.productName || '—'}</td>
                              <td className={`px-3 py-2 ${row.employeeId ? '' : 'text-[rgb(var(--color-danger))]'}`}>{row.employeeName || '—'}</td>
                              <td className="px-3 py-2 text-[var(--color-text-muted)] font-mono text-xs">{row.employeeCode || '—'}</td>
                              <td className="px-3 py-2 text-center font-bold">{row.quantityProduced}</td>
                              <td className="px-3 py-2 text-center">{row.workersCount}</td>
                              <td className="px-3 py-2 text-center">{row.workHours}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Error details */}
                  {importResult.errorCount > 0 && (
                    <div className="bg-[rgb(var(--color-danger)/0.1)] dark:bg-[rgb(var(--color-danger)/0.15)] border border-[rgb(var(--color-danger)/0.25)] rounded-[var(--border-radius-lg)] p-4">
                      <p className="text-sm font-bold text-[rgb(var(--color-danger))] mb-2">
                        <ReportIcon name="error" className="text-sm align-middle ml-1 inline" />
                        الصفوف التالية تحتاج تعديل ولن يتم حفظها:
                      </p>
                      <div className="space-y-1 max-h-32 overflow-y-auto">
                        {importResult.rows.filter((r) => r.errors.length > 0).map((row) => (
                          <p key={row.rowIndex} className="text-xs text-[rgb(var(--color-danger))]">
                            صف {row.rowIndex}: {row.errors.join(' ؛ ')}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Warning details */}
                  {importResult.warningCount > 0 && (
                    <div className="bg-[rgb(var(--color-warning)/0.1)] dark:bg-[rgb(var(--color-warning)/0.15)] border border-[rgb(var(--color-warning)/0.25)] rounded-[var(--border-radius-lg)] p-4">
                      <p className="text-sm font-bold text-[rgb(var(--color-warning))] mb-2">
                        <ReportIcon name="warning" className="text-sm align-middle ml-1 inline" />
                        تنبيهات (سيتم الحفظ لكن يرجى المراجعة):
                      </p>
                      <div className="space-y-1 max-h-32 overflow-y-auto">
                        {importResult.rows.filter((r) => r.warnings.length > 0).map((row) => (
                          <p key={row.rowIndex} className="text-xs text-[rgb(var(--color-warning))]">
                            صف {row.rowIndex}: {row.warnings.join(' ؛ ')}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            {/* Modal Footer */}
            {hasImportPreview && importValidCount > 0 && (
              <div className="px-5 sm:px-6 py-4 border-t border-[var(--color-border)] flex items-center justify-between gap-3 shrink-0">
                {importSaving ? (
                  <div className="flex items-center gap-3 flex-1">
                    <div className="flex-1 h-2 bg-[var(--color-surface-hover)] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-all duration-300"
                        style={{ width: `${importProgress.total > 0 ? (importProgress.done / importProgress.total) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="text-sm font-bold text-primary shrink-0">
                      {importProgress.done}/{importProgress.total}
                    </span>
                  </div>
                ) : (
                  <>
                    <Button variant="outline" onClick={() => { setShowImportModal(false); resetImportState(); }}>إلغاء</Button>
                    <Button variant="primary" onClick={handleImportSave}>
                      <ReportIcon name="save" className="text-sm" />
                      {importMode === 'updateDate' ? `تحديث ${importValidCount} صف` : `حفظ ${importValidCount} تقرير`}
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        </ManagedModalPortal>
      )}

      {/* Work Order Detail Modal */}
      {viewWOReport && (() => {
        const wo = woMap.get(viewWOReport.workOrderId!);
        if (!wo) return null;
        const statusLabels: Record<string, { label: string; color: string }> = {
          pending: { label: 'مش شغال', color: 'text-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary)/0.1)]' },
          in_progress: { label: 'شغال', color: 'text-[rgb(var(--color-warning))] bg-[rgb(var(--color-warning)/0.1)]' },
          paused: { label: 'متوقف', color: 'text-[var(--color-text-muted)] bg-[var(--color-surface-hover)]' },
          completed: { label: 'مكتمل', color: 'text-[rgb(var(--color-success))] bg-[rgb(var(--color-success)/0.1)]' },
          cancelled: { label: 'ملغي', color: 'text-[rgb(var(--color-danger))] bg-[rgb(var(--color-danger)/0.1)]' },
        };
        const st = statusLabels[wo.status] || statusLabels.pending;
        const rows = [
          { label: 'المنتج', value: getProductName(wo.productId) },
          { label: 'خط الإنتاج', value: getLineName(wo.lineId) },
          { label: 'المشرف', value: getEmployeeName(wo.supervisorId) },
          { label: 'التاريخ المستهدف', value: wo.targetDate },
        ];
        const compareRows = [
          { label: 'الكمية', planned: formatNumber(wo.quantity), actual: formatNumber(viewWOReport.quantityProduced), icon: 'inventory_2' },
          { label: 'العمالة', planned: String(wo.maxWorkers), actual: String(viewWOReport.workersCount), icon: 'groups' },
        ];
        return (
          <ManagedModalPortal>
          <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => setViewWOReport(null)}>
            <div className="bg-[var(--color-card)] rounded-[var(--border-radius-xl)] shadow-2xl w-full max-w-md border border-[var(--color-border)] flex flex-col" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-[var(--color-border)] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <ReportIcon name="assignment" className="text-primary" />
                  <h3 className="font-bold">{wo.workOrderNumber}</h3>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${st.color}`}>{st.label}</span>
                </div>
                <button onClick={() => setViewWOReport(null)} className="text-[var(--color-text-muted)] hover:text-[var(--color-text-muted)]">
                  <ReportIcon name="close" />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  {rows.map((r) => (
                    <div key={r.label} className="text-sm">
                      <span className="text-[var(--color-text-muted)] block text-xs mb-0.5">{r.label}</span>
                      <span className="font-bold text-[var(--color-text)]">{r.value}</span>
                    </div>
                  ))}
                </div>
                <div className="border-t border-[var(--color-border)] pt-4">
                  <h4 className="text-sm font-bold text-[var(--color-text-muted)] mb-3">المخطط vs الفعلي</h4>
                  <div className="space-y-3">
                    {compareRows.map((cr) => (
                      <div key={cr.label} className="flex items-center gap-3 p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/50">
                        <ReportIcon name={cr.icon} className="text-primary text-lg" />
                        <span className="text-sm font-bold text-[var(--color-text-muted)] w-16">{cr.label}</span>
                        <div className="flex-1 flex items-center gap-2">
                          <div className="flex-1 text-center">
                            <span className="text-xs text-[var(--color-text-muted)] block">مخطط</span>
                            <span className="text-sm font-bold text-[var(--color-text)]">{cr.planned}</span>
                          </div>
                          <ReportIcon name="arrow_forward" className="text-[var(--color-text-muted)] text-sm" />
                          <div className="flex-1 text-center">
                            <span className="text-xs text-[var(--color-text-muted)] block">فعلي</span>
                            <span className="text-sm font-bold text-primary">{cr.actual}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                {wo.notes && (
                  <div className="text-sm">
                    <span className="text-[var(--color-text-muted)] block text-xs mb-1">ملاحظات</span>
                    <p className="text-[var(--color-text-muted)] font-medium">{wo.notes}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
          </ManagedModalPortal>
        );
      })()}

      {/* Quality Report Modal (from production report code) */}
      {viewQualityReport && (() => {
        const wo = viewQualityReport.workOrderId ? woMap.get(viewQualityReport.workOrderId) : null;
        const qualityCode = getQualityReportCode(wo ?? undefined, viewQualityReport.reportCode);
        if (!wo || (!wo.qualitySummary && !wo.qualityStatus && !wo.qualityReportCode)) {
          return (
            <ManagedModalPortal>
            <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => setViewQualityReport(null)}>
              <div className="bg-[var(--color-card)] rounded-[var(--border-radius-xl)] shadow-2xl w-full max-w-md border border-[var(--color-border)] p-5" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-bold">تقرير الجودة المرتبط</h3>
                  <button onClick={() => setViewQualityReport(null)} className="text-[var(--color-text-muted)] hover:text-[var(--color-text-muted)]">
                    <ReportIcon name="close" />
                  </button>
                </div>
                <p className="text-sm text-[var(--color-text-muted)]">لا يوجد تقرير جودة مرتبط بهذا التقرير حتى الآن.</p>
              </div>
            </div>
            </ManagedModalPortal>
          );
        }
        const qm = qualityStatusMeta(wo.qualityStatus);
        const qs = wo.qualitySummary;
        return (
          <ManagedModalPortal>
          <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => setViewQualityReport(null)}>
            <div className="bg-[var(--color-card)] rounded-[var(--border-radius-xl)] shadow-2xl w-full max-w-xl border border-[var(--color-border)] flex flex-col" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-[var(--color-border)] flex items-center justify-between">
                <div>
                  <h3 className="font-bold">تقرير الجودة المرتبط</h3>
                  <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                    {viewQualityReport.reportCode || '—'} — WO: {wo.workOrderNumber}
                  </p>
                  <p className="text-xs text-primary font-bold mt-1">
                    كود تقرير الجودة: {qualityCode || '—'}
                  </p>
                </div>
                <button onClick={() => setViewQualityReport(null)} className="text-[var(--color-text-muted)] hover:text-[var(--color-text-muted)]">
                  <ReportIcon name="close" />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div>
                  <span className={`inline-flex text-xs font-bold px-2 py-0.5 rounded-full ${qm.className}`}>
                    {qm.label}
                  </span>
                </div>
                {productionQualityContextLoading ? (
                  <div className="rounded-[var(--border-radius-lg)] border border-[var(--color-border)] px-3 py-2 text-sm text-[var(--color-text-muted)]">
                    جاري تحميل ربط الإنتاج بالجودة…
                  </div>
                ) : null}
                {productionQualityContextError ? (
                  <div className="rounded-[var(--border-radius-lg)] border border-[rgb(var(--color-danger)/0.25)] bg-[rgb(var(--color-danger)/0.1)] px-3 py-2 text-sm text-[rgb(var(--color-danger))]">
                    {productionQualityContextError}
                  </div>
                ) : null}
                {productionQualityContext ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div className="p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/60">
                        <p className="text-xs text-[var(--color-text-muted)]">إجمالي إنتاج الخط والمنتج</p>
                        <p className="text-lg font-bold text-[var(--color-text)]">
                          {productionQualityContext.produced == null ? 'لا يوجد تقرير' : formatNumber(productionQualityContext.produced)}
                        </p>
                      </div>
                      <div className="p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/60">
                        <p className="text-xs text-[var(--color-text-muted)]">العينات المفحوصة</p>
                        <p className="text-lg font-bold text-primary">{formatNumber(productionQualityContext.inspectedSamples)}</p>
                      </div>
                      <div className="p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/60">
                        <p className="text-xs text-[var(--color-text-muted)]">نسبة العينات من الإنتاج</p>
                        <p className="text-lg font-bold text-primary">
                          {productionQualityContext.sampleSharePercent == null ? '—' : `${productionQualityContext.sampleSharePercent}%`}
                        </p>
                      </div>
                      <div className="p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/60">
                        <p className="text-xs text-[var(--color-text-muted)]">العيوب / نسبة العيوب</p>
                        <p className="text-lg font-bold text-[rgb(var(--color-danger))]">
                          {formatNumber(productionQualityContext.defectCount)}
                          {productionQualityContext.defectRatePercent == null ? '' : ` · ${productionQualityContext.defectRatePercent}%`}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                      <div className="p-3 rounded-[var(--border-radius-lg)] border border-[var(--color-border)]">
                        <p className="text-[var(--color-text-muted)]">حالة السحبات</p>
                        <p className="font-bold text-[var(--color-text)]">
                          مكتملة {formatNumber(productionQualityContext.completedPullCount)}
                          {' · '}
                          قيد الفحص {formatNumber(productionQualityContext.pendingPullCount)}
                        </p>
                      </div>
                      <div className="p-3 rounded-[var(--border-radius-lg)] border border-[var(--color-border)]">
                        <p className="text-[var(--color-text-muted)]">المشكلات المسجلة</p>
                        <p className="font-bold text-[var(--color-text)]">
                          {productionQualityContext.defectDetails.length === 0
                            ? 'لا توجد عيوب مسجلة'
                            : productionQualityContext.defectDetails
                              .map((defect) => `${defect.reasonLabel} (${formatNumber(defect.count)})`)
                              .join('، ')}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : null}
                {qs ? (
                  <>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                      <div className="p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/60">
                        <p className="text-xs text-[var(--color-text-muted)]">تم الفحص</p>
                        <p className="text-lg font-bold text-[var(--color-text)]">{formatNumber(qs.inspectedUnits)}</p>
                      </div>
                      <div className="p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/60">
                        <p className="text-xs text-[var(--color-text-muted)]">ناجح</p>
                        <p className="text-lg font-bold text-[rgb(var(--color-success))]">{formatNumber(qs.passedUnits)}</p>
                      </div>
                      <div className="p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/60">
                        <p className="text-xs text-[var(--color-text-muted)]">فاشل</p>
                        <p className="text-lg font-bold text-[rgb(var(--color-danger))]">{formatNumber(qs.failedUnits)}</p>
                      </div>
                      <div className="p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/60">
                        <p className="text-xs text-[var(--color-text-muted)]">Rework</p>
                        <p className="text-lg font-bold text-[rgb(var(--color-warning))]">{formatNumber(qs.reworkUnits)}</p>
                      </div>
                      <div className="p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/60">
                        <p className="text-xs text-[var(--color-text-muted)]">FPY</p>
                        <p className="text-lg font-bold text-primary">{qs.firstPassYield}%</p>
                      </div>
                      <div className="p-3 rounded-[var(--border-radius-lg)] bg-[var(--color-bg)]/60">
                        <p className="text-xs text-[var(--color-text-muted)]">Defect Rate</p>
                        <p className="text-lg font-bold text-[rgb(var(--color-secondary))]">{qs.defectRate}%</p>
                      </div>
                    </div>
                    <div className="text-sm">
                      <p className="text-[var(--color-text-muted)]">أعلى سبب عيب</p>
                      <p className="font-bold text-[var(--color-text)]">{qs.topDefectReason || '—'}</p>
                    </div>
                  </>
                ) : (
                  <div className="rounded-[var(--border-radius-lg)] border border-[rgb(var(--color-warning)/0.25)] bg-[rgb(var(--color-warning)/0.1)] dark:border-[rgb(var(--color-warning))]/40 px-3 py-2 text-sm font-semibold text-[rgb(var(--color-warning))]">
                    تم حفظ حالة تقرير الجودة، سيظهر الملخص التفصيلي بعد اكتمال مزامنة البيانات/الفهارس.
                  </div>
                )}
              </div>
              <div className="px-5 py-4 border-t border-[var(--color-border)] flex justify-end">
                {can('quality.reports.view') && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      navigate(`/quality/reports?workOrderId=${encodeURIComponent(wo.id || '')}`);
                    }}
                  >
                    فتح تقرير الجودة التفصيلي
                  </Button>
                )}
              </div>
            </div>
          </div>
          </ManagedModalPortal>
        );
      })()}

      {/* View Workers Modal */}
      {viewWorkersData && (
        <ManagedModalPortal>
        <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => { setViewWorkersData(null); setViewWorkersError(null); }}>
          <div className="bg-[var(--color-card)] rounded-[var(--border-radius-xl)] shadow-2xl w-full max-w-lg max-h-[85vh] border border-[var(--color-border)] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-[var(--color-border)] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ReportIcon name="groups" className="text-primary" />
                <h3 className="font-bold truncate">حضور عمالة {getLineName(viewWorkersData.lineId)}</h3>
                <span className="text-xs text-[var(--color-text-muted)] font-medium shrink-0">{viewWorkersData.date}</span>
              </div>
              <button onClick={() => { setViewWorkersData(null); setViewWorkersError(null); }} className="text-[var(--color-text-muted)] hover:text-[var(--color-text-muted)]">
                <ReportIcon name="close" />
              </button>
            </div>
            <div className="p-4 border-b border-[var(--color-border)] space-y-2">
              <p className="text-[11px] font-bold text-primary leading-relaxed">
                عرض عمالة الخط بتاريخ التقرير ({viewWorkersData.date}) مع المحفوظ والإنتاج لكل عامل.
              </p>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <SearchableSelect
                    placeholder="ابحث عن عامل للإضافة"
                    options={availableWorkersForModal}
                    value={viewWorkersPickerId}
                    onChange={setViewWorkersPickerId}
                  />
                </div>
                <Button
                  variant="outline"
                  onClick={addWorkerToLineDate}
                  disabled={!viewWorkersPickerId || viewWorkersBusy}
                >
                  {viewWorkersBusy ? (
                    <ReportIcon name="refresh" className="animate-spin text-sm" />
                  ) : (
                    <ReportIcon name="person_add" className="text-sm" />
                  )}
                  إضافة
                </Button>
              </div>
              {viewWorkersError && (
                <p className="text-xs font-bold text-[rgb(var(--color-danger))]">{viewWorkersError}</p>
              )}
            </div>
            {viewWorkersData.report && (
              <div className="px-4 pb-4 border-b border-[var(--color-border)]">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-[var(--border-radius-base)] bg-primary/5 px-2.5 py-2 text-center">
                    <p className="text-[var(--color-text-muted)] font-bold">إجمالي العمالة</p>
                    <p className="text-primary font-black text-sm">{viewWorkersData.report.workersCount}</p>
                  </div>
                  <div className="rounded-[var(--border-radius-base)] bg-[var(--color-bg)] px-2.5 py-2 text-center">
                    <p className="text-[var(--color-text-muted)] font-bold">ساعات العمل</p>
                    <p className="font-black text-sm text-[var(--color-text)]">{viewWorkersData.report.workHours}</p>
                  </div>
                  <div className="rounded-[var(--border-radius-base)] bg-[var(--color-bg)] px-2.5 py-2 text-center">
                    <p className="text-[var(--color-text-muted)] font-bold">إنتاج</p>
                    <p className="font-black text-sm text-[var(--color-text)]">{viewWorkersData.report.workersProductionCount || 0}</p>
                  </div>
                  <div className="rounded-[var(--border-radius-base)] bg-[var(--color-bg)] px-2.5 py-2 text-center">
                    <p className="text-[var(--color-text-muted)] font-bold">تغليف</p>
                    <p className="font-black text-sm text-[var(--color-text)]">{viewWorkersData.report.workersPackagingCount || 0}</p>
                  </div>
                  <div className="rounded-[var(--border-radius-base)] bg-[var(--color-bg)] px-2.5 py-2 text-center">
                    <p className="text-[var(--color-text-muted)] font-bold">جودة</p>
                    <p className="font-black text-sm text-[var(--color-text)]">{viewWorkersData.report.workersQualityCount || 0}</p>
                  </div>
                  <div className="rounded-[var(--border-radius-base)] bg-[var(--color-bg)] px-2.5 py-2 text-center">
                    <p className="text-[var(--color-text-muted)] font-bold">صيانة</p>
                    <p className="font-black text-sm text-[var(--color-text)]">{viewWorkersData.report.workersMaintenanceCount || 0}</p>
                  </div>
                  <div className="rounded-[var(--border-radius-base)] bg-[var(--color-bg)] px-2.5 py-2 text-center col-span-2">
                    <p className="text-[var(--color-text-muted)] font-bold">خارجية</p>
                    <p className="font-black text-sm text-[var(--color-text)]">{viewWorkersData.report.workersExternalCount || 0}</p>
                  </div>
                  {(() => {
                    const presence = summarizeWorkerPresenceRows(viewWorkersData.workers);
                    return (
                      <>
                        <div className="rounded-[var(--border-radius-base)] bg-[rgb(var(--color-success)/0.1)] px-2.5 py-2 text-center">
                          <p className="font-bold text-[rgb(var(--color-success))]">حاضر</p>
                          <p className="text-sm font-black text-[rgb(var(--color-success))]">{presence.present}</p>
                        </div>
                        <div className="rounded-[var(--border-radius-base)] bg-[rgb(var(--color-danger)/0.1)] px-2.5 py-2 text-center">
                          <p className="font-bold text-[rgb(var(--color-danger))]">غائب</p>
                          <p className="text-sm font-black text-[rgb(var(--color-danger))]">{presence.absent}</p>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            )}
            <div className="p-4 overflow-y-auto flex-1">
              {viewWorkersLoading ? (
                <div className="text-center py-8">
                  <ReportIcon name="refresh" className="text-3xl text-primary animate-spin block mb-2" />
                  <p className="text-sm text-[var(--color-text-muted)]">جاري التحميل...</p>
                </div>
              ) : viewWorkersData.workers.length === 0 ? (
                <div className="text-center py-8">
                  <ReportIcon name="person_off" className="text-4xl text-[var(--color-text-muted)] dark:text-[var(--color-text)] block mb-2" />
                  <p className="text-sm text-[var(--color-text-muted)] font-medium">لا يوجد عمالة مسجلة على هذا الخط في هذا اليوم</p>
                </div>
              ) : (
                <>
                  <div className="mb-3 px-3 py-2 bg-primary/5 rounded-[var(--border-radius-lg)] text-center">
                    <span className="text-sm font-bold text-primary">{viewWorkersData.workers.length} عامل</span>
                  </div>
                  <div className="space-y-2.5">
                    {viewWorkersData.workers.map((w, i) => {
                      const isPresent = w.isPresent !== false;
                      const workerActionId = w.id || w.permanentAssignmentId || `${w.lineId}_${w.employeeId}`;
                      const outputRow = w.employeeId ? viewWorkersEmployeeOutputs.get(w.employeeId) : undefined;
                      const savedQty = outputRow ? Number(outputRow.dailyTargetQty || 0) : null;
                      const productionQty = outputRow
                        ? (isPresent ? Number(outputRow.outputQty || 0) : 0)
                        : null;
                      return (
                      <div
                        key={workerActionId || i}
                        className={cn(
                          'rounded-[var(--border-radius-lg)] border p-3 transition-colors',
                          isPresent
                            ? 'border-[rgb(var(--color-success)/0.25)] bg-[var(--color-card)] dark:bg-transparent dark:border-[rgb(var(--color-success))]/30'
                            : 'border-[rgb(var(--color-danger)/0.25)] bg-[rgb(var(--color-danger)/0.1)]/40 dark:bg-[rgb(var(--color-danger)/0.15)] dark:border-[rgb(var(--color-danger))]/30',
                        )}
                      >
                        <div className="flex items-start gap-3">
                          <div className={cn(
                            'w-9 h-9 rounded-full flex items-center justify-center shrink-0',
                            isPresent ? 'bg-[rgb(var(--color-success)/0.1)] text-[rgb(var(--color-success))]' : 'bg-[rgb(var(--color-danger)/0.1)] text-[rgb(var(--color-danger))]',
                          )}>
                            <ReportIcon name="person" className="text-base" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-bold text-sm text-[var(--color-text)] truncate">{w.employeeName}</p>
                              <span className={cn(
                                'rounded-full px-2 py-0.5 text-[11px] font-black',
                                isPresent ? 'bg-[rgb(var(--color-success)/0.1)] text-[rgb(var(--color-success))]' : 'bg-[rgb(var(--color-danger)/0.1)] text-[rgb(var(--color-danger))]',
                              )}>
                                {getPresenceLabel(isPresent)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-[var(--color-text-muted)] font-mono">{w.employeeCode || 'بدون كود'}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeWorkerFromLineDate(w.id)}
                            disabled={viewWorkersBusy || !w.id}
                            className="p-1.5 text-[var(--color-text-muted)] hover:text-[rgb(var(--color-danger))] hover:bg-[rgb(var(--color-danger)/0.1)] dark:hover:bg-[rgb(var(--color-danger))]/20 rounded-[var(--border-radius-base)] transition-all disabled:opacity-50 shrink-0"
                            title={w.id ? 'حذف العامل من هذا الخط' : 'عامل موروث من آخر توزيع؛ عدّل التوزيع من صفحة ربط العمالة'}
                          >
                            <ReportIcon name="delete" className="text-base" />
                          </button>
                        </div>
                        <div className="mt-2.5 grid grid-cols-2 gap-2">
                          <div className="rounded-[var(--border-radius-base)] bg-[var(--color-bg)] px-3 py-2 text-center">
                            <p className="text-[10px] font-bold text-[var(--color-text-muted)]">المحفوظ</p>
                            <p className="text-sm font-black text-[var(--color-text)] tabular-nums">
                              {savedQty === null ? '—' : formatNumber(savedQty)}
                            </p>
                          </div>
                          <div className="rounded-[var(--border-radius-base)] bg-primary/5 px-3 py-2 text-center">
                            <p className="text-[10px] font-bold text-[var(--color-text-muted)]">الإنتاج</p>
                            <p className="text-sm font-black text-primary tabular-nums">
                              {productionQty === null ? '—' : formatNumber(productionQty)}
                            </p>
                          </div>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        </ManagedModalPortal>
      )}

    </ModuleOpsPageShell>
  );
};

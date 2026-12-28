import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { formatNumber } from '@/utils/calculations';
import { usePermission } from '@/utils/permissions';
import { useAppStore } from '@/store/useAppStore';
import { localDateIso } from '../domain/time';
import { totalLinePullSampleCount } from '../domain/samples';
import { qualityProductionQuery } from '../services/qualityProductionQuery';
import { qualitySampleService } from '../services/qualitySampleService';
import { productionQualityLinkService } from '../services/productionQualityLinkService';
import { qualityUserMessage } from '../services/qualityGateway';
import { MasterSelect, QmsPage, useQualityMasters } from '../qms/QmsChrome';

interface LineProductSummary {
  lineId: string;
  lineName: string;
  productId: string;
  productName: string;
  produced: number;
  firstProductionDate: string;
  lastProductionDate: string;
  productionDays: number;
  pullCount: number;
  completedPullCount: number;
  inspectedSamples: number;
  defects: number;
  defectDetails: Array<{ label: string; count: number }>;
  defectsWithoutDetails: number;
  dailyProduction: Array<{ date: string; quantity: number }>;
  dailySamples: Array<{
    date: string;
    samples: number;
    completedPulls: number;
    pendingPulls: number;
    defects: number;
    defectDetails: Array<{ label: string; count: number }>;
  }>;
}

const lineHistoryCollectionLabels: Record<string, string> = {
  production_reports: 'تقارير الإنتاج',
  production_plans: 'خطط الإنتاج',
  work_orders: 'أوامر التشغيل',
  production_issue_orders: 'أوامر صرف الإنتاج',
  production_attendance_records: 'سجلات العمال المرتبطة بالتقارير',
  quality_line_sample_pulls: 'سحبات عينات الخط',
  quality_hourly_samples: 'عينات الجودة الساعية',
  quality_pallets: 'سجلات البالتات',
  quality_line_period_statuses: 'حالات الفترات وسجلات التوقف',
  quality_scrap_reports: 'تقارير الهوالك',
  quality_second_sort_reports: 'تقارير الفرز الثاني',
  quality_second_sort_returns: 'مرتجعات الفرز الثاني',
  quality_injection_records: 'سجلات فحص الحقن',
};

function MultiFilterPicker(props: {
  options: Array<{ id: string; name: string }>;
  value: string[];
  onChange: (value: string[]) => void;
  placeholder: string;
  searchLabel: string;
}) {
  const [query, setQuery] = useState('');
  const filtered = props.options.filter((option) =>
    `${option.name} ${option.id}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <div className="qms-link-product-picker">
      <input
        className="qms-input"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={props.placeholder}
        aria-label={props.searchLabel}
      />
      <div className="qms-link-product-picker-list">
        {filtered.map((option) => {
          const selected = props.value.includes(option.id);
          return (
            <label className={selected ? 'is-selected' : ''} key={option.id}>
              <input
                type="checkbox"
                checked={selected}
                onChange={(event) => {
                  props.onChange(event.target.checked
                    ? [...props.value, option.id]
                    : props.value.filter((id) => id !== option.id));
                }}
              />
              <span>{option.name}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

export const ProductionQualityLink: React.FC = () => {
  const location = useLocation();
  const readOnly = location.pathname.includes('/production/quality-link');
  const { can } = usePermission();
  const masters = useQualityMasters();
  const lines = useAppStore((state) => state._rawLines);
  const products = useAppStore((state) => state._rawProducts);
  const [date, setDate] = useState(localDateIso());
  const [filterMode, setFilterMode] = useState<'day' | 'range' | 'month' | 'all'>('day');
  const [fromDate, setFromDate] = useState(localDateIso());
  const [toDate, setToDate] = useState(localDateIso());
  const [month, setMonth] = useState(localDateIso().slice(0, 7));
  const [lineFilterIds, setLineFilterIds] = useState<string[]>([]);
  const [productFilterIds, setProductFilterIds] = useState<string[]>([]);
  const [defectFilterIds, setDefectFilterIds] = useState<string[]>([]);
  const [production, setProduction] = useState<Awaited<ReturnType<typeof qualityProductionQuery.quantitiesForDate>>>([]);
  const [pulls, setPulls] = useState<Awaited<ReturnType<typeof qualitySampleService.listPulls>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [transferring, setTransferring] = useState(false);
  const [qualityTransfer, setQualityTransfer] = useState<{
    lineId: string;
    lineName: string;
    productId: string;
    productName: string;
    date: string;
  } | null>(null);
  const [qualityTransferTargetLineId, setQualityTransferTargetLineId] = useState('');
  const [qualityTransferTargetProductId, setQualityTransferTargetProductId] = useState('');
  const [qualityTransferDeleteSource, setQualityTransferDeleteSource] = useState(false);
  const [lineHistoryTransfer, setLineHistoryTransfer] = useState<{
    lineId: string;
    lineName: string;
  } | null>(null);
  const [lineHistoryTargetId, setLineHistoryTargetId] = useState('');
  const [lineHistoryPreview, setLineHistoryPreview] = useState<
    Awaited<ReturnType<typeof productionQualityLinkService.previewLineHistoryTransfer>> | null
  >(null);
  const [lineHistoryPreviewLoading, setLineHistoryPreviewLoading] = useState(false);
  const [lineHistoryTransferring, setLineHistoryTransferring] = useState(false);

  const resolvedRange = useMemo(() => {
    if (filterMode === 'day') return { from: date, to: date };
    if (filterMode === 'month') {
      const [year, monthNumber] = month.split('-').map(Number);
      if (!year || !monthNumber) return null;
      const last = new Date(year, monthNumber, 0).getDate();
      return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
    }
    if (filterMode === 'range') return { from: fromDate, to: toDate };
    return null;
  }, [filterMode, date, month, fromDate, toDate]);

  const loadRange = async () => {
    if (filterMode === 'all') {
      return Promise.all([
        qualityProductionQuery.quantitiesAll(),
        qualitySampleService.listAllPulls(),
      ]);
    }
    if (!resolvedRange) throw new Error('اختر نطاقًا زمنيًا صحيحًا.');
    if (resolvedRange.from > resolvedRange.to) throw new Error('تاريخ البداية يجب ألا يأتي بعد تاريخ النهاية.');
    return Promise.all([
      qualityProductionQuery.quantitiesForRange(resolvedRange.from, resolvedRange.to),
      qualitySampleService.listAllPulls().then((rows) =>
        rows.filter((row) => row.date >= resolvedRange.from && row.date <= resolvedRange.to),
      ),
    ]);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    loadRange().then(async ([nextProduction, nextPulls]) => {
      if (cancelled) return;
      const completed = nextPulls.filter((row) => row.status === 'completed');
      const detailed = completed.length > 0
        ? await qualitySampleService.withPullDefects(completed)
        : [];
      if (cancelled) return;
      const details = new Map(detailed.map((row) => [row.id, row.defects || []]));
      setProduction(nextProduction);
      setPulls(nextPulls.map((row) => ({ ...row, defects: details.get(row.id) || [] })));
    }).catch((loadError: unknown) => {
      if (!cancelled) setError(qualityUserMessage(loadError, 'تعذر تحميل ربط الإنتاج بالجودة'));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [filterMode, date, month, fromDate, toDate]);

  const rows = useMemo<LineProductSummary[]>(() => {
    const keys = new Map<string, { lineId: string; lineName: string; productId: string; productName: string }>();
    production.forEach((row) => {
      const key = `${row.lineId}:${row.productId}`;
      keys.set(key, {
        lineId: row.lineId,
        lineName: masters.lines.find((line) => line.id === row.lineId)?.name || row.lineId,
        productId: row.productId,
        productName: row.productName || masters.products.find((product) => product.id === row.productId)?.name || row.productId,
      });
    });
    pulls.forEach((row) => {
      const key = `${row.lineId}:${row.productId}`;
      if (!keys.has(key)) {
        keys.set(key, {
          lineId: row.lineId,
          lineName: row.lineName || masters.lines.find((line) => line.id === row.lineId)?.name || row.lineId,
          productId: row.productId,
          productName: row.productName || masters.products.find((product) => product.id === row.productId)?.name || row.productId,
        });
      }
    });
    return [...keys.values()].map((key) => {
      const relatedProduction = production.filter((row) => row.lineId === key.lineId && row.productId === key.productId);
      const relatedPulls = pulls.filter((row) => row.lineId === key.lineId && row.productId === key.productId);
      const inspected = relatedPulls.filter((row) => row.status === 'completed');
      const productionDates = [...new Set(
        relatedProduction
          .map((row) => row.date)
          .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)),
      )].sort();
      const firstProductionDate = productionDates[0] || '';
      const lastProductionDate = productionDates[productionDates.length - 1] || '';
      const workingPullDates = [...new Set(
        relatedPulls
          .map((row) => row.date)
          .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)),
      )];
      const productionDays = productionDates.length > 0
        ? productionDates.length
        : workingPullDates.length;
      const defectDetails = new Map<string, number>();
      inspected.forEach((row) => (row.defects || []).forEach((defect) => {
        const label = defect.reasonLabel || 'عيب غير محدد';
        defectDetails.set(label, (defectDetails.get(label) || 0) + (Number(defect.count) || 0));
      }));
      const rowDefectCount = inspected.reduce((sum, row) => sum + (Number(row.defectCount) || 0), 0);
      const detailedDefectCount = [...defectDetails.values()].reduce((sum, count) => sum + count, 0);
      const defectsWithoutDetails = Math.max(0, rowDefectCount - detailedDefectCount);
      const dailyProduction = [...new Map(
        relatedProduction.map((row) => [row.date, {
          date: row.date,
          quantity: relatedProduction
            .filter((item) => item.date === row.date)
            .reduce((sum, item) => sum + (Number(item.quantityProduced) || 0), 0),
        }]),
      ).values()].sort((left, right) => left.date.localeCompare(right.date));
      const dailySamples = [...new Set(
        relatedPulls.map((row) => row.date).filter(Boolean),
      )].sort().map((day) => {
        const dayPulls = relatedPulls.filter((row) => row.date === day);
        const dayCompleted = dayPulls.filter((row) => row.status === 'completed');
        const dayDefects = new Map<string, number>();
        dayCompleted.forEach((row) => (row.defects || []).forEach((defect) => {
          const label = defect.reasonLabel || 'عيب غير محدد';
          dayDefects.set(label, (dayDefects.get(label) || 0) + (Number(defect.count) || 0));
        }));
        const dayDefectCount = dayCompleted.reduce((sum, row) => sum + (Number(row.defectCount) || 0), 0);
        const detailedDayDefectCount = [...dayDefects.values()].reduce((sum, count) => sum + count, 0);
        return {
          date: day,
          samples: dayCompleted.reduce((sum, row) => sum + totalLinePullSampleCount(row), 0),
          completedPulls: dayCompleted.length,
          pendingPulls: dayPulls.length - dayCompleted.length,
          defects: dayDefectCount,
          defectDetails: [...dayDefects.entries()]
            .map(([label, count]) => ({ label, count }))
            .sort((left, right) => right.count - left.count),
        };
      });
      return {
        ...key,
        produced: relatedProduction.reduce((sum, row) => sum + (Number(row.quantityProduced) || 0), 0),
        firstProductionDate,
        lastProductionDate,
        productionDays,
        pullCount: relatedPulls.length,
        completedPullCount: inspected.length,
        inspectedSamples: inspected.reduce((sum, row) => sum + totalLinePullSampleCount(row), 0),
        defects: rowDefectCount,
        defectsWithoutDetails,
        defectDetails: [...defectDetails.entries()]
          .map(([label, count]) => ({ label, count }))
          .sort((left, right) => right.count - left.count),
        dailyProduction,
        dailySamples,
      };
    }).sort((left, right) =>
      left.lineName.localeCompare(right.lineName, 'ar', { numeric: true })
      || left.productName.localeCompare(right.productName, 'ar', { numeric: true }));
  }, [production, pulls, masters.lines, masters.products]);

  const groupedLines = useMemo(() => {
    const groups = new Map<string, { lineId: string; lineName: string; products: LineProductSummary[] }>();
    rows.forEach((row) => {
      if (lineFilterIds.length > 0 && !lineFilterIds.includes(row.lineId)) return;
      if (productFilterIds.length > 0 && !productFilterIds.includes(row.productId)) return;
      if (defectFilterIds.length > 0 && !row.defectDetails.some((defect) => defectFilterIds.includes(defect.label))) return;
      const group = groups.get(row.lineId) || { lineId: row.lineId, lineName: row.lineName, products: [] };
      group.products.push(row);
      groups.set(row.lineId, group);
    });
    return [...groups.values()].sort((left, right) =>
      left.lineName.localeCompare(right.lineName, 'ar', { numeric: true }));
  }, [rows, lineFilterIds, productFilterIds, defectFilterIds]);

  const defectOptions = useMemo(() => {
    const defects = new Map<string, number>();
    rows.forEach((row) => row.defectDetails.forEach((defect) => {
      defects.set(defect.label, (defects.get(defect.label) || 0) + defect.count);
    }));
    return [...defects.entries()]
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], 'ar'))
      .map(([label, count]) => ({ id: label, name: `${label} (${formatNumber(count)})` }));
  }, [rows]);

  const lineOptions = useMemo(() => rows
    .map((row) => ({ id: row.lineId, name: row.lineName }))
    .filter((line, index, all) => all.findIndex((item) => item.id === line.id) === index)
    .sort((left, right) => left.name.localeCompare(right.name, 'ar', { numeric: true })),
  [rows]);

  const productOptions = useMemo(() => {
    const filteredByLine = lineFilterIds.length > 0
      ? rows.filter((row) => lineFilterIds.includes(row.lineId))
      : rows;
    return filteredByLine
      .map((row) => ({ id: row.productId, name: row.productName }))
      .filter((product, index, all) =>
        all.findIndex((item) => item.id === product.id) === index)
      .sort((left, right) => left.name.localeCompare(right.name, 'ar', { numeric: true }));
  }, [rows, lineFilterIds]);

  const summary = useMemo(() => {
    const active = groupedLines.flatMap((line) => line.products);
    return {
      lines: groupedLines.length,
      products: active.length,
      produced: active.reduce((sum, row) => sum + row.produced, 0),
      samples: active.reduce((sum, row) => sum + row.inspectedSamples, 0),
      defects: active.reduce((sum, row) => sum + row.defects, 0),
    };
  }, [groupedLines]);

  const openQualityTransfer = (row: LineProductSummary) => {
    if (readOnly) return;
    setQualityTransfer({
      lineId: row.lineId,
      lineName: row.lineName,
      productId: row.productId,
      productName: row.productName,
      date: row.lastProductionDate || row.dailySamples[row.dailySamples.length - 1]?.date || date,
    });
    setQualityTransferTargetLineId(row.lineId);
    setQualityTransferTargetProductId(row.productId);
    setQualityTransferDeleteSource(false);
  };

  const executeQualityTransfer = async () => {
    if (!qualityTransfer) return;
    const targetLine = lines.find((line) => line.id === qualityTransferTargetLineId);
    const targetProduct = products.find((product) => product.id === qualityTransferTargetProductId);
    if (!targetLine || !targetProduct) {
      toast.error('اختر خطًا ومنتجًا للوجهة.');
      return;
    }
    if (!window.confirm(qualityTransferDeleteSource
      ? 'سيتم نقل السحبات إلى الوجهة وحذف السجلات الأصلية لهذا اليوم. هل تريد المتابعة؟'
      : 'سيتم نسخ السحبات إلى الوجهة وإبقاء السجلات الأصلية. هل تريد المتابعة؟')) return;
    setTransferring(true);
    try {
      const result = await productionQualityLinkService.transferQualityPulls({
        date: qualityTransfer.date,
        fromLineId: qualityTransfer.lineId,
        toLineId: qualityTransferTargetLineId,
        fromProductId: qualityTransfer.productId,
        toProductId: qualityTransferTargetProductId,
        fromLineName: qualityTransfer.lineName,
        toLineName: targetLine.name,
        fromProductName: qualityTransfer.productName,
        toProductName: targetProduct.name,
        deleteSource: qualityTransferDeleteSource,
      });
      toast.success(`تم نقل ${formatNumber(result.transferredPulls)} سحبة، ${formatNumber(result.transferredSamples)} عينة، و${formatNumber(result.transferredDefects)} عيب.`);
      setQualityTransfer(null);
      const [nextProduction, nextPulls] = await loadRange();
      const completed = nextPulls.filter((row) => row.status === 'completed');
      const detailed = completed.length > 0
        ? await qualitySampleService.withPullDefects(completed)
        : [];
      const details = new Map(detailed.map((row) => [row.id, row.defects || []]));
      setProduction(nextProduction);
      setPulls(nextPulls.map((row) => ({ ...row, defects: details.get(row.id) || [] })));
    } catch (transferError) {
      toast.error(qualityUserMessage(transferError, 'تعذر نقل العينات والعيوب.'));
    } finally {
      setTransferring(false);
    }
  };

  const openLineHistoryTransfer = (line: { lineId: string; lineName: string }) => {
    if (readOnly) return;
    setLineHistoryTransfer(line);
    setLineHistoryTargetId(lines.find((item) => item.id !== line.lineId)?.id || '');
    setLineHistoryPreview(null);
  };

  const reviewLineHistoryTransfer = async () => {
    if (!lineHistoryTransfer || !lineHistoryTargetId) {
      toast.error('اختر خط الوجهة أولًا.');
      return;
    }
    setLineHistoryPreviewLoading(true);
    setLineHistoryPreview(null);
    try {
      const preview = await productionQualityLinkService.previewLineHistoryTransfer({
        fromLineId: lineHistoryTransfer.lineId,
        toLineId: lineHistoryTargetId,
      });
      setLineHistoryPreview(preview);
    } catch (previewError) {
      toast.error(qualityUserMessage(previewError, 'تعذر مراجعة السجلات المرتبطة بالخط.'));
    } finally {
      setLineHistoryPreviewLoading(false);
    }
  };

  const executeLineHistoryTransfer = async () => {
    if (!lineHistoryTransfer || !lineHistoryPreview?.canTransfer) return;
    if (lineHistoryPreview.totalDocuments === 0) {
      toast.error('لا توجد سجلات مرتبطة بهذا الخط لنقلها.');
      return;
    }
    if (!window.confirm(
      `سيتم نقل ${formatNumber(lineHistoryPreview.totalDocuments)} سجلًا من «${lineHistoryTransfer.lineName}» إلى «${lineHistoryPreview.targetLineName}» لكل التواريخ والمنتجات. لن تُحذف الكميات أو التفاصيل. هل تريد المتابعة؟`,
    )) return;
    setLineHistoryTransferring(true);
    try {
      const result = await productionQualityLinkService.transferLineHistory({
        fromLineId: lineHistoryTransfer.lineId,
        toLineId: lineHistoryTargetId,
      });
      toast.success(`تم نقل ${formatNumber(result.movedDocuments)} سجلًا إلى ${result.targetLineName}.`);
      setLineHistoryTransfer(null);
      setLineHistoryPreview(null);
      const [nextProduction, nextPulls] = await loadRange();
      const completed = nextPulls.filter((row) => row.status === 'completed');
      const detailed = completed.length > 0
        ? await qualitySampleService.withPullDefects(completed)
        : [];
      const details = new Map(detailed.map((row) => [row.id, row.defects || []]));
      setProduction(nextProduction);
      setPulls(nextPulls.map((row) => ({ ...row, defects: details.get(row.id) || [] })));
    } catch (transferError) {
      toast.error(qualityUserMessage(transferError, 'تعذر نقل سجلات الخط.'));
    } finally {
      setLineHistoryTransferring(false);
    }
  };

  const exportExcel = () => {
    const lineRows = groupedLines.flatMap((line) => line.products.map((row) => ({
      'الخط': line.lineName,
      'المنتج': row.productName,
      'أول يوم إنتاج': row.firstProductionDate,
      'آخر يوم إنتاج': row.lastProductionDate,
      'عدد أيام التشغيل': row.productionDays,
      'إنتاج التقارير': row.produced,
      'السحبات المكتملة': row.completedPullCount,
      'السحبات قيد الفحص': row.pullCount - row.completedPullCount,
      'العينات المفحوصة': row.inspectedSamples,
      'العيوب': row.defects,
      'المشكلات': row.defectDetails.length === 0
        ? 'لا توجد عيوب مسجلة'
        : row.defectDetails.map((defect) => `${defect.label} (${formatNumber(defect.count)})`).join('، '),
    })));
    const problemRows = groupedLines.flatMap((line) => line.products.flatMap((row) =>
      row.defectDetails.length === 0
        ? [{
          'الخط': line.lineName,
          'المنتج': row.productName,
          'المشكلة': 'لا توجد عيوب مسجلة',
          'الكمية': 0,
        }]
        : row.defectDetails.map((defect) => ({
          'الخط': line.lineName,
          'المنتج': row.productName,
          'المشكلة': defect.label,
          'الكمية': defect.count,
        })),
    ));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(lineRows), 'الخطوط والمنتجات');
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(problemRows), 'المشكلات');
    const suffix = filterMode === 'all'
      ? 'كل-السجلات'
      : filterMode === 'month'
        ? month
        : filterMode === 'range'
          ? `${fromDate}-${toDate}`
          : date;
    saveAs(new Blob([XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })]), `ربط-الإنتاج-الجودة-${suffix}.xlsx`);
  };

  const canEdit = !readOnly && can('quality.settings.manage');

  return (
    <QmsPage
      title="ربط الإنتاج بالجودة"
      subtitle={readOnly ? 'عرض إنتاج وخامات الجودة حسب الخط والمنتج — الوضع للقراءة فقط.' : 'مراجعة وربط ونقل إنتاج الخطوط ومنتجاتها وسجلات جودةها.'}
      actions={
        <div className="qms-row" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <select
            className="qms-input"
            value={filterMode}
            onChange={(event) => setFilterMode(event.target.value as 'day' | 'range' | 'month' | 'all')}
            aria-label="نطاق فترة التقرير"
          >
            <option value="day">يوم محدد</option>
            <option value="range">من يوم إلى يوم</option>
            <option value="month">شهر</option>
            <option value="all">كل السجلات منذ البداية</option>
          </select>
          {filterMode === 'day' ? (
            <input className="qms-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} aria-label="اليوم" />
          ) : null}
          {filterMode === 'range' ? (
            <>
              <input className="qms-input" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} aria-label="من تاريخ" />
              <input className="qms-input" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} aria-label="إلى تاريخ" />
            </>
          ) : null}
          {filterMode === 'month' ? (
            <input className="qms-input" type="month" value={month} onChange={(event) => setMonth(event.target.value)} aria-label="الشهر" />
          ) : null}
          <button
            type="button"
            className="qms-btn qms-btn-primary"
            disabled={groupedLines.length === 0}
            onClick={exportExcel}
          >
            تصدير Excel
          </button>
        </div>
      }
    >
      {error ? <div className="qms-card qms-alert">{error}</div> : null}
      {loading ? <div className="qms-card qms-muted">جاري تحميل البيانات…</div> : null}

      <section className="qms-link-kpis" aria-label="ملخص ربط الإنتاج بالجودة">
        <div className="qms-link-kpi qms-link-kpi--lines">
          <span>الخطوط العاملة</span>
          <strong>{formatNumber(summary.lines)}</strong>
        </div>
        <div className="qms-link-kpi qms-link-kpi--products">
          <span>المنتجات المنتجة</span>
          <strong>{formatNumber(summary.products)}</strong>
        </div>
        <div className="qms-link-kpi qms-link-kpi--production">
          <span>إجمالي الإنتاج</span>
          <strong>{formatNumber(summary.produced)}</strong>
        </div>
        <div className="qms-link-kpi qms-link-kpi--samples">
          <span>العينات المفحوصة</span>
          <strong>{formatNumber(summary.samples)}</strong>
        </div>
        <div className="qms-link-kpi qms-link-kpi--defects">
          <span>إجمالي العيوب</span>
          <strong>{formatNumber(summary.defects)}</strong>
        </div>
      </section>

      <section className="qms-link-filters qms-card" aria-label="تصفية الخطوط والمشكلات">
        <div>
          <span className="qms-label">الخط — يمكن اختيار أكثر من خط</span>
          <MultiFilterPicker
            options={lineOptions}
            value={lineFilterIds}
            onChange={(ids) => {
              setLineFilterIds(ids);
              setProductFilterIds([]);
            }}
            placeholder="ابحث باسم الخط"
            searchLabel="بحث عن الخط"
          />
        </div>
        <div>
          <span className="qms-label">المنتج — يمكن اختيار أكثر من منتج</span>
          <MultiFilterPicker
            options={productOptions}
            value={productFilterIds}
            onChange={setProductFilterIds}
            placeholder="ابحث باسم المنتج"
            searchLabel="بحث عن المنتج"
          />
        </div>
        <div>
          <span className="qms-label">المشكلة — يمكن اختيار أكثر من مشكلة</span>
          <MultiFilterPicker
            options={defectOptions}
            value={defectFilterIds}
            onChange={setDefectFilterIds}
            placeholder="ابحث باسم المشكلة"
            searchLabel="بحث عن المشكلة"
          />
        </div>
        {(lineFilterIds.length > 0 || productFilterIds.length > 0 || defectFilterIds.length > 0) ? (
          <button
            type="button"
            className="qms-btn qms-btn-ghost"
            onClick={() => {
              setLineFilterIds([]);
              setProductFilterIds([]);
              setDefectFilterIds([]);
            }}
          >
            مسح التصفية
          </button>
        ) : null}
      </section>

      {groupedLines.map((line) => (
        <section className="qms-link-line-card qms-card" key={line.lineId}>
          <div className="qms-link-line-heading">
            <div>
              <span className="qms-link-line-label">خط الإنتاج</span>
              <h2 className="qms-subtitle">{line.lineName}</h2>
            </div>
            <div className="qms-row" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <span className="qms-link-line-count">
                {formatNumber(line.products.length)} {line.products.length === 1 ? 'منتج' : 'منتجات'}
              </span>
              {canEdit ? (
                <button
                  type="button"
                  className="qms-btn qms-btn-ghost qms-link-transfer-button"
                  onClick={() => openLineHistoryTransfer(line)}
                >
                  نقل كل سجلات الخط
                </button>
              ) : null}
            </div>
          </div>
          <div className="qms-link-product-grid">
            {line.products.map((row) => (
              <article className="qms-link-product-card" key={`${row.lineId}:${row.productId}`}>
                <div className="qms-link-product-heading">
                  <div>
                    <span>المنتج</span>
                    <strong>{row.productName}</strong>
                  </div>
                  <div className="qms-link-product-heading-actions">
                    <span className="qms-link-working-days">
                      {formatNumber(row.productionDays)} {row.productionDays === 1 ? 'يوم عمل' : 'أيام عمل'}
                    </span>
                    {canEdit ? (
                      <button
                        type="button"
                        className="qms-btn qms-btn-ghost qms-link-transfer-button"
                        onClick={() => openQualityTransfer(row)}
                      >
                        نقل العينات والعيوب
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="qms-link-period">
                  <span>الفترة</span>
                  <strong>
                    {row.firstProductionDate && row.lastProductionDate
                      ? row.firstProductionDate === row.lastProductionDate
                        ? row.firstProductionDate
                        : `من ${row.firstProductionDate} إلى ${row.lastProductionDate}`
                      : 'لا توجد أيام إنتاج مسجلة'}
                  </strong>
                </div>
                <div className="qms-link-product-stats">
                  <div className="qms-link-product-stat qms-link-product-stat--production">
                    <span>كمية الإنتاج</span>
                    <strong>{formatNumber(row.produced)}</strong>
                    {row.dailyProduction.length > 0 ? (
                      <details className="qms-link-daily-details">
                        <summary>عرض أيام الإنتاج</summary>
                        <div>
                          {row.dailyProduction.map((day) => (
                            <span key={day.date}><b>{day.date}</b><strong>{formatNumber(day.quantity)}</strong></span>
                          ))}
                        </div>
                      </details>
                    ) : null}
                  </div>
                  <div className="qms-link-product-stat qms-link-product-stat--samples">
                    <span>العينات المفحوصة</span>
                    <strong>{formatNumber(row.inspectedSamples)}</strong>
                    {row.dailySamples.length > 0 ? (
                      <details className="qms-link-daily-details">
                        <summary>عرض أيام الفحص</summary>
                        <div>
                          {row.dailySamples.map((day) => (
                            <span key={day.date} className="qms-link-daily-sample-row">
                              <b>{day.date}</b>
                              <span>{formatNumber(day.completedPulls)} مكتملة{day.pendingPulls > 0 ? ` · ${formatNumber(day.pendingPulls)} قيد الفحص` : ''} · {formatNumber(day.samples)} عينة · {formatNumber(day.defects)} عيب</span>
                              {day.defectDetails.length > 0 ? (
                                <small>{day.defectDetails.map((defect) => `${defect.label} (${formatNumber(defect.count)})`).join('، ')}</small>
                              ) : <small>لا توجد مشكلات مسجلة</small>}
                            </span>
                          ))}
                        </div>
                      </details>
                    ) : null}
                  </div>
                  <div className="qms-link-product-stat qms-link-product-stat--defects">
                    <span>العيوب</span>
                    <strong>{formatNumber(row.defects)}</strong>
                  </div>
                </div>
                <div className="qms-link-product-pulls">
                  <span className="qms-link-status qms-link-status--completed">{formatNumber(row.completedPullCount)} سحبات مكتملة</span>
                  {row.pullCount - row.completedPullCount > 0 ? (
                    <span className="qms-link-status qms-link-status--pending">{formatNumber(row.pullCount - row.completedPullCount)} قيد الفحص</span>
                  ) : null}
                </div>
                <div className="qms-link-product-problems">
                  <span>المشكلات</span>
                  {row.defectDetails.length === 0
                    ? <strong className="qms-link-no-problems">لا توجد عيوب مسجلة</strong>
                    : (
                      <div className="qms-link-problems">
                        {row.defectDetails.map((defect) => (
                          <span className="qms-link-problem" key={defect.label}>
                            {defect.label}
                            <strong>{formatNumber(defect.count)}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                  {row.defectsWithoutDetails > 0 ? (
                    <small className="qms-link-no-problems">
                      {formatNumber(row.defectsWithoutDetails)} عيبًا مسجلًا لا تتوفر تفاصيل أسبابه
                    </small>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      {qualityTransfer ? (
        <div className="qms-link-transfer-overlay" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setQualityTransfer(null);
        }}>
          <section className="qms-link-transfer-dialog" role="dialog" aria-modal="true" aria-labelledby="quality-transfer-title">
            <div className="qms-link-transfer-heading">
              <div>
                <span>نقل العينات والعيوب</span>
                <h2 id="quality-transfer-title">{qualityTransfer.lineName} — {qualityTransfer.productName}</h2>
              </div>
              <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setQualityTransfer(null)}>إغلاق</button>
            </div>
            <label className="qms-link-transfer-source">
              <span>اليوم المحدد للسحب والعيوب</span>
              <input
                className="qms-input"
                type="date"
                value={qualityTransfer.date}
                onChange={(event) => setQualityTransfer((current) =>
                  current ? { ...current, date: event.target.value } : current,
                )}
              />
            </label>
            <div className="qms-link-transfer-grid">
              <label>
                <span className="qms-label">خط الوجهة</span>
                <MasterSelect
                  label=""
                  value={qualityTransferTargetLineId}
                  onChange={setQualityTransferTargetLineId}
                  placeholder="اختر خط الوجهة"
                  emptyMessage="لا توجد خطوط"
                  options={lines.map((line) => ({ value: line.id || '', label: line.name }))}
                />
              </label>
              <label>
                <span className="qms-label">المنتج الوجهة</span>
                <MasterSelect
                  label=""
                  value={qualityTransferTargetProductId}
                  onChange={setQualityTransferTargetProductId}
                  placeholder="اختر منتج الوجهة"
                  emptyMessage="لا توجد منتجات"
                  options={products.map((product) => ({
                    value: product.id || '',
                    label: `${product.code || ''} - ${product.name}`,
                    keywords: product.code,
                  }))}
                />
              </label>
            </div>
            <label className="qms-link-transfer-delete">
              <input
                type="checkbox"
                checked={qualityTransferDeleteSource}
                onChange={(event) => setQualityTransferDeleteSource(event.target.checked)}
              />
              <span>
                <strong>حذف السجلات الأصلية بعد النقل</strong>
                <small>إذا لم يتم التحديد، ستُنسخ السجلات وتبقى السحبات الأصلية كما هي.</small>
              </span>
            </label>
            <div className="qms-link-transfer-actions">
              <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setQualityTransfer(null)}>إلغاء</button>
              <button type="button" className="qms-btn qms-btn-primary" disabled={transferring} onClick={() => void executeQualityTransfer()}>
                {transferring ? 'جاري النقل…' : 'تنفيذ النقل'}
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {lineHistoryTransfer ? (
        <div className="qms-link-transfer-overlay" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !lineHistoryTransferring) setLineHistoryTransfer(null);
        }}>
          <section className="qms-link-transfer-dialog" role="dialog" aria-modal="true" aria-labelledby="line-history-transfer-title">
            <div className="qms-link-transfer-heading">
              <div>
                <span>نقل شامل للسجلات</span>
                <h2 id="line-history-transfer-title">{lineHistoryTransfer.lineName}</h2>
              </div>
              <button
                type="button"
                className="qms-btn qms-btn-ghost"
                disabled={lineHistoryTransferring}
                onClick={() => setLineHistoryTransfer(null)}
              >
                إغلاق
              </button>
            </div>
            <p className="qms-muted">
              ينقل كل السجلات التاريخية لهذا الخط عبر المنتجات والتواريخ، بما فيها الإنتاج وأوامر التشغيل والصرف وسجلات الجودة. السجلات نفسها وتفاصيلها تظل محفوظة.
            </p>
            <label>
              <span className="qms-label">خط الوجهة</span>
              <MasterSelect
                label=""
                value={lineHistoryTargetId}
                onChange={(value) => {
                  setLineHistoryTargetId(value);
                  setLineHistoryPreview(null);
                }}
                placeholder="اختر خط الوجهة"
                emptyMessage="لا توجد خطوط أخرى"
                options={lines
                  .filter((item) => item.id !== lineHistoryTransfer.lineId)
                  .map((item) => ({ value: item.id || '', label: item.name }))}
              />
            </label>
            <div className="qms-link-transfer-actions">
              <button
                type="button"
                className="qms-btn qms-btn-ghost"
                disabled={!lineHistoryTargetId || lineHistoryPreviewLoading || lineHistoryTransferring}
                onClick={() => void reviewLineHistoryTransfer()}
              >
                {lineHistoryPreviewLoading ? 'جاري مراجعة السجلات…' : 'مراجعة السجلات'}
              </button>
            </div>
            {lineHistoryPreview ? (
              <div className="qms-line-history-preview" aria-live="polite">
                <strong>
                  السجلات المطلوب نقلها: {formatNumber(lineHistoryPreview.totalDocuments)}
                </strong>
                {lineHistoryPreview.totalDocuments > 0 ? (
                  <ul>
                    {Object.entries(lineHistoryPreview.documentCounts)
                      .filter(([, count]) => count > 0)
                      .map(([collectionName, count]) => (
                        <li key={collectionName}>
                          <span>{lineHistoryCollectionLabels[collectionName] || collectionName}</span>
                          <b>{formatNumber(count)}</b>
                        </li>
                      ))}
                  </ul>
                ) : <p className="qms-muted">لا توجد سجلات مرتبطة بهذا الخط.</p>}
                {!lineHistoryPreview.canTransfer ? (
                  <div className="qms-line-history-conflicts" role="alert">
                    <strong>لا يمكن النقل قبل حل التعارضات التالية على خط الوجهة:</strong>
                    {lineHistoryPreview.conflicts.pallets > 0 ? (
                      <span>{formatNumber(lineHistoryPreview.conflicts.pallets)} بالتة بنفس التاريخ والرقم.</span>
                    ) : null}
                    {lineHistoryPreview.conflicts.periodStatuses > 0 ? (
                      <span>{formatNumber(lineHistoryPreview.conflicts.periodStatuses)} حالة فترة لنفس اليوم والفترة.</span>
                    ) : null}
                    {lineHistoryPreview.conflicts.reportUniqueKeys > 0 ? (
                      <span>{formatNumber(lineHistoryPreview.conflicts.reportUniqueKeys)} تقرير إنتاج مكرر حسب قواعد منع التكرار.</span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="qms-link-transfer-actions">
              <button
                type="button"
                className="qms-btn qms-btn-ghost"
                disabled={lineHistoryTransferring}
                onClick={() => setLineHistoryTransfer(null)}
              >
                إلغاء
              </button>
              <button
                type="button"
                className="qms-btn qms-btn-primary"
                disabled={
                  lineHistoryTransferring
                  || !lineHistoryPreview?.canTransfer
                  || lineHistoryPreview.totalDocuments === 0
                }
                onClick={() => void executeLineHistoryTransfer()}
              >
                {lineHistoryTransferring ? 'جاري نقل كل السجلات…' : 'تنفيذ النقل'}
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {!loading && groupedLines.length === 0 ? <div className="qms-card qms-muted">لا توجد إنتاج أو سحبات جودة ضمن الفترة المحددة.</div> : null}
    </QmsPage>
  );
};

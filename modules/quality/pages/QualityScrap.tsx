import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ClipboardList,
  FileDown,
  FileSpreadsheet,
  Factory,
  House,
  Package,
  Pencil,
  Printer,
  TrendingDown,
  UserRound,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { useAppStore } from '@/store/useAppStore';
import { usePermission } from '@/utils/permissions';
import { usePrintEngine } from '@/utils/printManager';
import { QualityNameCatalog } from '../components/QualityNameCatalog';
import { buildQualityScrapAnalytics, type QualityScrapAnalyticsItem } from '../domain/qualityScrapAnalytics';
import { QualityScrapPrint } from '../components/QualityPrintDocuments';
import { monthBounds } from '../domain/qualityAnalytics';
import { localDateIso } from '../domain/time';
import type { QualityNamedReason, QualityScrapReport } from '../model';
import type { QualitySector } from '../domain/sector';
import {
  formatQualityDate,
  qualityRecordPrintAllowed,
  rowsMatchingTenant,
  type ScrapPrintRow,
} from '../print/qualityPrintModel';
import { activeTenantId, qualityUserMessage } from '../services/qualityGateway';
import { qualityScrapReasonService, qualityScrapResponsibleService } from '../services/qualityCatalogService';
import { qualityScrapService } from '../services/qualitySecondSortService';
import { MasterSelect, QmsPage, useQualityMasters } from '../qms/QmsChrome';
import { exportToPDF, waitForExportPaint } from '@/utils/reportExport';

const sectorLabels: Record<QualitySector, string> = {
  home: 'المنزلي',
  seria: 'السريا',
};

type ScrapPdfExportData = {
  from: string;
  to: string;
  sector: QualitySector;
  rows: ScrapPrintRow[];
};

function scrapReason(row: QualityScrapReport): string {
  if (!row.periods?.length) return row.reasonLabel;
  return [...new Set(row.periods.map((period) => period.reasonLabel.trim()).filter(Boolean))].join('، ');
}

function rangeFor(
  mode: 'month' | 'range' | 'all',
  month: string,
  fromDate: string,
  toDate: string,
): { from: string; to: string } | null {
  if (mode === 'all') return null;
  if (mode === 'month') return month ? monthBounds(month) : null;
  if (!fromDate || !toDate || fromDate > toDate) return null;
  return { from: fromDate, to: toDate };
}

function scrapPrintRows(rows: QualityScrapReport[]): ScrapPrintRow[] {
  return rows.map((row) => ({
    id: row.id,
    reportDate: row.reportDate,
    lineName: row.lineName,
    productName: row.productName,
    partName: row.partName || '',
    reasonLabel: scrapReason(row),
    reasonCode: '',
    responsibleName: row.responsibleName || '',
    quantity: row.quantity,
    slotName: '',
  }));
}

const formatAnalyticsNumber = (value: number) => value.toLocaleString('en-US');

function ScrapMetric(props: {
  title: string;
  value: string;
  detail?: string;
  tone: 'indigo' | 'red' | 'green' | 'amber' | 'blue' | 'violet';
  Icon: LucideIcon;
}) {
  return (
    <article className={`qms-card qms-kpi qms-analytics-metric qms-analytics-metric--${props.tone}`}>
      <span className="qms-analytics-metric-icon"><props.Icon size={21} aria-hidden="true" /></span>
      <div className="qms-analytics-metric-copy">
        <span className="qms-analytics-metric-title">{props.title}</span>
        <strong title={props.value}>{props.value}</strong>
        {props.detail ? <small>{props.detail}</small> : null}
      </div>
    </article>
  );
}

function wrapScrapAxisLabel(value: string, maxCharacters: number): string[] {
  const lines: string[] = [];
  let current = '';
  value.trim().split(/\s+/u).filter(Boolean).forEach((word) => {
    if (word.length > maxCharacters) {
      if (current) lines.push(current);
      current = '';
      for (let index = 0; index < word.length; index += maxCharacters) {
        lines.push(word.slice(index, index + maxCharacters));
      }
    } else if (current && current.length + word.length + 1 > maxCharacters) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  });
  if (current) lines.push(current);
  return lines;
}

function ScrapAxisTick(props: { x?: number; y?: number; payload?: { value?: unknown } }) {
  const lines = wrapScrapAxisLabel(String(props.payload?.value ?? ''), 12);
  return (
    <g transform={`translate(${props.x ?? 0},${props.y ?? 0})`}>
      <text x={0} y={0} textAnchor="middle" direction="rtl" fill="#334155" fontSize={12} fontWeight={800}>
        {lines.map((line, index) => <tspan key={`${line}-${index}`} x={0} dy={index === 0 ? 14 : 16}>{line}</tspan>)}
      </text>
    </g>
  );
}

function ScrapDisclosurePanel(props: { id: string; open: boolean; children: React.ReactNode }) {
  return (
    <div
      id={props.id}
      className={`qms-scrap-disclosure-panel${props.open ? ' is-open' : ''}`}
      aria-hidden={!props.open}
      inert={!props.open}
    >
      <div className="qms-scrap-disclosure-inner">{props.children}</div>
    </div>
  );
}

function ScrapAnalyticsChart(props: {
  shortcutId: string;
  title: string;
  description: string;
  data: QualityScrapAnalyticsItem[];
  color: string;
}) {
  const [open, setOpen] = useState(true);
  const panelId = useId();
  const [search, setSearch] = useState('');
  const [order, setOrder] = useState<'desc' | 'asc'>('desc');
  const filteredData = useMemo(() => props.data
    .filter((item) => item.name.toLocaleLowerCase('ar').includes(search.trim().toLocaleLowerCase('ar')))
    .sort((left, right) => (
      order === 'desc' ? right.quantity - left.quantity : left.quantity - right.quantity
    ) || left.name.localeCompare(right.name, 'ar')),
  [props.data, search, order]);

  return (
    <section className="qms-card qms-scrap-chart-card" aria-label={props.title} style={{ borderTopColor: props.color }}>
      <div className="qms-scrap-chart-heading">
        <div>
          <h2 className="qms-title">{props.title}</h2>
          <p className="qms-muted">{props.description}</p>
        </div>
        <label>
          <span className="qms-label">بحث</span>
          <input className="qms-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ابحث بالاسم" />
        </label>
        <label>
          <span className="qms-label">الترتيب</span>
          <select className="qms-input" value={order} onChange={(event) => setOrder(event.target.value as 'desc' | 'asc')}>
            <option value="desc">الأعلى إلى الأقل</option>
            <option value="asc">الأقل إلى الأعلى</option>
          </select>
        </label>
        <button
          type="button"
          className="qms-scrap-disclosure-toggle"
          data-shortcut-id={props.shortcutId}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`إظهار أو إخفاء ${props.title}`}
          onClick={() => setOpen((current) => !current)}
        >
          <span>{open ? 'إخفاء الرسم' : 'عرض الرسم'}</span>
          <span className="qms-scrap-disclosure-icon"><ChevronDown size={17} aria-hidden="true" /></span>
        </button>
      </div>
      <ScrapDisclosurePanel id={panelId} open={open}>
        {filteredData.length > 0 ? (
          <div className="qms-scrap-chart-scroll">
            <div className="qms-scrap-chart-canvas" style={{ minWidth: Math.max(760, filteredData.length * 100) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={filteredData} margin={{ top: 30, right: 24, left: 8, bottom: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" interval={0} height={92} tick={<ScrapAxisTick />} />
                  <YAxis type="number" allowDecimals={false} tickFormatter={formatAnalyticsNumber} />
                  <Tooltip
                    formatter={(value) => [formatAnalyticsNumber(Number(value)), 'عدد الهالك']}
                    contentStyle={{ fontWeight: 700 }}
                    labelStyle={{ fontWeight: 800 }}
                  />
                  <Bar dataKey="quantity" name="عدد الهالك" fill={props.color} radius={[6, 6, 0, 0]}>
                    <LabelList
                      dataKey="quantity"
                      position="top"
                      formatter={(value) => formatAnalyticsNumber(Number(value))}
                      fill="#334155"
                      fontSize={12}
                      fontWeight={800}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <p className="qms-dashboard-empty">
            {search ? 'لا توجد نتائج مطابقة للبحث.' : 'لا توجد سجلات هالك مطابقة للفلاتر الحالية.'}
          </p>
        )}
      </ScrapDisclosurePanel>
    </section>
  );
}

export const QualityScrap: React.FC = () => {
  const { can } = usePermission();
  const permissions = useAppStore((state) => state.userPermissions);
  const printTemplate = useAppStore((state) => state.systemSettings.printTemplate);
  const { printDocument } = usePrintEngine();
  const masters = useQualityMasters();
  const canPrintScrap = can('quality.scrap.full')
    || qualityRecordPrintAllowed(permissions, 'quality.scrap.view');
  const canExportScrap = can('quality.reports.export') || can('quality.scrap.full');
  const canDeleteScrap = can('quality.records.delete') || can('quality.scrap.full');
  const today = localDateIso();
  const [rows, setRows] = useState<QualityScrapReport[]>([]);
  const [reasons, setReasons] = useState<QualityNamedReason[]>([]);
  const [responsibles, setResponsibles] = useState<QualityNamedReason[]>([]);
  const [sector, setSector] = useState<QualitySector>('home');
  const [periodMode, setPeriodMode] = useState<'month' | 'range' | 'all'>('month');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [reportDate, setReportDate] = useState(today);
  const [lineId, setLineId] = useState('');
  const [productId, setProductId] = useState('');
  const [partName, setPartName] = useState('');
  const [reasonId, setReasonId] = useState('');
  const [responsibleName, setResponsibleName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [lineFilterId, setLineFilterId] = useState('');
  const [productFilterId, setProductFilterId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [recordsOpen, setRecordsOpen] = useState(true);
  const recordsPanelId = useId();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pdfExportData, setPdfExportData] = useState<ScrapPdfExportData | null>(null);
  const pdfExportRef = useRef<HTMLDivElement>(null);

  const activeRange = rangeFor(periodMode, month, fromDate, toDate);
  const sectorRows = useMemo(() => rows.filter((row) => row.sector === sector), [rows, sector]);
  const lineFilterOptions = useMemo(() => [...new Map(sectorRows.map((row) => {
    const value = row.lineId || row.lineName;
    return [value, { value, label: row.lineName }] as const;
  })).values()].sort((left, right) => left.label.localeCompare(right.label, 'ar')), [sectorRows]);
  const productFilterOptions = useMemo(() => [...new Map(sectorRows.map((row) => {
    const value = row.productId || row.productName;
    return [value, { value, label: row.productName }] as const;
  })).values()].sort((left, right) => left.label.localeCompare(right.label, 'ar')), [sectorRows]);
  const legacyResponsible = editingId
    ? rows.find((row) => row.id === editingId)?.responsibleName || ''
    : '';
  const legacyResponsibleValue = `legacy:${editingId}`;
  const hasLegacyResponsible = Boolean(
    legacyResponsible
      && !responsibles.some((responsible) => responsible.name === legacyResponsible),
  );
  const visibleRows = useMemo(() => sectorRows
    .filter((row) => !lineFilterId || (row.lineId || row.lineName) === lineFilterId)
    .filter((row) => !productFilterId || (row.productId || row.productName) === productFilterId)
    .sort((left, right) => left.reportDate.localeCompare(right.reportDate) || left.lineName.localeCompare(right.lineName, 'ar')),
  [sectorRows, lineFilterId, productFilterId]);
  const reportRange = useMemo(() => {
    if (activeRange) return activeRange;
    if (periodMode !== 'all' || visibleRows.length === 0) return null;
    const dates = visibleRows.map((row) => row.reportDate).sort();
    return { from: dates[0], to: dates[dates.length - 1] };
  }, [activeRange, periodMode, visibleRows]);
  const analytics = useMemo(() => buildQualityScrapAnalytics(visibleRows), [visibleRows]);
  const mostFrequentReason = useMemo(() => [...analytics.reasons].sort(
    (left, right) => right.records - left.records || right.quantity - left.quantity || left.name.localeCompare(right.name, 'ar'),
  )[0], [analytics.reasons]);
  const leastScrappedProduct = useMemo(() => [...analytics.products].sort(
    (left, right) => left.quantity - right.quantity || left.name.localeCompare(right.name, 'ar'),
  )[0], [analytics.products]);
  const reasonChartData = useMemo(() => {
    const allReasons = new Map(analytics.reasons.map((item) => [item.name, item]));
    reasons.forEach((reason) => {
      const name = reason.name.trim();
      if (name && !allReasons.has(name)) {
        allReasons.set(name, { key: reason.id, name, quantity: 0, records: 0 });
      }
    });
    return [...allReasons.values()];
  }, [analytics.reasons, reasons]);
  const allVisibleSelected = visibleRows.length > 0 && visibleRows.every((row) => selectedIds.includes(row.id));

  const reloadRows = async () => {
    setLoading(true);
    try {
      setRows(periodMode === 'all'
        ? await qualityScrapService.listAll()
        : activeRange
          ? await qualityScrapService.listRange(activeRange.from, activeRange.to)
          : []);
    } finally {
      setLoading(false);
    }
  };

  const loadCatalogs = async () => {
    const [reasonRows, responsibleRows] = await Promise.all([
      qualityScrapReasonService.list(),
      qualityScrapResponsibleService.list(),
    ]);
    setReasons(reasonRows);
    setResponsibles(responsibleRows);
  };

  useEffect(() => {
    setSelectedIds([]);
    if (periodMode !== 'all' && !activeRange) {
      setRows([]);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void (periodMode === 'all'
      ? qualityScrapService.listAll()
      : qualityScrapService.listRange(activeRange!.from, activeRange!.to))
      .then((result) => { if (active) setRows(result); })
      .catch((error: unknown) => {
        if (active) {
          setRows([]);
          toast.error(qualityUserMessage(error, 'تعذر تحميل سجلات الهالك'));
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [periodMode, month, fromDate, toDate]);

  useEffect(() => {
    void loadCatalogs().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تحميل قوائم الهالك')));
  }, []);

  useEffect(() => {
    setSelectedIds([]);
  }, [sector, lineFilterId, productFilterId]);

  useEffect(() => {
    if (lineFilterId && !lineFilterOptions.some((option) => option.value === lineFilterId)) setLineFilterId('');
    if (productFilterId && !productFilterOptions.some((option) => option.value === productFilterId)) setProductFilterId('');
  }, [lineFilterOptions, productFilterOptions, lineFilterId, productFilterId]);

  const resetForm = () => {
    setEditingId('');
    setLineId('');
    setProductId('');
    setPartName('');
    setReasonId('');
    setResponsibleName('');
    setQuantity('');
    setReportDate(today);
  };

  const editRow = (row: QualityScrapReport) => {
    setEditingId(row.id);
    setSector(row.sector);
    setReportDate(row.reportDate);
    setLineId(row.lineId);
    setProductId(row.productId || '');
    setPartName(row.partName || '');
    setReasonId(row.reasonId || reasons.find((reason) => reason.name === row.reasonLabel)?.id || '');
    setResponsibleName(
      responsibles.find((responsible) => responsible.name === row.responsibleName)?.id
      || (row.responsibleName ? `legacy:${row.id}` : ''),
    );
    setQuantity(String(row.quantity));
    setSelectedIds([]);
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const line = masters.lines.find((item) => item.id === lineId);
    const product = masters.products.find((item) => item.id === productId);
    const reason = reasons.find((item) => item.id === reasonId);
    const responsible = responsibles.find((item) => item.id === responsibleName);
    const savedLegacyResponsible = responsibleName === legacyResponsibleValue ? legacyResponsible : '';
    const chosenResponsibleName = responsible?.name || savedLegacyResponsible;
    const parsedQuantity = Number(quantity);
    if (!line || !product || !reason || !chosenResponsibleName || !Number.isInteger(parsedQuantity) || parsedQuantity < 0) {
      toast.error('أكمل الخط والمنتج وسبب الهالك ومسببه والكمية الصحيحة.');
      return;
    }

    setSaving(true);
    try {
      await qualityScrapService.save({
        id: editingId || undefined,
        reportDate,
        reportType: 'manual',
        lineId: line.id || '',
        lineName: line.name,
        productId: product.id || '',
        productName: product.name,
        partName: partName.trim(),
        sector,
        quantity: parsedQuantity,
        reasonId: reason.id,
        reasonLabel: reason.name,
        responsibleName: chosenResponsibleName,
        productionSupervisorName: '',
        qualitySupervisorName: '',
        recommendation: '',
      });
    } catch (error: unknown) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ سجل الهالك'));
      setSaving(false);
      return;
    }
    setSaving(false);
    toast.success(editingId ? 'تم تعديل سجل الهالك' : 'تم تسجيل الهالك');
    resetForm();
    await reloadRows().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تحديث السجلات')));
  };

  const toggleRow = (id: string) => {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((selectedId) => selectedId !== id);
      if (current.length >= 400) {
        toast.error('يمكن تحديد 400 سجل كحد أقصى؛ ضيّق الفترة ثم حاول مرة أخرى.');
        return current;
      }
      return [...current, id];
    });
  };

  const toggleVisibleSelection = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
      return;
    }
    if (visibleRows.length > 400) {
      toast.error('يمكن تحديد 400 سجل كحد أقصى؛ ضيّق الفترة ثم حاول مرة أخرى.');
      return;
    }
    setSelectedIds(visibleRows.map((row) => row.id));
  };

  const deleteSelected = async () => {
    if (!canDeleteScrap || selectedIds.length === 0) return;
    if (!window.confirm(`هل تريد حذف ${selectedIds.length} سجل هالك محدد؟`)) return;

    setDeleting(true);
    let deletedCount = 0;
    try {
      for (const id of selectedIds) {
        await qualityScrapService.remove(id);
        deletedCount += 1;
      }
      toast.success('تم حذف السجلات المحددة');
    } catch (error: unknown) {
      toast.error(
        deletedCount > 0
          ? `تم حذف ${deletedCount} سجل، وتعذر إكمال الحذف: ${qualityUserMessage(error, 'خطأ غير معروف')}`
          : qualityUserMessage(error, 'تعذر حذف السجلات المحددة'),
      );
    } finally {
      setDeleting(false);
      setSelectedIds([]);
      await reloadRows().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تحديث السجلات')));
    }
  };

  const deleteRow = async (row: QualityScrapReport) => {
    if (!canDeleteScrap || deleting) return;
    if (!window.confirm(`هل تريد حذف سجل الهالك للمنتج «${row.productName}» على الخط «${row.lineName}»؟`)) return;

    setDeleting(true);
    try {
      await qualityScrapService.remove(row.id);
      toast.success('تم حذف سجل الهالك');
      setSelectedIds((current) => current.filter((id) => id !== row.id));
      if (editingId === row.id) resetForm();
    } catch (error: unknown) {
      toast.error(qualityUserMessage(error, 'تعذر حذف سجل الهالك'));
    } finally {
      setDeleting(false);
      await reloadRows().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تحديث السجلات')));
    }
  };

  const downloadExcel = () => {
    const scoped = rowsMatchingTenant(visibleRows, activeTenantId());
    if (!canExportScrap) {
      toast.error('تحتاج إلى صلاحية تصدير تقارير الجودة لتنزيل الملف.');
      return;
    }
    if (!reportRange || scoped.length === 0) return;

    try {
      const workbook = XLSX.utils.book_new();
      const summaryRows: Array<Record<string, string | number>> = [
        { المؤشر: 'القسم', القيمة: sectorLabels[sector] },
        { المؤشر: 'الفترة', القيمة: periodMode === 'all' ? 'كل الفترات' : `${reportRange.from} إلى ${reportRange.to}` },
        { المؤشر: 'عدد السجلات', القيمة: analytics.recordCount },
        { المؤشر: 'إجمالي عدد الهالك', القيمة: analytics.totalQuantity },
        { المؤشر: 'أكثر سبب تكرارًا', القيمة: mostFrequentReason?.name || '—' },
        { المؤشر: 'أكثر مسبب للهالك', القيمة: analytics.responsibles[0]?.name || '—' },
        { المؤشر: 'أكثر منتج به هالك', القيمة: analytics.products[0]?.name || '—' },
        { المؤشر: 'أقل منتج به هالك', القيمة: leastScrappedProduct?.name || '—' },
      ];
      const sheets: Array<{ name: string; rows: Array<Record<string, string | number>> }> = [
        {
          name: 'ملخص',
          rows: summaryRows,
        },
        {
          name: 'السجلات',
          rows: scoped.map((row) => ({
            التاريخ: row.reportDate,
            القسم: sectorLabels[row.sector],
            الخط: row.lineName,
            المنتج: row.productName,
            'اسم القطعة': row.partName || '—',
            'سبب الهالك': scrapReason(row),
            'مسبب الهالك': row.responsibleName || '—',
            'عدد الهالك': row.quantity,
          })),
        },
        {
          name: 'الأسباب',
          rows: reasonChartData.map((item) => ({ السبب: item.name, 'عدد الهالك': item.quantity, 'عدد السجلات': item.records })),
        },
        {
          name: 'المنتجات',
          rows: analytics.products.map((item) => ({ المنتج: item.name, 'عدد الهالك': item.quantity, 'عدد السجلات': item.records })),
        },
        {
          name: 'الخطوط',
          rows: analytics.lines.map((item) => ({ الخط: item.name, 'عدد الهالك': item.quantity, 'عدد السجلات': item.records })),
        },
      ];
      sheets.forEach(({ name, rows: sheetRows }) => {
        const worksheet = XLSX.utils.json_to_sheet(sheetRows);
        worksheet['!cols'] = Object.keys(sheetRows[0] || {}).map(() => ({ wch: 24 }));
        XLSX.utils.book_append_sheet(workbook, worksheet, name);
      });
      const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      const fileName = periodMode === 'all'
        ? `تقرير-الهالك-${sector}-كل-الفترات.xlsx`
        : `تقرير-الهالك-${sector}-${reportRange.from}-${reportRange.to}.xlsx`;
      saveAs(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
      toast.success('تم تنزيل تقرير الهالك بصيغة Excel.');
    } catch (error: unknown) {
      toast.error(qualityUserMessage(error, 'تعذر تنزيل تقرير الهالك بصيغة Excel.'));
    }
  };

  const downloadPdf = async () => {
    const scoped = rowsMatchingTenant(visibleRows, activeTenantId());
    if (!canExportScrap) {
      toast.error('تحتاج إلى صلاحية تصدير تقارير الجودة لتنزيل الملف.');
      return;
    }
    if (!reportRange || scoped.length === 0 || pdfExportData) return;

    const exportData: ScrapPdfExportData = {
      from: reportRange.from,
      to: reportRange.to,
      sector,
      rows: scrapPrintRows(scoped),
    };
    setPdfExportData(exportData);
    try {
      await waitForExportPaint(80);
      const node = pdfExportRef.current;
      if (!node) throw new Error('تعذر تجهيز تقرير الهالك للتصدير.');
      const fileName = periodMode === 'all'
        ? `تقرير-الهالك-${sector}-كل-الفترات`
        : `تقرير-الهالك-${sector}-${reportRange.from}-${reportRange.to}`;
      await exportToPDF(node, fileName, {
        paperSize: 'a4',
        orientation: 'landscape',
      });
      toast.success('تم تنزيل تقرير الهالك بصيغة PDF.');
    } catch (error: unknown) {
      toast.error(qualityUserMessage(error, 'تعذر تنزيل تقرير الهالك بصيغة PDF.'));
    } finally {
      setPdfExportData(null);
    }
  };

  const printDailyReport = () => {
    const scoped = rowsMatchingTenant(visibleRows, activeTenantId());
    if (!canPrintScrap) {
      toast.error('تحتاج إلى صلاحية «طباعة مستندات الجودة» لطباعة التقرير.');
      return;
    }
    if (scoped.length === 0 || !reportRange) return;
    const portraitPrintSettings = {
      ...printTemplate,
      paperSize: 'a4' as const,
      orientation: 'portrait' as const,
    };
    printDocument({
      documentTitle: periodMode === 'all'
        ? `هالك-${sector}-كل-الفترات`
        : `هالك-${sector}-${reportRange.from}-${reportRange.to}`,
      printSettings: portraitPrintSettings,
      render: (ref) => (
        <QualityScrapPrint
          ref={ref}
          from={reportRange.from}
          to={reportRange.to}
          sector={sector}
          printSettings={portraitPrintSettings}
          rows={scrapPrintRows(scoped)}
        />
      ),
    });
  };

  return (
    <QmsPage title="الهالك" actions={
      <div className="qms-scrap-sectors" role="group" aria-label="قسم الهالك">
        {(['home', 'seria'] as const).map((option) => (
          <button
            key={option}
            type="button"
            className={sector === option ? 'qms-btn qms-btn-primary' : 'qms-btn qms-btn-ghost'}
            aria-pressed={sector === option}
            disabled={deleting || saving}
            onClick={() => {
              setSector(option);
              setLineFilterId('');
              setProductFilterId('');
            }}
          >
            {option === 'home' ? <House size={16} aria-hidden="true" /> : <Factory size={16} aria-hidden="true" />}
            {sectorLabels[option]}
          </button>
        ))}
      </div>
    }>
      <div className="qms-scrap-toolbar">
        <div className="qms-scrap-period-toggle" role="group" aria-label="فترة عرض سجلات الهالك">
          <button type="button" className={periodMode === 'month' ? 'qms-btn qms-btn-primary' : 'qms-btn qms-btn-ghost'} aria-pressed={periodMode === 'month'} onClick={() => setPeriodMode('month')}>شهر</button>
          <button type="button" className={periodMode === 'range' ? 'qms-btn qms-btn-primary' : 'qms-btn qms-btn-ghost'} aria-pressed={periodMode === 'range'} onClick={() => setPeriodMode('range')}>من يوم إلى يوم</button>
          <button type="button" className={periodMode === 'all' ? 'qms-btn qms-btn-primary' : 'qms-btn qms-btn-ghost'} aria-pressed={periodMode === 'all'} onClick={() => setPeriodMode('all')}>كل السجلات</button>
        </div>
        {periodMode === 'month' ? (
          <label>
            <span className="qms-label">الشهر</span>
            <input className="qms-input" type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
          </label>
        ) : periodMode === 'range' ? (
          <>
            <label>
              <span className="qms-label">من يوم</span>
              <input className="qms-input" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
            </label>
            <label>
              <span className="qms-label">إلى يوم</span>
              <input className="qms-input" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
            </label>
          </>
        ) : null}
        <label>
          <span className="qms-label">الخط المسجل له هالك</span>
          <select className="qms-input" value={lineFilterId} onChange={(event) => setLineFilterId(event.target.value)} disabled={loading || lineFilterOptions.length === 0}>
            <option value="">كل الخطوط المسجل لها</option>
            {lineFilterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label>
          <span className="qms-label">المنتج المسجل له هالك</span>
          <select className="qms-input" value={productFilterId} onChange={(event) => setProductFilterId(event.target.value)} disabled={loading || productFilterOptions.length === 0}>
            <option value="">كل المنتجات المسجل لها</option>
            {productFilterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <button type="button" className="qms-btn qms-btn-ghost" onClick={printDailyReport} disabled={visibleRows.length === 0 || loading}>
          <Printer size={17} aria-hidden="true" />
          طباعة التقرير
        </button>
        {canExportScrap ? (
          <>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={downloadExcel} disabled={visibleRows.length === 0 || loading || Boolean(pdfExportData)}>
              <FileSpreadsheet size={17} aria-hidden="true" />
              تنزيل Excel
            </button>
            <button type="button" className="qms-btn qms-btn-primary" onClick={() => void downloadPdf()} disabled={visibleRows.length === 0 || loading || Boolean(pdfExportData)} aria-busy={Boolean(pdfExportData)}>
              <FileDown size={17} aria-hidden="true" />
              {pdfExportData ? 'جارٍ تجهيز PDF…' : 'تنزيل PDF'}
            </button>
          </>
        ) : null}
      </div>
      {periodMode !== 'all' && !activeRange ? <p className="qms-scrap-filter-error" role="alert">اختر الشهر أو نطاقاً صحيحاً من يوم إلى يوم.</p> : null}

      <section className="qms-scrap-analytics" aria-label="ملخص وتحليل الهالك">
        <h2 className="qms-title qms-scrap-analytics-title">ملخص الهالك</h2>
        <div className="qms-kpis qms-analytics-kpis qms-scrap-analytics-kpis">
          <ScrapMetric
            tone="indigo"
            Icon={ClipboardList}
            title="عدد السجلات"
            value={formatAnalyticsNumber(analytics.recordCount)}
            detail="سجل ضمن الفلاتر الحالية"
          />
          <ScrapMetric
            tone="red"
            Icon={AlertTriangle}
            title="إجمالي عدد الهالك"
            value={formatAnalyticsNumber(analytics.totalQuantity)}
            detail="قطعة هالك"
          />
          <ScrapMetric
            tone="amber"
            Icon={AlertTriangle}
            title="أكثر سبب تكرارًا"
            value={mostFrequentReason?.name || '—'}
            detail={mostFrequentReason
              ? `${formatAnalyticsNumber(mostFrequentReason.records)} مرة · ${formatAnalyticsNumber(mostFrequentReason.quantity)} قطعة`
              : 'لا توجد بيانات'}
          />
          <ScrapMetric
            tone="violet"
            Icon={UserRound}
            title="أكثر مسبب للهالك"
            value={analytics.responsibles[0]?.name || '—'}
            detail={analytics.responsibles[0]
              ? `${formatAnalyticsNumber(analytics.responsibles[0].quantity)} قطعة`
              : 'لا توجد بيانات'}
          />
          <ScrapMetric
            tone="blue"
            Icon={Package}
            title="أكثر منتج به هالك"
            value={analytics.products[0]?.name || '—'}
            detail={analytics.products[0]
              ? `${formatAnalyticsNumber(analytics.products[0].quantity)} قطعة`
              : 'لا توجد بيانات'}
          />
          <ScrapMetric
            tone="green"
            Icon={TrendingDown}
            title="أقل منتج به هالك"
            value={leastScrappedProduct?.name || '—'}
            detail={leastScrappedProduct
              ? `${formatAnalyticsNumber(leastScrappedProduct.quantity)} قطعة`
              : 'لا توجد بيانات'}
          />
        </div>
      </section>

      <form className="qms-card qms-scrap-form" onSubmit={(event) => void save(event)}>
        <MasterSelect
          label="الخط"
          value={lineId}
          onChange={setLineId}
          placeholder="اختر الخط"
          options={masters.lines.map((line) => ({ value: line.id || '', label: line.code ? `${line.name} (${line.code})` : line.name }))}
        />
        <MasterSelect
          label="المنتج"
          value={productId}
          onChange={setProductId}
          placeholder="اختر المنتج"
          options={masters.products.map((product) => ({ value: product.id || '', label: product.code ? `${product.name} (${product.code})` : product.name }))}
        />
        <label>
          <span className="qms-label">اسم القطعة <small>(اختياري)</small></span>
          <input className="qms-input" type="text" maxLength={150} value={partName} onChange={(event) => setPartName(event.target.value)} placeholder="اكتب اسم القطعة" />
        </label>
        <MasterSelect
          label="سبب الهالك"
          value={reasonId}
          onChange={setReasonId}
          placeholder="اختر السبب"
          emptyMessage="أضف سبباً من قائمة أسباب الهالك."
          options={reasons.map((reason) => ({ value: reason.id, label: reason.name }))}
        />
        <MasterSelect
          label="مسبب الهالك"
          value={responsibleName}
          onChange={setResponsibleName}
          placeholder="اختر مسبب الهالك"
          emptyMessage="أضف مسبباً من قائمة مسببي الهالك."
          options={[
            ...responsibles.map((responsible) => ({ value: responsible.id, label: responsible.name })),
            ...(hasLegacyResponsible ? [{ value: legacyResponsibleValue, label: `${legacyResponsible} (مسجل سابقاً)` }] : []),
          ]}
        />
        <label>
          <span className="qms-label">عدد الهالك</span>
          <input className="qms-input" type="number" min={0} step={1} value={quantity} onChange={(event) => setQuantity(event.target.value)} required placeholder="0" />
        </label>
        <label>
          <span className="qms-label">تاريخ تسجيل الهالك</span>
          <input className="qms-input" type="date" value={reportDate} onChange={(event) => setReportDate(event.target.value)} required disabled={Boolean(editingId) || saving} />
        </label>
        <div className="qms-scrap-form-actions">
          <button type="submit" className="qms-btn qms-btn-primary" disabled={saving || masters.referenceLoading || !can('quality.scrap.manage')}>
            {saving ? 'جارٍ الحفظ…' : editingId ? 'حفظ التعديل' : 'تسجيل الهالك'}
          </button>
          {editingId ? (
            <button type="button" className="qms-btn qms-btn-ghost" onClick={resetForm} disabled={saving}>
              <X size={16} aria-hidden="true" />
              إلغاء
            </button>
          ) : null}
        </div>
      </form>

      <section className="qms-card qms-scrap-records" aria-label={`سجلات الهالك - ${sectorLabels[sector]}`}>
        <div className="qms-scrap-records-toolbar">
          <button
            type="button"
            className="qms-scrap-disclosure-toggle qms-scrap-records-toggle"
            data-shortcut-id="quality-scrap-records-toggle"
            aria-expanded={recordsOpen}
            aria-controls={recordsPanelId}
            aria-label="إظهار أو إخفاء سجلات الهالك"
            onClick={() => setRecordsOpen((current) => !current)}
          >
            <span>
              <strong>السجلات المسجلة ({formatAnalyticsNumber(visibleRows.length)})</strong>
              <small>{sectorLabels[sector]} — {periodMode === 'all' ? 'كل الفترات' : activeRange ? `${activeRange.from} إلى ${activeRange.to}` : 'نطاق غير محدد'}</small>
            </span>
            <span className="qms-scrap-disclosure-icon"><ChevronDown size={17} aria-hidden="true" /></span>
          </button>
          {selectedIds.length > 0 ? (
            <div className="qms-scrap-selection">
              <span>{selectedIds.length} محدد</span>
              {canDeleteScrap ? (
                <button type="button" className="qms-btn qms-btn-danger" onClick={() => void deleteSelected()} disabled={deleting}>
                  <Trash2 size={16} aria-hidden="true" />
                  {deleting ? 'جارٍ الحذف…' : 'حذف المحدد'}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <ScrapDisclosurePanel id={recordsPanelId} open={recordsOpen}>
          <div className="qms-table-wrap">
            <table className="qms-table qms-scrap-table">
              <thead>
                <tr>
                  <th>
                    {canDeleteScrap ? (
                      <input type="checkbox" aria-label="تحديد كل السجلات" checked={allVisibleSelected} disabled={visibleRows.length === 0 || loading || deleting} onChange={toggleVisibleSelection} />
                    ) : null}
                  </th>
                  <th>الخط</th>
                  <th>المنتج</th>
                  <th>اسم القطعة</th>
                  <th>سبب الهالك</th>
                  <th>مسبب الهالك</th>
                  <th>عدد الهالك</th>
                  <th>تاريخ التسجيل</th>
                  <th>الإجراءات</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.id} className={selectedIds.includes(row.id) ? 'qms-scrap-row-selected' : undefined}>
                    <td>
                      {canDeleteScrap ? (
                        <input type="checkbox" aria-label={`تحديد سجل ${row.lineName} - ${row.productName}`} checked={selectedIds.includes(row.id)} disabled={loading || deleting} onChange={() => toggleRow(row.id)} />
                      ) : null}
                    </td>
                    <td>{row.lineName}</td>
                    <td>{row.productName}</td>
                    <td>{row.partName || '—'}</td>
                    <td>{scrapReason(row)}</td>
                    <td>{row.responsibleName || '—'}</td>
                    <td>{row.quantity.toLocaleString('ar-EG')}</td>
                    <td>{formatQualityDate(row.reportDate)}</td>
                    <td>
                      <div className="qms-scrap-row-actions">
                        {can('quality.scrap.manage') ? (
                          <button type="button" className="qms-btn qms-btn-ghost qms-scrap-edit" onClick={() => editRow(row)} disabled={(Boolean(editingId) && editingId !== row.id) || deleting} aria-label={`تعديل سجل ${row.lineName} - ${row.productName}`} title="تعديل">
                            <Pencil size={16} aria-hidden="true" />
                          </button>
                        ) : null}
                        {canDeleteScrap ? (
                          <button type="button" className="qms-btn qms-btn-ghost qms-scrap-delete" onClick={() => void deleteRow(row)} disabled={deleting || saving} aria-label={`حذف سجل ${row.lineName} - ${row.productName}`} title="حذف">
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!loading && visibleRows.length === 0 ? <p className="qms-scrap-empty">لا توجد سجلات هالك مطابقة للفلاتر في هذا القسم.</p> : null}
          {loading ? <p className="qms-scrap-empty" role="status">جارٍ تحميل السجلات…</p> : null}
        </ScrapDisclosurePanel>
      </section>

      <div className="qms-scrap-section-divider" aria-hidden="true">
        <span>التحليل التفصيلي للهالك</span>
      </div>
      <section className="qms-scrap-analysis" aria-label="تحليل كميات الهالك">
        <ScrapAnalyticsChart
          shortcutId="quality-scrap-reasons-chart-toggle"
          title="الهالك حسب السبب"
          description="جميع الأسباب المسجلة، مع كمية الهالك لكل سبب. استخدم الترتيب التصاعدي لمعرفة الأسباب الأقل."
          data={reasonChartData}
          color="#dc2626"
        />
        <ScrapAnalyticsChart
          shortcutId="quality-scrap-products-chart-toggle"
          title="الهالك حسب المنتج"
          description="إجمالي قطع الهالك المسجلة لكل منتج."
          data={analytics.products}
          color="#4f46e5"
        />
        <ScrapAnalyticsChart
          shortcutId="quality-scrap-lines-chart-toggle"
          title="الهالك حسب الخط"
          description="إجمالي قطع الهالك المسجلة على كل خط."
          data={analytics.lines}
          color="#0f766e"
        />
      </section>

      <section className="qms-scrap-catalogs" aria-label="قوائم الهالك">
        <details name="scrap-reasons-catalog" className="qms-card qms-scrap-catalog-disclosure">
          <summary>
            <span>قائمة أسباب الهالك <small>{reasons.length}</small></span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <QualityNameCatalog
            title="قائمة أسباب الهالك"
            showTitle={false}
            className="qms-scrap-catalog-inner"
            placeholder="اكتب سبب الهالك الجديد"
            names={reasons}
            canManage={can('quality.scrap.manage')}
            onCreate={(name) => qualityScrapReasonService.create(name).then(loadCatalogs)}
            onRename={(id, name) => qualityScrapReasonService.rename(id, name).then(loadCatalogs)}
            onRemove={async (id) => {
              await qualityScrapReasonService.remove(id);
              if (reasonId === id) setReasonId('');
              await loadCatalogs();
            }}
            onRemoveMany={async (ids) => {
              await qualityScrapReasonService.removeMany(ids);
              if (ids.includes(reasonId)) setReasonId('');
              await loadCatalogs();
            }}
          />
        </details>
        <details name="scrap-responsibles-catalog" className="qms-card qms-scrap-catalog-disclosure">
          <summary>
            <span>قائمة مسببي الهالك <small>{responsibles.length}</small></span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <QualityNameCatalog
            title="قائمة مسببي الهالك"
            showTitle={false}
            className="qms-scrap-catalog-inner"
            placeholder="اكتب اسم مسبب الهالك"
            emptyLabel="لا يوجد مسببو هالك محفوظون بعد."
            names={responsibles}
            canManage={can('quality.scrap.manage')}
            onCreate={(name) => qualityScrapResponsibleService.create(name).then(loadCatalogs)}
            onRename={(id, name) => qualityScrapResponsibleService.rename(id, name).then(loadCatalogs)}
            onRemove={async (id) => {
              await qualityScrapResponsibleService.remove(id);
              if (responsibleName === id) setResponsibleName('');
              await loadCatalogs();
            }}
            onRemoveMany={async (ids) => {
              await qualityScrapResponsibleService.removeMany(ids);
              if (ids.includes(responsibleName)) setResponsibleName('');
              await loadCatalogs();
            }}
          />
        </details>
      </section>
      {pdfExportData ? (
        <div className="qms-scrap-pdf-staging" aria-hidden="true" inert>
          <QualityScrapPrint
            ref={pdfExportRef}
            from={pdfExportData.from}
            to={pdfExportData.to}
            sector={pdfExportData.sector}
            printSettings={printTemplate}
            rows={pdfExportData.rows}
          />
        </div>
      ) : null}
    </QmsPage>
  );
};

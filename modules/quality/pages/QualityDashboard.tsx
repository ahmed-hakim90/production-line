import React, { useEffect, useMemo, useRef, useState } from 'react';
import { saveAs } from 'file-saver';
import {
  Activity,
  AlertTriangle,
  Award,
  ClipboardCheck,
  Factory,
  House,
  Layers3,
  RotateCcw,
  Target,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePermission } from '@/utils/permissions';
import type { QualitySector } from '../domain/sector';
import { localDateIso } from '../domain/time';
import { totalLinePullSampleCount } from '../domain/samples';
import {
  buildQualityAnalytics,
  heatmapColor,
  type ProductChartSort,
  type QualityAnalyticsRecord,
} from '../domain/analytics';
import { qualityPalletService } from '../services/qualityPalletService';
import { qualityProductionQuery } from '../services/qualityProductionQuery';
import { qualitySampleService } from '../services/qualitySampleService';
import { qualityUserMessage } from '../services/qualityGateway';
import { QmsPage, useQualityMasters } from '../qms/QmsChrome';
import '../qms/qms.css';

const formatNumber = (value: number) => value.toLocaleString('en-US');
const formatPercent = (value: number, digits = 2) => `${value.toFixed(digits)}%`;
const escapeCsv = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
const currentMonth = () => localDateIso().slice(0, 7);
const monthRange = (month: string) => {
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(lastDay).padStart(2, '0')}`,
  };
};

function MultiCheckboxFilter(props: {
  label: string;
  options: Array<{ value: string; label: string }>;
  selectedValues: string[];
  onChange: (values: string[]) => void;
}) {
  const allSelected = props.selectedValues.length === 0;
  const toggleOption = (value: string, checked: boolean) => {
    const next = allSelected
      ? props.options.map((option) => option.value).filter((optionValue) => optionValue !== value)
      : checked
        ? [...props.selectedValues, value]
        : props.selectedValues.filter((optionValue) => optionValue !== value);
    props.onChange(next.length === props.options.length ? [] : next);
  };

  return (
    <details className="qms-dashboard-multi-filter">
      <summary aria-label={`${props.label}: ${allSelected ? 'الكل' : `تم تحديد ${formatNumber(props.selectedValues.length)}`}`}>
        <span className="qms-label">{props.label}</span>
        <strong>{allSelected ? 'الكل' : `تم تحديد ${formatNumber(props.selectedValues.length)}`}</strong>
      </summary>
      <div className="qms-dashboard-multi-options" role="group" aria-label={props.label}>
        <label className="qms-dashboard-checkbox">
          <input type="checkbox" checked={allSelected} onChange={() => props.onChange([])} />
          <span>كل الخيارات</span>
        </label>
        {props.options.map((option) => (
          <label className="qms-dashboard-checkbox" key={option.value}>
            <input
              type="checkbox"
              checked={allSelected || props.selectedValues.includes(option.value)}
              onChange={(event) => toggleOption(option.value, event.currentTarget.checked)}
            />
            <span>{option.label}</span>
          </label>
        ))}
        {props.options.length === 0 ? <p className="qms-muted">لا توجد خيارات ضمن الفترة المحددة.</p> : null}
      </div>
    </details>
  );
}

function DashboardSectorFilter(props: {
  value: QualitySector | 'all';
  onChange: (value: QualitySector | 'all') => void;
}) {
  const options: Array<{ value: QualitySector | 'all'; label: string; Icon: typeof Factory }> = [
    { value: 'all', label: 'كل الأقسام', Icon: Layers3 },
    { value: 'home', label: 'المنزلي', Icon: House },
    { value: 'seria', label: 'السريا', Icon: Factory },
  ];

  return (
    <div className="qms-dashboard-sector-filter" role="group" aria-label="تصفية حسب قسم الإنتاج">
      {options.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          className={props.value === value ? 'qms-dashboard-sector-option is-active' : 'qms-dashboard-sector-option'}
          aria-pressed={props.value === value}
          onClick={() => props.onChange(value)}
        >
          <Icon size={17} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

function AnalyticsMetric(props: {
  title: string;
  value: string;
  detail?: string;
  tone: 'indigo' | 'red' | 'green' | 'amber' | 'blue' | 'violet';
  Icon: typeof Activity;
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

function wrapAxisLabel(value: string, maxCharacters: number): string[] {
  const lines: string[] = [];
  let current = '';
  value.trim().split(/\s+/u).filter(Boolean).forEach((word) => {
    if (current && current.length + word.length + 1 > maxCharacters) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  });
  if (current) lines.push(current);
  return lines;
}

function WrappedAxisTick(props: { x?: number; y?: number; maxCharacters?: number; payload?: { value?: unknown } }) {
  const x = props.x ?? 0;
  const y = props.y ?? 0;
  const lines = wrapAxisLabel(String(props.payload?.value ?? ''), props.maxCharacters ?? 12);
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} textAnchor="middle" direction="rtl" fill="#334155" fontSize={12} fontWeight={800}>
        {lines.map((line, index) => <tspan key={`${line}-${index}`} x={0} dy={index === 0 ? 14 : 16}>{line}</tspan>)}
      </text>
    </g>
  );
}

function TotalInspectionsCanvas(props: { sampleCount: number; defectCount: number; defectRate: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const scale = window.devicePixelRatio || 1;
      canvas.width = Math.round(bounds.width * scale);
      canvas.height = Math.round(bounds.height * scale);
      const context = canvas.getContext('2d');
      if (!context) return;
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, bounds.width, bounds.height);
      context.direction = 'rtl';
      context.font = '14px Cairo, Segoe UI, sans-serif';

      const left = 64;
      const right = 18;
      const top = 58;
      const bottom = 48;
      const chartWidth = Math.max(1, bounds.width - left - right);
      const chartHeight = Math.max(1, bounds.height - top - bottom);
      const maxValue = Math.max(props.sampleCount, props.defectCount, 1) * 1.16;
      const yFor = (value: number) => top + chartHeight - (value / maxValue) * chartHeight;

      context.strokeStyle = '#e2e8f0';
      context.fillStyle = '#64748b';
      context.textAlign = 'right';
      context.textBaseline = 'middle';
      for (let tick = 0; tick <= 4; tick += 1) {
        const value = maxValue * tick / 4;
        const y = yFor(value);
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(left + chartWidth, y);
        context.stroke();
        context.fillText(formatNumber(Math.round(value)), left - 8, y);
      }

      const bars = [
        { label: 'العينات المفحوصة', value: props.sampleCount, color: '#4f46e5', capsule: formatNumber(props.sampleCount) },
        { label: 'العيوب المكتشفة', value: props.defectCount, color: '#dc2626', capsule: `${formatNumber(props.defectCount)} (${formatPercent(props.defectRate, 1)})` },
      ];
      const barWidth = Math.min(112, chartWidth / 4);
      bars.forEach((bar, index) => {
        const center = left + chartWidth * (index + 0.5) / bars.length;
        const barTop = yFor(bar.value);
        const barHeight = Math.max(0, top + chartHeight - barTop);
        context.fillStyle = bar.color;
        context.beginPath();
        context.roundRect(center - barWidth / 2, barTop, barWidth, barHeight, [8, 8, 0, 0]);
        context.fill();

        context.font = '700 13px Cairo, Segoe UI, sans-serif';
        const capsuleWidth = Math.min(chartWidth / 2 - 8, Math.max(64, context.measureText(bar.capsule).width + 20));
        const capsuleX = center - capsuleWidth / 2;
        const capsuleY = Math.max(4, barTop - 34);
        context.fillStyle = bar.color;
        context.beginPath();
        context.roundRect(capsuleX, capsuleY, capsuleWidth, 28, 14);
        context.fill();
        context.fillStyle = '#fff';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(bar.capsule, center, capsuleY + 14, capsuleWidth - 8);

        context.fillStyle = '#334155';
        context.font = '14px Cairo, Segoe UI, sans-serif';
        context.fillText(bar.label, center, bounds.height - 22);
      });
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [props.sampleCount, props.defectCount, props.defectRate]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`العينات المفحوصة ${formatNumber(props.sampleCount)}، العيوب المكتشفة ${formatNumber(props.defectCount)}، النسبة ${formatPercent(props.defectRate, 1)}`}
      style={{ width: '100%', height: '100%' }}
    />
  );
}

export const QualityDashboard: React.FC = () => {
  const { can } = usePermission();
  const masters = useQualityMasters();
  const monthDefault = currentMonth();
  const initialRange = monthRange(monthDefault);
  const [month, setMonth] = useState(monthDefault);
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [sector, setSector] = useState<QualitySector | 'all'>('all');
  const [lineIds, setLineIds] = useState<string[]>([]);
  const [productIds, setProductIds] = useState<string[]>([]);
  const [reasonId, setReasonId] = useState('');
  const [records, setRecords] = useState<QualityAnalyticsRecord[]>([]);
  const [productionRows, setProductionRows] = useState<Awaited<ReturnType<typeof qualityProductionQuery.quantitiesForRange>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [productionError, setProductionError] = useState('');
  const [productSort, setProductSort] = useState<ProductChartSort>('defects');
  const [reasonSearch, setReasonSearch] = useState('');
  const [reasonLimit, setReasonLimit] = useState<'15' | '20' | '30' | 'all'>('15');
  const [reasonOrder, setReasonOrder] = useState<'desc' | 'asc'>('desc');

  useEffect(() => {
    if (!from || !to || to < from) {
      setError('اختر نطاقًا زمنيًا صحيحًا.');
      setRecords([]);
      setProductionRows(null);
      setProductionError('');
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    setProductionRows(null);
    setProductionError('');
    const productionQuery = qualityProductionQuery.quantitiesForRange(from, to)
      .then((rows) => ({ rows, error: '' }))
      .catch((loadError: unknown) => ({
        rows: null,
        error: qualityUserMessage(loadError, 'تعذر تحميل بيانات الإنتاج'),
      }));
    Promise.all([
      qualityPalletService.listByDateRange(from, to),
      qualitySampleService.listPullsRange(from, to),
      qualitySampleService.listHourlyRange(from, to),
      productionQuery,
    ]).then(async ([pallets, pulls, hourly, productionResult]) => {
      const [detailedPallets, detailedPulls, detailedHourly] = await Promise.all([
        qualityPalletService.withDefects(pallets.filter((row) => row.inspectionStatus === 'تم الفحص')),
        qualitySampleService.withPullDefects(pulls.filter((row) => row.status === 'completed')),
        qualitySampleService.withHourlyDefects(hourly),
      ]);
      if (cancelled) return;
      setProductionRows(productionResult.rows);
      setProductionError(productionResult.error);
      setRecords([
        ...detailedPallets.map((row): QualityAnalyticsRecord => ({
          id: row.id,
          source: 'pallet',
          date: row.date,
          lineId: row.lineId,
          lineName: row.lineName,
          sector: row.sector,
          productId: row.productId,
          productName: row.productName,
          productCode: row.productCode,
          sampleCount: row.inspectedQuantity,
          defectCount: row.rejectedQuantity,
          defects: row.defects || [],
        })),
        ...detailedPulls.map((row): QualityAnalyticsRecord => ({
          id: row.id,
          source: 'line',
          date: row.date,
          lineId: row.lineId,
          lineName: row.lineName,
          sector: row.sector,
          productId: row.productId,
          productName: row.productName,
          sampleCount: totalLinePullSampleCount(row),
          defectCount: row.defectCount,
          defects: row.defects || [],
        })),
        ...detailedHourly.map((row): QualityAnalyticsRecord => ({
          id: row.id,
          source: 'hourly',
          date: row.date,
          lineId: row.lineId,
          lineName: row.lineName,
          sector: row.sector,
          productId: row.productId,
          productName: row.productName,
          sampleCount: row.sampleCount,
          defectCount: row.defectCount,
          defects: row.defects || [],
        })),
      ]);
    }).catch((loadError: unknown) => {
      if (cancelled) return;
      setRecords([]);
      setProductionRows(null);
      setError(qualityUserMessage(loadError, 'تعذر تحميل بيانات لوحة الجودة'));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [from, to]);

  const availableRecords = useMemo(
    () => records.filter((record) => sector === 'all' || record.sector === sector),
    [records, sector],
  );
  const analytics = useMemo(
    () => buildQualityAnalytics(records, { sector, lineIds, productIds, reasonId, productSort }),
    [records, sector, lineIds, productIds, reasonId, productSort],
  );
  const productionTotal = useMemo(() => {
    if (!productionRows) return null;
    return productionRows.reduce((total, row) => {
      const lineSector = masters.sectorOf('line', row.lineId);
      const productSector = masters.sectorOf('product', row.productId);
      const rowSector = productSector || lineSector;
      if (sector !== 'all' && rowSector !== sector) return total;
      if (lineIds.length > 0 && !lineIds.includes(row.lineId)) return total;
      if (productIds.length > 0 && !productIds.includes(row.productId)) return total;
      return total + (Number(row.quantityProduced) || 0);
    }, 0);
  }, [productionRows, masters.sectorOf, sector, lineIds, productIds]);
  const sampleSharePercent = productionTotal != null && productionTotal > 0
    ? analytics.sampleCount / productionTotal * 100
    : null;
  const lineOptions = useMemo(
    () => [...new Map(availableRecords.map((record) => [
      record.lineId,
      { value: record.lineId, label: record.lineName },
    ])).values()].sort((a, b) => a.label.localeCompare(b.label, 'ar')),
    [availableRecords],
  );
  const productOptions = useMemo(
    () => [...new Map(availableRecords.map((record) => [
      record.productId,
      { value: record.productId, label: record.productCode ? `${record.productName} (${record.productCode})` : record.productName },
    ])).values()].sort((a, b) => a.label.localeCompare(b.label, 'ar')),
    [availableRecords],
  );
  useEffect(() => {
    setLineIds((selected) => selected.filter((id) => lineOptions.some((option) => option.value === id)));
    setProductIds((selected) => selected.filter((id) => productOptions.some((option) => option.value === id)));
  }, [lineOptions, productOptions]);
  const searchedReasons = analytics.reasons
    .filter((reason) => !reasonSearch.trim() || reason.name.toLocaleLowerCase().includes(reasonSearch.trim().toLocaleLowerCase()))
    .sort((a, b) => reasonOrder === 'desc' ? b.count - a.count : a.count - b.count);
  const limitedReasons = reasonLimit === 'all' ? searchedReasons : searchedReasons.slice(0, Number(reasonLimit));
  const reasonLabelCharacters = Math.max(4, Math.min(14, Math.floor(240 / Math.max(limitedReasons.length, 1))));
  const maxReasonLabelLines = limitedReasons.reduce(
    (max, reason) => Math.max(max, wrapAxisLabel(reason.name, reasonLabelCharacters).length),
    0,
  );
  const reasonAxisHeight = Math.max(112, maxReasonLabelLines * 16 + 20);
  const reasonChartHeight = Math.max(540, reasonAxisHeight + 390);
  const filteredRecords = availableRecords.filter((record) =>
    (!lineIds.length || lineIds.includes(record.lineId))
    && (!productIds.length || productIds.includes(record.productId)),
  );
  const heatLines = [...new Map(filteredRecords
    .map((record) => [record.lineId || `name:${record.lineName}`, record.lineName])).entries()];
  const heatProducts = [...new Map(filteredRecords
    .map((record) => [
      record.productId || `name:${record.productCode || record.productName}`,
      record.productCode ? `${record.productName} (${record.productCode})` : record.productName,
    ])).entries()];
  const heatCellMap = new Map(analytics.heatmap.map((cell) => [`${cell.lineKey}|${cell.productKey}`, cell]));
  const sortedLineProducts = [...analytics.lineProducts].sort((a, b) =>
    (a.lineName || '').localeCompare(b.lineName || '', 'ar')
    || (a.lineId || '').localeCompare(b.lineId || '')
    || (a.productName || '').localeCompare(b.productName || '', 'ar'),
  );
  const lineSpanCounts = new Map<string, number>();
  sortedLineProducts.forEach((row) => {
    const key = row.lineId || row.lineName || row.key;
    lineSpanCounts.set(key, (lineSpanCounts.get(key) || 0) + 1);
  });
  const renderedLineKeys = new Set<string>();

  const resetFilters = () => {
    const range = monthRange(currentMonth());
    setMonth(currentMonth());
    setFrom(range.from);
    setTo(range.to);
    setSector('all');
    setLineIds([]);
    setProductIds([]);
    setReasonId('');
    setProductSort('defects');
    setReasonSearch('');
    setReasonLimit('15');
    setReasonOrder('desc');
  };

  const exportCsv = () => {
    const rows = [
      ['خط الإنتاج', 'اسم المنتج', 'كود المنتج', 'مرات الفحص', 'إجمالي المفحوص', 'إجمالي العيوب', 'نسبة العيوب %'],
      ...analytics.lineProducts.map((row) => [
        row.lineName || '',
        row.productName || '',
        row.code || '',
        row.inspectionCount,
        row.sampleCount,
        row.defectCount,
        row.defectRate.toFixed(2),
      ]),
      ['الإجمالي العام', '', '', analytics.inspectionCount, analytics.sampleCount, analytics.defectCount, analytics.defectRate.toFixed(2)],
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n')}`;
    saveAs(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `quality-${from}-${to}.csv`);
  };

  return (
    <QmsPage title="لوحة تحليلات الجودة" subtitle="تجميع موحد لفحص البالتات، والعينات الساعية، وسحب عينات الخطوط." actions={
      can('quality.reports.export')
        ? <button type="button" className="qms-btn qms-btn-primary" disabled={loading || analytics.lineProducts.length === 0} onClick={exportCsv}>تصدير CSV</button>
        : undefined
    }>
      <section className="qms-card" style={{ marginBottom: 12 }}>
        <div className="qms-dashboard-filters">
          <DashboardSectorFilter
            value={sector}
            onChange={(value) => {
              setSector(value);
              setLineIds([]);
              setProductIds([]);
            }}
          />
          <label><span className="qms-label">الشهر</span><input className="qms-input" lang="en" type="month" value={month} onChange={(event) => {
            setMonth(event.target.value);
            if (event.target.value) {
              const range = monthRange(event.target.value);
              setFrom(range.from);
              setTo(range.to);
            }
          }} /></label>
          <label><span className="qms-label">من تاريخ</span><input className="qms-input" lang="en" type="date" value={from} onChange={(event) => { setMonth(''); setFrom(event.target.value); }} /></label>
          <label><span className="qms-label">إلى تاريخ</span><input className="qms-input" lang="en" type="date" value={to} onChange={(event) => { setMonth(''); setTo(event.target.value); }} /></label>
          <MultiCheckboxFilter label="خطوط الإنتاج" options={lineOptions} selectedValues={lineIds} onChange={setLineIds} />
          <MultiCheckboxFilter label="المنتجات" options={productOptions} selectedValues={productIds} onChange={setProductIds} />
          <label><span className="qms-label">سبب العيب</span><select className="qms-input" value={reasonId} onChange={(event) => setReasonId(event.target.value)}>
            <option value="">كل الأسباب</option>
            {masters.reasons.map((reason) => <option key={reason.id} value={reason.id}>{reason.labelAr} ({reason.code})</option>)}
          </select></label>
          <button type="button" className="qms-btn qms-btn-ghost qms-dashboard-reset" onClick={resetFilters}><RotateCcw size={16} aria-hidden="true" />إعادة ضبط الفلاتر</button>
        </div>
      </section>

      {error ? <div className="qms-card qms-error" role="alert">{error}</div> : null}
      {productionError ? <div className="qms-card qms-error" role="alert">{productionError}؛ لا يمكن حساب نسبة العينات حتى تتوفر بيانات الإنتاج.</div> : null}
      {loading ? <div className="qms-card" role="status">جاري تحميل بيانات التحليلات...</div> : null}

      <section className="qms-kpis qms-analytics-kpis">
        <AnalyticsMetric tone="indigo" Icon={ClipboardCheck} title="إجمالي العينات المفحوصة" value={formatNumber(analytics.sampleCount)} />
        <AnalyticsMetric
          tone="blue"
          Icon={Factory}
          title="إجمالي الإنتاج"
          value={productionTotal === null ? '—' : formatNumber(productionTotal)}
          detail={productionError || (productionTotal === 0 ? 'لا يوجد إنتاج مسجل ضمن الفلاتر' : undefined)}
        />
        <AnalyticsMetric
          tone="amber"
          Icon={Activity}
          title="نسبة العينات من الإنتاج"
          value={sampleSharePercent === null ? '—' : formatPercent(sampleSharePercent)}
          detail={productionError || (sampleSharePercent === null && productionRows !== null
            ? 'لا يوجد إنتاج مسجل لحساب النسبة'
            : 'العينات المفحوصة ÷ إجمالي الإنتاج')}
        />
        <AnalyticsMetric tone="red" Icon={AlertTriangle} title="إجمالي العيوب" value={formatNumber(analytics.defectCount)} />
        <AnalyticsMetric tone="amber" Icon={Activity} title="النسبة العامة للعيوب" value={formatPercent(analytics.defectRate)} />
        <AnalyticsMetric tone="blue" Icon={Layers3} title="مرات ظهور أسباب العيوب" value={formatNumber(analytics.defectOccurrenceCount)} />
        <AnalyticsMetric tone="green" Icon={Award} title="أفضل خط (حد أدنى 30 عينة)" value={analytics.bestLine?.name || 'لا توجد بيانات كافية'} />
        <AnalyticsMetric tone="violet" Icon={Target} title="أفضل منتج" value={analytics.bestProduct?.name || '—'} />
        <AnalyticsMetric
          tone="red"
          Icon={AlertTriangle}
          title="أكثر عيب تكرارًا"
          value={analytics.reasons[0]?.name || '—'}
          detail={analytics.reasons[0] ? `${formatNumber(analytics.reasons[0].count)} (${formatPercent(analytics.reasons[0].share * 100, 1)})` : undefined}
        />
        <AnalyticsMetric
          tone="green"
          Icon={Target}
          title="أقل عيب تكرارًا"
          value={analytics.reasons[analytics.reasons.length - 1]?.name || '—'}
          detail={analytics.reasons[analytics.reasons.length - 1] ? formatNumber(analytics.reasons[analytics.reasons.length - 1].count) : undefined}
        />
      </section>

      <section className="qms-card qms-chart-card">
        <h2 className="qms-title">إجمالي العينات والعيوب</h2>
        <div className="qms-chart">
          <TotalInspectionsCanvas
            sampleCount={analytics.sampleCount}
            defectCount={analytics.defectCount}
            defectRate={analytics.defectRate}
          />
        </div>
      </section>

      <section className="qms-card qms-chart-card">
        <div className="qms-row qms-chart-heading">
          <h2 className="qms-title">مقارنة المنتجات</h2>
          <label><span className="qms-label">الترتيب</span><select className="qms-input" value={productSort} onChange={(event) => setProductSort(event.target.value as ProductChartSort)}>
            <option value="defects">الأعلى في العيوب</option><option value="rate">الأعلى في النسبة</option><option value="samples">الأكبر في العينات</option><option value="fewest-defects">الأقل في العيوب</option>
          </select></label>
        </div>
        <div className="qms-dashboard-chart-scroll">
          {analytics.products.length ? (
            <div className="qms-dashboard-chart-canvas" style={{ height: 540 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.products} layout="horizontal" margin={{ top: 34, right: 36, left: 8, bottom: 150 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" interval={0} angle={-45} textAnchor="end" height={150} tick={{ fontSize: 14, fontWeight: 700, fill: '#334155' }} />
                  <YAxis type="number" allowDecimals={false} tickFormatter={formatNumber} tick={{ fontSize: 14, fontWeight: 700, fill: '#334155' }} />
                  <Tooltip formatter={(value) => formatNumber(Number(value))} contentStyle={{ fontWeight: 700 }} labelStyle={{ fontWeight: 800 }} />
                  <Legend wrapperStyle={{ fontSize: 14, fontWeight: 700 }} />
                  <Bar dataKey="sampleCount" name="العينات" fill="#4f46e5" radius={[6, 6, 0, 0]}>
                    <LabelList dataKey="sampleCount" position="top" formatter={(value) => formatNumber(Number(value))} fill="#3730a3" fontSize={13} fontWeight={700} />
                  </Bar>
                  <Bar dataKey="defectCount" name="العيوب" fill="#dc2626" radius={[6, 6, 0, 0]}>
                    <LabelList dataKey="defectCount" position="top" formatter={(value) => formatNumber(Number(value))} fill="#991b1b" fontSize={13} fontWeight={700} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="qms-dashboard-empty">لا توجد بيانات منتجات ضمن الفلاتر الحالية.</p>}
        </div>
      </section>

      <section className="qms-card qms-chart-card">
        <div className="qms-row qms-chart-heading">
          <div>
            <h2 className="qms-title">تكرار العيوب المسجلة</h2>
            <p className="qms-muted">اسم كل عيب وعدد مرات ظهوره واضحان على الرسم مباشرة.</p>
          </div>
          <label><span className="qms-label">بحث عن عيب</span><input className="qms-input" value={reasonSearch} onChange={(event) => setReasonSearch(event.target.value)} /></label>
          <label><span className="qms-label">عدد الأسباب</span><select className="qms-input" value={reasonLimit} onChange={(event) => setReasonLimit(event.target.value as typeof reasonLimit)}>
            <option value="15">أعلى 15</option><option value="20">أعلى 20</option><option value="30">أعلى 30</option><option value="all">الكل</option>
          </select></label>
          <label><span className="qms-label">الترتيب</span><select className="qms-input" value={reasonOrder} onChange={(event) => setReasonOrder(event.target.value as typeof reasonOrder)}>
            <option value="desc">تنازلي</option><option value="asc">تصاعدي</option>
          </select></label>
        </div>
        <div className="qms-dashboard-chart-scroll">
          {limitedReasons.length ? (
            <div className="qms-dashboard-chart-canvas" style={{ height: reasonChartHeight }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={limitedReasons} layout="horizontal" margin={{ top: 34, right: 36, left: 8, bottom: reasonAxisHeight + 24 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" interval={0} height={reasonAxisHeight} tick={<WrappedAxisTick maxCharacters={reasonLabelCharacters} />} />
                  <YAxis type="number" allowDecimals={false} tickFormatter={formatNumber} tick={{ fontSize: 14, fontWeight: 700, fill: '#334155' }} />
                  <Bar dataKey="count" name="مرات التكرار" fill="#dc2626" radius={[6, 6, 0, 0]}>
                    <LabelList dataKey="count" position="top" formatter={(value) => formatNumber(Number(value))} fill="#991b1b" fontSize={13} fontWeight={700} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="qms-dashboard-empty">لا توجد أسباب عيوب مطابقة للبحث والفلاتر.</p>}
        </div>
      </section>

      <section className="qms-card qms-heatmap-card">
        <h2 className="qms-title">خريطة حرارة الخطوط والمنتجات</h2>
        <div className="qms-table-wrap">
          {heatLines.length && heatProducts.length ? (
            <table className="qms-table qms-heatmap">
              <thead><tr><th>خط الإنتاج</th>{heatProducts.map(([key, name]) => <th key={key}>{name}</th>)}</tr></thead>
              <tbody>
                {heatLines.map(([lineKey, name]) => (
                  <tr key={lineKey}>
                    <th scope="row">{name}</th>
                    {heatProducts.map(([productKey]) => {
                      const cell = heatCellMap.get(`${lineKey}|${productKey}`);
                      const backgroundColor = cell ? heatmapColor(cell.defectRate) : '#e2e8f0';
                      const title = cell
                        ? `${formatNumber(cell.sampleCount)} مفحوص، ${formatNumber(cell.defectCount)} عيب، ${formatPercent(cell.defectRate)}`
                        : 'لا توجد بيانات';
                      return <td key={productKey} title={title} aria-label={`${name}، ${title}`} style={{ backgroundColor, color: cell && cell.defectRate >= 10 ? '#fff' : '#1e293b', textAlign: 'center', fontWeight: 700 }}>
                        {cell ? formatPercent(cell.defectRate, 1) : '—'}
                      </td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="qms-dashboard-empty">لا توجد بيانات كافية لعرض خريطة الحرارة.</p>}
        </div>
        <p className="qms-muted">الأخضر: أقل من 1%، الأصفر: 1–أقل من 5%، البرتقالي: 5–أقل من 10%، الأحمر الداكن: 10% فأكثر.</p>
      </section>

      <section className="qms-card qms-table-wrap">
        <div className="qms-dashboard-comparison-heading">
          <div>
            <h2 className="qms-title">مقارنة الخطوط والمنتجات</h2>
            <p className="qms-muted">يمكن تحديد أكثر من خط ومنتج من الفلاتر أعلاه، ويُعرض كل خط مرة واحدة لمجموعة منتجاته.</p>
          </div>
          <span className="qms-dashboard-row-count"><Layers3 size={16} aria-hidden="true" />{formatNumber(sortedLineProducts.length)} مجموعة</span>
        </div>
        <table className="qms-table">
          <thead><tr><th>خط الإنتاج</th><th>اسم المنتج</th><th>الكود</th><th>مرات الفحص</th><th>إجمالي المفحوص</th><th>إجمالي العيوب</th><th>نسبة العيوب %</th></tr></thead>
          <tbody>
            {sortedLineProducts.map((row) => {
              const lineKey = row.lineId || row.lineName || row.key;
              const showLine = !renderedLineKeys.has(lineKey);
              renderedLineKeys.add(lineKey);
              return (
              <tr key={row.key}>
                {showLine ? <th scope="rowgroup" rowSpan={lineSpanCounts.get(lineKey)} className="qms-dashboard-line-cell">{row.lineName}</th> : null}
                <td>{row.productName}</td><td>{row.code || '—'}</td>
                <td>{formatNumber(row.inspectionCount)}</td><td>{formatNumber(row.sampleCount)}</td><td>{formatNumber(row.defectCount)}</td><td>{formatPercent(row.defectRate)}</td>
              </tr>
              );
            })}
          </tbody>
          <tfoot><tr className="qms-total-row"><th>الإجمالي العام</th><td>—</td><td>—</td><td>{formatNumber(analytics.inspectionCount)}</td><td>{formatNumber(analytics.sampleCount)}</td><td>{formatNumber(analytics.defectCount)}</td><td>{formatPercent(analytics.defectRate)}</td></tr></tfoot>
        </table>
        {!loading && analytics.inspectionCount === 0 ? <p className="qms-dashboard-empty">لا توجد فحوصات مكتملة في هذا النطاق.</p> : null}
      </section>
    </QmsPage>
  );
};

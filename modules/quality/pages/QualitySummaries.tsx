import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronDown, Download, Printer } from 'lucide-react';
import { exportToPDF } from '@/utils/reportExport';
import { localDateIso } from '../domain/time';
import { totalLinePullSampleCount } from '../domain/samples';
import { buildDailyInspectionSummary, sortInspectionGroups, type DailyInspectionGroup, type InspectionGroupSort } from '../domain/dailyInspectionSummary';
import { monthBounds } from '../domain/qualityAnalytics';
import { qualityUserMessage } from '../services/qualityGateway';
import { qualityPalletService } from '../services/qualityPalletService';
import { qualityProductionQuery } from '../services/qualityProductionQuery';
import { qualitySampleService } from '../services/qualitySampleService';
import { QmsPage } from '../qms/QmsChrome';
import type { QualityPallet, QualityLinePull } from '../model';

export const QualitySummaries: React.FC = () => {
  const [date, setDate] = useState(localDateIso());
  const [filterMode, setFilterMode] = useState<'day' | 'range' | 'month'>('day');
  const [fromDate, setFromDate] = useState(localDateIso());
  const [toDate, setToDate] = useState(localDateIso());
  const [month, setMonth] = useState(localDateIso().slice(0, 7));
  const [tab, setTab] = useState<'inspection' | 'daily' | 'lines' | 'pulls'>('inspection');
  const [pallets, setPallets] = useState<QualityPallet[]>([]);
  const [pulls, setPulls] = useState<QualityLinePull[]>([]);
  const [production, setProduction] = useState<Awaited<ReturnType<typeof qualityProductionQuery.quantitiesForDate>>>([]);
  const [expandedDefectGroups, setExpandedDefectGroups] = useState<Set<string>>(() => new Set());
  const [inspectorSort, setInspectorSort] = useState<InspectionGroupSort>('samples');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [detailsStatus, setDetailsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reloadKey, setReloadKey] = useState(0);
  const [exportingPdf, setExportingPdf] = useState(false);
  const inspectorSummaryRef = useRef<HTMLDetailsElement>(null);

  const resolvedRange = useMemo(() => {
    if (filterMode === 'day') return { from: date, to: date };
    if (filterMode === 'range') return { from: fromDate, to: toDate };
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
    return monthBounds(month);
  }, [filterMode, date, fromDate, toDate, month]);
  const [selectedStationKeys, setSelectedStationKeys] = useState<string[]>([]);

  useEffect(() => {
    if (!resolvedRange || !/^\d{4}-\d{2}-\d{2}$/.test(resolvedRange.from)
      || !/^\d{4}-\d{2}-\d{2}$/.test(resolvedRange.to)
      || resolvedRange.from > resolvedRange.to) {
      setPallets([]);
      setPulls([]);
      setProduction([]);
      setLoadError('اختر نطاقًا زمنيًا صحيحًا، وتأكد أن تاريخ البداية لا يأتي بعد النهاية.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError('');
    setDetailsStatus('loading');
    setPallets([]);
    setPulls([]);
    setProduction([]);
    Promise.all([
      resolvedRange.from === resolvedRange.to
        ? qualityPalletService.listByDate(resolvedRange.from)
        : qualityPalletService.listByDateRange(resolvedRange.from, resolvedRange.to),
      resolvedRange.from === resolvedRange.to
        ? qualitySampleService.listPulls(resolvedRange.from)
        : qualitySampleService.listPullsRange(resolvedRange.from, resolvedRange.to),
      resolvedRange.from === resolvedRange.to
        ? qualityProductionQuery.quantitiesForDate(resolvedRange.from)
        : qualityProductionQuery.quantitiesForRange(resolvedRange.from, resolvedRange.to),
    ]).then(async ([nextPallets, nextPulls, nextProduction]) => {
      if (cancelled) return;
      // Totals come from the pulls themselves, so show them while the defect details load.
      setPallets(nextPallets);
      setPulls(nextPulls);
      setProduction(nextProduction);
      setLoading(false);
      try {
        const detailedPulls = await qualitySampleService.withPullDefects(nextPulls);
        if (cancelled) return;
        setPulls(detailedPulls);
        setDetailsStatus('ready');
      } catch (error: unknown) {
        if (cancelled) return;
        setDetailsStatus('error');
        toast.error(qualityUserMessage(error, 'تعذر تحميل تفاصيل العيوب.'));
      }
    }).catch((error: unknown) => {
      if (cancelled) return;
      const message = qualityUserMessage(error, 'تعذر تحميل الملخص');
      setLoadError(message);
      toast.error(message);
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [resolvedRange, reloadKey]);

  useEffect(() => {
    setExpandedDefectGroups(new Set());
  }, [resolvedRange]);

  const stationOptions = useMemo(() => {
    const options = new Map<string, string>();
    pulls.forEach((row) => {
      const key = row.stationId || row.stationName;
      if (key) options.set(key, row.stationName || 'محطة غير محددة');
    });
    return [...options.entries()]
      .map(([key, name]) => ({ key, name }))
      .sort((left, right) => left.name.localeCompare(right.name, 'ar', { numeric: true }));
  }, [pulls]);
  const stationScopeLabel = selectedStationKeys.length === 0
    ? 'كل المحطات'
    : stationOptions.filter((station) => selectedStationKeys.includes(station.key)).map((station) => station.name).join('، ')
      || `${selectedStationKeys.length} محطات مختارة`;
  const hasStationFilter = selectedStationKeys.length > 0;
  const filteredPulls = useMemo(() => {
    if (!hasStationFilter) return pulls;
    const selected = new Set(selectedStationKeys);
    return pulls.filter((row) => selected.has(row.stationId || row.stationName));
  }, [pulls, selectedStationKeys, hasStationFilter]);

  const daily = useMemo(() => {
    const keys = new Map<string, { productName: string; lineId: string; productId: string; lineName: string }>();
    if (!hasStationFilter) {
      pallets.forEach((row) => keys.set(`${row.lineId}:${row.productId}`, { productName: row.productName, lineId: row.lineId, productId: row.productId, lineName: row.lineName }));
    }
    filteredPulls.forEach((row) => keys.set(`${row.lineId}:${row.productId}`, { productName: row.productName, lineId: row.lineId, productId: row.productId, lineName: row.lineName }));
    production.forEach((row) => {
      const key = `${row.lineId}:${row.productId}`;
      const existing = keys.get(key);
      if (hasStationFilter && !existing) return;
      keys.set(key, {
        productName: existing?.productName || row.productName || 'منتج غير معروف',
        lineId: row.lineId,
        productId: row.productId,
        lineName: existing?.lineName || 'خط غير معروف',
      });
    });
    return [...keys.values()].map((key) => {
      const relatedPulls = filteredPulls.filter((row) => row.lineId === key.lineId && row.productId === key.productId);
      const productionRows = resolvedRange
        ? production.filter((row) => row.date >= resolvedRange.from && row.date <= resolvedRange.to
          && row.lineId === key.lineId && row.productId === key.productId)
        : [];
      const produced = productionRows.length > 0
        ? productionRows.reduce((sum, row) => sum + (Number(row.quantityProduced) || 0), 0)
        : null;
      const inspectedSamples = relatedPulls
        .filter((row) => row.status === 'completed')
        .reduce((sum, row) => sum + totalLinePullSampleCount(row), 0);
      const defects = relatedPulls
        .filter((row) => row.status === 'completed')
        .reduce((sum, row) => sum + (Number(row.defectCount) || 0), 0);
      const defectDetails = new Map<string, number>();
      relatedPulls.forEach((row) => (row.defects || []).forEach((defect) => {
        const label = defect.reasonLabel || 'عيب غير محدد';
        defectDetails.set(label, (defectDetails.get(label) || 0) + (Number(defect.count) || 0));
      }));
      return {
        ...key,
        produced,
        inspectedSamples,
        defects,
        defectDetails: [...defectDetails.entries()].map(([label, count]) => ({ label, count })),
        sampleShare: produced != null && produced > 0
          ? Number(((inspectedSamples / produced) * 100).toFixed(2))
          : null,
      };
    });
  }, [pallets, filteredPulls, hasStationFilter, production, resolvedRange]);

  const byLine = useMemo(() => {
    const names = new Map<string, string>();
    if (!hasStationFilter) pallets.forEach((row) => names.set(row.lineId, row.lineName));
    filteredPulls.forEach((row) => names.set(row.lineId, row.lineName));
    return [...names.entries()].map(([lineId, lineName]) => ({
      lineName,
      accepted: hasStationFilter
        ? filteredPulls.filter((row) => row.lineId === lineId && row.status === 'completed' && !row.palletRejected).length
        : pallets.filter((row) => row.lineId === lineId && row.palletDecision === 'مقبول').length,
      rejected: (hasStationFilter
        ? 0
        : pallets.filter((row) => row.lineId === lineId && row.palletDecision === 'مرفوض').length)
        + filteredPulls.filter((row) => row.lineId === lineId && row.palletRejected).length,
    }));
  }, [pallets, filteredPulls, hasStationFilter]);

  const inspectionSummary = useMemo(() => buildDailyInspectionSummary(filteredPulls), [filteredPulls]);
  const sortedInspectors = useMemo(
    () => sortInspectionGroups(inspectionSummary.byInspector, inspectorSort),
    [inspectionSummary.byInspector, inspectorSort],
  );

  const downloadInspectorSummaryPdf = async () => {
    const node = inspectorSummaryRef.current;
    if (!node) {
      toast.error('تعذر تجهيز ملخص المراقبين للتنزيل.');
      return;
    }

    const wasOpen = node.open;
    node.open = true;
    node.classList.add('is-exporting');
    setExportingPdf(true);
    try {
      const suffix = resolvedRange ? `${resolvedRange.from}-${resolvedRange.to}` : '';
      await exportToPDF(node, `ملخص-فحوص-المراقبين-${suffix}`, { paperSize: 'a4', orientation: 'landscape' });
      toast.success('تم تنزيل تقرير فحوص المراقبين بصيغة PDF.');
    } catch (error: unknown) {
      toast.error(qualityUserMessage(error, 'تعذر تنزيل تقرير فحوص المراقبين.'));
    } finally {
      node.classList.remove('is-exporting');
      node.open = wasOpen;
      setExportingPdf(false);
    }
  };

  const printInspectorSummary = () => {
    const node = inspectorSummaryRef.current;
    if (!node) {
      toast.error('تعذر تجهيز ملخص المراقبين للطباعة.');
      return;
    }
    const wasOpen = node.open;
    node.open = true;
    window.print();
    node.open = wasOpen;
  };

  const missingDetailsLabel = detailsStatus === 'loading'
    ? 'جاري تحميل تفاصيل العيوب…'
    : detailsStatus === 'error' ? 'تعذر تحميل تفاصيل العيوب' : 'تفاصيل العيوب غير متاحة';

  const renderInspectionTable = (title: string, groupKey: string, rows: DailyInspectionGroup[]) => (
    <section className="qms-card qms-daily-inspection-panel">
      <h2 className="qms-subtitle">{title}</h2>
      <div className="qms-table-wrap">
        <table className="qms-table qms-daily-inspection-table">
          <thead>
            <tr><th>{title.replace('إجمالي العينات حسب ', '')}</th><th>السحبات</th><th>العينات</th><th>حالة الفحص</th><th>العيوب</th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className={row.rejected > 0 ? 'qms-rejected' : undefined}>
                <td>{row.name}</td>
                <td>{row.pulls}</td>
                <td>{row.samples}</td>
                <td>
                  {row.accepted > 0 ? <span className="qms-daily-status is-accepted">مقبولة ({row.accepted})</span> : null}
                  {row.rejected > 0 ? <span className="qms-daily-status is-rejected">مرفوضة ({row.rejected})</span> : null}
                  {row.pending > 0 ? <span className="qms-daily-status is-pending">قيد الفحص ({row.pending})</span> : null}
                </td>
                <td>
                  <strong className={row.defects > 0 ? 'qms-daily-defect-count has-defects' : 'qms-daily-defect-count'}>{row.defects}</strong>
                  {row.defectDetails.length > 0 ? (
                    <>
                      <button
                        type="button"
                        className="qms-daily-defect-toggle"
                        aria-expanded={expandedDefectGroups.has(`${groupKey}:${row.key}`)}
                        aria-label={`${expandedDefectGroups.has(`${groupKey}:${row.key}`) ? 'إخفاء' : 'عرض'} عيوب ${row.name}`}
                        onClick={() => setExpandedDefectGroups((current) => {
                          const next = new Set(current);
                          const key = `${groupKey}:${row.key}`;
                          if (next.has(key)) next.delete(key);
                          else next.add(key);
                          return next;
                        })}
                      >
                        {expandedDefectGroups.has(`${groupKey}:${row.key}`) ? 'إخفاء العيوب' : 'عرض العيوب'}
                      </button>
                      {expandedDefectGroups.has(`${groupKey}:${row.key}`) ? (
                        <div className="qms-daily-defect-details">
                          {row.defectDetails.map((defect) => (
                            <span key={defect.key}>{defect.label} ({defect.count})</span>
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : row.defects > 0 ? (
                    <small className="qms-muted">{missingDetailsLabel}</small>
                  ) : <small className="qms-muted">لا توجد عيوب مسجلة</small>}
                </td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 ? (
            <tfoot>
              <tr>
                <th>الإجمالي</th>
                <th>{rows.reduce((sum, row) => sum + row.pulls, 0)}</th>
                <th>{rows.reduce((sum, row) => sum + row.samples, 0)}</th>
                <th>
                  <span className="qms-daily-status is-accepted">مقبولة ({rows.reduce((sum, row) => sum + row.accepted, 0)})</span>
                  <span className="qms-daily-status is-rejected">مرفوضة ({rows.reduce((sum, row) => sum + row.rejected, 0)})</span>
                  {rows.some((row) => row.pending > 0) ? (
                    <span className="qms-daily-status is-pending">قيد الفحص ({rows.reduce((sum, row) => sum + row.pending, 0)})</span>
                  ) : null}
                </th>
                <th>{rows.reduce((sum, row) => sum + row.defects, 0)}</th>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {rows.length === 0 ? <p className="qms-muted">لا توجد سحبات في هذا اليوم.</p> : null}
    </section>
  );

  return (
    <QmsPage title={tab === 'inspection' ? 'إجمال فحص اليوم' : 'ملخصات الجودة'} subtitle="ملخص فحوص سحب عينات الخطوط حسب المراقب ومحطة الفحص والخط.">
      <div className="qms-row" style={{ marginBottom: 12 }}>
        <button type="button" className={`qms-btn ${tab === 'inspection' ? 'qms-btn-primary' : 'qms-btn-ghost'}`} aria-pressed={tab === 'inspection'} onClick={() => setTab('inspection')}>إجمال فحص اليوم</button>
        <button type="button" className={`qms-btn ${tab === 'daily' ? 'qms-btn-primary' : 'qms-btn-ghost'}`} aria-pressed={tab === 'daily'} onClick={() => setTab('daily')}>الإنتاج والمفحوص والانتظار</button>
        <button type="button" className={`qms-btn ${tab === 'lines' ? 'qms-btn-primary' : 'qms-btn-ghost'}`} aria-pressed={tab === 'lines'} onClick={() => setTab('lines')}>حسب الخط</button>
        <button type="button" className={`qms-btn ${tab === 'pulls' ? 'qms-btn-primary' : 'qms-btn-ghost'}`} aria-pressed={tab === 'pulls'} onClick={() => setTab('pulls')}>سحب العينات</button>
      </div>
      {loadError ? <div className="qms-card qms-error" role="alert">{loadError}</div> : null}
      {loading ? <div className="qms-card qms-muted" role="status">جاري تحميل الملخصات…</div> : null}
      {!loading && !loadError && detailsStatus === 'error' ? (
        <div className="qms-card qms-error" role="alert">
          الأعداد صحيحة، لكن تعذر تحميل تفاصيل العيوب.{' '}
          <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setReloadKey((key) => key + 1)}>إعادة المحاولة</button>
        </div>
      ) : null}
      <div className="qms-summary-filters">
        <label>
          <span className="qms-label">الفترة</span>
          <select className="qms-input" value={filterMode} onChange={(event) => setFilterMode(event.target.value as 'day' | 'range' | 'month')} aria-label="نوع الفترة">
            <option value="day">يوم محدد</option>
            <option value="range">من يوم إلى يوم</option>
            <option value="month">شهر محدد</option>
          </select>
        </label>
        {filterMode === 'day' ? (
          <label><span className="qms-label">اليوم</span><input className="qms-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} aria-label="اليوم" /></label>
        ) : null}
        {filterMode === 'range' ? (
          <>
            <label><span className="qms-label">من تاريخ</span><input className="qms-input" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} aria-label="من تاريخ" /></label>
            <label><span className="qms-label">إلى تاريخ</span><input className="qms-input" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} aria-label="إلى تاريخ" /></label>
          </>
        ) : null}
        {filterMode === 'month' ? (
          <label><span className="qms-label">الشهر</span><input className="qms-input" type="month" value={month} onChange={(event) => setMonth(event.target.value)} aria-label="الشهر" /></label>
        ) : null}
        <details className="qms-station-filter">
          <summary className="qms-input" aria-label="اختيار محطات الفحص">
            محطات الفحص: {selectedStationKeys.length === 0 ? 'كل المحطات' : `${selectedStationKeys.length} محددة`}
          </summary>
          <div className="qms-station-filter-options">
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setSelectedStationKeys([])}>
              كل المحطات
            </button>
            {stationOptions.map((station) => (
              <label key={station.key} className="qms-station-filter-option">
                <input
                  type="checkbox"
                  checked={selectedStationKeys.includes(station.key)}
                  onChange={() => setSelectedStationKeys((current) =>
                    current.includes(station.key)
                      ? current.filter((key) => key !== station.key)
                      : [...current, station.key],
                  )}
                />
                <span>{station.name}</span>
              </label>
            ))}
            {stationOptions.length === 0 ? <p className="qms-muted">لا توجد محطات ضمن الفترة المحددة.</p> : null}
          </div>
        </details>
      </div>
      {tab === 'inspection' ? (
        <div className="qms-daily-inspection">
          <section className="qms-kpis qms-daily-inspection-kpis" aria-label="إجمالي فحوص اليوم">
            <div className="qms-card qms-kpi"><span>إجمالي السحبات</span><strong>{inspectionSummary.totals.pulls}</strong></div>
            <div className="qms-card qms-kpi"><span>إجمالي العينات</span><strong>{inspectionSummary.totals.samples}</strong></div>
            <div className="qms-card qms-kpi"><span>مقبولة</span><strong>{inspectionSummary.totals.accepted}</strong></div>
            <div className="qms-card qms-kpi"><span>مرفوضة</span><strong>{inspectionSummary.totals.rejected}</strong></div>
            <div className="qms-card qms-kpi"><span>إجمالي العيوب</span><strong>{inspectionSummary.totals.defects}</strong></div>
          </section>
          <div className="qms-daily-inspection-grid">
            {renderInspectionTable('إجمالي العينات حسب المحطة', 'station', inspectionSummary.byStation)}
            {renderInspectionTable('إجمالي العينات حسب الخط', 'line', inspectionSummary.byLine)}
          </div>
        </div>
      ) : null}
      {tab === 'daily' ? (
        <section className="qms-card">
          <table className="qms-table">
            <thead><tr><th>الخط</th><th>المنتج</th><th>إنتاج التقارير</th><th>العينات المفحوصة</th><th>نسبة العينات</th><th>عيوب الفحص</th><th>المشكلات</th></tr></thead>
            <tbody>
              {daily.map((row) => (
                <tr key={`${row.lineId}-${row.productId}`}>
                  <td>{row.lineName}</td>
                  <td>{row.productName}</td>
                  <td>{row.produced == null ? 'لا يوجد تقرير' : row.produced}</td>
                  <td>{row.inspectedSamples}</td>
                  <td>{row.sampleShare == null ? '—' : `${row.sampleShare}%`}</td>
                  <td>{row.defects}</td>
                  <td>{row.defectDetails.length === 0 ? (row.defects > 0 ? missingDetailsLabel : 'لا توجد عيوب مسجلة') : row.defectDetails.map((defect) => `${defect.label} (${defect.count})`).join('، ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {daily.length === 0 ? <p>لا توجد بيانات إنتاج أو فحص في هذه الفترة.</p> : null}
        </section>
      ) : null}
      {tab === 'lines' ? (
        <section className="qms-card" style={{ height: 320 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byLine}>
              <XAxis dataKey="lineName" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="accepted" fill="#15803d" name="مقبول" />
              <Bar dataKey="rejected" fill="#c8102e" name="مرفوض" />
            </BarChart>
          </ResponsiveContainer>
        </section>
      ) : null}
      {tab === 'pulls' ? (
        <section className="qms-card">
          <table className="qms-table">
            <thead><tr><th>الفترة</th><th>الخط</th><th>المنتج</th><th>العينات</th><th>العيوب</th><th>القرار</th></tr></thead>
            <tbody>
              {filteredPulls.map((row) => (
                <tr key={row.id} className={row.palletRejected ? 'qms-rejected' : undefined}>
                  <td>{row.startTime}–{row.endTime}</td><td>{row.lineName}</td><td>{row.productName}</td><td>{totalLinePullSampleCount(row)}</td><td>{row.defectCount}</td><td>{row.status === 'completed' ? (row.palletRejected ? 'مرفوضة' : 'مقبولة') : 'قيد الفحص'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      <details ref={inspectorSummaryRef} className="qms-card qms-collapsible qms-inspector-summary" open>
        <summary className="qms-collapsible-trigger">
          <div className="qms-inspector-summary-heading">
            <div>
              <h2 className="qms-subtitle">ملخص فحوص المراقبين</h2>
              <p className="qms-muted">
                عدد العينات والسحبات والعيوب لكل مراقب
                {resolvedRange ? ` من ${resolvedRange.from} إلى ${resolvedRange.to}` : ' خلال الفترة المحددة'}.
              </p>
              <p className="qms-muted">المحطات: {stationScopeLabel}</p>
            </div>
            <ChevronDown className="qms-collapsible-chevron" size={18} aria-hidden="true" />
          </div>
        </summary>
        <div className="qms-collapsible-content">
          <label className="qms-inspector-sort no-print">
            <span className="qms-label">ترتيب حسب</span>
            <select className="qms-input" value={inspectorSort} onChange={(event) => setInspectorSort(event.target.value as InspectionGroupSort)} aria-label="ترتيب المراقبين">
              <option value="defects">الأعلى عيوب</option>
              <option value="pulls">الأعلى سحبات</option>
              <option value="samples">الأعلى عينات</option>
            </select>
          </label>
          <div className="qms-inspector-actions no-print">
            <button type="button" className="qms-btn qms-btn-ghost" onClick={printInspectorSummary}>
              <Printer size={16} aria-hidden="true" />
              طباعة التقرير
            </button>
            <button type="button" className="qms-btn qms-btn-primary" onClick={() => void downloadInspectorSummaryPdf()} disabled={exportingPdf}>
              <Download size={16} aria-hidden="true" />
              {exportingPdf ? 'جاري تجهيز PDF…' : 'تنزيل PDF'}
            </button>
          </div>
          <div className="qms-table-wrap">
            <table className="qms-table qms-daily-inspection-table">
              <thead><tr><th>اسم المراقب</th><th>العينات</th><th>السحبات</th><th>العيوب</th></tr></thead>
              <tbody>
                {sortedInspectors.map((row) => (
                  <tr key={row.key}>
                    <td>{row.name}</td><td>{row.samples}</td><td>{row.pulls}</td><td>{row.defects}</td>
                  </tr>
                ))}
              </tbody>
              {sortedInspectors.length > 0 ? (
                <tfoot><tr><th>الإجمالي</th><th>{sortedInspectors.reduce((sum, row) => sum + row.samples, 0)}</th><th>{sortedInspectors.reduce((sum, row) => sum + row.pulls, 0)}</th><th>{sortedInspectors.reduce((sum, row) => sum + row.defects, 0)}</th></tr></tfoot>
              ) : null}
            </table>
          </div>
          {!loading && !loadError && sortedInspectors.length === 0 ? <p className="qms-muted">لا توجد فحوص مسجلة لمراقبين في هذه الفترة.</p> : null}
        </div>
      </details>
    </QmsPage>
  );
};

export const QualityDashboard: React.FC = () => {
  const [date, setDate] = useState(localDateIso());
  const [pallets, setPallets] = useState<QualityPallet[]>([]);
  useEffect(() => {
    qualityPalletService.listByDate(date).then(setPallets).catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر التحميل')));
  }, [date]);
  const waiting = pallets.filter((row) => row.inspectionStatus === 'في انتظار الفحص').length;
  const accepted = pallets.filter((row) => row.palletDecision === 'مقبول').length;
  const rejected = pallets.filter((row) => row.palletDecision === 'مرفوض').length;
  return (
    <QmsPage title="لوحة الجودة" subtitle="مؤشرات بالات اليوم. لا تُعرض بيانات تجريبية." actions={<input className="qms-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />}>
      <div className="qms-kpis">
        <div className="qms-card qms-kpi"><span>بالات</span><strong>{pallets.length}</strong></div>
        <div className="qms-card qms-kpi"><span>بانتظار الفحص</span><strong>{waiting}</strong></div>
        <div className="qms-card qms-kpi"><span>مقبول</span><strong>{accepted}</strong></div>
        <div className="qms-card qms-kpi"><span>مرفوض</span><strong>{rejected}</strong></div>
      </div>
    </QmsPage>
  );
};

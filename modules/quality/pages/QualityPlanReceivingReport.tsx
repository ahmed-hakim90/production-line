import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileDown, FilePlus2, FileSpreadsheet, Pencil, Printer, Save } from 'lucide-react';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { useAppStore } from '@/store/useAppStore';
import { SearchableSelect } from '@/components/UI';
import { getTodayDateString } from '@/utils/calculations';
import { usePermission } from '@/utils/permissions';
import { usePrintEngine } from '@/utils/printManager';
import { exportToPDF, waitForExportPaint } from '@/utils/reportExport';
import { MasterSelect, QmsPage, useQualityMasters } from '../qms/QmsChrome';
import {
  QualityPlanReceivingReportPrint,
  type QualityPlanReceivingReportData,
  type QualityPlanReceivingReportRow,
} from '../components/QualityPlanReceivingReportPrint';
import { qualityPlanReceivingService, type QualityPlanReceiving } from '../services/qualityPlanReceivingService';
import {
  qualityPlanReceivingReportService,
  type QualityPlanReceivingSavedReport,
} from '../services/qualityPlanReceivingReportService';
import { qualityUserMessage } from '../services/qualityGateway';
import '../qms/qms.css';

type PlanComponent = QualityPlanReceiving['components'][number];

const rowFor = (component: PlanComponent, quantity: number): QualityPlanReceivingReportRow => ({
  componentId: component.id,
  name: component.name,
  code: component.code,
  requiredQuantity: quantity * component.quantity,
  unitQuantity: component.quantity,
  defect: '',
  defectQuantity: 0,
  defectReason: '',
  replacementMode: '',
  replacementComponentId: '',
  replacementComponentName: '',
  replacementQuantity: 0,
  notes: '',
  remainingQuantity: 0,
  accepted: false,
  rejected: false,
});

/** Units still short because of unreplaced defects hold back every part of the plan. */
const withRemaining = (rows: QualityPlanReceivingReportRow[]): QualityPlanReceivingReportRow[] => {
  const unresolvedUnits = Math.max(0, ...rows.map((row) => row.defectQuantity));
  return rows.map((row) => ({ ...row, remainingQuantity: unresolvedUnits * row.unitQuantity }));
};

export const QualityPlanReceivingReport: React.FC = () => {
  const masters = useQualityMasters();
  const printTemplate = useAppStore((state) => state.systemSettings.printTemplate);
  const { printDocument } = usePrintEngine();
  const [plans, setPlans] = useState<QualityPlanReceiving[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [productId, setProductId] = useState('');
  const [date, setDate] = useState(getTodayDateString);
  const [quantity, setQuantity] = useState(0);
  const [lineId, setLineId] = useState('');
  const [rows, setRows] = useState<QualityPlanReceivingReportRow[]>([]);
  const [pdfVisible, setPdfVisible] = useState(false);
  const pdfRef = useRef<HTMLDivElement>(null);
  /** The saved report being corrected; null while filling a new one. */
  const [openReport, setOpenReport] = useState<QualityPlanReceivingSavedReport | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<QualityPlanReceivingSavedReport[]>([]);
  const [savedLoading, setSavedLoading] = useState(true);
  const [savedError, setSavedError] = useState('');
  const [from, setFrom] = useState(() => `${getTodayDateString().slice(0, 7)}-01`);
  const [to, setTo] = useState(getTodayDateString);
  const { can } = usePermission();
  const canManage = can('quality.incoming.manage') || can('quality.settings.manage');

  const loadSaved = useCallback(async () => {
    setSavedLoading(true);
    setSavedError('');
    try {
      setSaved(await qualityPlanReceivingReportService.listRange(from, to));
    } catch (error) {
      setSaved([]);
      setSavedError(qualityUserMessage(error, 'تعذر تحميل التقارير المحفوظة'));
    } finally {
      setSavedLoading(false);
    }
  }, [from, to]);

  useEffect(() => { void loadSaved(); }, [loadSaved]);

  useEffect(() => {
    qualityPlanReceivingService.list()
      .then((items) => {
        setPlans(items);
        setLoaded(true);
      })
      .catch((error) => toast.error(qualityUserMessage(error, 'تعذر تحميل خطط استلام المنتجات')));
  }, []);

  const product = masters.products.find((item) => item.id === productId);
  const selectedPlan = plans.find((item) => item.productId === productId);
  const selectedLine = masters.lines.find((item) => item.id === lineId);

  const selectProduct = (nextProductId: string) => {
    if (!loaded) {
      toast.error('انتظر تحميل الخطط المحفوظة أولًا.');
      return;
    }
    if (!nextProductId) {
      setOpenReport(null);
      setProductId('');
      setRows([]);
      return;
    }
    if (openReport && nextProductId !== openReport.productId) {
      setOpenReport(null);
      toast.info('تم بدء تقرير جديد للمنتج المختار، والتقرير المحفوظ لم يتغير.');
    }
    setProductId(nextProductId);
    const plan = plans.find((item) => item.productId === nextProductId);
    if (!plan) {
      setRows([]);
      toast.error('لا توجد تفاصيل مسجلة لهذا المنتج. سجّل تفاصيل المنتج أولًا.');
      return;
    }
    setRows(plan.components.map((component) => rowFor(component, quantity)));
  };

  useEffect(() => {
    setRows((current) => current.map((row) => ({
      ...row,
      requiredQuantity: quantity * row.unitQuantity,
    })));
  }, [quantity]);

  const patchRow = (index: number, patch: Partial<QualityPlanReceivingReportRow>) => {
    setRows((current) => withRemaining(
      current.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row),
    ));
  };

  const reportData: QualityPlanReceivingReportData = {
    date,
    quantity,
    productName: openReport?.productName || product?.name || selectedPlan?.productName || '',
    productCode: openReport ? openReport.productCode : product?.code || selectedPlan?.productCode || '',
    lineName: selectedLine?.name || (openReport?.lineId === lineId ? openReport?.lineName : '') || '',
    rows,
  };

  const startNew = () => {
    setOpenReport(null);
    setProductId('');
    setDate(getTodayDateString());
    setQuantity(0);
    setLineId('');
    setRows([]);
  };

  const openSaved = (report: QualityPlanReceivingSavedReport) => {
    setOpenReport(report);
    setProductId(report.productId);
    setDate(report.date);
    setQuantity(report.quantity);
    setLineId(report.lineId);
    setRows(report.rows.map((row) => ({ ...row })));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await qualityPlanReceivingReportService.save({
        ...reportData,
        id: openReport?.id,
        planId: openReport?.planId || selectedPlan?.id || '',
        productId,
        lineId,
      });
      toast.success(openReport ? 'تم حفظ تعديل التقرير.' : 'تم حفظ تقرير استلام الخطة.');
      startNew();
      // Keep the saved report visible in the list; changing the range reloads it.
      if (date < from) setFrom(date);
      else if (date > to) setTo(date);
      else await loadSaved();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ تقرير استلام الخطة'));
    } finally {
      setSaving(false);
    }
  };

  const printReport = (data: QualityPlanReceivingReportData) => {
    printDocument({
      documentTitle: `تقرير-استلام-خطة-${data.productCode || data.productName || 'منتج'}`,
      printSettings: printTemplate,
      render: (ref) => <QualityPlanReceivingReportPrint ref={ref} data={data} printSettings={printTemplate} />,
    });
  };

  const downloadExcel = () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['التاريخ', date],
      ['الكمية', quantity],
      ['الصنف - الموديل', `${reportData.productName}${reportData.productCode ? ` - ${reportData.productCode}` : ''}`],
      ['الخط', reportData.lineName],
      [],
      ['م', 'اسم القطعة', 'كود القطعة', 'المطلوب', 'العيب', 'كمية العيب', 'مسبب العيب', 'ملاحظات', 'المتبقي', 'قبول', 'رفض'],
      ...rows.map((row, index) => [
        index + 1,
        row.name,
        row.code,
        row.requiredQuantity,
        row.defect,
        row.defectQuantity,
        row.defectReason,
        row.notes,
        row.remainingQuantity,
        row.accepted ? '☑' : '',
        row.rejected ? '☑' : '',
      ]),
    ]);
    sheet['!cols'] = [16, 28, 18, 10, 6, 12, 24, 12, 10, 8, 8].map((wch) => ({ wch }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'تقرير استلام الخطة');
    saveAs(new Blob([XLSX.write(book, { bookType: 'xlsx', type: 'array' })]), `تقرير-استلام-خطة-${reportData.productCode || reportData.productName || 'منتج'}.xlsx`);
  };

  const downloadPdf = async () => {
    if (pdfVisible) return;
    setPdfVisible(true);
    try {
      await waitForExportPaint(120);
      if (!pdfRef.current) throw new Error('تعذر تجهيز تقرير استلام الخطة.');
      await exportToPDF(pdfRef.current, `تقرير-استلام-خطة-${reportData.productCode || reportData.productName || 'منتج'}`, {
        paperSize: 'a4',
        orientation: 'landscape',
      });
      toast.success('تم تنزيل تقرير استلام الخطة بصيغة PDF.');
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر تنزيل تقرير استلام الخطة'));
    } finally {
      setPdfVisible(false);
    }
  };

  return (
    <QmsPage title="تقرير استلام الخطة" subtitle="تعبئة تقرير استلام الخطة وحفظه، ثم طباعته أو تنزيله بصيغة Excel وPDF." actions={
      <div className="qms-row">
        <button type="button" className="qms-btn qms-btn-ghost" onClick={() => printReport(reportData)}><Printer size={16} />طباعة</button>
        <button type="button" className="qms-btn qms-btn-ghost" onClick={downloadExcel}><FileSpreadsheet size={16} />Excel</button>
        <button type="button" className="qms-btn qms-btn-ghost" disabled={pdfVisible} onClick={() => void downloadPdf()}><FileDown size={16} />PDF</button>
        {canManage ? (
          <button type="button" className="qms-btn qms-btn-primary" disabled={saving || !productId || !rows.length} onClick={() => void save()}>
            <Save size={16} />{saving ? 'جارٍ الحفظ…' : openReport ? 'حفظ التعديل' : 'حفظ التقرير'}
          </button>
        ) : null}
      </div>
    }>
      {openReport ? (
        <section className="qms-card qms-row" role="status" style={{ justifyContent: 'space-between' }}>
          <b>تقرير محفوظ: {openReport.productName} بتاريخ {openReport.date}، سجّله {openReport.createdByName}</b>
          <button type="button" className="qms-btn qms-btn-ghost" onClick={startNew}><FilePlus2 size={16} />تقرير جديد</button>
        </section>
      ) : null}
      <section className="qms-card qms-plan-report-form">
        <MasterSelect
          label="الصنف - الموديل"
          value={productId}
          onChange={selectProduct}
          placeholder="اختر المنتج"
          options={[
            ...(openReport && !masters.products.some((item) => item.id === openReport.productId)
              ? [{ value: openReport.productId, label: openReport.productName }] : []),
            ...masters.products.map((item) => ({ value: item.id, label: item.code ? `${item.name} (${item.code})` : item.name })),
          ]}
        />
        <label><span className="qms-label">التاريخ</span><input className="qms-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label><span className="qms-label">الكمية</span><input className="qms-input" type="number" min={0} value={quantity || ''} onChange={(event) => setQuantity(Number(event.target.value))} /></label>
        <MasterSelect
          label="الخط"
          value={lineId}
          onChange={setLineId}
          placeholder="اختر الخط"
          options={[
            ...(openReport && !masters.lines.some((line) => line.id === openReport.lineId)
              ? [{ value: openReport.lineId, label: openReport.lineName }] : []),
            ...masters.lines.map((line) => ({ value: line.id, label: line.name })),
          ]}
        />
      </section>

      <section className="qms-card qms-plan-report-table-wrap">
        <table className="qms-table qms-plan-report-table">
          <thead>
            <tr>
              <th>م</th>
              <th>اسم القطعة</th>
              <th>كود القطعة</th>
              <th>المطلوب</th>
              <th>العيب</th>
              <th>كمية العيب</th>
              <th>مسبب العيب</th>
              <th>ملاحظات</th>
              <th>المتبقي</th>
              <th>قبول</th>
              <th>رفض</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td data-label="م">{index + 1}</td>
                <td data-label="اسم القطعة">
                  <SearchableSelect
                    className="qms-plan-piece-select"
                    value={row.componentId}
                    placeholder="اختر القطعة"
                    searchPlaceholder="ابحث باسم القطعة أو الكود"
                    options={[
                      ...(row.componentId && !selectedPlan?.components.some((item) => item.id === row.componentId)
                        ? [{ value: row.componentId, label: row.name }]
                        : []),
                      ...(selectedPlan?.components.map((component) => ({
                        value: component.id,
                        label: `${component.name}${component.code ? ` — ${component.code}` : ''}`,
                        keywords: component.code,
                      })) || []),
                    ]}
                    onChange={(componentId) => {
                    const component = selectedPlan?.components.find((item) => item.id === componentId);
                    if (component) patchRow(index, {
                      componentId: component.id,
                      name: component.name,
                      code: component.code,
                      unitQuantity: component.quantity,
                      requiredQuantity: quantity * component.quantity,
                    });
                    }}
                  />
                </td>
                <td data-label="كود القطعة">{row.code || '—'}</td>
                <td data-label="المطلوب">{row.requiredQuantity || '—'}</td>
                <td data-label="العيب"><input className="qms-input" value={row.defect} placeholder="اكتب العيب" onChange={(event) => patchRow(index, { defect: event.target.value })} /></td>
                <td data-label="كمية العيب"><input className="qms-input" type="number" min={0} value={row.defectQuantity || ''} onChange={(event) => patchRow(index, { defectQuantity: Number(event.target.value) })} /></td>
                <td data-label="مسبب العيب">
                  <input className="qms-input" value={row.defectReason} placeholder="من تسبب في العيب؟ / السبب" onChange={(event) => patchRow(index, { defectReason: event.target.value })} />
                </td>
                <td data-label="ملاحظات"><textarea className="qms-input" rows={2} value={row.notes} placeholder="اكتب الملاحظات" onChange={(event) => patchRow(index, { notes: event.target.value })} /></td>
                <td data-label="المتبقي">{row.remainingQuantity || 0}</td>
                <td data-label="قبول"><input type="checkbox" checked={row.accepted} onChange={(event) => patchRow(index, { accepted: event.target.checked, rejected: event.target.checked ? false : row.rejected })} /></td>
                <td data-label="رفض"><input type="checkbox" checked={row.rejected} onChange={(event) => patchRow(index, { rejected: event.target.checked, accepted: event.target.checked ? false : row.accepted })} /></td>
                <td data-label="إجراء"><button type="button" className="qms-btn qms-btn-ghost" onClick={() => setRows((current) => withRemaining(current.filter((_, rowIndex) => rowIndex !== index)))}>حذف</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {selectedPlan ? (
          <div className="qms-row" style={{ marginTop: 10 }}>
            <select className="qms-input" id="plan-add-component" defaultValue="">
              <option value="">اختر قطعة لإضافتها</option>
              {selectedPlan.components.map((component) => <option key={component.id} value={component.id}>{component.name}</option>)}
            </select>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => {
              const select = document.getElementById('plan-add-component') as HTMLSelectElement | null;
              const component = selectedPlan.components.find((item) => item.id === select?.value);
              if (component) setRows((current) => withRemaining([...current, rowFor(component, quantity)]));
            }}>إضافة صف</button>
          </div>
        ) : null}
        {rows.some((row) => row.defect.trim() || row.defectQuantity > 0 || row.defectReason.trim()) ? (
          <div className="qms-plan-defective-section">
            <div>
              <h2>الأجزاء التي بها عيوب</h2>
              <p>راجع كل قطعة بها عيب وحدد قرار الاستبدال والملاحظات هنا.</p>
            </div>
            <div className="qms-plan-defective-list">
              {rows.map((row, rowIndex) => (
                (row.defect.trim() || row.defectQuantity > 0 || row.defectReason.trim()) ? (
                  <article className="qms-plan-defective-card" key={`${row.componentId}-${rowIndex}`}>
                    <div className="qms-plan-defective-title">
                      <b>{row.name || 'قطعة غير محددة'}</b>
                      <span>{row.code || 'بدون كود'} · عيوب: {row.defectQuantity || 0}</span>
                    </div>
                    <label>
                      <span className="qms-label">قرار الاستبدال</span>
                      <select
                        className="qms-input"
                        value={row.replacementMode}
                        onChange={(event) => patchRow(rowIndex, { replacementMode: event.target.value as QualityPlanReceivingReportRow['replacementMode'] })}
                      >
                        <option value="">اختر القرار</option>
                        <option value="none">بدون استبدال</option>
                        <option value="normal">استبدال عادي بنفس القطعة</option>
                        <option value="other">استبدال بقطعة أخرى</option>
                      </select>
                    </label>
                    {(row.replacementMode === 'normal' || row.replacementMode === 'other') ? (
                      <label>
                        <span className="qms-label">كمية البديل</span>
                        <input className="qms-input" type="number" min={1} value={row.replacementQuantity || ''} onChange={(event) => patchRow(rowIndex, { replacementQuantity: Number(event.target.value) })} />
                      </label>
                    ) : null}
                    {row.replacementMode === 'other' ? (
                      <label>
                        <span className="qms-label">قطعة البديل</span>
                        <input
                          className="qms-input"
                          value={row.replacementComponentName}
                          placeholder="اكتب اسم أو كود قطعة البديل"
                          onChange={(event) => patchRow(rowIndex, { replacementComponentName: event.target.value, replacementComponentId: '' })}
                        />
                      </label>
                    ) : null}
                    <label>
                      <span className="qms-label">ملاحظات الاستبدال</span>
                      <textarea className="qms-input" rows={2} value={row.notes} onChange={(event) => patchRow(rowIndex, { notes: event.target.value })} />
                    </label>
                  </article>
                ) : null
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <section className="qms-card qms-plan-saved-section" aria-label="التقارير المحفوظة">
        <div className="qms-plan-saved-heading">
          <h2>التقارير المحفوظة</h2>
          <label className="qms-plan-saved-filter"><span className="qms-label">من تاريخ</span><input className="qms-input" type="date" value={from} max={to} onChange={(event) => { if (event.target.value) setFrom(event.target.value); }} /></label>
          <label className="qms-plan-saved-filter"><span className="qms-label">إلى تاريخ</span><input className="qms-input" type="date" value={to} min={from} onChange={(event) => { if (event.target.value) setTo(event.target.value); }} /></label>
        </div>
        {savedError ? (
          <div className="qms-row" role="alert">
            <span>{savedError}</span>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => void loadSaved()}>إعادة المحاولة</button>
          </div>
        ) : null}
        {savedLoading ? <p className="qms-muted">جارٍ تحميل التقارير…</p> : null}
        {!savedLoading && !savedError && !saved.length ? <p className="qms-muted">لا توجد تقارير محفوظة في هذه الفترة.</p> : null}
        {!savedLoading && saved.length ? (
          <div className="qms-plan-saved-list">
            {saved.map((report) => (
              <article className="qms-plan-saved-card" key={report.id}>
                <h3>{report.productName}{report.productCode ? ` (${report.productCode})` : ''}</h3>
                <div className="qms-plan-saved-meta">
                  <span>التاريخ<strong>{report.date}</strong></span>
                  <span>الكمية<strong>{report.quantity}</strong></span>
                  <span>الخط<strong>{report.lineName || '—'}</strong></span>
                  <span>سجّله<strong>{report.createdByName}</strong></span>
                </div>
                <div className="qms-plan-saved-actions">
                  <button type="button" className="qms-btn qms-btn-primary" onClick={() => openSaved(report)}><Pencil size={15} />{canManage ? 'فتح وتعديل' : 'فتح'}</button>
                  <button type="button" className="qms-btn qms-btn-ghost" onClick={() => printReport(report)}><Printer size={15} />طباعة</button>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </section>

      {pdfVisible ? (
        <div className="qms-plan-pdf-staging" aria-hidden="true" inert>
          <QualityPlanReceivingReportPrint ref={pdfRef} data={reportData} printSettings={printTemplate} />
        </div>
      ) : null}
    </QmsPage>
  );
};

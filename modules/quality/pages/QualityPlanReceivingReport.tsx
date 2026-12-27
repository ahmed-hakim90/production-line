import React, { useEffect, useRef, useState } from 'react';
import { FileDown, FileSpreadsheet, Printer } from 'lucide-react';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { useAppStore } from '@/store/useAppStore';
import { usePrintEngine } from '@/utils/printManager';
import { exportToPDF, waitForExportPaint } from '@/utils/reportExport';
import { MasterSelect, QmsPage, useQualityMasters } from '../qms/QmsChrome';
import {
  QualityPlanReceivingReportPrint,
  type QualityPlanReceivingReportRow,
} from '../components/QualityPlanReceivingReportPrint';
import { qualityPlanReceivingService } from '../services/qualityPlanReceivingService';
import { qualityUserMessage } from '../services/qualityGateway';
import '../qms/qms.css';

const blankRow = (): QualityPlanReceivingReportRow => ({
  componentId: '',
  name: '',
  code: '',
  requiredQuantity: 0,
  unitQuantity: 0,
  defect: false,
  defectQuantity: 0,
  defectReason: '',
  replacementQuantity: 0,
  remainingQuantity: 0,
  accepted: false,
  rejected: false,
});

export const QualityPlanReceivingReport: React.FC = () => {
  const masters = useQualityMasters();
  const printTemplate = useAppStore((state) => state.systemSettings.printTemplate);
  const { printDocument } = usePrintEngine();
  const [plans, setPlans] = useState<Awaited<ReturnType<typeof qualityPlanReceivingService.list>>>([]);
  const [productId, setProductId] = useState('');
  const [date, setDate] = useState('');
  const [quantity, setQuantity] = useState(0);
  const [lineId, setLineId] = useState('');
  const [rows, setRows] = useState<QualityPlanReceivingReportRow[]>([]);
  const [pdfVisible, setPdfVisible] = useState(false);
  const pdfRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    qualityPlanReceivingService.list()
      .then(setPlans)
      .catch((error) => toast.error(qualityUserMessage(error, 'تعذر تحميل خطط استلام المنتجات')));
  }, []);

  const product = masters.products.find((item) => item.id === productId);
  const selectedPlan = plans.find((item) => item.productId === productId);
  const selectedLine = masters.lines.find((item) => item.id === lineId);

  const selectProduct = (nextProductId: string) => {
    setProductId(nextProductId);
    const plan = plans.find((item) => item.productId === nextProductId);
    if (!plan) {
      setRows([]);
      toast.error('لا توجد تفاصيل مسجلة لهذا المنتج. سجّل تفاصيل المنتج أولًا.');
      return;
    }
    setRows(plan.components.map((component) => ({
      componentId: component.id,
      name: component.name,
      code: component.code,
      requiredQuantity: quantity * component.quantity,
      unitQuantity: component.quantity,
      defect: false,
      defectQuantity: 0,
      defectReason: '',
      replacementQuantity: 0,
      remainingQuantity: 0,
      accepted: false,
      rejected: false,
    })));
  };

  useEffect(() => {
    if (!selectedPlan) return;
    setRows((current) => current.map((row) => ({
      ...row,
      requiredQuantity: quantity * row.unitQuantity,
    })));
  }, [quantity, selectedPlan?.id]);

  const patchRow = (index: number, patch: Partial<QualityPlanReceivingReportRow>) => {
    setRows((current) => {
      const next = current.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row);
      const unresolvedUnits = Math.max(0, ...next.map((row) => Math.max(0, row.defectQuantity - row.replacementQuantity)));
      return next.map((row) => ({ ...row, remainingQuantity: unresolvedUnits * row.unitQuantity }));
    });
  };

  const reportData = {
    date,
    quantity,
    productName: product?.name || plans.find((item) => item.productId === productId)?.productName || '',
    productCode: product?.code || plans.find((item) => item.productId === productId)?.productCode || '',
    lineName: selectedLine?.name || '',
    rows,
  };

  const printReport = () => {
    printDocument({
      documentTitle: `تقرير-استلام-خطة-${reportData.productCode || reportData.productName || 'منتج'}`,
      printSettings: printTemplate,
      render: (ref) => <QualityPlanReceivingReportPrint ref={ref} data={reportData} printSettings={printTemplate} />,
    });
  };

  const downloadExcel = () => {
    const sheet = XLSX.utils.json_to_sheet([
      { البيان: 'التاريخ', القيمة: date },
      { البيان: 'الكمية', القيمة: quantity },
      { البيان: 'الصنف - الموديل', القيمة: `${reportData.productName}${reportData.productCode ? ` - ${reportData.productCode}` : ''}` },
      { البيان: 'الخط', القيمة: selectedLine?.name || '' },
      {},
      ...rows.map((row) => ({
        'اسم القطعة': row.name,
        'كود القطعة': row.code,
        'المطلوب': row.requiredQuantity,
        العيب: row.defect ? '☑' : '',
        'كمية العيب': row.defectQuantity,
        'سبب العيب': row.defectReason,
        الاستبدال: row.replacementQuantity,
        المتبقي: row.remainingQuantity,
        قبول: row.accepted ? '☑' : '',
        رفض: row.rejected ? '☑' : '',
      })),
    ]);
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
    <QmsPage title="تقرير استلام الخطة" subtitle="تعبئة تقرير استلام الخطة وطباعته أو تنزيله بصيغة Excel وPDF." actions={
      <div className="qms-row">
        <button type="button" className="qms-btn qms-btn-ghost" onClick={printReport}><Printer size={16} />طباعة</button>
        <button type="button" className="qms-btn qms-btn-ghost" onClick={downloadExcel}><FileSpreadsheet size={16} />Excel</button>
        <button type="button" className="qms-btn qms-btn-primary" disabled={pdfVisible} onClick={() => void downloadPdf()}><FileDown size={16} />PDF</button>
      </div>
    }>
      <section className="qms-card qms-plan-report-form">
        <MasterSelect
          label="الصنف - الموديل"
          value={productId}
          onChange={selectProduct}
          placeholder="اختر المنتج"
          options={masters.products.map((item) => ({ value: item.id, label: item.code ? `${item.name} (${item.code})` : item.name }))}
        />
        <label><span className="qms-label">التاريخ</span><input className="qms-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label><span className="qms-label">الكمية</span><input className="qms-input" type="number" min={0} value={quantity || ''} onChange={(event) => setQuantity(Number(event.target.value))} /></label>
        <MasterSelect
          label="الخط"
          value={lineId}
          onChange={setLineId}
          placeholder="اختر الخط"
          options={masters.lines.map((line) => ({ value: line.id, label: line.name }))}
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
              <th>عيب</th>
              <th>كمية العيب</th>
              <th>سبب العيب</th>
              <th>الاستبدال</th>
              <th>المتبقي</th>
              <th>قبول</th>
              <th>رفض</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td>{index + 1}</td>
                <td>
                  <select className="qms-input" value={row.componentId} onChange={(event) => {
                    const component = selectedPlan?.components.find((item) => item.id === event.target.value);
                    if (component) patchRow(index, {
                      componentId: component.id,
                      name: component.name,
                      code: component.code,
                      unitQuantity: component.quantity,
                      requiredQuantity: quantity * component.quantity,
                    });
                  }}>
                    <option value="">اختر القطعة</option>
                    {selectedPlan?.components.map((component) => <option key={component.id} value={component.id}>{component.name}</option>)}
                  </select>
                </td>
                <td>{row.code || '—'}</td>
                <td>{row.requiredQuantity || '—'}</td>
                <td><input type="checkbox" checked={row.defect} onChange={(event) => patchRow(index, { defect: event.target.checked })} /></td>
                <td><input className="qms-input" type="number" min={0} value={row.defectQuantity || ''} onChange={(event) => patchRow(index, { defectQuantity: Number(event.target.value) })} /></td>
                <td>
                  <select className="qms-input" value={row.defectReason} onChange={(event) => patchRow(index, { defectReason: event.target.value })}>
                    <option value="">اختر سبب العيب</option>
                    {masters.reasons.map((reason) => <option key={reason.id} value={reason.labelAr}>{reason.labelAr}</option>)}
                  </select>
                </td>
                <td><input className="qms-input" type="number" min={0} value={row.replacementQuantity || ''} onChange={(event) => patchRow(index, { replacementQuantity: Number(event.target.value) })} /></td>
                <td>{row.remainingQuantity || 0}</td>
                <td><input type="checkbox" checked={row.accepted} onChange={(event) => patchRow(index, { accepted: event.target.checked, rejected: event.target.checked ? false : row.rejected })} /></td>
                <td><input type="checkbox" checked={row.rejected} onChange={(event) => patchRow(index, { rejected: event.target.checked, accepted: event.target.checked ? false : row.accepted })} /></td>
                <td><button type="button" className="qms-btn qms-btn-ghost" onClick={() => setRows((current) => current.filter((_, rowIndex) => rowIndex !== index))}>حذف</button></td>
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
              if (component) setRows((current) => [...current, {
                componentId: component.id,
                name: component.name,
                code: component.code,
                requiredQuantity: quantity * component.quantity,
                unitQuantity: component.quantity,
                defect: false,
                defectQuantity: 0,
                defectReason: '',
                replacementQuantity: 0,
                remainingQuantity: 0,
                accepted: false,
                rejected: false,
              }]);
            }}>إضافة صف</button>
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

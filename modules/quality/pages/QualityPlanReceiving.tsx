import React, { useEffect, useRef, useState } from 'react';
import { FileDown, FileSpreadsheet, Plus, Printer, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { useAppStore } from '@/store/useAppStore';
import { usePermission } from '@/utils/permissions';
import { usePrintEngine } from '@/utils/printManager';
import { exportToPDF, waitForExportPaint } from '@/utils/reportExport';
import { MasterSelect, QmsPage, useQualityMasters } from '../qms/QmsChrome';
import { QualityPlanReceivingPrint } from '../components/QualityPlanReceivingPrint';
import {
  qualityPlanReceivingService,
  type QualityPlanReceiving as QualityPlanReceivingRecord,
  type QualityPlanReceivingComponentInput,
} from '../services/qualityPlanReceivingService';
import { qualityUserMessage } from '../services/qualityGateway';
import '../qms/qms.css';

type ComponentDraft = QualityPlanReceivingComponentInput & { imageFile?: File };

const emptyComponent = (): ComponentDraft => ({
  id: `part_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  name: '',
  code: '',
  quantity: 1,
});

export const QualityPlanReceiving: React.FC = () => {
  const masters = useQualityMasters();
  const { can } = usePermission();
  const printTemplate = useAppStore((state) => state.systemSettings.printTemplate);
  const { printDocument } = usePrintEngine();
  const [plans, setPlans] = useState<QualityPlanReceivingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [components, setComponents] = useState<ComponentDraft[]>([emptyComponent()]);
  const [pdfPlan, setPdfPlan] = useState<QualityPlanReceivingRecord | null>(null);
  const pdfRef = useRef<HTMLDivElement>(null);

  const canManage = can('quality.incoming.manage') || can('quality.settings.manage');

  const load = async () => {
    setLoading(true);
    try {
      setPlans(await qualityPlanReceivingService.list());
      setLoaded(true);
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر تحميل خطط استلام المنتجات'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const selectProduct = (productId: string) => {
    // Before the saved plans arrive an existing plan would open empty, and saving would overwrite it.
    if (!loaded) {
      toast.error('انتظر تحميل الخطط المحفوظة أولًا.');
      return;
    }
    setSelectedProductId(productId);
    const plan = plans.find((item) => item.productId === productId);
    if (plan) {
      setComponents(plan.components.map((component) => ({ ...component })));
    } else {
      setComponents([emptyComponent()]);
    }
  };

  const save = async () => {
    const product = masters.products.find((item) => item.id === selectedProductId);
    if (!product) {
      toast.error('اختر المنتج.');
      return;
    }
    setSaving(true);
    try {
      const saved = await qualityPlanReceivingService.save({
        productId: product.id,
        productName: product.name,
        productCode: product.code || '',
        components,
      });
      setComponents(saved.components.map((component) => ({ ...component })));
      toast.success('تم حفظ خطة استلام المنتج.');
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ خطة الاستلام'));
    } finally {
      setSaving(false);
    }
  };

  const removePlan = async (plan: QualityPlanReceivingRecord) => {
    if (!window.confirm(`حذف خطة استلام «${plan.productName}»؟`)) return;
    try {
      await qualityPlanReceivingService.remove(plan.id);
      toast.success('تم حذف خطة الاستلام.');
      if (selectedProductId === plan.productId) setComponents([emptyComponent()]);
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حذف خطة الاستلام'));
    }
  };

  const exportExcel = (plan: QualityPlanReceivingRecord) => {
    const rows = plan.components.map((component, index) => ({
      'م': index + 1,
      'الجزء': component.name,
      'كود الجزء': component.code,
      'العدد': component.quantity,
    }));
    const sheet = XLSX.utils.json_to_sheet(rows);
    sheet['!cols'] = [{ wch: 6 }, { wch: 28 }, { wch: 18 }, { wch: 10 }];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'خطة الاستلام');
    saveAs(new Blob([XLSX.write(book, { bookType: 'xlsx', type: 'array' })]), `خطة-استلام-${plan.productCode || plan.productName}.xlsx`);
  };

  const printPlan = (plan: QualityPlanReceivingRecord) => {
    printDocument({
      documentTitle: `خطة-استلام-${plan.productCode || plan.productName}`,
      printSettings: printTemplate,
      render: (ref) => <QualityPlanReceivingPrint ref={ref} plan={plan} printSettings={printTemplate} />,
    });
  };

  const downloadPdf = async (plan: QualityPlanReceivingRecord) => {
    if (pdfPlan) return;
    setPdfPlan(plan);
    try {
      await waitForExportPaint(120);
      if (!pdfRef.current) throw new Error('تعذر تجهيز تقرير خطة الاستلام.');
      await exportToPDF(pdfRef.current, `خطة-استلام-${plan.productCode || plan.productName}`, {
        paperSize: 'a4',
        orientation: 'landscape',
      });
      toast.success('تم تنزيل تقرير خطة الاستلام بصيغة PDF.');
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر تنزيل تقرير خطة الاستلام'));
    } finally {
      setPdfPlan(null);
    }
  };

  const patchComponent = (id: string, patch: Partial<ComponentDraft>) => {
    setComponents((current) => current.map((component) => component.id === id ? { ...component, ...patch } : component));
  };

  return (
    <QmsPage title="استلام الخطط" subtitle="تعريف أجزاء كل منتج وكمياتها، ثم طباعة التقرير أو تنزيله بصيغة Excel وPDF." actions={
      <button type="button" className="qms-btn qms-btn-primary" disabled={!canManage || !selectedProductId || saving} onClick={() => void save()}>
        {saving ? 'جارٍ الحفظ…' : 'حفظ الخطة'}
      </button>
    }>
      <section className="qms-card" style={{ display: 'grid', gap: 12 }}>
        <MasterSelect
          label="المنتج"
          value={selectedProductId}
          onChange={selectProduct}
          placeholder="اختر المنتج"
          options={masters.products.map((product) => ({ value: product.id, label: product.code ? `${product.name} (${product.code})` : product.name }))}
        />
        {selectedProductId ? (
          <div className="qms-plan-components">
            {components.map((component, index) => (
              <div className="qms-plan-component-row" key={component.id}>
                <b>{index + 1}</b>
                <label><span className="qms-label">اسم الجزء</span><input className="qms-input" value={component.name} onChange={(event) => patchComponent(component.id, { name: event.target.value })} /></label>
                <label><span className="qms-label">الكود</span><input className="qms-input" value={component.code} onChange={(event) => patchComponent(component.id, { code: event.target.value })} /></label>
                <label><span className="qms-label">العدد</span><input className="qms-input" type="number" min={1} value={component.quantity} onChange={(event) => patchComponent(component.id, { quantity: Number(event.target.value) })} /></label>
                <label><span className="qms-label">الصورة</span><input className="qms-input" type="file" accept="image/*" onChange={(event) => patchComponent(component.id, { imageFile: event.target.files?.[0] })} /></label>
                {component.imageRef?.imageUrl ? (
                  <div className="qms-plan-component-image">
                    <img src={component.imageRef.imageUrl} alt={component.name || 'جزء'} />
                    <button type="button" className="qms-btn qms-btn-ghost" onClick={() => patchComponent(component.id, { removeImage: true, imageRef: undefined })}>حذف الصورة</button>
                  </div>
                ) : null}
                <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setComponents((current) => current.filter((item) => item.id !== component.id))}>حذف الجزء</button>
              </div>
            ))}
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setComponents((current) => [...current, emptyComponent()])}><Plus size={16} />إضافة جزء</button>
          </div>
        ) : null}
      </section>

      <section className="qms-card" aria-label="خطط استلام المنتجات">
        {loading ? <p className="qms-muted">جارٍ تحميل الخطط…</p> : null}
        <div className="qms-plan-list">
          {plans.map((plan) => (
            <article className="qms-plan-card" key={plan.id}>
              <h2>{plan.productName}</h2>
              <p>{plan.productCode || 'بدون كود'} · {plan.components.length} أجزاء</p>
              <div className="qms-row">
                <button type="button" className="qms-btn qms-btn-ghost" onClick={() => { selectProduct(plan.productId); }}><Plus size={15} />تعديل</button>
                <button type="button" className="qms-btn qms-btn-ghost" onClick={() => printPlan(plan)}><Printer size={15} />طباعة</button>
                <button type="button" className="qms-btn qms-btn-ghost" onClick={() => exportExcel(plan)}><FileSpreadsheet size={15} />Excel</button>
                <button type="button" className="qms-btn qms-btn-primary" disabled={Boolean(pdfPlan)} onClick={() => void downloadPdf(plan)}><FileDown size={15} />PDF</button>
                {canManage ? <button type="button" className="qms-btn qms-btn-ghost" onClick={() => void removePlan(plan)}><Trash2 size={15} />حذف</button> : null}
              </div>
            </article>
          ))}
          {!loading && plans.length === 0 ? <p className="qms-muted">لا توجد خطط استلام محفوظة.</p> : null}
        </div>
      </section>
      {pdfPlan ? (
        <div className="qms-plan-pdf-staging" aria-hidden="true" inert>
          <QualityPlanReceivingPrint ref={pdfRef} plan={pdfPlan} printSettings={printTemplate} />
        </div>
      ) : null}
    </QmsPage>
  );
};

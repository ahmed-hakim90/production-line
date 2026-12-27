import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { ArrowRight, Download, FileText, LayoutGrid, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAppStore } from '@/store/useAppStore';
import { usePrintEngine } from '@/utils/printManager';
import { usePermission } from '@/utils/permissions';
import {
  QualityAcceptanceBypassPrint,
  type QualityAcceptanceBypassReportDraft,
  QualityPalletInspectionPrint,
  QualityPalletReportPrint,
} from '../components/QualityPrintDocuments';
import { csvCell } from '../domain/qualityAnalytics';
import {
  QUALITY_REPORT_COLUMNS,
  qualityReportRecords,
  reportColumnsFor,
  type QualityReportKind,
} from '../domain/qualityReportColumns';
import { localDateIso } from '../domain/time';
import type { QualityLinePull, QualityPallet } from '../model';
import {
  filterQualityPallets,
  formatQualityDate,
  formatQualityRange,
  qualityRecordPrintAllowed,
  qualityReportTotals,
  rowsMatchingTenant,
} from '../print/qualityPrintModel';
import { activeTenantId, qualityUserMessage } from '../services/qualityGateway';
import { qualityPalletService } from '../services/qualityPalletService';
import { qualitySampleService } from '../services/qualitySampleService';
import { qualityProductionQuery } from '../services/qualityProductionQuery';
import { qualityScrapService } from '../services/qualitySecondSortService';
import { qualityAcceptanceBypassService } from '../services/qualityAcceptanceBypassService';
import { MasterSelect, QmsPage, useQualityMasters } from '../qms/QmsChrome';

const rangeDays = (from: string, to: string): number => {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  return Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
};

const monthRange = (month: string) => {
  const [year, monthNumber] = month.split('-').map(Number);
  if (!year || !monthNumber) return { from: localDateIso(), to: localDateIso() };
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(lastDay).padStart(2, '0')}`,
  };
};

function BypassReportForm({
  value,
  onChange,
  productOptions,
  lineOptions,
}: {
  value: QualityAcceptanceBypassReportDraft;
  onChange: (value: QualityAcceptanceBypassReportDraft) => void;
  productOptions: Array<{ value: string; label: string }>;
  lineOptions: Array<{ value: string; label: string }>;
}) {
  const patch = (next: Partial<QualityAcceptanceBypassReportDraft>) => onChange({ ...value, ...next });
  const signatures = value.signatures !== undefined
    ? value.signatures
    : [
        { title: 'أخصائي الجودة', name: value.qualityName || '' },
        { title: 'مدير الإنتاج', name: value.productionName || '' },
        { title: 'مشرف الخط', name: value.handlingName || '' },
      ];
  return (
    <>
      <div className="qms-bypass-edit-grid">
        <label><span className="qms-label">من</span><input className="qms-input" type="date" value={value.from} onChange={(event) => patch({ from: event.target.value })} /></label>
        <label><span className="qms-label">إلى</span><input className="qms-input" type="date" value={value.to} onChange={(event) => patch({ to: event.target.value })} /></label>
        <label><span className="qms-label">الكمية</span><input className="qms-input" type="number" min="0" value={value.quantity ?? ''} onChange={(event) => patch({ quantity: Number(event.target.value) })} /></label>
        <label><span className="qms-label">المنتج</span>
        <select className="qms-input" value={value.productName ? productOptions.find((option) => option.label === value.productName)?.value || '' : ''} onChange={(event) => {
          const option = productOptions.find((item) => item.value === event.target.value);
          patch({ productName: option?.label || '', productCode: option?.value || '' });
        }}>
          <option value="">اختر المنتج</option>
          {productOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label><span className="qms-label">الخط</span>
        <select className="qms-input" value={value.lineName ? lineOptions.find((option) => option.label === value.lineName)?.value || '' : ''} onChange={(event) => {
          const option = lineOptions.find((item) => item.value === event.target.value);
          patch({ lineName: option?.label || '' });
        }}>
          <option value="">اختر الخط</option>
          {lineOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label><span className="qms-label">القرار</span>
        <select className="qms-input" value={value.status} onChange={(event) => patch({ status: event.target.value as 'مقبول' | 'مرفوض' })}>
          <option value="مقبول">مقبول</option>
          <option value="مرفوض">مرفوض</option>
        </select>
      </label>
        <label><span className="qms-label">الملاحظات</span><textarea className="qms-input" rows={3} value={value.observations} onChange={(event) => patch({ observations: event.target.value })} /></label>
        <label><span className="qms-label">صور العيب</span><input className="qms-input" type="file" accept="image/*" multiple onChange={(event) => {
          const files = Array.from(event.target.files || []).slice(0, 6);
          patch({ reportFiles: files });
        }} /></label>
      </div>
      <div className="qms-bypass-existing-images">
        <b>صور العيب المحفوظة</b>
        {(value.imageRefs?.length ? value.imageRefs : value.reportImageRefs || []).map((image, index) => (
          <div className="qms-bypass-existing-image" key={image.storagePath}>
            <img src={image.imageUrl} alt={`صورة عيب ${index + 1}`} />
            <div className="qms-row">
              <label className="qms-btn qms-btn-ghost">
                استبدال
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    patch({
                      imageRefs: (value.imageRefs || []).filter((item) => item.storagePath !== image.storagePath),
                      reportImageRefs: (value.reportImageRefs || []).filter((item) => item.storagePath !== image.storagePath),
                      reportReplacements: [...(value.reportReplacements || []), {
                        storagePath: image.storagePath,
                        file,
                        kind: (value.imageRefs || []).some((item) => item.storagePath === image.storagePath) ? 'defect' : 'report',
                      }],
                    });
                  }}
                />
              </label>
              <button type="button" className="qms-btn qms-btn-ghost" onClick={() => patch({
                imageRefs: (value.imageRefs || []).filter((item) => item.storagePath !== image.storagePath),
                reportImageRefs: (value.reportImageRefs || []).filter((item) => item.storagePath !== image.storagePath),
                reportRemovedPaths: [...(value.reportRemovedPaths || []), image.storagePath],
              })}>حذف الصورة</button>
            </div>
          </div>
        ))}
      </div>
      <div className="qms-bypass-signatures">
        <div className="qms-row" style={{ justifyContent: 'space-between' }}>
          <b>التوقيعات</b>
          <button type="button" className="qms-btn qms-btn-ghost" disabled={signatures.length >= 8} onClick={() => patch({ signatures: [...signatures, { title: 'توقيع', name: '' }] })}>إضافة توقيع</button>
        </div>
        {signatures.map((signature, index) => (
          <div className="qms-bypass-signature-row" key={`${signature.title}-${index}`}>
            <label><span className="qms-label">عنوان التوقيع</span><input className="qms-input" value={signature.title} onChange={(event) => patch({ signatures: signatures.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item) })} /></label>
            <label><span className="qms-label">الاسم</span><input className="qms-input" value={signature.name} onChange={(event) => patch({ signatures: signatures.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item) })} /></label>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => patch({ signatures: signatures.filter((_, itemIndex) => itemIndex !== index) })}>حذف التوقيع</button>
          </div>
        ))}
      </div>
    </>
  );
}

type QualityReportCard = {
  id: string;
  title: string;
  description: string;
  kind: QualityReportKind;
  custom?: boolean;
  view?: 'acceptance-bypass';
};

const REPORT_CARD_LIBRARY: QualityReportCard[] = [
  { id: 'acceptance-bypass', title: 'تقارير قبول بتجاوز', description: 'قرارات القبول اليدوي وسجل كل تقرير تجاوز', kind: 'all', view: 'acceptance-bypass' },
  { id: 'inspector-performance', title: 'أداء المراقبين', description: 'مؤشرات الفحص لكل مراقب', kind: 'inspectors' },
];

export const QualityReports: React.FC = () => {
  const { can } = usePermission();
  const permissions = useAppStore((state) => state.userPermissions);
  const printTemplate = useAppStore((state) => state.systemSettings.printTemplate);
  const { printDocument } = usePrintEngine();
  const masters = useQualityMasters();
  const [params] = useSearchParams();
  const linkedWorkOrderId = params.get('workOrderId') || '';
  const today = localDateIso();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [inspectorDateMode, setInspectorDateMode] = useState<'day' | 'month' | 'range'>('day');
  const [inspectorMonth, setInspectorMonth] = useState(today.slice(0, 7));
  const [lineId, setLineId] = useState('');
  const [productId, setProductId] = useState('');
  const [workOrderId, setWorkOrderId] = useState(linkedWorkOrderId);
  const [inspectionStatus, setInspectionStatus] = useState('');
  const [palletDecision, setPalletDecision] = useState('');
  const [reportKind, setReportKind] = useState<QualityReportKind>('all');
  const [selectedColumns, setSelectedColumns] = useState(QUALITY_REPORT_COLUMNS.all.map((column) => column.id));
  const [reasonId, setReasonId] = useState('');
  const [rows, setRows] = useState<QualityPallet[]>([]);
  const [linePullRows, setLinePullRows] = useState<QualityLinePull[]>([]);
  const [productionRows, setProductionRows] = useState<Awaited<ReturnType<typeof qualityProductionQuery.quantitiesForRange>> | null>(null);
  const [scrapRows, setScrapRows] = useState<Awaited<ReturnType<typeof qualityScrapService.listRange>> | null>(null);
  const [scrapDenied, setScrapDenied] = useState(false);
  const [error, setError] = useState('');
  const [activeCardId, setActiveCardId] = useState('');
  const [editingMode, setEditingMode] = useState(false);
  const [addReportOpen, setAddReportOpen] = useState(false);
  const [editCardOpen, setEditCardOpen] = useState(false);
  const [cardDraftName, setCardDraftName] = useState('');
  const [cardDraftKind, setCardDraftKind] = useState<QualityReportKind>('all');
  const [editingCardId, setEditingCardId] = useState('');
  const [customCards, setCustomCards] = useState<QualityReportCard[]>([]);
  const [selectedBypassReportId, setSelectedBypassReportId] = useState('');
  const [pdfBypassDraft, setPdfBypassDraft] = useState<QualityAcceptanceBypassReportDraft | null>(null);
  const bypassPdfRef = useRef<HTMLDivElement>(null);
  const [bypassReports, setBypassReports] = useState<QualityAcceptanceBypassReportDraft[]>([]);
  const [bypassReportsLoaded, setBypassReportsLoaded] = useState(false);
  const [savingBypassReport, setSavingBypassReport] = useState(false);
  const [bypassAddOpen, setBypassAddOpen] = useState(false);
  const [bypassForm, setBypassForm] = useState<QualityAcceptanceBypassReportDraft>({
    id: '',
    from: today,
    to: today,
    status: 'مقبول',
    observations: '',
    defectDescription: '',
    notes: '',
    imageUrls: [],
    reportImageUrls: [],
    signatures: [
      { title: 'أخصائي الجودة', name: '' },
      { title: 'مدير الإنتاج', name: '' },
      { title: 'مشرف الخط', name: '' },
    ],
  });
  const [editBypassOpen, setEditBypassOpen] = useState(false);
  const scrapReadable = can('quality.scrap.view');
  const canPrintReport = qualityRecordPrintAllowed(permissions, 'quality.reports.view');
  const canPrintPallet = qualityRecordPrintAllowed(permissions, 'quality.pallets.view');

  useEffect(() => {
    let cancelled = false;
    setError('');
    const maxDays = reportKind === 'inspectors' ? 366 : 31;
    if (to < from || rangeDays(from, to) > maxDays) {
      setError(reportKind === 'inspectors' ? 'نطاق تقرير الأداء سنة واحدة كحد أقصى.' : 'نطاق التقرير 31 يوماً كحد أقصى.');
      setRows([]);
      setLinePullRows([]);
      return;
    }
    if (reportKind === 'inspectors') {
      setLinePullRows([]);
      qualitySampleService.listPullsRange(from, to)
        .then(async (pulls) => {
          const detailedPulls = pulls.some((pull) => pull.defectCount > 0)
            ? await qualitySampleService.withPullDefects(pulls.filter((pull) => pull.defectCount > 0))
            : [];
          if (cancelled) return;
          const detailsById = new Map(detailedPulls.map((pull) => [pull.id, pull.defects || []]));
          setLinePullRows(rowsMatchingTenant(pulls, activeTenantId()).map((pull) => ({
            ...pull,
            defects: detailsById.get(pull.id) || [],
          })));
        })
        .catch((loadError: unknown) => {
          if (!cancelled) setError(qualityUserMessage(loadError, 'تعذر تحميل أداء المراقبين'));
        });
      return () => { cancelled = true; };
    }

    Promise.all([
      qualityPalletService.listByDateRange(from, to).then((list) => qualityPalletService.withDefects(list)),
      qualityProductionQuery.quantitiesForRange(from, to).catch(() => null),
      scrapReadable ? qualityScrapService.listRange(from, to).catch(() => null) : Promise.resolve(null),
    ]).then(([pallets, production, scrap]) => {
      if (cancelled) return;
      setRows(rowsMatchingTenant(pallets, activeTenantId()));
      setProductionRows(production);
      setScrapDenied(!scrapReadable || scrap == null);
      setScrapRows(scrap ? rowsMatchingTenant(scrap, activeTenantId()) : null);
    }).catch((loadError: unknown) => {
      if (!cancelled) setError(qualityUserMessage(loadError, 'تعذر تحميل التقرير'));
    });
    return () => { cancelled = true; };
  }, [from, to, scrapReadable, reportKind]);

  useEffect(() => {
    const key = `quality-report-cards:${activeTenantId()}`;
    try {
      const saved = window.localStorage.getItem(key);
      if (!saved) {
        setCustomCards([]);
        return;
      }
      const parsed = JSON.parse(saved) as QualityReportCard[];
      setCustomCards(parsed.filter((card) =>
        card && typeof card.id === 'string'
        && typeof card.title === 'string'
        && card.kind in QUALITY_REPORT_COLUMNS,
      ));
    } catch {
      setCustomCards([]);
    }
  }, []);

  useEffect(() => {
    const key = `quality-report-cards:${activeTenantId()}`;
    if (!customCards.length) {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(customCards));
  }, [customCards]);

  useEffect(() => {
    let cancelled = false;
    qualityAcceptanceBypassService.listRange(from, to)
      .then((reports) => {
        if (cancelled) return;
        setBypassReports(reports.map((report) => ({
          id: report.id,
          from: report.from,
          to: report.to,
          status: report.status,
          observations: report.observations,
          defectDescription: report.defectDescription,
          notes: report.notes,
          productName: report.productName,
          productCode: report.productCode,
          lineName: report.lineName,
          workOrderNumber: report.workOrderNumber,
          quantity: report.quantity,
          palletNumber: report.palletNumber,
          inspectedQuantity: report.inspectedQuantity,
          rejectedQuantity: report.rejectedQuantity,
          overrideReason: report.overrideReason,
          qualityName: report.qualityName,
          productionName: report.productionName,
          handlingName: report.handlingName,
          signatures: report.signatures !== undefined ? report.signatures : [
            { title: 'أخصائي الجودة', name: report.qualityName || '' },
            { title: 'مدير الإنتاج', name: report.productionName || '' },
            { title: 'مشرف الخط', name: report.handlingName || '' },
          ],
          imageUrls: report.imageRefs.map((ref) => ref.imageUrl),
          reportImageUrls: report.reportImageRefs.map((ref) => ref.imageUrl),
          imageRefs: report.imageRefs,
          reportImageRefs: report.reportImageRefs,
        })));
      })
      .catch((loadError: unknown) => toast.error(qualityUserMessage(loadError, 'تعذر تحميل تقارير قبول التجاوز')))
      .finally(() => { if (!cancelled) setBypassReportsLoaded(true); });
    return () => { cancelled = true; };
  }, [from, to]);

  const filtered = useMemo(() => filterQualityPallets(rows, {
    lineId,
    productId,
    workOrderId,
    inspectionStatus,
    palletDecision,
    reasonId,
  }), [rows, lineId, productId, workOrderId, inspectionStatus, palletDecision, reasonId]);

  const inspectionFilters = Boolean(workOrderId || inspectionStatus || reasonId);
  const matchingProduction = (productionRows || []).filter((row) => (!lineId || row.lineId === lineId) && (!productId || row.productId === productId));
  const matchingScrap = (scrapRows || []).filter((row) => (!lineId || row.lineId === lineId) && (!productId || row.productId === productId));
  const reportedProduction = inspectionFilters || !productionRows || matchingProduction.length === 0
    ? null
    : matchingProduction.reduce((sum, row) => sum + Number(row.quantityProduced || 0), 0);
  const scrapQuantity = inspectionFilters || scrapDenied || !scrapRows || matchingScrap.length === 0
    ? null
    : matchingScrap.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const labeledProduction = inspectionFilters || !productionRows ? [] : matchingProduction.map((row) => ({
    lineId: row.lineId,
    productId: row.productId,
    lineName: masters.lines.find((line) => line.id === row.lineId)?.name || 'خط غير معروف',
    productName: row.productName || masters.products.find((product) => product.id === row.productId)?.name || 'منتج غير معروف',
    productCode: row.productCode || masters.products.find((product) => product.id === row.productId)?.code || '',
    quantityProduced: Number(row.quantityProduced || 0),
  }));
  const records = qualityReportRecords({
    kind: reportKind,
    pallets: filtered,
    production: reportKind === 'daily' || reportKind === 'product' ? labeledProduction : [],
    linePulls: linePullRows,
  });
  const visibleColumns = reportColumnsFor(reportKind, selectedColumns);
  const totals = qualityReportTotals({
    pallets: filtered,
    reportedProduction,
    scrapQuantity,
  });

  const filterLabels = [
    lineId ? masters.lines.find((line) => line.id === lineId)?.name : '',
    productId ? masters.products.find((product) => product.id === productId)?.name : '',
    workOrderId ? `أمر ${filtered[0]?.workOrderNumber || workOrderId}` : '',
    inspectionStatus,
    palletDecision,
    reasonId ? masters.reasons.find((reason) => reason.id === reasonId)?.labelAr : '',
  ].filter((label): label is string => Boolean(label));

  const openReportCard = (card: QualityReportCard) => {
    setActiveCardId(card.id);
    setReportKind(card.kind);
    setSelectedColumns(QUALITY_REPORT_COLUMNS[card.kind].map((column) => column.id));
    setEditingMode(false);
    if (card.kind === 'inspectors') {
      setInspectorDateMode('day');
      setFrom(today);
      setTo(today);
    }
    if (card.view === 'acceptance-bypass') {
      setSelectedBypassReportId('');
    }
    if (card.kind === 'waiting') { setInspectionStatus('في انتظار الفحص'); setPalletDecision(''); }
    else if (card.kind === 'rejected') { setInspectionStatus(''); setPalletDecision('مرفوض'); }
    else { setInspectionStatus(''); setPalletDecision(''); }
  };

  const addReportCard = () => {
    const title = cardDraftName.trim();
    if (!title) return;
    const card: QualityReportCard = {
      id: `custom-${Date.now()}`,
      title,
      description: 'تقرير مخصص قابل للتصفية والطباعة والتصدير',
      kind: cardDraftKind,
      custom: true,
    };
    setCustomCards((current) => [...current, card]);
    setAddReportOpen(false);
    setCardDraftName('');
    setCardDraftKind('all');
  };

  const saveCardEdit = () => {
    const title = cardDraftName.trim();
    if (!title || !editingCardId) return;
    setCustomCards((current) => current.map((card) => card.id === editingCardId
      ? { ...card, title, kind: cardDraftKind, description: 'تقرير مخصص قابل للتصفية والطباعة والتصدير' }
      : card));
    setEditCardOpen(false);
    setEditingCardId('');
  };

  const printReport = () => {
    if (!canPrintReport || filtered.length === 0) return;
    printDocument({
      documentTitle: `جودة-${from}`,
      printSettings: printTemplate,
      render: (ref) => (
        <QualityPalletReportPrint
          ref={ref}
          from={from}
          to={to}
          filters={filterLabels}
          pallets={filtered}
          totals={totals}
          scrapDenied={scrapDenied}
          printSettings={printTemplate}
        />
      ),
    });
  };

  const printPallet = (row: QualityPallet) => {
    if (!canPrintPallet) return;
    printDocument({
      documentTitle: `بالته-${row.palletNumber}`,
      printSettings: printTemplate,
      render: (ref) => <QualityPalletInspectionPrint ref={ref} row={row} printSettings={printTemplate} />,
    });
  };

  const printAcceptanceBypass = (draft: QualityAcceptanceBypassReportDraft) => {
    if (!canPrintReport) return;
    printDocument({
      documentTitle: `قبول-بتجاوز-${draft.productCode || draft.productName || draft.id}`,
      printSettings: printTemplate,
      render: (ref) => (
        <QualityAcceptanceBypassPrint
          ref={ref}
          draft={draft}
          printSettings={printTemplate}
        />
      ),
    });
  };

  const downloadAcceptanceBypassPdf = async (draft: QualityAcceptanceBypassReportDraft) => {
    if (!canPrintReport || pdfBypassDraft) return;
    setPdfBypassDraft(draft);
    try {
      const { exportToPDF, waitForExportPaint } = await import('@/utils/reportExport');
      await waitForExportPaint(120);
      const node = bypassPdfRef.current;
      if (!node) throw new Error('تعذر تجهيز تقرير قبول التجاوز للتصدير.');
      await exportToPDF(node, `تقرير-قبول-بتجاوز-${draft.productCode || draft.productName || draft.id}-${draft.from}-${draft.to}`, {
        paperSize: 'a4',
        orientation: 'landscape',
      });
      toast.success('تم تنزيل تقرير قبول التجاوز بصيغة PDF.');
    } catch (error: unknown) {
      toast.error(qualityUserMessage(error, 'تعذر تنزيل تقرير قبول التجاوز بصيغة PDF.'));
    } finally {
      setPdfBypassDraft(null);
    }
  };

  const allCards = [...REPORT_CARD_LIBRARY, ...customCards];
  const activeCard = allCards.find((card) => card.id === activeCardId);
  const isAcceptanceBypassCard = activeCard?.view === 'acceptance-bypass';
  const isInspectorReportCard = activeCard?.kind === 'inspectors';

  return (
    <QmsPage
      title={activeCard ? activeCard.title : 'تقارير الجودة'}
      subtitle={activeCard ? `${formatQualityRange(from, to)} · تقرير قابل للتعديل والطباعة` : 'اختر تقريرًا لعرضه، أو أضف بطاقة تقرير جديدة'}
      actions={
        activeCard ? (
          <>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => { setActiveCardId(''); setEditingMode(false); }}>
              <LayoutGrid size={16} aria-hidden="true" />كل التقارير
            </button>
            {!isInspectorReportCard ? (
              <button type="button" className={editingMode ? 'qms-btn qms-btn-primary' : 'qms-btn qms-btn-ghost'} onClick={() => setEditingMode((current) => !current)}>
                <Pencil size={16} aria-hidden="true" />{editingMode ? 'إنهاء التعديل' : 'تعديل التقرير'}
              </button>
            ) : null}
          </>
        ) : (
          <button type="button" className="qms-btn qms-btn-primary" onClick={() => setAddReportOpen(true)}>
            <Plus size={17} aria-hidden="true" />إضافة تقرير
          </button>
        )
      }
    >
      {!activeCard ? (
        <div className="qms-report-cards" aria-label="بطاقات تقارير الجودة">
          {allCards.map((card) => {
            if (card.view === 'acceptance-bypass') {
              return (
                <article className="qms-report-card" key={card.id}>
                  <button type="button" className="qms-report-card-open" onClick={() => openReportCard(card)} aria-label={`فتح ${card.title}`}>
                    <span className="qms-report-card-icon"><FileText size={22} aria-hidden="true" /></span>
                    <span className="qms-report-card-copy">
                      <strong>{card.title}</strong>
                      <small>{card.description}</small>
                    </span>
                    <span className="qms-report-card-meta">
                      <b>{bypassReports.length}</b>
                      <span>تقرير</span>
                    </span>
                    <ArrowRight size={18} className="qms-report-card-arrow" aria-hidden="true" />
                  </button>
                </article>
              );
            }
            const cardRecords = qualityReportRecords({
              kind: card.kind,
              pallets: card.kind === 'waiting'
                ? filtered.filter((row) => row.inspectionStatus === 'في انتظار الفحص')
                : card.kind === 'rejected'
                  ? filtered.filter((row) => row.palletDecision === 'مرفوض')
                  : filtered,
              production: card.kind === 'daily' || card.kind === 'product' ? labeledProduction : [],
            });
            return (
              <article className="qms-report-card" key={card.id}>
                <button type="button" className="qms-report-card-open" onClick={() => openReportCard(card)} aria-label={`فتح ${card.title}`}>
                  <span className="qms-report-card-icon"><FileText size={22} aria-hidden="true" /></span>
                  <span className="qms-report-card-copy">
                    <strong>{card.title}</strong>
                    <small>{card.description}</small>
                  </span>
                  <span className="qms-report-card-meta">
                    <b>{card.kind === 'inspectors' ? '—' : cardRecords.length}</b>
                    <span>{card.kind === 'inspectors' ? 'افتح التقرير' : 'سجل'}</span>
                  </span>
                  <ArrowRight size={18} className="qms-report-card-arrow" aria-hidden="true" />
                </button>
                {card.custom ? (
                  <div className="qms-report-card-actions">
                    <button type="button" className="qms-btn qms-btn-ghost" onClick={() => {
                      setEditingCardId(card.id);
                      setCardDraftName(card.title);
                      setCardDraftKind(card.kind);
                      setEditCardOpen(true);
                    }}><Pencil size={15} aria-hidden="true" />تعديل الكارد</button>
                    <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setCustomCards((current) => current.filter((item) => item.id !== card.id))}>
                      <Trash2 size={15} aria-hidden="true" />حذف
                    </button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : isInspectorReportCard ? (
        <>
          <section className="qms-card qms-inspector-report-toolbar" aria-label="تصفية تقرير أداء المراقبين">
            <label>
              <span className="qms-label">الفترة</span>
              <select className="qms-input" value={inspectorDateMode} onChange={(event) => {
                const nextMode = event.target.value as 'day' | 'month' | 'range';
                setInspectorDateMode(nextMode);
                if (nextMode === 'day') {
                  setFrom(today);
                  setTo(today);
                } else if (nextMode === 'month') {
                  const range = monthRange(inspectorMonth);
                  setFrom(range.from);
                  setTo(range.to);
                }
              }}>
                <option value="day">يوم</option>
                <option value="month">شهر</option>
                <option value="range">فترة من إلى</option>
              </select>
            </label>
            {inspectorDateMode === 'day' ? (
              <label>
                <span className="qms-label">اليوم</span>
                <input className="qms-input" type="date" value={from} onChange={(event) => { setFrom(event.target.value); setTo(event.target.value); }} />
              </label>
            ) : null}
            {inspectorDateMode === 'month' ? (
              <label>
                <span className="qms-label">الشهر</span>
                <input className="qms-input" type="month" value={inspectorMonth} onChange={(event) => {
                  const nextMonth = event.target.value;
                  setInspectorMonth(nextMonth);
                  if (nextMonth) {
                    const range = monthRange(nextMonth);
                    setFrom(range.from);
                    setTo(range.to);
                  }
                }} />
              </label>
            ) : null}
            {inspectorDateMode === 'range' ? (
              <>
                <label><span className="qms-label">من</span><input className="qms-input" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
                <label><span className="qms-label">إلى</span><input className="qms-input" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
              </>
            ) : null}
            <div className="qms-inspector-report-range">{formatQualityRange(from, to)}</div>
          </section>
          {error ? <div className="qms-card qms-error">{error}</div> : null}
          <section className="qms-card qms-report-sheet" aria-label="نتائج أداء المراقبين">
            <header className="qms-report-sheet-header">
              <div><span>تقرير الجودة</span><h2>أداء المراقبين</h2></div>
              <div><span>الفترة المحددة</span><strong>{formatQualityRange(from, to)}</strong></div>
            </header>
            <div className="qms-report-sheet-kpis">
              <div><span>المراقبون</span><strong>{records.length}</strong></div>
              <div><span>إجمالي السحبات</span><strong>{records.reduce((sum, record) => sum + Number(record.cells.pulls || 0), 0)}</strong></div>
              <div><span>إجمالي العينات</span><strong>{records.reduce((sum, record) => sum + Number(record.cells.samples || 0), 0)}</strong></div>
              <div><span>إجمالي العيوب</span><strong>{records.reduce((sum, record) => sum + Number(record.cells.defects || 0), 0)}</strong></div>
            </div>
            <div className="qms-row qms-report-actions qms-inspector-report-export">
              {can('quality.reports.export') ? (
                <>
                  <button type="button" className="qms-btn qms-btn-primary" disabled={records.length === 0 || Boolean(error)} onClick={() => {
                    const sheet = XLSX.utils.json_to_sheet(records.map((record) => Object.fromEntries(visibleColumns.map((column) => [column.label, record.cells[column.id] ?? '']))));
                    const book = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(book, sheet, 'أداء المراقبين');
                    saveAs(new Blob([XLSX.write(book, { bookType: 'xlsx', type: 'array' })]), `quality-inspectors-${from}-${to}.xlsx`);
                  }}>تصدير Excel</button>
                  <button type="button" className="qms-btn qms-btn-ghost" disabled={records.length === 0 || Boolean(error)} onClick={() => {
                    const header = visibleColumns.map((column) => csvCell(column.label)).join(',');
                    const body = records.map((record) => visibleColumns.map((column) => csvCell(record.cells[column.id] ?? '')).join(','));
                    saveAs(new Blob([`\uFEFF${[header, ...body].join('\n')}`], { type: 'text/csv;charset=utf-8' }), `quality-inspectors-${from}-${to}.csv`);
                  }}>تصدير CSV</button>
                </>
              ) : null}
            </div>
            <div className="qms-table-wrap qms-report-table-wrap">
              <table className="qms-table qms-report-table qms-inspector-report-table">
                <thead><tr>{visibleColumns.map((column) => <th key={column.id}>{column.label}</th>)}</tr></thead>
                <tbody>
                  {records.map((record, index) => (
                    <tr key={`${String(record.cells.inspectorName)}-${index}`}>
                      {visibleColumns.map((column) => <td key={column.id}>{record.cells[column.id] ?? '—'}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {records.length === 0 && !error ? <p className="qms-dashboard-empty">لا توجد سحبات مسجلة خلال الفترة المحددة.</p> : null}
          </section>
        </>
      ) : isAcceptanceBypassCard ? (
        <>
          <section className="qms-card qms-bypass-toolbar" aria-label="تصفية تقارير القبول بتجاوز">
            <div className="qms-row">
              <div className="qms-bypass-toolbar-actions" style={{ marginInlineStart: 'auto' }}>
                <button type="button" className="qms-btn qms-btn-primary" onClick={() => {
                  setBypassForm({
                    id: '',
                    from,
                    to,
                    status: 'مقبول',
                    observations: '',
                    defectDescription: '',
                    notes: '',
                    imageUrls: [],
                    reportImageUrls: [],
                    signatures: [
                      { title: 'أخصائي الجودة', name: '' },
                      { title: 'مدير الإنتاج', name: '' },
                      { title: 'مشرف الخط', name: '' },
                    ],
                  });
                  setBypassAddOpen(true);
                }}><Plus size={16} aria-hidden="true" />إضافة تقرير</button>
              </div>
            </div>
          </section>
          <section className="qms-bypass-report-grid" aria-label="تقارير القبول بتجاوز">
            {bypassReports.map((draft) => {
              const defectImageUrls = Array.from(new Set([
                ...(draft.imageUrls || []),
                ...(draft.reportImageUrls || []),
              ].filter((url) => typeof url === 'string' && url.trim())));
              return (
                <article className="qms-bypass-report-card" key={draft.id}>
                  <div className="qms-bypass-report-card-head">
                    <span>تقرير قبول بتجاوز</span>
                    <b>{draft.productCode || 'بدون كود'}</b>
                  </div>
                  <h2>{draft.productName || 'موديل غير محدد'}</h2>
                  <dl>
                    <div><dt>الفترة</dt><dd>{formatQualityRange(draft.from, draft.to)}</dd></div>
                    <div><dt>الخط</dt><dd>{draft.lineName || '—'}</dd></div>
                    <div><dt>الكمية</dt><dd>{draft.quantity ?? 0}</dd></div>
                  </dl>
                  <p>{draft.observations || 'تم القبول يدويًا وفق قرار التجاوز.'}</p>
                  <div className="qms-bypass-report-card-actions">
                    <button type="button" className="qms-btn qms-btn-ghost" onClick={() => {
                      setSelectedBypassReportId(draft.id);
                      setBypassForm(draft);
                      setEditBypassOpen(true);
                    }}><Pencil size={15} aria-hidden="true" />تعديل التقرير</button>
                    <button type="button" className="qms-btn qms-btn-primary" disabled={!canPrintReport} onClick={() => printAcceptanceBypass(draft)}><Printer size={15} aria-hidden="true" />طباعة</button>
                    <button type="button" className="qms-btn qms-btn-ghost" disabled={!canPrintReport || Boolean(pdfBypassDraft)} onClick={() => void downloadAcceptanceBypassPdf(draft)} aria-busy={Boolean(pdfBypassDraft)}>
                      <Download size={15} aria-hidden="true" />{pdfBypassDraft ? 'جارٍ تجهيز PDF…' : 'تنزيل PDF'}
                    </button>
                    <button type="button" className="qms-btn qms-btn-ghost" disabled={savingBypassReport} onClick={async () => {
                      setSavingBypassReport(true);
                      try {
                        await qualityAcceptanceBypassService.remove(draft.id);
                        setBypassReports((current) => current.filter((item) => item.id !== draft.id));
                        toast.success('تم حذف تقرير قبول التجاوز');
                      } catch (error: unknown) {
                        toast.error(qualityUserMessage(error, 'تعذر حذف التقرير'));
                      } finally {
                        setSavingBypassReport(false);
                      }
                    }}><Trash2 size={15} aria-hidden="true" />حذف</button>
                  </div>
                  {defectImageUrls.length ? (
                    <div className="qms-bypass-card-gallery" aria-label="صور العيوب">
                      {defectImageUrls.slice(0, 6).map((url, index) => (
                        <a key={`${url.slice(0, 40)}-${index}`} href={url} target="_blank" rel="noreferrer">
                          <img
                            className="qms-bypass-card-preview"
                            src={url}
                            alt={`صورة العيب ${index + 1}`}
                          />
                        </a>
                      ))}
                    </div>
                  ) : null}
                </article>
              );
            })}
            {bypassReports.length === 0 ? (
              <p className="qms-dashboard-empty" style={{ gridColumn: '1 / -1' }}>
                لا توجد سجلات قبول يدوي بتجاوز ضمن التصفية والفترة المحددة.
              </p>
            ) : null}
          </section>
        </>
      ) : (
        <>
          <section className={`qms-card qms-report-detail-toolbar ${editingMode ? 'is-editing' : ''}`} aria-label="خيارات التقرير">
            {editingMode ? (
              <>
                <div className="qms-row">
                  <label><span className="qms-label">من</span><input className="qms-input" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
                  <label><span className="qms-label">إلى</span><input className="qms-input" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
                  <MasterSelect label="الخط" value={lineId} onChange={setLineId} placeholder="كل الخطوط" options={masters.lines.map((line) => ({ value: line.id || '', label: line.name }))} />
                  <MasterSelect label="المنتج" value={productId} onChange={setProductId} placeholder="كل المنتجات" options={masters.products.map((product) => ({ value: product.id || '', label: product.name }))} />
                  <label><span className="qms-label">أمر الشغل</span><input className="qms-input" value={workOrderId} onChange={(event) => setWorkOrderId(event.target.value)} placeholder="معرّف الأمر" /></label>
                  <label><span className="qms-label">الحالة</span>
                    <select className="qms-input" value={inspectionStatus} onChange={(event) => setInspectionStatus(event.target.value)}>
                      <option value="">الكل</option>
                      <option value="في انتظار الفحص">في انتظار الفحص</option>
                      <option value="جاري الفحص">جاري الفحص</option>
                      <option value="تم الفحص">تم الفحص</option>
                    </select>
                  </label>
                  <label><span className="qms-label">القرار</span>
                    <select className="qms-input" value={palletDecision} onChange={(event) => setPalletDecision(event.target.value)}>
                      <option value="">الكل</option>
                      <option value="مقبول">مقبول</option>
                      <option value="مرفوض">مرفوض</option>
                      <option value="قيد الفحص">قيد الفحص</option>
                    </select>
                  </label>
                  <MasterSelect label="سبب العيب" value={reasonId} onChange={setReasonId} placeholder="كل الأسباب" options={masters.reasons.map((reason) => ({ value: reason.id, label: `${reason.labelAr} (${reason.code})` }))} />
                </div>
                <div className="qms-row qms-report-column-picker">
                  <span className="qms-label">أعمدة التقرير</span>
                  {QUALITY_REPORT_COLUMNS[reportKind].map((column) => (
                    <label key={column.id}>
                      <input
                        type="checkbox"
                        checked={visibleColumns.some((item) => item.id === column.id)}
                        onChange={(event) => {
                          const next = event.target.checked
                            ? [...selectedColumns, column.id]
                            : selectedColumns.filter((id) => id !== column.id);
                          if (QUALITY_REPORT_COLUMNS[reportKind].every((item) => !next.includes(item.id))) return;
                          setSelectedColumns(next);
                        }}
                      />
                      {' '}{column.label}
                    </label>
                  ))}
                  <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setSelectedColumns(QUALITY_REPORT_COLUMNS[reportKind].map((column) => column.id))}>تحديد الكل</button>
                </div>
              </>
            ) : (
              <div className="qms-report-view-summary">
                <div><span>الفترة</span><strong>{formatQualityRange(from, to)}</strong></div>
                <div><span>عدد السجلات</span><strong>{records.length}</strong></div>
                <div><span>كمية العينة</span><strong>{totals.inspected}</strong></div>
                <div><span>العيوب</span><strong>{totals.defects}</strong></div>
              </div>
            )}
            <div className="qms-row qms-report-actions">
              {canPrintReport && (reportKind === 'all' || reportKind === 'waiting' || reportKind === 'rejected') ? (
                <button type="button" className="qms-btn qms-btn-ghost" disabled={filtered.length === 0 || Boolean(error)} onClick={printReport}><Printer size={16} aria-hidden="true" />طباعة التقرير</button>
              ) : null}
              {can('quality.reports.export') ? (
                <button type="button" className="qms-btn qms-btn-primary" disabled={records.length === 0 || Boolean(error)} onClick={() => {
                  const sheet = XLSX.utils.json_to_sheet(records.map((row) => Object.fromEntries(visibleColumns.map((column) => [column.label, row.cells[column.id] ?? '']))));
                  const book = XLSX.utils.book_new();
                  XLSX.utils.book_append_sheet(book, sheet, 'الجودة');
                  saveAs(new Blob([XLSX.write(book, { bookType: 'xlsx', type: 'array' })]), `quality-${from}.xlsx`);
                }}>تصدير Excel</button>
              ) : null}
              {can('quality.reports.export') ? (
                <button type="button" className="qms-btn qms-btn-ghost" disabled={records.length === 0 || Boolean(error)} onClick={() => {
                  const header = visibleColumns.map((column) => csvCell(column.label)).join(',');
                  const body = records.map((row) => visibleColumns.map((column) => csvCell(row.cells[column.id] ?? '')).join(','));
                  saveAs(new Blob([`\uFEFF${[header, ...body].join('\n')}`], { type: 'text/csv;charset=utf-8' }), `quality-${from}.csv`);
                }}>تصدير CSV</button>
              ) : null}
            </div>
            {error ? <p className="qms-error">{error}</p> : null}
          </section>
          <section className="qms-card qms-report-sheet" aria-label="معاينة التقرير">
            <header className="qms-report-sheet-header">
              <div>
                <span>تقرير الجودة</span>
                <h2>{activeCard.title}</h2>
              </div>
              <div>
                <span>الفترة</span>
                <strong>{formatQualityRange(from, to)}</strong>
              </div>
            </header>
            <div className="qms-report-sheet-kpis">
              <div><span>السجلات</span><strong>{records.length}</strong></div>
              <div><span>كمية الدفعات</span><strong>{totals.lotUnits}</strong></div>
              <div><span>العينة المفحوصة</span><strong>{totals.inspected}</strong></div>
              <div><span>العيوب</span><strong>{totals.defects}</strong></div>
            </div>
            <div className="qms-table-wrap qms-report-table-wrap">
              <table className="qms-table qms-report-table">
                <thead>
                  <tr>
                    {visibleColumns.map((column) => <th key={column.id}>{column.label}</th>)}
                    {records.some((row) => row.palletId) ? <th>الإجراء</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {records.map((row, index) => {
                    const pallet = row.palletId ? filtered.find((item) => item.id === row.palletId) : undefined;
                    return (
                      <tr key={row.palletId || `${reportKind}-${index}`} className={pallet?.palletDecision === 'مرفوض' ? 'qms-rejected' : undefined}>
                        {visibleColumns.map((column) => <td key={column.id}>{row.cells[column.id] ?? '—'}</td>)}
                        {records.some((item) => item.palletId) ? (
                          <td>{canPrintPallet && pallet ? <button type="button" className="qms-btn qms-btn-ghost" onClick={() => printPallet(pallet)}><Printer size={15} aria-hidden="true" />طباعة</button> : null}</td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {records.length === 0 ? <p className="qms-dashboard-empty">لا توجد بيانات مطابقة للفترة والتصفية المحددة.</p> : null}
          </section>
        </>
      )}

      <Dialog open={bypassAddOpen} onOpenChange={setBypassAddOpen}>
        <DialogContent dir="rtl" className="qms-dialog-body max-w-2xl">
          <DialogHeader>
            <DialogTitle>إضافة تقرير قبول بتجاوز</DialogTitle>
            <DialogDescription>أدخل بيانات التقرير كما في نموذج القبول بتجاوز، ثم احفظه ككارد مستقل.</DialogDescription>
          </DialogHeader>
          <BypassReportForm
            value={bypassForm}
            onChange={setBypassForm}
            productOptions={masters.products.map((product) => ({ value: product.code || product.id || '', label: product.name }))}
            lineOptions={masters.lines.map((line) => ({ value: line.id || '', label: line.name }))}
          />
          <DialogFooter>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setBypassAddOpen(false)}>إلغاء</button>
            <button type="button" className="qms-btn qms-btn-primary" disabled={savingBypassReport || !bypassForm.productName?.trim()} onClick={async () => {
              setSavingBypassReport(true);
              try {
                await qualityAcceptanceBypassService.save({
                  from: bypassForm.from,
                  to: bypassForm.to,
                  status: bypassForm.status,
                  observations: bypassForm.observations,
                  defectDescription: bypassForm.defectDescription,
                  notes: bypassForm.notes,
                  productName: bypassForm.productName || '',
                  productCode: bypassForm.productCode || '',
                  lineName: bypassForm.lineName || '',
                  workOrderNumber: bypassForm.workOrderNumber,
                  quantity: bypassForm.quantity || 0,
                  palletNumber: bypassForm.palletNumber,
                  inspectedQuantity: bypassForm.inspectedQuantity,
                  rejectedQuantity: bypassForm.rejectedQuantity,
                  overrideReason: bypassForm.overrideReason,
                  qualityName: bypassForm.qualityName,
                  productionName: bypassForm.productionName,
                  handlingName: bypassForm.handlingName,
                  signatures: bypassForm.signatures,
                  imageFiles: bypassForm.reportFiles || [],
                  existingImageRefs: bypassForm.imageRefs || [],
                  reportImageFiles: [],
                  existingReportImageRefs: bypassForm.reportImageRefs || [],
                  reportReplacements: bypassForm.reportReplacements,
                  reportRemovedPaths: bypassForm.reportRemovedPaths,
                });
                toast.success('تمت إضافة تقرير قبول التجاوز');
                setBypassAddOpen(false);
                const reports = await qualityAcceptanceBypassService.listRange(from, to);
                setBypassReports(reports.map((report) => ({
                  id: report.id,
                  from: report.from,
                  to: report.to,
                  status: report.status,
                  observations: report.observations,
                  defectDescription: report.defectDescription,
                  notes: report.notes,
                  productName: report.productName,
                  productCode: report.productCode,
                  lineName: report.lineName,
                  workOrderNumber: report.workOrderNumber,
                  quantity: report.quantity,
                  palletNumber: report.palletNumber,
                  inspectedQuantity: report.inspectedQuantity,
                  rejectedQuantity: report.rejectedQuantity,
                  overrideReason: report.overrideReason,
                  qualityName: report.qualityName,
                  productionName: report.productionName,
                  handlingName: report.handlingName,
                  signatures: report.signatures !== undefined ? report.signatures : [
                    { title: 'أخصائي الجودة', name: report.qualityName || '' },
                    { title: 'مدير الإنتاج', name: report.productionName || '' },
                    { title: 'مشرف الخط', name: report.handlingName || '' },
                  ],
                  imageUrls: report.imageRefs.map((ref) => ref.imageUrl),
                  reportImageUrls: report.reportImageRefs.map((ref) => ref.imageUrl),
                  imageRefs: report.imageRefs,
                  reportImageRefs: report.reportImageRefs,
                })));
              } catch (error: unknown) {
                toast.error(qualityUserMessage(error, 'تعذر إضافة التقرير'));
              } finally {
                setSavingBypassReport(false);
              }
            }}><Plus size={16} aria-hidden="true" />إضافة التقرير</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editBypassOpen} onOpenChange={setEditBypassOpen}>
        <DialogContent dir="rtl" className="qms-dialog-body max-w-2xl">
          <DialogHeader>
            <DialogTitle>تعديل تقرير قبول بتجاوز</DialogTitle>
            <DialogDescription>عدّل بيانات التقرير والصورة والتوقيعات كما في نموذج القبول بتجاوز.</DialogDescription>
          </DialogHeader>
          <BypassReportForm
            value={bypassForm}
            onChange={setBypassForm}
            productOptions={masters.products.map((product) => ({ value: product.code || product.id || '', label: product.name }))}
            lineOptions={masters.lines.map((line) => ({ value: line.id || '', label: line.name }))}
          />
          <DialogFooter>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setEditBypassOpen(false)}>إلغاء</button>
            <button type="button" className="qms-btn qms-btn-primary" disabled={savingBypassReport} onClick={async () => {
              setSavingBypassReport(true);
              try {
                await qualityAcceptanceBypassService.save({
                  id: selectedBypassReportId,
                  from: bypassForm.from,
                  to: bypassForm.to,
                  status: bypassForm.status,
                  observations: bypassForm.observations,
                  defectDescription: bypassForm.defectDescription,
                  notes: bypassForm.notes,
                  productName: bypassForm.productName || '',
                  productCode: bypassForm.productCode || '',
                  lineName: bypassForm.lineName || '',
                  workOrderNumber: bypassForm.workOrderNumber,
                  quantity: bypassForm.quantity || 0,
                  palletNumber: bypassForm.palletNumber,
                  inspectedQuantity: bypassForm.inspectedQuantity,
                  rejectedQuantity: bypassForm.rejectedQuantity,
                  overrideReason: bypassForm.overrideReason,
                  qualityName: bypassForm.qualityName,
                  productionName: bypassForm.productionName,
                  handlingName: bypassForm.handlingName,
                  signatures: bypassForm.signatures,
                  imageFiles: bypassForm.reportFiles || [],
                  existingImageRefs: bypassForm.imageRefs || [],
                  reportImageFiles: [],
                  existingReportImageRefs: bypassForm.reportImageRefs || [],
                  reportReplacements: bypassForm.reportReplacements,
                  reportRemovedPaths: bypassForm.reportRemovedPaths,
                });
                toast.success('تم حفظ تقرير قبول التجاوز');
                setEditBypassOpen(false);
                const reports = await qualityAcceptanceBypassService.listRange(from, to);
                setBypassReports(reports.map((report) => ({
                  id: report.id,
                  from: report.from,
                  to: report.to,
                  status: report.status,
                  observations: report.observations,
                  defectDescription: report.defectDescription,
                  notes: report.notes,
                  productName: report.productName,
                  productCode: report.productCode,
                  lineName: report.lineName,
                  workOrderNumber: report.workOrderNumber,
                  quantity: report.quantity,
                  palletNumber: report.palletNumber,
                  inspectedQuantity: report.inspectedQuantity,
                  rejectedQuantity: report.rejectedQuantity,
                  overrideReason: report.overrideReason,
                  qualityName: report.qualityName,
                  productionName: report.productionName,
                  handlingName: report.handlingName,
                  signatures: report.signatures !== undefined ? report.signatures : [
                    { title: 'أخصائي الجودة', name: report.qualityName || '' },
                    { title: 'مدير الإنتاج', name: report.productionName || '' },
                    { title: 'مشرف الخط', name: report.handlingName || '' },
                  ],
                  imageUrls: report.imageRefs.map((ref) => ref.imageUrl),
                  reportImageUrls: report.reportImageRefs.map((ref) => ref.imageUrl),
                  imageRefs: report.imageRefs,
                  reportImageRefs: report.reportImageRefs,
                })));
              } catch (error: unknown) {
                toast.error(qualityUserMessage(error, 'تعذر حفظ التقرير'));
              } finally {
                setSavingBypassReport(false);
              }
            }}><Pencil size={16} aria-hidden="true" />حفظ التقرير</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={addReportOpen} onOpenChange={setAddReportOpen}>
        <DialogContent dir="rtl" className="qms-dialog-body max-w-lg">
          <DialogHeader>
            <DialogTitle>إضافة تقرير جديد</DialogTitle>
            <DialogDescription>اختر نموذج التقرير وأعطه اسمًا واضحًا ليظهر ككارد مستقل.</DialogDescription>
          </DialogHeader>
          <label><span className="qms-label">اسم التقرير</span><input className="qms-input" value={cardDraftName} onChange={(event) => setCardDraftName(event.target.value)} placeholder="مثال: تقرير جودة أول يومية" /></label>
          <label><span className="qms-label">نوع التقرير</span>
            <select className="qms-input" value={cardDraftKind} onChange={(event) => setCardDraftKind(event.target.value as QualityReportKind)}>
              {REPORT_CARD_LIBRARY.map((card) => <option key={card.kind} value={card.kind}>{card.title}</option>)}
            </select>
          </label>
          <DialogFooter>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setAddReportOpen(false)}>إلغاء</button>
            <button type="button" className="qms-btn qms-btn-primary" disabled={!cardDraftName.trim()} onClick={addReportCard}><Plus size={16} aria-hidden="true" />إضافة الكارد</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editCardOpen} onOpenChange={setEditCardOpen}>
        <DialogContent dir="rtl" className="qms-dialog-body max-w-lg">
          <DialogHeader>
            <DialogTitle>تعديل بطاقة التقرير</DialogTitle>
            <DialogDescription>عدّل الاسم ونوع العرض المرتبط بالكارد.</DialogDescription>
          </DialogHeader>
          <label><span className="qms-label">اسم التقرير</span><input className="qms-input" value={cardDraftName} onChange={(event) => setCardDraftName(event.target.value)} /></label>
          <label><span className="qms-label">نوع التقرير</span>
            <select className="qms-input" value={cardDraftKind} onChange={(event) => setCardDraftKind(event.target.value as QualityReportKind)}>
              {REPORT_CARD_LIBRARY.map((card) => <option key={card.kind} value={card.kind}>{card.title}</option>)}
            </select>
          </label>
          <DialogFooter>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setEditCardOpen(false)}>إلغاء</button>
            <button type="button" className="qms-btn qms-btn-primary" disabled={!cardDraftName.trim()} onClick={saveCardEdit}><Pencil size={16} aria-hidden="true" />حفظ التعديل</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {pdfBypassDraft ? (
        <div className="qms-bypass-pdf-staging" aria-hidden="true" inert>
          <QualityAcceptanceBypassPrint
            ref={bypassPdfRef}
            draft={pdfBypassDraft}
            printSettings={printTemplate}
          />
        </div>
      ) : null}
    </QmsPage>
  );
};

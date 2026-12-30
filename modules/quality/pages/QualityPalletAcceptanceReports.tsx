import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAppStore } from '@/store/useAppStore';
import { usePrintEngine } from '@/utils/printManager';
import { usePermission } from '@/utils/permissions';
import { PalletAcceptanceReportPrint } from '../components/PalletAcceptanceReportPrint';
import { sortPalletAcceptanceTags } from '../domain/palletAcceptanceTagOrder';
import { localDateIso, localTimeHm } from '../domain/time';
import type { QualityProductionTag } from '../model';
import { MasterSelect, QmsPage, SectorSwitch, useQualityMasters } from '../qms/QmsChrome';
import { qualityUserMessage } from '../services/qualityGateway';
import {
  qualityPalletAcceptanceReportService,
  type PalletAcceptanceReportRow,
} from '../services/qualityPalletAcceptanceReportService';
import { qualitySettingsService } from '../services/qualitySettingsService';

export const QualityPalletAcceptanceReports: React.FC = () => {
  const { can } = usePermission();
  const printTemplate = useAppStore((state) => state.systemSettings.printTemplate);
  const { printDocument } = usePrintEngine();
  const masters = useQualityMasters();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [tags, setTags] = useState<QualityProductionTag[]>([]);
  const [sector, setSector] = useState<'all' | 'home' | 'seria'>('all');
  const [tagId, setTagId] = useState('');
  const [productId, setProductId] = useState('');
  const [palletNumber, setPalletNumber] = useState<number>(1);
  const [quantity, setQuantity] = useState<number>(0);
  const [decision, setDecision] = useState<'مقبول' | 'مرفوض'>('مقبول');
  const [signatureDataUrl, setSignatureDataUrl] = useState('');
  const [savedSignatureDataUrl, setSavedSignatureDataUrl] = useState('');
  /** The saved report being corrected; null while filling a new one. */
  const [openReport, setOpenReport] = useState<PalletAcceptanceReportRow | null>(null);
  const [savedRows, setSavedRows] = useState<PalletAcceptanceReportRow[]>([]);
  const [from, setFrom] = useState(() => `${localDateIso().slice(0, 7)}-01`);
  const [to, setTo] = useState(() => localDateIso());
  const [savedLoading, setSavedLoading] = useState(true);
  const [savedError, setSavedError] = useState('');
  const loadSeqRef = useRef(0);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(new Date());

  /** Puts a signature (or none) on the pad and on the report being filled. */
  const showSignature = (dataUrl: string) => {
    setSignatureDataUrl(dataUrl);
    window.requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!dataUrl) return;
      const image = new Image();
      image.onload = () => ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      image.src = dataUrl;
    });
  };
  const canSave = can('quality.reports.export') || can('quality.print') || can('quality.approve');
  const canDelete = can('quality.records.delete') || can('quality.settings.manage');
  const canPrint = can('quality.reports.export') || can('quality.print') || can('quality.approve');

  useEffect(() => {
    void qualitySettingsService.listProductionTags({ includeInactive: false })
      .then(setTags)
      .catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تحميل أوسمة الإنتاج')));
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const saved = window.localStorage.getItem('quality:pallet-acceptance-signature');
    if (!saved) return;
    setSavedSignatureDataUrl(saved);
    showSignature(saved);
  }, []);

  const loadSavedRows = useCallback(async () => {
    // Only the latest request may fill the list: an older range can answer last.
    const seq = ++loadSeqRef.current;
    setSavedLoading(true);
    setSavedError('');
    try {
      const rows = await qualityPalletAcceptanceReportService.listRange(from, to);
      if (seq !== loadSeqRef.current) return;
      setSavedRows(rows.sort((a, b) => `${b.reportDate}${b.reportTime}`.localeCompare(`${a.reportDate}${a.reportTime}`)));
    } catch (error) {
      if (seq !== loadSeqRef.current) return;
      setSavedRows([]);
      setSavedError(qualityUserMessage(error, 'تعذر تحميل التقارير المحفوظة'));
    } finally {
      if (seq === loadSeqRef.current) setSavedLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void loadSavedRows(); }, [loadSavedRows]);
  /** Keeps a just-saved report visible; widening the range reloads the list. */
  const showSavedDate = async (reportDate: string) => {
    if (from && reportDate < from) setFrom(reportDate);
    else if (to && reportDate > to) setTo(reportDate);
    else await loadSavedRows();
  };

  const sortedTags = useMemo(
    () => sortPalletAcceptanceTags(tags.filter((tag) => sector === 'all' || tag.sector === sector), masters.lines),
    [tags, sector, masters.lines],
  );
  // A saved report stays editable after its production tag is stopped or removed.
  const selectedTag = tags.find((tag) => tag.id === tagId)
    ?? (openReport && openReport.productionTagId === tagId
      ? { id: tagId, lineId: openReport.lineId, lineName: openReport.lineName, productName: openReport.productName, sector: openReport.sector }
      : undefined);
  const selectedProduct = masters.products.find((product) => product.id === productId);
  const lineName = selectedTag?.lineName || '';
  const productName = selectedProduct?.name || selectedTag?.productName || '';
  const productCode = selectedProduct?.code
    || (openReport && openReport.productId === productId ? openReport.productCode : '');
  const visibleDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const visibleTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const lineSummary = useMemo(() => {
    const summary = new Map<string, {
      lineName: string;
      sector: 'home' | 'seria';
      acceptedPallets: number;
      rejectedPallets: number;
      acceptedQuantity: number;
      rejectedQuantity: number;
    }>();
    savedRows.forEach((row) => {
      const key = `${row.sector}:${row.lineName}`;
      const current = summary.get(key) || {
        lineName: row.lineName,
        sector: row.sector,
        acceptedPallets: 0,
        rejectedPallets: 0,
        acceptedQuantity: 0,
        rejectedQuantity: 0,
      };
      if (row.decision === 'مقبول') {
        current.acceptedPallets += 1;
        current.acceptedQuantity += row.quantity;
      } else {
        current.rejectedPallets += 1;
        current.rejectedQuantity += row.quantity;
      }
      summary.set(key, current);
    });
    return [...summary.values()].sort((a, b) =>
      (a.sector === b.sector ? 0 : a.sector === 'home' ? -1 : 1)
      || a.lineName.localeCompare(b.lineName, 'ar'),
    );
  }, [savedRows]);

  const selectTag = (id: string) => {
    setTagId(id);
    const tag = tags.find((item) => item.id === id);
    setProductId(tag?.productId || '');
  };

  const getPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * canvas.width / rect.width, y: (event.clientY - rect.top) * canvas.height / rect.height };
  };
  const startDrawing = (event: React.PointerEvent<HTMLCanvasElement>) => {
    drawingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = getPoint(event);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
  };
  const draw = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const point = getPoint(event);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.lineTo(point.x, point.y);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  };
  const finishDrawing = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    setSignatureDataUrl(canvasRef.current?.toDataURL('image/png') || '');
  };
  const clearSignature = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    ctx?.clearRect(0, 0, canvas?.width || 0, canvas?.height || 0);
    setSignatureDataUrl('');
  };
  const saveSignature = () => {
    if (!signatureDataUrl) {
      toast.error('ارسم التوقيع أولاً ثم احفظه.');
      return;
    }
    window.localStorage.setItem('quality:pallet-acceptance-signature', signatureDataUrl);
    setSavedSignatureDataUrl(signatureDataUrl);
    toast.success('تم حفظ التوقيع للاستخدام في التقارير التالية');
  };
  const clearSavedSignature = () => {
    window.localStorage.removeItem('quality:pallet-acceptance-signature');
    setSavedSignatureDataUrl('');
    clearSignature();
    toast.success('تم مسح التوقيع المحفوظ');
  };

  const buildData = () => {
    if (!selectedTag || !lineName || !productName) throw new Error('اختر وسم إنتاج صالحًا.');
    if (!Number.isInteger(palletNumber) || palletNumber < 1) throw new Error('رقم البلته غير صالح.');
    if (!Number.isFinite(quantity) || quantity < 0) throw new Error('كمية البلته غير صالحة.');
    return {
      reportDate: openReport?.reportDate || localDateIso(),
      reportTime: openReport?.reportTime || localTimeHm(),
      productionTagId: selectedTag.id,
      lineId: selectedTag.lineId || '',
      lineName,
      productId,
      productName,
      productCode,
      sector: selectedTag.sector,
      palletNumber,
      quantity,
      decision,
      signatureDataUrl,
    };
  };
  // Every pallet is its own report, so the form must let go of the last one after saving it.
  const startNew = () => {
    setOpenReport(null);
    setTagId('');
    setProductId('');
    setPalletNumber(1);
    setQuantity(0);
    setDecision('مقبول');
    showSignature(savedSignatureDataUrl);
  };
  const save = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      const data = buildData();
      await qualityPalletAcceptanceReportService.save({ id: openReport?.id, ...data });
      toast.success(openReport ? 'تم حفظ تعديل التقرير' : 'تم حفظ تقرير قبول ورفض البلته');
      startNew();
      await showSavedDate(data.reportDate);
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ التقرير'));
    } finally {
      setSaving(false);
    }
  };
  const editSavedRow = (row: PalletAcceptanceReportRow) => {
    setOpenReport(row);
    setTagId(row.productionTagId);
    setProductId(row.productId);
    setPalletNumber(row.palletNumber);
    setQuantity(row.quantity);
    setDecision(row.decision);
    showSignature(row.signatureDataUrl);
    window.requestAnimationFrame(() => {
      document.getElementById('pallet-report-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };
  const removeSavedRow = async (row: PalletAcceptanceReportRow) => {
    if (!window.confirm(`حذف تقرير البلته ${row.palletNumber}؟ لا يمكن التراجع.`)) return;
    try {
      await qualityPalletAcceptanceReportService.remove(row.id);
      if (openReport?.id === row.id) startNew();
      await loadSavedRows();
      toast.success('تم حذف التقرير');
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حذف التقرير'));
    }
  };
  const print = async () => {
    if (!canPrint || saving) return;
    setSaving(true);
    try {
      const data = buildData();
      await qualityPalletAcceptanceReportService.save({ id: openReport?.id, ...data });
      printDocument({
        documentTitle: `قبول-رفض-بلته-${data.palletNumber}`,
        printSettings: printTemplate,
        render: (ref) => <PalletAcceptanceReportPrint ref={ref} data={data} />,
      });
      toast.success('تم حفظ التقرير قبل الطباعة');
      startNew();
      await showSavedDate(data.reportDate);
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ التقرير قبل الطباعة'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <QmsPage title="تقارير قبول ورفض البلتات" subtitle="اختر وسم الإنتاج، عدّل المنتج إذا لزم، وحدد قرار البلته. الطباعة تحفظ التقرير تلقائيًا." actions={<SectorSwitch value={sector} onChange={(value) => setSector(value)} />}>
      {openReport ? (
        <section className="qms-card qms-row" role="status" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <b>تعديل تقرير محفوظ: البلته {openReport.palletNumber} على {openReport.lineName} بتاريخ {openReport.reportDate}</b>
          <button type="button" className="qms-btn qms-btn-ghost" onClick={startNew}>تقرير جديد</button>
        </section>
      ) : null}
      <div className={`qms-card qms-pallet-tag-container qms-pallet-tag-container--${decision === 'مقبول' ? 'accepted' : 'rejected'}`} id="pallet-report-form">
        <div className="qms-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0, flex: '1 1 100%', width: '100%' }}>
            <span className="qms-label">وسم الإنتاج</span>
            <div className="qms-pull-card-list qms-pallet-tag-grid" style={{ marginTop: 6 }}>
              {sortedTags.map((tag) => (
                <div className={`qms-pull-tag-card${tagId === tag.id ? ' is-selected' : ''}`} key={tag.id}>
                  <button type="button" className={`qms-pull-option-card${tagId === tag.id ? ' is-selected' : ''}`} onClick={() => selectTag(tag.id)}>
                    <span className="qms-pull-option-mark">خط</span>
                    <span><strong>{tag.lineName}</strong><small>{tag.productName} — {tag.sector === 'seria' ? 'السريا' : 'منزلي'}</small></span>
                  </button>
                  <label className="qms-pull-tag-sample-count">
                    <span>كمية البلته</span>
                    <input className="qms-input" type="number" min={0} step={1} value={quantity} aria-label={`كمية البلته ل${tag.lineName} - ${tag.productName}`} onChange={(event) => {
                      setQuantity(Number(event.target.value));
                      if (tagId !== tag.id) selectTag(tag.id);
                    }} />
                  </label>
                </div>
              ))}
            </div>
          </div>
          <MasterSelect label="المنتج (قابل للتعديل)" value={productId} onChange={setProductId} placeholder="اختر المنتج" options={masters.products.map((product) => ({ value: product.id || '', label: product.code ? `${product.name} (${product.code})` : product.name }))} />
          <label><span className="qms-label">رقم البلته</span><input className="qms-input" type="number" min="1" step="1" value={palletNumber} onChange={(event) => setPalletNumber(Number(event.target.value))} /></label>
          <div className="qms-pallet-decision">
            <span className="qms-label">قرار البلته</span>
            <label className={`qms-pallet-decision-option qms-pallet-decision-option--accepted${decision === 'مقبول' ? ' is-selected' : ''}`}>
              <input type="radio" name="pallet-decision" value="مقبول" checked={decision === 'مقبول'} onChange={() => setDecision('مقبول')} />
              <span>مقبول</span>
            </label>
            <label className={`qms-pallet-decision-option qms-pallet-decision-option--rejected${decision === 'مرفوض' ? ' is-selected' : ''}`}>
              <input type="radio" name="pallet-decision" value="مرفوض" checked={decision === 'مرفوض'} onChange={() => setDecision('مرفوض')} />
              <span>مرفوض</span>
            </label>
          </div>
        </div>
        <div className="qms-pallet-selected-summary" style={{ marginTop: 14 }}>
          <div><span>{openReport ? 'تاريخ التقرير' : 'التاريخ اليوم'}</span><strong className="qms-pallet-english-value">{openReport?.reportDate || visibleDate}</strong></div>
          <div><span>{openReport ? 'وقت التقرير' : 'الوقت الحالي'}</span><strong className="qms-pallet-english-value">{openReport?.reportTime || visibleTime}</strong></div>
          <div><span>الخط</span><strong>{lineName || '—'}</strong></div>
          <div><span>المنتج</span><strong>{productName || '—'}</strong></div>
          <div><span>القسم</span><strong>{selectedTag?.sector === 'seria' ? 'السريا' : selectedTag ? 'الأجهزة المنزلية' : '—'}</strong></div>
        </div>
      </div>
      <div className="qms-card" style={{ marginTop: 12 }}>
        <b>توقيع أخصائي الجودة</b>
        <p className="qms-muted" style={{ marginTop: 4 }}>ارسم التوقيع داخل المربع، ويمكن مسحه وإعادة الرسم.</p>
        <canvas ref={canvasRef} className="qms-signature-pad" width={600} height={150}
          onPointerDown={startDrawing} onPointerMove={draw} onPointerUp={finishDrawing} onPointerCancel={finishDrawing} />
        <div className="qms-row" style={{ marginTop: 8 }}>
          <button type="button" className="qms-btn qms-btn-ghost" onClick={clearSignature}>مسح التوقيع</button>
          <button type="button" className="qms-btn qms-btn-primary" onClick={saveSignature}>حفظ التوقيع للاستخدام دائمًا</button>
          {savedSignatureDataUrl ? <button type="button" className="qms-btn qms-btn-danger" onClick={clearSavedSignature}>مسح التوقيع المحفوظ</button> : null}
          <small className="qms-muted">الماوس أو شاشة اللمس</small>
        </div>
      </div>
      <div className="qms-row" style={{ marginTop: 12 }}>
        <button type="button" className="qms-btn qms-btn-primary" disabled={!canSave || saving} onClick={() => void save()}>{openReport ? 'حفظ التعديل' : 'حفظ التقرير'}</button>
        <button type="button" className="qms-btn" disabled={!canPrint || saving} onClick={() => void print()}>حفظ وطباعة</button>
      </div>
      <div className="qms-card" style={{ marginTop: 12 }}>
        <h2 className="qms-title">التقارير المحفوظة</h2>
        <div className="qms-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 12 }}>
          <label><span className="qms-label">من</span><input className="qms-input" type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
          <label><span className="qms-label">إلى</span><input className="qms-input" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
        {savedError ? (
          <div className="qms-row" role="alert">
            <span>{savedError}</span>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => void loadSavedRows()}>إعادة المحاولة</button>
          </div>
        ) : savedLoading && savedRows.length === 0 ? (
          <p className="qms-muted" role="status">جارٍ تحميل التقارير…</p>
        ) : savedRows.length === 0 ? (
          <p className="qms-muted">لا توجد تقارير محفوظة في هذه الفترة.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="qms-table">
              <thead><tr><th>التاريخ</th><th>الوقت</th><th>الخط</th><th>المنتج</th><th>البلته</th><th>الكمية</th><th>القرار</th><th>إجراءات</th></tr></thead>
              <tbody>{savedRows.map((row) => (
                <tr key={row.id}>
                  <td className="qms-pallet-english-value">{row.reportDate}</td><td className="qms-pallet-english-value">{row.reportTime}</td><td>{row.lineName}</td><td>{row.productName}</td><td className="qms-pallet-english-value">{row.palletNumber}</td><td className="qms-pallet-english-value">{row.quantity}</td><td>{row.decision}</td>
                  <td><div className="qms-row">{canSave ? <button type="button" className="qms-btn qms-btn-ghost" onClick={() => editSavedRow(row)}>تعديل</button> : null}{canDelete ? <button type="button" className="qms-btn qms-btn-danger" onClick={() => void removeSavedRow(row)}>حذف</button> : null}</div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      {lineSummary.length > 0 ? (
        <div className="qms-card" style={{ marginTop: 12 }}>
          <h2 className="qms-title">ملخص كل خط</h2>
          <p className="qms-muted">عدد البلتات والكمية المقبولة والمرفوضة لكل خط في الفترة المختارة.</p>
          <div className="qms-pallet-summary-grid">
            {lineSummary.map((summary) => (
              <article className="qms-pallet-summary-card" key={`${summary.sector}:${summary.lineName}`}>
                <div className="qms-pallet-summary-heading">
                  <strong>{summary.lineName}</strong>
                  <span>{summary.sector === 'seria' ? 'السريا' : 'الأجهزة المنزلية'}</span>
                </div>
                <div className="qms-pallet-summary-stats">
                  <div><span>بلتات مقبولة</span><b>{summary.acceptedPallets}</b></div>
                  <div><span>كمية مقبولة</span><b>{summary.acceptedQuantity}</b></div>
                  <div><span>بلتات مرفوضة</span><b>{summary.rejectedPallets}</b></div>
                  <div><span>كمية مرفوضة</span><b>{summary.rejectedQuantity}</b></div>
                </div>
              </article>
            ))}
          </div>
        </div>
      ) : null}
    </QmsPage>
  );
};

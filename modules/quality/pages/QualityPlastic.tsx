import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { LoaderCircle, Pencil, Trash2 } from 'lucide-react';
import { usePermission } from '@/utils/permissions';
import { QualityNameCatalog } from '../components/QualityNameCatalog';
import { DEFAULT_PLASTIC_REJECTION_REASONS, parseIncomingDateRange, PLASTIC_DECISIONS, plasticRowsFromSheet, sortIncomingByDate, summarizePlastic, type PlasticDecision } from '../domain/incomingReceipt';
import { namedCatalogKey } from '../domain/namedCatalog';
import { monthBounds } from '../domain/qualityAnalytics';
import { localDateIso } from '../domain/time';
import type { QualityNamedReason, QualityPlasticReceipt } from '../model';
import { QmsPage } from '../qms/QmsChrome';
import { qualityPlasticItemService, qualityPlasticReasonService, qualityPlasticSupplierService } from '../services/qualityCatalogService';
import { qualityUserMessage } from '../services/qualityGateway';
import { qualityPlasticService } from '../services/qualityIncomingService';

const empty = {
  supplier: '',
  productName: '',
  partName: '',
  quantity: 0,
  inspectedSamples: 0,
  rejectedSamples: 0,
  reasonIds: [] as string[],
  notes: '',
  finalDecision: 'مقبول' as PlasticDecision,
  acceptedPercentage: '',
};

export const QualityPlastic: React.FC = () => {
  const { can } = usePermission();
  const [searchParams, setSearchParams] = useSearchParams();
  const today = localDateIso();
  const initialRange = parseIncomingDateRange(searchParams.get('from'), searchParams.get('to'));
  const [dateFrom, setDateFrom] = useState(initialRange?.from || '');
  const [dateTo, setDateTo] = useState(initialRange?.to || '');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [appliedRange, setAppliedRange] = useState(initialRange);
  const [dateOrder, setDateOrder] = useState<'asc' | 'desc'>('desc');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<QualityPlasticReceipt[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState('');
  const [suppliers, setSuppliers] = useState<QualityNamedReason[]>([]);
  const [items, setItems] = useState<QualityNamedReason[]>([]);
  const [reasons, setReasons] = useState<QualityNamedReason[]>([]);
  const [form, setForm] = useState({ ...empty, receivedDate: today });
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const canManage = can('quality.incoming.manage');
  const canDelete = can('quality.records.delete');
  const dateRangeValid = Boolean(dateFrom && dateTo && dateFrom <= dateTo);
  const dateRangeChanged = dateRangeValid
    && (!appliedRange || dateFrom !== appliedRange.from || dateTo !== appliedRange.to);
  const updateAppliedRange = (range: { from: string; to: string } | null) => {
    setAppliedRange(range);
    if (!range) {
      setDateFrom('');
      setDateTo('');
      setSelectedMonth('');
    }
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (range) {
        next.set('from', range.from);
        next.set('to', range.to);
      } else {
        next.delete('from');
        next.delete('to');
      }
      return next;
    }, { replace: true });
  };
  const activeItems = items.filter((item) => item.isActive !== false);
  const activeReasons = reasons.filter((reason) => reason.isActive !== false);

  const load = async (range = appliedRange) => {
    setLoading(true);
    try {
      const [receipts, supplierRows, itemRows, reasonRows] = await Promise.all([
        range ? qualityPlasticService.listRange(range.from, range.to) : qualityPlasticService.listAll(),
        qualityPlasticSupplierService.list(),
        qualityPlasticItemService.list(),
        qualityPlasticReasonService.list(),
      ]);
      setRows(receipts);
      setSuppliers(supplierRows);
      setItems(itemRows);
      setReasons(reasonRows);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر التحميل'))); }, [appliedRange]);
  const filteredRows = rows.filter((row) => {
    if (supplierFilter && row.supplier !== supplierFilter) return false;
    if (productFilter && row.productName !== productFilter) return false;
    const text = query.trim().toLocaleLowerCase('ar');
    if (!text) return true;
    return `${row.supplier} ${row.productName} ${row.partName} ${row.notes}`.toLocaleLowerCase('ar').includes(text);
  });
  const sortedRows = sortIncomingByDate(filteredRows, dateOrder);
  const visibleIds = sortedRows.map((row) => row.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
  const supplierOptions = [...new Set([...suppliers.map((supplier) => supplier.name), ...rows.map((row) => row.supplier)])]
    .sort((left, right) => left.localeCompare(right, 'ar'));
  const productOptions = [...new Set(rows.map((row) => row.productName))]
    .sort((left, right) => left.localeCompare(right, 'ar'));
  const summary = summarizePlastic(filteredRows.map((row) => ({
    supplier: row.supplier,
    receivedDate: row.receivedDate,
    productName: row.productName,
    partName: row.partName,
    quantity: row.quantity,
    inspectedSamples: row.inspectedSamples,
    rejectedSamples: row.rejectedSamples,
    reasonIds: row.reasonIds,
    notes: row.notes,
    finalDecision: row.finalDecision,
    acceptedPercentage: row.acceptedPercentage,
  })));
  useEffect(() => { setSelectedIds([]); }, [appliedRange, supplierFilter, productFilter, query]);

  const toggleVisibleSelection = (checked: boolean) => {
    if (checked && visibleIds.length > 400) {
      toast.error('يمكن تحديد 400 سجل كحد أقصى؛ ضيّق الفترة ثم حاول مرة أخرى.');
      return;
    }
    setSelectedIds((current) => checked
      ? [...new Set([...current, ...visibleIds])]
      : current.filter((id) => !visibleIds.includes(id)));
  };
  const toggleRowSelection = (id: string, checked: boolean) => {
    if (checked && selectedIds.length >= 400) {
      toast.error('يمكن تحديد 400 سجل كحد أقصى للحذف الجماعي.');
      return;
    }
    setSelectedIds((current) => checked
      ? [...new Set([...current, id])]
      : current.filter((selectedId) => selectedId !== id));
  };
  const removeSelected = async () => {
    const ids = visibleIds.filter((id) => selectedIds.includes(id));
    if (ids.length === 0 || !window.confirm(`هل تريد حذف ${ids.length} سجل وارد بلاستيك محدد؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    setSaving(true);
    try {
      const count = await qualityPlasticService.removeMany(ids);
      setSelectedIds([]);
      toast.success(`تم حذف ${count} سجل وارد بلاستيك`);
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حذف سجلات البلاستيك المحددة'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <QmsPage title="وارد البلاستيك" subtitle="الصنف يجب أن يكون من القائمة النشطة. إذا وُجدت عينات مرفوضة يلزم سبب رفض. نسبة القبول تُطلب فقط عند القرار مقبول بنسبة. إيقاف صنف أو سبب يبقي السجلات القديمة.">
      <div className="qms-plastic-toolbar">
        <label><span className="qms-label">الشهر</span><input className="qms-input" type="month" value={selectedMonth} onChange={(event) => {
          const month = event.target.value;
          setSelectedMonth(month);
          if (month) {
            const range = monthBounds(month);
            setDateFrom(range.from);
            setDateTo(range.to);
          }
        }} /></label>
        <label><span className="qms-label">من تاريخ</span><input className="qms-input" type="date" value={dateFrom} onChange={(event) => { setSelectedMonth(''); setDateFrom(event.target.value); }} /></label>
        <label><span className="qms-label">إلى تاريخ</span><input className="qms-input" type="date" value={dateTo} onChange={(event) => { setSelectedMonth(''); setDateTo(event.target.value); }} /></label>
        <label><span className="qms-label">الشركة</span>
          <select className="qms-input" value={supplierFilter} onChange={(event) => setSupplierFilter(event.target.value)}>
            <option value="">كل الشركات</option>
            {supplierOptions.map((supplier) => <option key={supplier} value={supplier}>{supplier}</option>)}
          </select>
        </label>
        <label><span className="qms-label">الصنف</span>
          <select className="qms-input" value={productFilter} onChange={(event) => setProductFilter(event.target.value)}>
            <option value="">كل الأصناف</option>
            {productOptions.map((product) => <option key={product} value={product}>{product}</option>)}
          </select>
        </label>
        <label><span className="qms-label">ترتيب التاريخ</span>
          <select className="qms-input" value={dateOrder} onChange={(event) => setDateOrder(event.target.value === 'asc' ? 'asc' : 'desc')}>
            <option value="desc">الأحدث أولاً</option>
            <option value="asc">الأقدم أولاً</option>
          </select>
        </label>
        <label><span className="qms-label">بحث</span><input className="qms-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="شركة أو صنف أو جزء" /></label>
        <label className="qms-incoming-import">
          <span className="qms-label">استيراد إكسل</span>
          <input className="qms-input" type="file" accept=".xlsx,.xls" disabled={!canManage || importing} onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            if (file.size > 5_000_000) { toast.error('حجم الملف أكبر من 5 ميغابايت'); return; }
            setImporting(true);
            void file.arrayBuffer().then(async (buffer) => {
              const book = XLSX.read(buffer, { type: 'array', cellDates: false });
              const sheet = book.Sheets[book.SheetNames[0]];
              const parsed = plasticRowsFromSheet(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' }), { items, reasons });
              const first = parsed[0];
              if (!first) throw new Error('لم يتم العثور على سجلات صالحة للاستيراد');
              const importedRange = parsed.slice(1).reduce((range, row) => ({
                from: row.receivedDate < range.from ? row.receivedDate : range.from,
                to: row.receivedDate > range.to ? row.receivedDate : range.to,
              }), { from: first.receivedDate, to: first.receivedDate });
              const count = await qualityPlasticService.importRows(parsed);
              const rangeChanged = !appliedRange || importedRange.from !== appliedRange.from || importedRange.to !== appliedRange.to;
              setDateFrom(importedRange.from);
              setDateTo(importedRange.to);
              setSelectedMonth('');
              setSupplierFilter('');
              setProductFilter('');
              setQuery('');
              updateAppliedRange(importedRange);
              toast.success(`تم استيراد ${count} سجلاً`);
              if (!rangeChanged) {
                await load(importedRange).catch((error: unknown) => {
                  toast.error(qualityUserMessage(error, 'تم الاستيراد لكن تعذر تحديث السجلات المعروضة'));
                });
              }
            }).catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر الاستيراد')))
              .finally(() => setImporting(false));
          }} />
          {importing ? <span className="qms-import-status" role="status"><LoaderCircle size={16} aria-hidden="true" /> جارٍ استيراد البيانات...</span> : null}
        </label>
        <button
          type="button"
          className="qms-btn qms-btn-ghost"
          disabled={!canManage}
          onClick={() => {
            const existing = new Set(reasons.map((reason) => reason.nameKey));
            const missing = DEFAULT_PLASTIC_REJECTION_REASONS.filter((name) => !existing.has(namedCatalogKey(name)));
            if (missing.length === 0) { toast.success('أسباب الرفض الافتراضية موجودة'); return; }
            void (async () => {
              for (const name of missing) await qualityPlasticReasonService.create(name);
              toast.success('تمت إضافة أسباب الرفض الافتراضية');
              await load();
            })().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر إضافة الأسباب')));
          }}
        >تحميل الأسباب الافتراضية</button>
      </div>
      {(dateFrom || dateTo) && !dateRangeValid ? <p className="qms-error" role="alert">أدخل تاريخ البداية والنهاية، ويجب ألا يكون تاريخ البداية بعد تاريخ النهاية.</p> : null}
      <div className="qms-row qms-incoming-range-actions">
        <small className="qms-muted">الفترة المعروضة: {appliedRange ? `${appliedRange.from} — ${appliedRange.to}` : 'كل الأيام'}</small>
        <div className="qms-row">
          <button type="button" className="qms-btn" disabled={(!appliedRange && !dateFrom && !dateTo) || loading} onClick={() => updateAppliedRange(null)}>عرض كل الأيام</button>
          <button type="button" className="qms-btn qms-btn-primary" disabled={!dateRangeChanged || loading} onClick={() => updateAppliedRange({ from: dateFrom, to: dateTo })}>تطبيق الفترة</button>
        </div>
      </div>
      <section className="qms-card" style={{ marginBottom: 12 }}>
        <div className="qms-row">
          <label><span className="qms-label">تاريخ الاستلام</span><input className="qms-input" type="date" value={form.receivedDate} onChange={(event) => setForm({ ...form, receivedDate: event.target.value })} /></label>
          <label><span className="qms-label">المورد</span>
            <select className="qms-input" value={form.supplier} onChange={(event) => setForm({ ...form, supplier: event.target.value })}>
              <option value="">اختر المورد</option>
              {suppliers.map((supplier) => <option key={supplier.id} value={supplier.name}>{supplier.name}</option>)}
            </select>
          </label>
          <label>
            <span className="qms-label">الصنف</span>
            <select className="qms-input" value={form.productName} onChange={(event) => setForm({ ...form, productName: event.target.value })}>
              <option value="">اختر صنفاً نشطاً</option>
              {activeItems.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          <label><span className="qms-label">اسم الجزء</span><input className="qms-input" maxLength={150} value={form.partName} onChange={(event) => setForm({ ...form, partName: event.target.value })} /></label>
          <label><span className="qms-label">الكمية</span><input className="qms-input" type="number" min={0} value={form.quantity} onChange={(event) => setForm({ ...form, quantity: Number(event.target.value) })} /></label>
          <label><span className="qms-label">عينات مفحوصة</span><input className="qms-input" type="number" min={0} value={form.inspectedSamples} onChange={(event) => setForm({ ...form, inspectedSamples: Number(event.target.value) })} /></label>
          <label><span className="qms-label">عينات مرفوضة</span><input className="qms-input" type="number" min={0} value={form.rejectedSamples} onChange={(event) => setForm({ ...form, rejectedSamples: Number(event.target.value) })} /></label>
          <label>
            <span className="qms-label">القرار</span>
            <select className="qms-input" value={form.finalDecision} onChange={(event) => setForm({ ...form, finalDecision: event.target.value as PlasticDecision })}>
              {PLASTIC_DECISIONS.map((decision) => <option key={decision} value={decision}>{decision}</option>)}
            </select>
          </label>
          {form.finalDecision === 'مقبول بنسبة' ? (
            <label><span className="qms-label">نسبة القبول</span><input className="qms-input" type="number" min={0} max={100} value={form.acceptedPercentage} onChange={(event) => setForm({ ...form, acceptedPercentage: event.target.value })} /></label>
          ) : null}
          <label><span className="qms-label">ملاحظات</span><input className="qms-input" maxLength={1000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
        </div>
        <div className="qms-plastic-entry-footer">
          <fieldset className="qms-plastic-reasons">
            <legend className="qms-label">أسباب الرفض</legend>
            <div className="qms-plastic-reason-options">
              {activeReasons.map((reason) => (
                <label key={reason.id} className={`qms-plastic-reason-option${form.reasonIds.includes(reason.id) ? ' is-selected' : ''}`}>
                  <input
                    type="checkbox"
                    checked={form.reasonIds.includes(reason.id)}
                    onChange={(event) => setForm((current) => ({
                      ...current,
                      reasonIds: event.target.checked ? [...current.reasonIds, reason.id] : current.reasonIds.filter((id) => id !== reason.id),
                    }))}
                  />
                  <span>{reason.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <button type="button" className="qms-btn qms-btn-primary" disabled={saving || !canManage} onClick={() => {
            setSaving(true);
            void qualityPlasticService.save({
              ...form,
              id: editingId || undefined,
              acceptedPercentage: form.finalDecision === 'مقبول بنسبة' ? Number(form.acceptedPercentage) : null,
            }).then(async () => {
              toast.success('تم حفظ وارد البلاستيك');
              setEditingId('');
              setForm({ ...empty, receivedDate: localDateIso() });
              await load();
            }).catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر الحفظ')))
              .finally(() => setSaving(false));
          }}>{editingId ? 'حفظ التعديل' : 'حفظ'}</button>
        </div>
      </section>
      <div className="qms-kpis" style={{ marginBottom: 12 }}>
        <div className="qms-card qms-kpi"><span>السجلات</span><strong>{summary.records}</strong></div>
        <div className="qms-card qms-kpi"><span>الكمية</span><strong>{summary.quantity}</strong></div>
        <div className="qms-card qms-kpi"><span>المفحوص</span><strong>{summary.inspected}</strong></div>
        <div className="qms-card qms-kpi"><span>المرفوض</span><strong>{summary.rejected}</strong></div>
      </div>
      <section className="qms-card" style={{ marginBottom: 12 }}>
        <h2 className="qms-label">التحليل حسب المورد</h2>
        {summary.suppliers.length === 0 ? <p>لا يوجد وارد بلاستيك في هذه الفترة.</p> : (
          <table className="qms-table qms-incoming-table">
            <thead><tr><th>المورد</th><th>السجلات</th><th>الكمية</th><th>المفحوص</th><th>المرفوض</th></tr></thead>
            <tbody>{summary.suppliers.map((row) => <tr key={row.supplier}><td>{row.supplier}</td><td>{row.records}</td><td>{row.quantity}</td><td>{row.inspected}</td><td>{row.rejected}</td></tr>)}</tbody>
          </table>
        )}
      </section>
      <section className="qms-card" style={{ marginBottom: 12 }}>
        <h2 className="qms-label">تكرار أسباب الرفض</h2>
        {summary.reasons.length === 0 ? <p>لا توجد أسباب رفض في هذه الفترة.</p> : (
          <table className="qms-table qms-incoming-table">
            <thead><tr><th>السبب</th><th>عدد السجلات</th></tr></thead>
            <tbody>
              {summary.reasons.map((row) => (
                <tr key={row.reasonId}><td>{reasons.find((reason) => reason.id === row.reasonId)?.name || row.reasonId}</td><td>{row.count}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="qms-card">
        <div className="qms-carton-records-heading">
          <h2 className="qms-name-catalog-title">سجلات وارد البلاستيك</h2>
          {canDelete && selectedIds.length > 0 ? (
            <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger" disabled={saving} onClick={() => void removeSelected()}>
              <Trash2 size={16} aria-hidden="true" />حذف المحدد ({selectedIds.length})
            </button>
          ) : null}
        </div>
        <div className="qms-table-wrap" aria-busy={loading || importing}>
          <table className="qms-table qms-incoming-table qms-plastic-receipts-table">
            <thead><tr>
              {canDelete ?               <th><input type="checkbox" checked={allVisibleSelected} disabled={saving || visibleIds.length === 0 || visibleIds.length > 400} aria-label="تحديد كل سجلات وارد البلاستيك الظاهرة" onChange={(event) => toggleVisibleSelection(event.currentTarget.checked)} /></th> : null}
              <th>التاريخ</th><th>المورد</th><th>الصنف</th><th>الكمية</th><th>المفحوص</th><th>المرفوض</th><th>القرار</th><th>الإجراءات</th>
            </tr></thead>
            <tbody>
              {sortedRows.map((row) => (
                <tr key={row.id}>
                  {canDelete ? <td><input type="checkbox" checked={selectedIds.includes(row.id)} disabled={saving} aria-label={`تحديد سجل البلاستيك ${row.productName} بتاريخ ${row.receivedDate}`} onChange={(event) => toggleRowSelection(row.id, event.currentTarget.checked)} /></td> : null}
                  <td>{row.receivedDate}</td><td>{row.supplier}</td><td>{row.productName}</td><td>{row.quantity}</td><td>{row.inspectedSamples}</td><td>{row.rejectedSamples}</td><td>{row.finalDecision}{row.acceptedPercentage != null ? ` ${row.acceptedPercentage}٪` : ''}</td>
                  <td>
                    <div className="qms-incoming-row-actions">
                      {canManage ? <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" aria-label={`تعديل سجل البلاستيك ${row.productName} بتاريخ ${row.receivedDate}`} title="تعديل" disabled={saving} onClick={() => { setEditingId(row.id); setForm({ supplier: row.supplier, receivedDate: row.receivedDate, productName: row.productName, partName: row.partName, quantity: row.quantity, inspectedSamples: row.inspectedSamples, rejectedSamples: row.rejectedSamples, reasonIds: row.reasonIds, notes: row.notes, finalDecision: row.finalDecision, acceptedPercentage: row.acceptedPercentage == null ? '' : String(row.acceptedPercentage) }); }}><Pencil size={16} aria-hidden="true" /><span>تعديل</span></button> : null}
                      {canDelete ? <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger qms-incoming-row-action" aria-label={`حذف سجل البلاستيك ${row.productName} بتاريخ ${row.receivedDate}`} title="حذف" disabled={saving} onClick={() => {
                        if (!window.confirm('هل تريد حذف سجل البلاستيك المحدد؟ لا يمكن التراجع عن هذا الإجراء.')) return;
                        setSaving(true);
                        void qualityPlasticService.remove(row.id).then(async () => {
                          setSelectedIds((current) => current.filter((id) => id !== row.id));
                          toast.success('تم حذف سجل البلاستيك');
                          await load();
                        }).catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر الحذف')))
                          .finally(() => setSaving(false));
                      }}><Trash2 size={16} aria-hidden="true" /><span>حذف</span></button> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading ? <p className="qms-muted" role="status">جارٍ تحميل السجلات...</p> : filteredRows.length === 0 ? <p>لا يوجد وارد بلاستيك في هذه الفترة.</p> : null}
      </section>
      <QualityNameCatalog className="qms-plastic-catalog" title="موردو البلاستيك" placeholder="اسم المورد" emptyLabel="لا يوجد موردون محفوظون بعد." maxLength={150} names={suppliers} canManage={canManage} onCreate={(name) => qualityPlasticSupplierService.create(name).then(() => load())} onRename={(id, name) => qualityPlasticSupplierService.rename(id, name).then(() => load())} onRemove={(id) => qualityPlasticSupplierService.remove(id).then(() => load())} />
      <QualityNameCatalog className="qms-plastic-catalog" title="أصناف البلاستيك" placeholder="اسم الصنف" emptyLabel="لا توجد أصناف محفوظة بعد." maxLength={150} names={items} canManage={canManage} onCreate={(name) => qualityPlasticItemService.create(name).then(() => load())} onRename={(id, name) => qualityPlasticItemService.rename(id, name).then(() => load())} onRemove={(id) => qualityPlasticItemService.remove(id).then(() => load())} onSetActive={(id, isActive) => qualityPlasticItemService.setActive(id, isActive).then(() => load())} />
      <QualityNameCatalog className="qms-plastic-catalog qms-plastic-reason-catalog" title="أسباب رفض البلاستيك" placeholder="سبب الرفض" maxLength={250} names={reasons} canManage={canManage} onCreate={(name) => qualityPlasticReasonService.create(name).then(() => load())} onRename={(id, name) => qualityPlasticReasonService.rename(id, name).then(() => load())} onRemove={(id) => qualityPlasticReasonService.remove(id).then(() => load())} onSetActive={(id, isActive) => qualityPlasticReasonService.setActive(id, isActive).then(() => load())} />
    </QmsPage>
  );
};

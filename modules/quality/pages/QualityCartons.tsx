import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { LoaderCircle, Pencil, Trash2 } from 'lucide-react';
import { usePermission } from '@/utils/permissions';
import { QualityNameCatalog } from '../components/QualityNameCatalog';
import { cartonRowsFromSheet, parseIncomingDateRange, sortIncomingByDate, summarizeCartons } from '../domain/incomingReceipt';
import { monthBounds } from '../domain/qualityAnalytics';
import { localDateIso } from '../domain/time';
import type { QualityCartonReceipt, QualityNamedReason } from '../model';
import { QmsPage } from '../qms/QmsChrome';
import { qualityCartonSupplierService } from '../services/qualityCatalogService';
import { qualityUserMessage } from '../services/qualityGateway';
import { qualityCartonService } from '../services/qualityIncomingService';

const empty = {
  supplier: '',
  shipmentNumber: '',
  totalQuantity: 0,
  deliveryNoteNumber: '',
  totalItems: 0,
  acceptedItems: 0,
  rejectedItems: 0,
  rejectedItemCode: '',
  notes: '',
};

export const QualityCartons: React.FC = () => {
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
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<QualityCartonReceipt[]>([]);
  const [suppliers, setSuppliers] = useState<QualityNamedReason[]>([]);
  const [form, setForm] = useState({ ...empty, receivedDate: today });
  const [editingId, setEditingId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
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

  const load = async (range = appliedRange) => {
    setLoading(true);
    try {
      const [receipts, names] = await Promise.all([
        range ? qualityCartonService.listRange(range.from, range.to) : qualityCartonService.listAll(),
        qualityCartonSupplierService.list(),
      ]);
      setRows(receipts);
      setSuppliers(names);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر التحميل'))); }, [appliedRange]);
  useEffect(() => { setSelectedIds([]); }, [appliedRange, supplierFilter, query]);

  const setField = (field: keyof typeof form, value: string | number) => setForm((current) => ({ ...current, [field]: value }));
  const visible = rows.filter((row) => {
    if (supplierFilter && row.supplier !== supplierFilter) return false;
    const text = query.trim();
    if (!text) return true;
    return `${row.supplier} ${row.shipmentNumber} ${row.deliveryNoteNumber} ${row.rejectedItemCode} ${row.notes}`.includes(text);
  });
  const summary = summarizeCartons(visible);
  const sortedVisible = sortIncomingByDate(visible, dateOrder);
  const visibleIds = sortedVisible.map((row) => row.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
  const toggleVisibleSelection = (checked: boolean) => {
    setSelectedIds((current) => checked
      ? [...new Set([...current, ...visibleIds])]
      : current.filter((id) => !visibleIds.includes(id)));
  };
  const toggleRowSelection = (id: string, checked: boolean) => {
    setSelectedIds((current) => checked
      ? [...new Set([...current, id])]
      : current.filter((selectedId) => selectedId !== id));
  };

  const openEdit = (row: QualityCartonReceipt) => {
    setEditingId(row.id);
    setForm({
      supplier: row.supplier,
      receivedDate: row.receivedDate,
      shipmentNumber: row.shipmentNumber,
      totalQuantity: row.totalQuantity,
      deliveryNoteNumber: row.deliveryNoteNumber,
      totalItems: row.totalItems,
      acceptedItems: row.acceptedItems,
      rejectedItems: row.rejectedItems,
      rejectedItemCode: row.rejectedItemCode,
      notes: row.notes,
    });
    window.requestAnimationFrame(() => {
      document.getElementById('carton-receipt-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const removeReceipt = async (id: string) => {
    if (!window.confirm('هل تريد حذف إذن التسليم المحدد؟ لا يمكن التراجع عن هذا الإجراء.')) return;
    setSaving(true);
    try {
      await qualityCartonService.remove(id);
      setSelectedIds((current) => current.filter((selectedId) => selectedId !== id));
      toast.success('تم حذف إذن التسليم');
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حذف إذن التسليم'));
    } finally {
      setSaving(false);
    }
  };

  const removeSelected = async () => {
    const ids = visibleIds.filter((id) => selectedIds.includes(id));
    if (ids.length === 0 || !window.confirm(`هل تريد حذف ${ids.length} إذن تسليم محدد؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    setSaving(true);
    try {
      const count = await qualityCartonService.removeMany(ids);
      setSelectedIds([]);
      toast.success(`تم حذف ${count} إذن تسليم`);
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حذف أذون التسليم المحددة'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <QmsPage title="وارد الكراتين" subtitle="إذن التسليم لا يتكرر لنفس المورد والتاريخ. أول استلام لشحنة في اليوم يُحسب شحنة واحدة، والتكرار داخل نفس الشحنة لا يُضاعف العدد.">
      <div className="qms-carton-toolbar">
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
        <label><span className="qms-label">بحث</span><input className="qms-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="شحنة أو إذن أو كود أو ملاحظة" /></label>
        <label><span className="qms-label">الشركة</span>
          <select className="qms-input" value={supplierFilter} onChange={(event) => setSupplierFilter(event.target.value)}>
            <option value="">كل الشركات</option>
            {suppliers.map((supplier) => <option key={supplier.id} value={supplier.name}>{supplier.name}</option>)}
          </select>
        </label>
        <label><span className="qms-label">ترتيب التاريخ</span>
          <select className="qms-input" value={dateOrder} onChange={(event) => setDateOrder(event.target.value === 'asc' ? 'asc' : 'desc')}>
            <option value="desc">الأحدث أولاً</option>
            <option value="asc">الأقدم أولاً</option>
          </select>
        </label>
        <label className="qms-incoming-import">
          <span className="qms-label">استيراد إكسل</span>
          <input
            className="qms-input"
            type="file"
            accept=".xlsx,.xls"
            disabled={!canManage || importing}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              if (file.size > 5_000_000) { toast.error('حجم الملف أكبر من 5 ميغابايت'); return; }
              setImporting(true);
              void file.arrayBuffer().then(async (buffer) => {
                const book = XLSX.read(buffer, { type: 'array', cellDates: false });
                const sheet = book.Sheets[book.SheetNames[0]];
                const parsed = cartonRowsFromSheet(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' }));
                const first = parsed[0];
                if (!first) throw new Error('لم يتم العثور على سجلات صالحة للاستيراد');
                const importedRange = parsed.slice(1).reduce((range, row) => ({
                  from: row.receivedDate < range.from ? row.receivedDate : range.from,
                  to: row.receivedDate > range.to ? row.receivedDate : range.to,
                }), { from: first.receivedDate, to: first.receivedDate });
                const rangeChanged = !appliedRange || importedRange.from !== appliedRange.from || importedRange.to !== appliedRange.to;
                const selectImportedRange = () => {
                  setDateFrom(importedRange.from);
                  setDateTo(importedRange.to);
                  setSelectedMonth('');
                  setSupplierFilter('');
                  setQuery('');
                  updateAppliedRange(importedRange);
                };
                let count: number;
                try {
                  count = await qualityCartonService.importRows(parsed);
                } catch (error) {
                  selectImportedRange();
                  if (!rangeChanged) {
                    await load(importedRange).catch((loadError: unknown) => {
                      toast.error(qualityUserMessage(loadError, 'تعذر تحديث السجلات المعروضة'));
                    });
                  }
                  throw error;
                }
                selectImportedRange();
                toast.success(`تم استيراد ${count} إذن تسليم وتحديث قائمة الموردين`);
                if (!rangeChanged) {
                  await load(importedRange).catch((error: unknown) => {
                    toast.error(qualityUserMessage(error, 'تم الاستيراد لكن تعذر تحديث السجلات المعروضة'));
                  });
                }
              }).catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر الاستيراد')))
                .finally(() => setImporting(false));
            }}
          />
          {importing ? <span className="qms-import-status" role="status"><LoaderCircle size={16} aria-hidden="true" /> جارٍ استيراد البيانات...</span> : null}
        </label>
      </div>
      {(dateFrom || dateTo) && !dateRangeValid ? <p className="qms-error" role="alert">أدخل تاريخ البداية والنهاية، ويجب ألا يكون تاريخ البداية بعد تاريخ النهاية.</p> : null}
      <div className="qms-row qms-incoming-range-actions">
        <small className="qms-muted">الفترة المعروضة: {appliedRange ? `${appliedRange.from} — ${appliedRange.to}` : 'كل الأيام'}</small>
        <div className="qms-row">
          <button type="button" className="qms-btn" disabled={(!appliedRange && !dateFrom && !dateTo) || loading} onClick={() => {
            setSelectedIds([]);
            updateAppliedRange(null);
          }}>عرض كل الأيام</button>
          <button type="button" className="qms-btn qms-btn-primary" disabled={!dateRangeChanged || loading} onClick={() => {
            setSelectedIds([]);
            updateAppliedRange({ from: dateFrom, to: dateTo });
          }}>تطبيق الفترة</button>
        </div>
      </div>
      <section id="carton-receipt-form" className="qms-card qms-carton-form-card">
        <div className="qms-carton-form-grid">
          <label><span className="qms-label">المورد</span>
            <select className="qms-input" value={form.supplier} onChange={(event) => setField('supplier', event.target.value)}>
              <option value="">اختر الشركة</option>
              {suppliers.map((supplier) => <option key={supplier.id} value={supplier.name}>{supplier.name}</option>)}
            </select>
          </label>
          <label><span className="qms-label">تاريخ الاستلام</span><input className="qms-input" type="date" value={form.receivedDate} onChange={(event) => setField('receivedDate', event.target.value)} /></label>
          <label><span className="qms-label">رقم الشحنة</span><input className="qms-input" maxLength={80} value={form.shipmentNumber} onChange={(event) => setField('shipmentNumber', event.target.value)} /></label>
          <label><span className="qms-label">إجمالي الكمية</span><input className="qms-input" type="number" min={0} value={form.totalQuantity} onChange={(event) => setField('totalQuantity', Number(event.target.value))} /></label>
          <label><span className="qms-label">رقم إذن التسليم</span><input className="qms-input" maxLength={80} value={form.deliveryNoteNumber} onChange={(event) => setField('deliveryNoteNumber', event.target.value)} /></label>
          <label><span className="qms-label">إجمالي الأصناف</span><input className="qms-input" type="number" min={0} value={form.totalItems} onChange={(event) => setField('totalItems', Number(event.target.value))} /></label>
          <label><span className="qms-label">المقبول</span><input className="qms-input" type="number" min={0} value={form.acceptedItems} onChange={(event) => setField('acceptedItems', Number(event.target.value))} /></label>
          <label><span className="qms-label">المرفوض</span><input className="qms-input" type="number" min={0} value={form.rejectedItems} onChange={(event) => setField('rejectedItems', Number(event.target.value))} /></label>
          <label><span className="qms-label">كود الصنف المرفوض</span><input className="qms-input" maxLength={80} value={form.rejectedItemCode} onChange={(event) => setField('rejectedItemCode', event.target.value)} /></label>
          <label><span className="qms-label">ملاحظات</span><input className="qms-input" maxLength={1000} value={form.notes} onChange={(event) => setField('notes', event.target.value)} /></label>
          <button type="button" className="qms-btn qms-btn-primary" disabled={saving || !canManage} onClick={() => {
            setSaving(true);
            void qualityCartonService.save({ ...form, id: editingId || undefined })
              .then(async () => { toast.success('تم حفظ وارد الكراتين'); setForm({ ...empty, receivedDate: localDateIso() }); setEditingId(''); await load(); })
              .catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر الحفظ')))
              .finally(() => setSaving(false));
          }}>{editingId ? 'حفظ التعديل' : 'حفظ'}</button>
          {editingId ? <button type="button" className="qms-btn qms-btn-ghost" onClick={() => { setEditingId(''); setForm({ ...empty, receivedDate: localDateIso() }); }}>إلغاء التعديل</button> : null}
        </div>
      </section>
      <div className="qms-kpis qms-carton-kpis">
        <div className="qms-card qms-kpi"><span>أذون التسليم</span><strong>{summary.records}</strong></div>
        <div className="qms-card qms-kpi"><span>الشحنات</span><strong>{summary.shipments}</strong></div>
        <div className="qms-card qms-kpi"><span>الكمية</span><strong>{summary.quantity}</strong></div>
        <div className="qms-card qms-kpi"><span>المقبول</span><strong>{summary.accepted}</strong></div>
        <div className="qms-card qms-kpi"><span>المرفوض</span><strong>{summary.rejected}</strong></div>
      </div>
      <section className="qms-card qms-carton-analysis">
        <h2 className="qms-carton-section-title">تحليل الاستلام حسب الشركة</h2>
        {summary.suppliers.length === 0 ? <p>لا يوجد وارد في هذه الفترة.</p> : (
          <div className="qms-table-wrap qms-carton-table-wrap" aria-busy={loading || importing}>
            <table className="qms-table qms-incoming-table qms-carton-analysis-table">
              <thead><tr><th>الشركة</th><th>أذون التسليم</th><th>الشحنات</th><th>الكمية</th><th>المقبول</th><th>المرفوض</th></tr></thead>
              <tbody>{summary.suppliers.map((row) => <tr key={row.supplier}><td>{row.supplier}</td><td>{row.records}</td><td>{row.shipments}</td><td>{row.quantity}</td><td>{row.accepted}</td><td>{row.rejected}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </section>
      <section className="qms-card qms-carton-records">
        <div className="qms-carton-records-heading">
          <h2 className="qms-carton-section-title">أذون التسليم</h2>
          {canDelete && selectedIds.length > 0 ? (
            <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger" disabled={saving} onClick={() => void removeSelected()}>
              <Trash2 size={16} aria-hidden="true" />حذف المحدد ({selectedIds.length})
            </button>
          ) : null}
        </div>
        <div className="qms-table-wrap qms-carton-table-wrap">
          <table className="qms-table qms-incoming-table qms-carton-receipts-table">
            <thead><tr>
              {canDelete ? <th><input type="checkbox" checked={allVisibleSelected} disabled={saving || visible.length === 0} aria-label="تحديد كل أذون التسليم الظاهرة" onChange={(event) => toggleVisibleSelection(event.currentTarget.checked)} /></th> : null}
              <th>التاريخ</th><th>المورد</th><th>الشحنة</th><th>عدد الشحنات</th><th>الكمية</th><th>إذن التسليم</th><th>المقبول</th><th>المرفوض</th><th>الإجراءات</th>
            </tr></thead>
            <tbody>
              {sortedVisible.map((row) => (
                <tr key={row.id}>
                  {canDelete ? <td><input type="checkbox" checked={selectedIds.includes(row.id)} disabled={saving} aria-label={`تحديد إذن التسليم ${row.deliveryNoteNumber || row.id}`} onChange={(event) => toggleRowSelection(row.id, event.currentTarget.checked)} /></td> : null}
                  <td>{row.receivedDate}</td><td>{row.supplier}</td><td>{row.shipmentNumber || '—'}</td><td>{row.shipmentCount}</td><td>{row.totalQuantity}</td><td>{row.deliveryNoteNumber || '—'}</td><td>{row.acceptedItems}</td><td>{row.rejectedItems}</td>
                  <td>
                    <div className="qms-incoming-row-actions">
                      {canManage ? <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" aria-label={`تعديل إذن التسليم ${row.deliveryNoteNumber || row.id}`} title="تعديل" disabled={saving} onClick={() => openEdit(row)}><Pencil size={16} aria-hidden="true" /><span>تعديل</span></button> : null}
                      {canDelete ? <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger qms-incoming-row-action" aria-label={`حذف إذن التسليم ${row.deliveryNoteNumber || row.id}`} title="حذف" disabled={saving} onClick={() => void removeReceipt(row.id)}><Trash2 size={16} aria-hidden="true" /><span>حذف</span></button> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading ? <p className="qms-muted" role="status">جارٍ تحميل السجلات...</p> : visible.length === 0 ? <p>لا يوجد وارد كراتين في هذا النطاق.</p> : null}
      </section>
      <QualityNameCatalog
        title="موردو الكراتين"
        placeholder="اسم المورد"
        emptyLabel="لا يوجد موردون محفوظون بعد."
        maxLength={150}
        names={suppliers}
        canManage={canManage}
        className="qms-carton-supplier-catalog"
        onCreate={(name) => qualityCartonSupplierService.create(name).then(() => load())}
        onRename={(id, name) => qualityCartonSupplierService.rename(id, name).then(() => load())}
        onRemove={(id) => qualityCartonSupplierService.remove(id).then(() => load())}
        onRemoveMany={(ids) => qualityCartonSupplierService.removeMany(ids).then(() => load()).then(() => undefined)}
      />
    </QmsPage>
  );
};

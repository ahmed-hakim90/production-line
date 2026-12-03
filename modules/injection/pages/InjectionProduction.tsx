import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { usePermission } from '@/utils/permissions';
import { QmsPage } from '@/modules/quality/qms/QmsChrome';
import { localDateIso } from '@/modules/quality/domain/time';
import type { QualityInjectionMachine, QualityNamedReason } from '@/modules/quality/model';
import { qualityInjectionService } from '@/modules/quality/services/qualityIncomingService';
import { injectionService, injectionUserMessage } from '../services/injectionService';
import type { InjectionProductionInput, InjectionProductionRecord, InjectionShiftOption } from '../model';

const emptyForm = (date: string): InjectionProductionInput => ({
  machineId: '',
  itemId: '',
  date,
  shift: '',
  totalQuantity: Number.NaN,
  notes: '',
});

export const InjectionProduction: React.FC = () => {
  const { can } = usePermission();
  const today = localDateIso();
  const [records, setRecords] = useState<InjectionProductionRecord[]>([]);
  const [machines, setMachines] = useState<QualityInjectionMachine[]>([]);
  const [items, setItems] = useState<QualityNamedReason[]>([]);
  const [shifts, setShifts] = useState<InjectionShiftOption[]>([]);
  const [form, setForm] = useState<InjectionProductionInput>(() => emptyForm(today));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState('');
  const canCreate = can('injection.production.create');
  const canEdit = can('injection.production.edit');
  const canDelete = can('injection.production.delete');
  const activeMachines = useMemo(() => machines.filter((machine) => machine.isActive !== false), [machines]);
  const activeItems = useMemo(() => items.filter((item) => item.isActive !== false), [items]);
  const activeShifts = useMemo(() => shifts.filter((shift) => shift.isActive), [shifts]);
  const machineOptions = useMemo(() => {
    const selected = machines.find((machine) => machine.id === form.machineId);
    return selected && selected.isActive === false && !activeMachines.some((machine) => machine.id === selected.id)
      ? [...activeMachines, selected]
      : activeMachines;
  }, [machines, activeMachines, form.machineId]);
  const itemOptions = useMemo(() => {
    const selected = items.find((item) => item.id === form.itemId);
    return selected && selected.isActive === false && !activeItems.some((item) => item.id === selected.id)
      ? [...activeItems, selected]
      : activeItems;
  }, [items, activeItems, form.itemId]);
  const editing = Boolean(form.id);

  const load = async () => {
    setPageError('');
    setLoading(true);
    try {
      const [nextRecords, nextMachines, nextItems, nextShifts] = await Promise.all([
        injectionService.listProductionRecords(),
        qualityInjectionService.listMachines(true),
        qualityInjectionService.listItems(),
        injectionService.listShifts(),
      ]);
      setRecords(nextRecords);
      setMachines(nextMachines);
      setItems(nextItems);
      setShifts(nextShifts);
      setForm((current) => current.shift
        ? current
        : { ...current, shift: nextShifts.find((shift) => shift.isActive)?.name || '' });
    } catch (error) {
      const message = injectionUserMessage(error, 'تعذر تحميل بيانات قسم الحقن.');
      setPageError(message);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load().catch((error: unknown) => toast.error(injectionUserMessage(error, 'تعذر تحميل بيانات قسم الحقن.')));
  }, []);

  const reset = () => setForm({ ...emptyForm(today), shift: activeShifts[0]?.name || '' });

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await injectionService.saveProductionRecord(form);
      toast.success(editing ? 'تم تعديل سجل الإنتاج.' : 'تم تسجيل الإنتاج كسجل مستقل.');
      reset();
      await load();
    } catch (error) {
      toast.error(injectionUserMessage(error, 'تعذر حفظ سجل الإنتاج.'));
    } finally {
      setSaving(false);
    }
  };

  const edit = (record: InjectionProductionRecord) => {
    setForm({
      id: record.id,
      machineId: record.machineId,
      itemId: record.itemId,
      date: record.date,
      shift: record.shift,
      totalQuantity: record.totalQuantity,
      notes: record.notes,
    });
  };

  const remove = async (record: InjectionProductionRecord) => {
    if (!window.confirm(`حذف سجل ${record.machineName} للصنف ${record.itemName} بتاريخ ${record.date}؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    try {
      await injectionService.removeProductionRecord(record.id);
      setRecords((current) => current.filter((item) => item.id !== record.id));
      if (form.id === record.id) reset();
      toast.success('تم حذف سجل الإنتاج.');
    } catch (error) {
      toast.error(injectionUserMessage(error, 'تعذر حذف سجل الإنتاج.'));
    }
  };

  const total = records.reduce((sum, record) => sum + record.totalQuantity, 0);

  return (
    <QmsPage title="إنتاج الحقن" subtitle="سجّل إنتاج كل ماكينة وصنف ووردية. كل عملية حفظ تنشئ سجلًا مستقلًا.">
      {pageError ? (
        <div className="qms-card" role="alert">
          <p className="qms-error">{pageError}</p>
          <button type="button" className="qms-btn qms-btn-ghost" onClick={() => void load().catch(() => undefined)}>إعادة المحاولة</button>
        </div>
      ) : null}
      <section className="qms-card">
        <h2 className="qms-name-catalog-title">{editing ? 'تعديل سجل الإنتاج' : 'تسجيل إنتاج'}</h2>
        <form onSubmit={(event) => void save(event)}>
          <div className="qms-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
            <label>
              <span className="qms-label">ماكينة الحقن</span>
              <select className="qms-input" value={form.machineId} onChange={(event) => setForm((current) => ({ ...current, machineId: event.target.value }))} required disabled={!canCreate && !editing}>
                <option value="">اختر الماكينة</option>
                {machineOptions.map((machine) => <option key={machine.id} value={machine.id}>{machine.name}{machine.isActive === false ? ' (سجل سابق)' : ''}</option>)}
              </select>
            </label>
            <label>
              <span className="qms-label">الصنف</span>
              <select className="qms-input" value={form.itemId} onChange={(event) => setForm((current) => ({ ...current, itemId: event.target.value }))} required disabled={!canCreate && !editing}>
                <option value="">اختر الصنف</option>
                {itemOptions.map((item) => <option key={item.id} value={item.id}>{item.name}{item.isActive === false ? ' (سجل سابق)' : ''}</option>)}
              </select>
            </label>
            <label>
              <span className="qms-label">التاريخ</span>
              <input className="qms-input" type="date" value={form.date} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} required disabled={!canCreate && !editing} />
            </label>
            <label>
              <span className="qms-label">الوردية</span>
              <select className="qms-input" value={form.shift} onChange={(event) => setForm((current) => ({ ...current, shift: event.target.value }))} required disabled={!canCreate && !editing}>
                <option value="">اختر الوردية</option>
                {activeShifts.map((shift) => <option key={shift.id} value={shift.name}>{shift.name}</option>)}
                {editing && form.shift && !activeShifts.some((shift) => shift.name === form.shift) ? <option value={form.shift}>{form.shift} (سجل سابق)</option> : null}
              </select>
            </label>
            <label>
              <span className="qms-label">إجمالي الإنتاج</span>
              <input className="qms-input" type="number" min="0" step="1" value={Number.isFinite(form.totalQuantity) ? form.totalQuantity : ''} onChange={(event) => setForm((current) => ({ ...current, totalQuantity: event.target.value === '' ? Number.NaN : Number(event.target.value) }))} required disabled={!canCreate && !editing} />
            </label>
            <label>
              <span className="qms-label">ملاحظات</span>
              <input className="qms-input" maxLength={1000} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} disabled={!canCreate && !editing} />
            </label>
          </div>
          <div className="qms-row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            {editing ? <button type="button" className="qms-btn qms-btn-ghost" onClick={reset} disabled={saving}><X size={16} aria-hidden="true" />إلغاء التعديل</button> : null}
            <button type="submit" className="qms-btn qms-btn-primary" disabled={saving || loading || (editing ? !canEdit : !canCreate) || machineOptions.length === 0 || itemOptions.length === 0 || activeShifts.length === 0}>
              {editing ? <Pencil size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
              {saving ? 'جارٍ الحفظ…' : editing ? 'حفظ التعديل' : 'تسجيل الإنتاج'}
            </button>
          </div>
          {(activeMachines.length === 0 || activeItems.length === 0 || activeShifts.length === 0) ? (
            <p className="qms-muted">أكمل إعداد الماكينات والأصناف والورديات أولًا من إعدادات الحقن.</p>
          ) : null}
        </form>
      </section>

      <section className="qms-card" style={{ marginTop: 12 }}>
        <div className="qms-row" style={{ justifyContent: 'space-between' }}>
          <h2 className="qms-name-catalog-title">سجلات الإنتاج</h2>
          <span className="qms-muted">{records.length} سجل · إجمالي {total.toLocaleString('ar-EG')}</span>
        </div>
        {loading ? <p className="qms-muted">جارٍ تحميل السجلات…</p> : records.length === 0 ? <p className="qms-muted">لا توجد سجلات إنتاج حتى الآن.</p> : (
          <div className="qms-table-wrap">
            <table className="qms-table">
              <thead><tr><th>التاريخ</th><th>الماكينة</th><th>الصنف</th><th>الوردية</th><th>الإنتاج</th><th>ملاحظات</th><th>إجراءات</th></tr></thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.id}>
                    <td>{record.date}</td>
                    <td>{record.machineName}</td>
                    <td>{record.itemName}</td>
                    <td>{record.shift}</td>
                    <td>{record.totalQuantity.toLocaleString('ar-EG')}</td>
                    <td>{record.notes || '—'}</td>
                    <td>
                      <div className="qms-row">
                        {canEdit ? <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" aria-label={`تعديل سجل ${record.machineName} بتاريخ ${record.date}`} onClick={() => edit(record)}><Pencil size={16} aria-hidden="true" />تعديل</button> : null}
                        {canDelete ? <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger qms-incoming-row-action" aria-label={`حذف سجل ${record.machineName} بتاريخ ${record.date}`} onClick={() => void remove(record)}><Trash2 size={16} aria-hidden="true" />حذف</button> : null}
                        {!canEdit && !canDelete ? <span className="qms-muted">—</span> : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </QmsPage>
  );
};

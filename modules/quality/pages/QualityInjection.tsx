import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { Check, Pencil, Power, Trash2 } from 'lucide-react';
import { usePermission } from '@/utils/permissions';
import { monthBounds } from '../domain/qualityAnalytics';
import { injectionRowsFromSheet, parseIncomingDateRange, type InjectionQualityInput } from '../domain/incomingReceipt';
import { localDateIso } from '../domain/time';
import type { QualityInjectionMachine, QualityInjectionRecord, QualityNamedReason } from '../model';
import { QmsPage } from '../qms/QmsChrome';
import { qualityUserMessage } from '../services/qualityGateway';
import { qualityInjectionService } from '../services/qualityIncomingService';
import { qualityInjectionItemService } from '../services/qualityCatalogService';
import { QualityNameCatalog } from '../components/QualityNameCatalog';
import { filterInjectionRecordsByCriteria, type InjectionQuantityFilter, type InjectionShiftFilter } from '../domain/injectionRange';
import { injectionService } from '@/modules/injection/services/injectionService';
import type { InjectionShiftOption } from '@/modules/injection/model';
import { lookupAqlPlan, type AqlPlanRange } from '../domain/aql';

const emptyRecord = {
  machineNumber: '',
  itemName: '',
  shift: '',
  totalQuantity: 0,
  acceptedQuantity: 0,
  rejectedQuantity: 0,
  notes: '',
};

export const QualityInjection: React.FC = () => {
  const { can } = usePermission();
  const [searchParams, setSearchParams] = useSearchParams();
  const today = localDateIso();
  const initialRange = parseIncomingDateRange(searchParams.get('from'), searchParams.get('to'));
  const [dateFrom, setDateFrom] = useState(initialRange?.from || '');
  const [dateTo, setDateTo] = useState(initialRange?.to || '');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [appliedRange, setAppliedRange] = useState(initialRange);
  const [query, setQuery] = useState('');
  const [shiftFilter, setShiftFilter] = useState<InjectionShiftFilter>('all');
  const [quantityFilter, setQuantityFilter] = useState<InjectionQuantityFilter>('all');
  const [rows, setRows] = useState<QualityInjectionRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [indexFallback, setIndexFallback] = useState(false);
  const [machines, setMachines] = useState<QualityInjectionMachine[]>([]);
  const [items, setItems] = useState<QualityNamedReason[]>([]);
  const [shifts, setShifts] = useState<InjectionShiftOption[]>([]);
  const [aqlPlans, setAqlPlans] = useState<AqlPlanRange[]>([]);
  const [selectedMachineIds, setSelectedMachineIds] = useState<string[]>([]);
  const [editingMachineId, setEditingMachineId] = useState('');
  const [editingMachineName, setEditingMachineName] = useState('');
  const [form, setForm] = useState<InjectionQualityInput>({ ...emptyRecord, date: today });
  const [editingId, setEditingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsReady, setOptionsReady] = useState(false);
  const [optionsError, setOptionsError] = useState('');
  const [machineDraft, setMachineDraft] = useState('');
  const [machineSaving, setMachineSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [loadError, setLoadError] = useState('');
  const canManage = can('quality.incoming.manage');
  const canDelete = can('quality.records.delete');
  const dateRangeValid = Boolean(dateFrom && dateTo && dateFrom <= dateTo);
  const dateRangeChanged = dateRangeValid
    && (!appliedRange || dateFrom !== appliedRange.from || dateTo !== appliedRange.to);
  const quantityMismatch = form.totalQuantity !== form.acceptedQuantity + form.rejectedQuantity;
  const activeMachines = machines.filter((machine) => machine.isActive !== false);
  const activeItems = items.filter((item) => item.isActive !== false);
  const editingRow = editingId ? rows.find((row) => row.id === editingId) : undefined;
  const activeShifts = shifts.filter((shift) => shift.isActive).map((shift) => shift.name);
  const editingLegacyShift = editingRow !== undefined && !activeShifts.includes(editingRow.shift);
  const selectedInactiveMachine = editingRow?.machineNumber === form.machineNumber
    && !activeMachines.some((machine) => machine.name === form.machineNumber);
  const selectedInactiveItem = editingRow?.itemName === form.itemName
    && !activeItems.some((item) => item.name === form.itemName);
  const machineValid = activeMachines.some((machine) => machine.name === form.machineNumber) || selectedInactiveMachine;
  const itemValid = activeItems.some((item) => item.name === form.itemName) || selectedInactiveItem;
  const shiftValid = activeShifts.includes(form.shift) || (editingLegacyShift && form.shift === editingRow?.shift);
  const filterShifts = [...new Set([...shifts.map((shift) => shift.name), ...rows.map((row) => row.shift.trim())])];
  const suggestedAqlPlan = form.totalQuantity > 0 ? lookupAqlPlan(form.totalQuantity, aqlPlans) : null;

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
    setLoadError('');
    setIndexFallback(false);
    setLoading(true);
    try {
      const result = range
        ? await qualityInjectionService.listRange(range.from, range.to)
        : await qualityInjectionService.listAll();
      setRows(result.records);
      setIndexFallback(result.usedFallback);
    } catch (error) {
      setLoadError(qualityUserMessage(error, 'تعذر تحميل سجلات متابعة جودة قسم الحقن.'));
      throw error;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تحميل سجلات الحقن.')));
  }, [appliedRange]);

  const loadOptions = async () => {
    setOptionsLoading(true);
    setOptionsReady(false);
    setOptionsError('');
    try {
      if (canManage) await qualityInjectionService.ensureDefaultItems();
      const [nextMachines, nextItems, nextShifts, nextAqlPlans] = await Promise.all([
        qualityInjectionService.listMachines(true),
        qualityInjectionService.listItems(),
        injectionService.listShifts(),
        injectionService.listAqlPlans(),
      ]);
      setMachines(nextMachines);
      setItems(nextItems);
      setShifts(nextShifts);
      setAqlPlans(nextAqlPlans);
      setOptionsReady(true);
    } catch (error) {
      setOptionsError(qualityUserMessage(error, 'تعذر تحميل قوائم الماكينات والورديات.'));
      throw error;
    } finally {
      setOptionsLoading(false);
    }
  };

  useEffect(() => {
    void loadOptions().catch(() => undefined);
  }, []);

  const resetForm = () => {
    setEditingId('');
    setForm({ ...emptyRecord, date: today });
  };

  const visibleRows = useMemo(() => {
    const text = query.trim().toLocaleLowerCase();
    return filterInjectionRecordsByCriteria(rows, shiftFilter, quantityFilter)
      .filter((row) => !text || `${row.machineNumber} ${row.itemName} ${row.shift} ${row.notes}`.toLocaleLowerCase().includes(text))
      .sort((left, right) => right.date.localeCompare(left.date) || left.machineNumber.localeCompare(right.machineNumber, 'ar', { numeric: true }));
  }, [rows, query, shiftFilter, quantityFilter]);
  const summary = visibleRows.reduce((totals, row) => ({
    records: totals.records + 1,
    total: totals.total + row.totalQuantity,
    accepted: totals.accepted + row.acceptedQuantity,
    rejected: totals.rejected + row.rejectedQuantity,
  }), { records: 0, total: 0, accepted: 0, rejected: 0 });
  const selectedVisibleRows = visibleRows.filter((row) => selectedIds.includes(row.id));
  const allVisibleSelected = visibleRows.length > 0 && selectedVisibleRows.length === visibleRows.length;

  const toggleVisibleSelection = () => {
    const visibleIds = new Set(visibleRows.map((row) => row.id));
    if (allVisibleSelected) {
      setSelectedIds((current) => current.filter((id) => !visibleIds.has(id)));
      return;
    }
    const next = [...new Set([...selectedIds, ...visibleIds])];
    if (next.length > 400) {
      toast.error('يمكن تحديد 400 سجل كحد أقصى للحذف في المرة الواحدة.');
      return;
    }
    setSelectedIds(next);
  };

  const deleteOne = async (row: QualityInjectionRecord) => {
    if (!window.confirm(`حذف سجل الماكينة «${row.machineNumber}» للصنف «${row.itemName}» بتاريخ ${row.date}؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    setDeleting(true);
    try {
      await qualityInjectionService.remove(row.id);
      setRows((current) => current.filter((item) => item.id !== row.id));
      setSelectedIds((current) => current.filter((id) => id !== row.id));
      if (editingId === row.id) resetForm();
      toast.success('تم حذف سجل متابعة الحقن.');
      try {
        await load();
      } catch {
        toast.error('تم الحذف، لكن تعذر تحديث القائمة. حدّث الصفحة للتحقق.');
      }
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حذف سجل الحقن.'));
    } finally {
      setDeleting(false);
    }
  };

  const deleteSelected = async () => {
    const ids = selectedVisibleRows.map((row) => row.id);
    if (ids.length === 0) return;
    if (!window.confirm(`حذف ${ids.length} سجلًا محددًا؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    setDeleting(true);
    try {
      const count = await qualityInjectionService.removeMany(ids);
      setRows((current) => current.filter((row) => !ids.includes(row.id)));
      setSelectedIds([]);
      if (ids.includes(editingId)) resetForm();
      toast.success(`تم حذف ${count} سجل من متابعة الحقن.`);
      try {
        await load();
      } catch {
        toast.error('تم الحذف، لكن تعذر تحديث القائمة. حدّث الصفحة للتحقق.');
      }
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حذف السجلات المحددة.'));
    } finally {
      setDeleting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await qualityInjectionService.save({ ...form, id: editingId || undefined });
      toast.success(editingId ? 'تم حفظ تعديل سجل الحقن.' : 'تم تسجيل متابعة جودة الحقن.');
      resetForm();
      try {
        await load();
      } catch {
        toast.error('تم حفظ السجل، لكن تعذر تحديث القائمة. حدّث الصفحة للتحقق من ظهوره.');
      }
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ سجل الحقن.'));
    } finally {
      setSaving(false);
    }
  };

  const saveMachineNumber = async () => {
    setMachineSaving(true);
    try {
      await qualityInjectionService.saveMachineNumber(machineDraft);
      const savedMachine = machineDraft.trim().replace(/\s+/g, ' ');
      setMachineDraft('');
      setForm((current) => ({ ...current, machineNumber: savedMachine }));
      toast.success('تمت إضافة رقم الماكينة للقائمة.');
      try {
        await loadOptions();
      } catch {
        toast.error('تم حفظ رقم الماكينة، لكن تعذر تحديث القائمة. أعد تحميلها للتحقق.');
      }
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ رقم الماكينة.'));
    } finally {
      setMachineSaving(false);
    }
  };

  const toggleMachine = async (machine: QualityInjectionMachine) => {
    try {
      await qualityInjectionService.setMachineActive(machine, machine.isActive === false);
      toast.success(machine.isActive === false ? 'تم تفعيل رقم الماكينة.' : 'تم إيقاف رقم الماكينة.');
      try {
        await loadOptions();
      } catch {
        toast.error('تم تحديث الرقم، لكن تعذر تحديث القائمة. أعد تحميلها للتحقق.');
      }
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر تحديث رقم الماكينة.'));
    }
  };

  const importFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5_000_000) {
      toast.error('حجم الملف أكبر من 5 ميغابايت.');
      return;
    }
    setSaving(true);
    void file.arrayBuffer()
      .then(async (buffer) => {
        const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
        const firstSheetName = workbook.SheetNames[0];
        const sheet = firstSheetName ? workbook.Sheets[firstSheetName] : undefined;
        if (!sheet) throw new Error('ملف Excel لا يحتوي على ورقة بيانات.');
        const parsed = injectionRowsFromSheet(
          XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' }),
          { allowedShifts: activeShifts },
        );
        const count = await qualityInjectionService.importRows(parsed);
        toast.success(`تم استيراد ${count} سجل من متابعة جودة الحقن.`);
        try {
          await load();
        } catch {
          toast.error('تم استيراد السجلات، لكن تعذر تحديث القائمة. حدّث الصفحة للتحقق منها.');
        }
      })
      .catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر استيراد ملف Excel.')))
      .finally(() => setSaving(false));
  };

  const startEditing = (row: QualityInjectionRecord) => {
    setEditingId(row.id);
    setForm({
      machineNumber: row.machineNumber,
      itemName: row.itemName,
      date: row.date,
      shift: row.shift,
      totalQuantity: row.totalQuantity,
      acceptedQuantity: row.acceptedQuantity,
      rejectedQuantity: row.rejectedQuantity,
      notes: row.notes,
    });
  };

  return (
    <QmsPage
      title="وارد قسم الحقن"
      subtitle="سجّل وارد كل ماكينة وصنف حسب التاريخ والوردية، مع توزيع الإجمالي على المقبول والمرفوض."
    >
      <div className="qms-card" style={{ marginBottom: 12 }}>
        <div className="qms-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <label>
            <span className="qms-label">الشهر</span>
            <input
              className="qms-input"
              type="month"
              value={selectedMonth}
              onChange={(event) => {
                const month = event.target.value;
                setSelectedMonth(month);
                if (month) {
                  const range = monthBounds(month);
                  setDateFrom(range.from);
                  setDateTo(range.to);
                }
              }}
            />
          </label>
          <label>
            <span className="qms-label">من تاريخ</span>
            <input className="qms-input" type="date" value={dateFrom} onChange={(event) => { setSelectedMonth(''); setDateFrom(event.target.value); }} />
          </label>
          <label>
            <span className="qms-label">إلى تاريخ</span>
            <input className="qms-input" type="date" value={dateTo} onChange={(event) => { setSelectedMonth(''); setDateTo(event.target.value); }} />
          </label>
          <label>
            <span className="qms-label">الوردية</span>
            <select
              className="qms-input"
              value={shiftFilter}
              onChange={(event) => {
                setSelectedIds([]);
                setShiftFilter(event.target.value === 'all' || filterShifts.includes(event.target.value) ? event.target.value : 'all');
              }}
            >
              <option value="all">كل الورديات</option>
              {filterShifts.map((shift) => <option key={shift} value={shift}>{shift}</option>)}
            </select>
          </label>
          <label>
            <span className="qms-label">حالة الكميات</span>
            <select
              className="qms-input"
              value={quantityFilter}
              onChange={(event) => {
                setSelectedIds([]);
                const value = event.target.value;
                setQuantityFilter(
                  value === 'accepted' || value === 'rejected' || value === 'both' ? value : 'all',
                );
              }}
            >
              <option value="all">كل الحالات</option>
              <option value="accepted">يوجد كمية مقبولة</option>
              <option value="rejected">يوجد كمية مرفوضة</option>
              <option value="both">مقبول ومرفوض</option>
            </select>
          </label>
          <label>
            <span className="qms-label">بحث</span>
            <input
              className="qms-input"
              value={query}
              onChange={(event) => { setSelectedIds([]); setQuery(event.target.value); }}
              placeholder="رقم الماكينة أو الصنف أو الوردية"
            />
          </label>
          <label>
            <span className="qms-label">استيراد Excel</span>
            <input
              className="qms-input"
              type="file"
              accept=".xlsx,.xls"
              disabled={!canManage || saving}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                importFile(file);
              }}
            />
          </label>
        </div>
        {(dateFrom || dateTo) && !dateRangeValid ? <p className="qms-error" role="alert">أدخل تاريخ البداية والنهاية، ويجب ألا يكون تاريخ البداية بعد تاريخ النهاية.</p> : null}
        <div className="qms-row" style={{ justifyContent: 'space-between', marginTop: 10 }}>
          <small className="qms-muted">الفترة المعروضة: {appliedRange ? `${appliedRange.from} — ${appliedRange.to}` : 'كل الأيام'}</small>
          <div className="qms-row">
            <button
              type="button"
              className="qms-btn"
              disabled={(!appliedRange && !dateFrom && !dateTo) || loading}
              onClick={() => {
                setSelectedIds([]);
                updateAppliedRange(null);
              }}
            >
              عرض كل الأيام
            </button>
            <button
              type="button"
              className="qms-btn qms-btn-primary"
              disabled={!dateRangeChanged || loading}
              onClick={() => {
                setSelectedIds([]);
                updateAppliedRange({ from: dateFrom, to: dateTo });
              }}
            >
              تطبيق الفترة
            </button>
          </div>
        </div>
        <small className="qms-muted">الأعمدة المطلوبة للاستيراد: رقم الماكينة، اسم الصنف، التاريخ، الوردية، الإجمالي، المقبول، المرفوض، والملاحظات.</small>
      </div>

      {canManage ? (
        <>
          <details className="qms-card" style={{ marginBottom: 12 }}>
            <summary className="qms-label" style={{ cursor: 'pointer' }}>
              إدارة أرقام الماكينات ({activeMachines.length} نشطة) <span aria-hidden="true">▾</span>
            </summary>
            <div className="qms-row" style={{ marginTop: 10 }}>
              <label>
                <span className="qms-label">رقم ماكينة جديد</span>
                <input
                  className="qms-input"
                  maxLength={80}
                  value={machineDraft}
                  onChange={(event) => setMachineDraft(event.target.value)}
                  placeholder="مثال: 1"
                />
              </label>
              <button
                type="button"
                className="qms-btn qms-btn-primary"
                disabled={machineSaving || !machineDraft.trim()}
                onClick={() => void saveMachineNumber()}
              >
                {machineSaving ? 'جارٍ الحفظ…' : 'إضافة ماكينة'}
              </button>
            </div>
            {selectedMachineIds.length > 0 ? (
              <div className="qms-row" style={{ justifyContent: 'space-between', marginTop: 10 }}>
                <span className="qms-muted">تم تحديد {selectedMachineIds.length} رقم ماكينة</span>
                <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger" disabled={machineSaving} onClick={async () => {
                  if (!window.confirm(`حذف ${selectedMachineIds.length} رقم ماكينة محددًا؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
                  setMachineSaving(true);
                  try {
                    await qualityInjectionService.removeManyMachines(selectedMachineIds);
                    setSelectedMachineIds([]);
                    await loadOptions();
                    toast.success('تم حذف أرقام الماكينات المحددة.');
                  } catch (error) {
                    toast.error(qualityUserMessage(error, 'تعذر حذف أرقام الماكينات.'));
                  } finally {
                    setMachineSaving(false);
                  }
                }}><Trash2 size={16} aria-hidden="true" />حذف المحدد ({selectedMachineIds.length})</button>
              </div>
            ) : null}
            {optionsError ? (
              <div role="alert">
                <p className="qms-error">{optionsError}</p>
                <button type="button" className="qms-btn qms-btn-ghost" onClick={() => void loadOptions().catch(() => undefined)}>إعادة تحميل القوائم</button>
              </div>
            ) : null}
            {machines.length === 0 && !optionsLoading && !optionsError ? <p className="qms-muted">لم تُضف أرقام ماكينات بعد.</p> : null}
            <div className="qms-injection-machine-list">
              {machines.map((machine) => (
                <div key={machine.id} className="qms-injection-machine-row">
                  <div className="qms-injection-machine-info">
                    <input
                      type="checkbox"
                      aria-label={`تحديد رقم الماكينة ${machine.name}`}
                      checked={selectedMachineIds.includes(machine.id)}
                      disabled={machineSaving}
                      onChange={() => setSelectedMachineIds((current) =>
                        current.includes(machine.id)
                          ? current.filter((id) => id !== machine.id)
                          : [...current, machine.id],
                      )}
                    />
                    {editingMachineId === machine.id ? (
                      <input
                        className="qms-input"
                        maxLength={80}
                        value={editingMachineName}
                        onChange={(event) => setEditingMachineName(event.target.value)}
                      />
                    ) : (
                      <span className="qms-injection-machine-name">{machine.name}{machine.isActive === false ? ' — موقوفة' : ''}</span>
                    )}
                  </div>
                  <div className="qms-injection-machine-actions">
                    {editingMachineId === machine.id ? (
                      <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" disabled={machineSaving || !editingMachineName.trim()} onClick={async () => {
                        setMachineSaving(true);
                        try {
                          await qualityInjectionService.renameMachine(machine.id, editingMachineName);
                          setEditingMachineId('');
                          await loadOptions();
                          toast.success('تم تعديل رقم الماكينة.');
                        } catch (error) {
                          toast.error(qualityUserMessage(error, 'تعذر تعديل رقم الماكينة.'));
                        } finally {
                          setMachineSaving(false);
                        }
                      }}><Check size={16} aria-hidden="true" /><span>حفظ</span></button>
                    ) : (
                      <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" aria-label={`تعديل رقم الماكينة ${machine.name}`} title="تعديل" disabled={machineSaving} onClick={() => {
                        setEditingMachineId(machine.id);
                        setEditingMachineName(machine.name);
                      }}><Pencil size={16} aria-hidden="true" /><span>تعديل</span></button>
                    )}
                    <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" aria-label={`${machine.isActive === false ? 'تفعيل' : 'إيقاف'} رقم الماكينة ${machine.name}`} title={machine.isActive === false ? 'تفعيل' : 'إيقاف'} disabled={machineSaving} onClick={() => void toggleMachine(machine)}>
                      <Power size={16} aria-hidden="true" />
                      {machine.isActive === false ? 'تفعيل' : 'إيقاف'}
                    </button>
                    <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger qms-incoming-row-action" aria-label={`حذف رقم الماكينة ${machine.name}`} title="حذف" disabled={machineSaving} onClick={async () => {
                      if (!window.confirm(`حذف رقم الماكينة «${machine.name}»؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
                      setMachineSaving(true);
                      try {
                        await qualityInjectionService.removeMachine(machine.id);
                        setSelectedMachineIds((current) => current.filter((id) => id !== machine.id));
                        await loadOptions();
                        toast.success('تم حذف رقم الماكينة.');
                      } catch (error) {
                        toast.error(qualityUserMessage(error, 'تعذر حذف رقم الماكينة.'));
                      } finally {
                        setMachineSaving(false);
                      }
                    }}><Trash2 size={16} aria-hidden="true" /><span>حذف</span></button>
                  </div>
                </div>
              ))}
            </div>
          </details>

          <details className="qms-card" style={{ marginBottom: 12 }}>
            <summary className="qms-label" style={{ cursor: 'pointer' }}>
              إدارة أصناف الحقن ({activeItems.length} نشطة) <span aria-hidden="true">▾</span>
            </summary>
            <div style={{ marginTop: 10 }}>
              <QualityNameCatalog
                title=""
                placeholder="اسم صنف الحقن"
                emptyLabel="لا توجد أصناف محفوظة بعد."
                maxLength={150}
                names={items}
                canManage={canManage}
                onCreate={(name) => qualityInjectionItemService.create(name).then(loadOptions)}
                onRename={(id, name) => qualityInjectionItemService.rename(id, name).then(loadOptions)}
                onRemove={(id) => qualityInjectionItemService.remove(id).then(loadOptions)}
                onRemoveMany={(ids) => qualityInjectionItemService.removeMany(ids).then(async () => loadOptions()).then(() => undefined)}
                onSetActive={(id, isActive) => qualityInjectionItemService.setActive(id, isActive).then(loadOptions)}
              />
            </div>
          </details>
        </>
      ) : null}

      <section className="qms-card" style={{ marginBottom: 12 }}>
        <h2 className="qms-label">{editingId ? 'تعديل سجل متابعة الحقن' : 'إضافة سجل يدوي'}</h2>
        <div className="qms-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <label>
            <span className="qms-label">رقم الماكينة</span>
            <select
              className="qms-input"
              value={form.machineNumber}
              disabled={optionsLoading || !optionsReady || saving}
              onChange={(event) => setForm({ ...form, machineNumber: event.target.value })}
            >
              <option value="">— اختر رقم الماكينة —</option>
              {selectedInactiveMachine ? <option value={form.machineNumber}>{form.machineNumber} — موقوفة</option> : null}
              {activeMachines.map((machine) => <option key={machine.id} value={machine.name}>{machine.name}</option>)}
            </select>
          </label>
          <label>
            <span className="qms-label">اسم الصنف</span>
            <select
              className="qms-input"
              value={form.itemName}
              disabled={optionsLoading || !optionsReady || saving}
              onChange={(event) => setForm({ ...form, itemName: event.target.value })}
            >
              <option value="">— اختر الصنف —</option>
              {selectedInactiveItem ? <option value={form.itemName}>{form.itemName} — موقوف</option> : null}
              {activeItems.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          <label>
            <span className="qms-label">التاريخ</span>
            <input className="qms-input" type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
          </label>
          <label>
            <span className="qms-label">الوردية</span>
            <select
              className="qms-input"
              value={form.shift}
              disabled={optionsLoading || !optionsReady || saving}
              onChange={(event) => setForm({ ...form, shift: event.target.value })}
            >
              <option value="">— اختر الوردية —</option>
              {activeShifts.map((shift) => <option key={shift} value={shift}>{shift}</option>)}
              {editingLegacyShift && editingRow ? <option value={editingRow.shift}>{editingRow.shift} (سجل سابق)</option> : null}
            </select>
            {editingLegacyShift ? <small className="qms-muted">هذه الوردية غير نشطة حاليًا؛ يمكنك حفظها كما هي أو اختيار وردية نشطة.</small> : null}
          </label>
          <label>
            <span className="qms-label">إجمالي الكمية</span>
            <input className="qms-input" type="number" min={0} step={1} value={form.totalQuantity} onChange={(event) => setForm({ ...form, totalQuantity: Number(event.target.value) })} />
          </label>
          <label>
            <span className="qms-label">كمية المقبول</span>
            <input className="qms-input" type="number" min={0} step={1} value={form.acceptedQuantity} onChange={(event) => setForm({ ...form, acceptedQuantity: Number(event.target.value) })} />
          </label>
          <label>
            <span className="qms-label">كمية المرفوض</span>
            <input className="qms-input" type="number" min={0} step={1} value={form.rejectedQuantity} onChange={(event) => setForm({ ...form, rejectedQuantity: Number(event.target.value) })} />
          </label>
          <label>
            <span className="qms-label">ملاحظات</span>
            <input className="qms-input" maxLength={1000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </label>
        </div>
        {suggestedAqlPlan ? (
          <div className="qms-muted" role="status" style={{ marginTop: 10 }}>
            <strong>مرجع AQL — المستوى العام الثاني:</strong>{' '}
            عينة {suggestedAqlPlan.sampleSize} قطعة، قبول حتى {suggestedAqlPlan.acceptLimit} عيب، ورفض من {suggestedAqlPlan.rejectLimit} عيب.
            حقلا المقبول والمرفوض أدناه يظلان كميات إنتاج فعلية.
          </div>
        ) : null}
        {optionsError ? <p className="qms-error" role="alert">{optionsError}</p> : null}
        {!optionsLoading && optionsReady && activeMachines.length === 0 ? <p className="qms-muted">أضف أرقام الماكينات من قسم «إدارة أرقام الماكينات» أولاً.</p> : null}
        {quantityMismatch ? (
          <p className="qms-error" role="alert">
            الإجمالي ({form.totalQuantity}) لا يساوي المقبول ({form.acceptedQuantity}) + المرفوض ({form.rejectedQuantity}).
          </p>
        ) : null}
        <div className="qms-row" style={{ marginTop: 10 }}>
          <button type="button" className="qms-btn qms-btn-primary" disabled={saving || !canManage || quantityMismatch || !optionsReady || !machineValid || !itemValid || !shiftValid} onClick={() => void save()}>
            {saving ? 'جارٍ الحفظ…' : editingId ? 'حفظ التعديل' : 'إضافة السجل'}
          </button>
          {editingId ? (
            <button type="button" className="qms-btn qms-btn-ghost" disabled={saving} onClick={resetForm}>إلغاء التعديل</button>
          ) : null}
          {!canManage ? <span className="qms-muted">ليس لديك صلاحية إضافة أو تعديل سجلات الحقن.</span> : null}
        </div>
      </section>

      <div className="qms-kpis" style={{ marginBottom: 12 }}>
        <div className="qms-card qms-kpi"><span>السجلات</span><strong>{summary.records}</strong></div>
        <div className="qms-card qms-kpi"><span>إجمالي الإنتاج</span><strong>{summary.total}</strong></div>
        <div className="qms-card qms-kpi"><span>المقبول</span><strong>{summary.accepted}</strong></div>
        <div className="qms-card qms-kpi"><span>المرفوض</span><strong>{summary.rejected}</strong></div>
      </div>

      <section className="qms-card qms-table-wrap">
        {indexFallback ? (
          <p className="qms-error" role="status">
            فهرس متابعة الحقن لم يُنشأ بعد. تُعرض سجلات هذه الشركة للفترة المحددة مؤقتًا بطريقة بديلة.
            اطلب من مسؤول Firebase إنشاء فهرس مركب للمجموعة quality_injection_records بالترتيب tenantId ثم date.
          </p>
        ) : null}
        {canDelete && selectedVisibleRows.length > 0 ? (
          <div className="qms-row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <span className="qms-muted">تم تحديد {selectedVisibleRows.length} سجل (الحد الأقصى للحذف الجماعي: 400).</span>
            <button type="button" className="qms-btn qms-btn-ghost" disabled={deleting || saving} onClick={() => void deleteSelected()}>
              {deleting ? 'جارٍ الحذف…' : `حذف المحدد (${selectedVisibleRows.length})`}
            </button>
          </div>
        ) : null}
        <div className="qms-table-wrap qms-injection-records-wrap">
          <table className="qms-table qms-incoming-table qms-injection-records-table">
            <thead>
              <tr>
                {canDelete ? (
                  <th>
                    <input
                      type="checkbox"
                      aria-label="تحديد كل سجلات الحقن المعروضة"
                      checked={allVisibleSelected}
                      disabled={loading || deleting || visibleRows.length === 0}
                      onChange={toggleVisibleSelection}
                    />
                  </th>
                ) : null}
                <th>رقم الماكينة</th>
                <th>اسم الصنف</th>
                <th>التاريخ</th>
                <th>الوردية</th>
                <th>إجمالي الكمية</th>
                <th>المقبول</th>
                <th>المرفوض</th>
                <th>كمية المقبول</th>
                <th>كمية المرفوض</th>
                <th>ملاحظات</th>
                {canManage || canDelete ? <th>الإجراءات</th> : null}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr key={row.id}>
                  {canDelete ? (
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`تحديد سجل ${row.machineNumber} للصنف ${row.itemName} بتاريخ ${row.date}`}
                        checked={selectedIds.includes(row.id)}
                        disabled={deleting}
                        onChange={() => {
                          if (selectedIds.includes(row.id)) {
                            setSelectedIds((current) => current.filter((id) => id !== row.id));
                          } else if (selectedIds.length >= 400) {
                            toast.error('يمكن تحديد 400 سجل كحد أقصى للحذف في المرة الواحدة.');
                          } else {
                            setSelectedIds((current) => [...current, row.id]);
                          }
                        }}
                      />
                    </td>
                  ) : null}
                  <td>{row.machineNumber}</td>
                  <td>{row.itemName}</td>
                  <td>{row.date}</td>
                  <td>{row.shift}</td>
                  <td>{row.totalQuantity}</td>
                  <td aria-label={row.acceptedQuantity > 0 ? 'مقبول' : 'لا توجد كمية مقبولة'}>{row.acceptedQuantity > 0 ? '✓' : '—'}</td>
                  <td aria-label={row.rejectedQuantity > 0 ? 'مرفوض' : 'لا توجد كمية مرفوضة'}>{row.rejectedQuantity > 0 ? '✓' : '—'}</td>
                  <td>{row.acceptedQuantity}</td>
                  <td>{row.rejectedQuantity}</td>
                  <td>{row.notes || '—'}</td>
                  {canManage || canDelete ? (
                    <td>
                      <div className="qms-incoming-row-actions">
                        {canManage ? <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" aria-label={`تعديل سجل ${row.machineNumber} للصنف ${row.itemName}`} title="تعديل" disabled={deleting} onClick={() => startEditing(row)}><Pencil size={16} aria-hidden="true" /><span>تعديل</span></button> : null}
                        {canDelete ? <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger qms-incoming-row-action" aria-label={`حذف سجل ${row.machineNumber} للصنف ${row.itemName}`} title="حذف" disabled={deleting} onClick={() => void deleteOne(row)}><Trash2 size={16} aria-hidden="true" /><span>حذف</span></button> : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading ? <p role="status">جارٍ تحميل السجلات…</p> : null}
        {!loading && loadError ? (
          <div role="alert">
            <p className="qms-error">{loadError}</p>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => void load().catch(() => undefined)}>إعادة المحاولة</button>
          </div>
        ) : null}
        {!loading && !loadError && visibleRows.length === 0 ? <p>لا توجد سجلات في الفترة المحددة أو لم تطابق الفلاتر.</p> : null}
      </section>
    </QmsPage>
  );
};

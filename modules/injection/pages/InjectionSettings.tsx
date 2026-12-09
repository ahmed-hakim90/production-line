import React, { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Power, X } from 'lucide-react';
import { toast } from 'sonner';
import { usePermission } from '@/utils/permissions';
import { QmsPage } from '@/modules/quality/qms/QmsChrome';
import { qualityInjectionService } from '@/modules/quality/services/qualityIncomingService';
import { qualityInjectionItemService } from '@/modules/quality/services/qualityCatalogService';
import { QualityNameCatalog } from '@/modules/quality/components/QualityNameCatalog';
import { AQL_LEVEL_II_LABEL, type AqlPlanRange } from '@/modules/quality/domain/aql';
import type { QualityInjectionMachine, QualityNamedReason } from '@/modules/quality/model';
import { injectionService, injectionUserMessage } from '../services/injectionService';
import type { InjectionShiftOption } from '../model';

export const InjectionSettings: React.FC = () => {
  const { can } = usePermission();
  const canManage = can('injection.settings.manage');
  const [machines, setMachines] = useState<QualityInjectionMachine[]>([]);
  const [items, setItems] = useState<QualityNamedReason[]>([]);
  const [shifts, setShifts] = useState<InjectionShiftOption[]>([]);
  const [aqlPlans, setAqlPlans] = useState<AqlPlanRange[]>([]);
  const [machineDraft, setMachineDraft] = useState('');
  const [editingMachine, setEditingMachine] = useState('');
  const [editingMachineName, setEditingMachineName] = useState('');
  const [shiftDraft, setShiftDraft] = useState('');
  const [editingShift, setEditingShift] = useState('');
  const [editingShiftName, setEditingShiftName] = useState('');
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingAqlPlanId, setEditingAqlPlanId] = useState('');
  const [aqlPlanDraft, setAqlPlanDraft] = useState<AqlPlanRange>({
    batchMin: 2,
    batchMax: 8,
    sampleSize: 2,
    acceptLimit: 0,
    rejectLimit: 1,
    aqlLevel: AQL_LEVEL_II_LABEL,
    isActive: true,
  });

  const load = async () => {
    setLoading(true);
    setPageError('');
    try {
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
    } catch (error) {
      const message = injectionUserMessage(error, 'تعذر تحميل إعدادات الحقن.');
      setPageError(message);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load().catch((error: unknown) => toast.error(injectionUserMessage(error, 'تعذر تحميل إعدادات الحقن.')));
  }, []);

  const addMachine = async () => {
    setSaving(true);
    try {
      await qualityInjectionService.saveMachineNumber(machineDraft);
      setMachineDraft('');
      await load();
      toast.success('تمت إضافة الماكينة، وستظهر في متابعة جودة الحقن.');
    } catch (error) {
      toast.error(injectionUserMessage(error, 'تعذر إضافة الماكينة.'));
    } finally {
      setSaving(false);
    }
  };

  const saveMachineName = async (machine: QualityInjectionMachine) => {
    setSaving(true);
    try {
      await qualityInjectionService.renameMachine(machine.id, editingMachineName);
      setEditingMachine('');
      await load();
      toast.success('تم تعديل الماكينة.');
    } catch (error) {
      toast.error(injectionUserMessage(error, 'تعذر تعديل الماكينة.'));
    } finally {
      setSaving(false);
    }
  };

  const setMachineActive = async (machine: QualityInjectionMachine) => {
    setSaving(true);
    try {
      await qualityInjectionService.setMachineActive(machine, machine.isActive === false);
      await load();
      toast.success(machine.isActive === false ? 'تم تفعيل الماكينة.' : 'تم إيقاف الماكينة.');
    } catch (error) {
      toast.error(injectionUserMessage(error, 'تعذر تحديث الماكينة.'));
    } finally {
      setSaving(false);
    }
  };

  const addShift = async () => {
    setSaving(true);
    try {
      await injectionService.addShift(shiftDraft);
      setShiftDraft('');
      await load();
      toast.success('تمت إضافة الوردية، وستظهر في متابعة جودة الحقن.');
    } catch (error) {
      toast.error(injectionUserMessage(error, 'تعذر إضافة الوردية.'));
    } finally {
      setSaving(false);
    }
  };

  const saveShiftName = async (shift: InjectionShiftOption) => {
    setSaving(true);
    try {
      await injectionService.renameShift(shift.id, editingShiftName);
      setEditingShift('');
      await load();
      toast.success('تم تعديل الوردية.');
    } catch (error) {
      toast.error(injectionUserMessage(error, 'تعذر تعديل الوردية.'));
    } finally {
      setSaving(false);
    }
  };

  const setShiftActive = async (shift: InjectionShiftOption) => {
    setSaving(true);
    try {
      await injectionService.setShiftActive(shift.id, !shift.isActive);
      await load();
      toast.success(shift.isActive ? 'تم إيقاف الوردية.' : 'تم تفعيل الوردية.');
    } catch (error) {
      toast.error(injectionUserMessage(error, 'تعذر تحديث الوردية.'));
    } finally {
      setSaving(false);
    }
  };

  const startNewAqlPlan = () => {
    const batchMin = Math.max(1, ...aqlPlans.map((plan) => plan.batchMax + 1));
    setEditingAqlPlanId('');
    setAqlPlanDraft({
      batchMin,
      batchMax: batchMin,
      sampleSize: 1,
      acceptLimit: 0,
      rejectLimit: 1,
      aqlLevel: AQL_LEVEL_II_LABEL,
      isActive: true,
    });
  };

  const saveAqlPlan = async () => {
    setSaving(true);
    try {
      await injectionService.saveAqlPlan({
        ...aqlPlanDraft,
        id: editingAqlPlanId || undefined,
      });
      setEditingAqlPlanId('');
      await load();
      toast.success('تم حفظ نطاق AQL للحقن.');
    } catch (error) {
      toast.error(injectionUserMessage(error, 'تعذر حفظ نطاق AQL.'));
    } finally {
      setSaving(false);
    }
  };

  const setAqlPlanActive = async (plan: AqlPlanRange) => {
    setSaving(true);
    try {
      await injectionService.saveAqlPlan({ ...plan, isActive: plan.isActive === false });
      await load();
      toast.success(plan.isActive === false ? 'تم تفعيل نطاق AQL.' : 'تم إيقاف نطاق AQL.');
    } catch (error) {
      toast.error(injectionUserMessage(error, 'تعذر تحديث نطاق AQL.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <QmsPage title="إعدادات الحقن" subtitle="إدارة الماكينات والأصناف والورديات المشتركة مع متابعة جودة قسم الحقن.">
      {pageError ? (
        <div className="qms-card" role="alert">
          <p className="qms-error">{pageError}</p>
          <button type="button" className="qms-btn qms-btn-ghost" onClick={() => void load().catch(() => undefined)}>إعادة المحاولة</button>
        </div>
      ) : null}
      {loading ? <div className="qms-card"><p className="qms-muted">جارٍ تحميل الإعدادات…</p></div> : null}

      <section className="qms-card" style={{ marginBottom: 12 }}>
        <h2 className="qms-name-catalog-title">ماكينات الحقن</h2>
        {canManage ? (
          <div className="qms-row">
            <label>
              <span className="qms-label">اسم الماكينة</span>
              <input className="qms-input" maxLength={80} value={machineDraft} onChange={(event) => setMachineDraft(event.target.value)} placeholder="مثال: ماكينة 1" />
            </label>
            <button type="button" className="qms-btn qms-btn-primary" disabled={saving || !machineDraft.trim()} onClick={() => void addMachine()}><Plus size={16} aria-hidden="true" />إضافة ماكينة</button>
          </div>
        ) : null}
        {machines.length === 0 ? <p className="qms-muted">لا توجد ماكينات مسجلة بعد.</p> : (
          <div className="qms-injection-machine-list">
            {machines.map((machine) => (
              <div key={machine.id} className="qms-injection-machine-row">
                <div className="qms-injection-machine-info">
                  {editingMachine === machine.id ? (
                    <input className="qms-input" maxLength={80} value={editingMachineName} onChange={(event) => setEditingMachineName(event.target.value)} aria-label={`اسم الماكينة ${machine.name}`} />
                  ) : (
                    <span className="qms-injection-machine-name">{machine.name}{machine.isActive === false ? ' — موقوفة' : ''}</span>
                  )}
                </div>
                {canManage ? (
                  <div className="qms-injection-machine-actions">
                    {editingMachine === machine.id ? (
                      <>
                        <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" disabled={saving || !editingMachineName.trim()} onClick={() => void saveMachineName(machine)}><Check size={16} aria-hidden="true" />حفظ</button>
                        <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" disabled={saving} onClick={() => setEditingMachine('')}><X size={16} aria-hidden="true" />إلغاء</button>
                      </>
                    ) : (
                      <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" disabled={saving} onClick={() => { setEditingMachine(machine.id); setEditingMachineName(machine.name); }}><Pencil size={16} aria-hidden="true" />تعديل</button>
                    )}
                    <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" disabled={saving} onClick={() => void setMachineActive(machine)}><Power size={16} aria-hidden="true" />{machine.isActive === false ? 'تفعيل' : 'إيقاف'}</button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="qms-card" style={{ marginBottom: 12 }}>
        <h2 className="qms-name-catalog-title">ورديات الحقن</h2>
        {canManage ? (
          <div className="qms-row">
            <label>
              <span className="qms-label">اسم الوردية</span>
              <input className="qms-input" maxLength={80} value={shiftDraft} onChange={(event) => setShiftDraft(event.target.value)} placeholder="مثال: الوردية المسائية" />
            </label>
            <button type="button" className="qms-btn qms-btn-primary" disabled={saving || !shiftDraft.trim()} onClick={() => void addShift()}><Plus size={16} aria-hidden="true" />إضافة وردية</button>
          </div>
        ) : null}
        {shifts.map((shift) => (
          <div key={shift.id} className="qms-injection-machine-row">
            <div className="qms-injection-machine-info">
              {editingShift === shift.id ? (
                <input className="qms-input" maxLength={80} value={editingShiftName} onChange={(event) => setEditingShiftName(event.target.value)} aria-label={`اسم الوردية ${shift.name}`} />
              ) : (
                <span className="qms-injection-machine-name">{shift.name}{shift.isActive ? '' : ' — موقوفة'}</span>
              )}
            </div>
            {canManage ? (
              <div className="qms-injection-machine-actions">
                {editingShift === shift.id ? (
                  <>
                    <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" disabled={saving || !editingShiftName.trim()} onClick={() => void saveShiftName(shift)}><Check size={16} aria-hidden="true" />حفظ</button>
                    <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" disabled={saving} onClick={() => setEditingShift('')}><X size={16} aria-hidden="true" />إلغاء</button>
                  </>
                ) : (
                  <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" disabled={saving} onClick={() => { setEditingShift(shift.id); setEditingShiftName(shift.name); }}><Pencil size={16} aria-hidden="true" />تعديل</button>
                )}
                <button type="button" className="qms-btn qms-btn-ghost qms-incoming-row-action" disabled={saving} onClick={() => void setShiftActive(shift)}><Power size={16} aria-hidden="true" />{shift.isActive ? 'إيقاف' : 'تفعيل'}</button>
              </div>
            ) : null}
          </div>
        ))}
        {shifts.length === 0 ? <p className="qms-muted">لا توجد ورديات.</p> : null}
      </section>

      <section className="qms-card" style={{ marginBottom: 12 }}>
        <div className="qms-row" style={{ justifyContent: 'space-between' }}>
          <h2 className="qms-name-catalog-title">جدول AQL — المستوى العام الثاني</h2>
          {canManage ? (
            <button type="button" className="qms-btn qms-btn-primary" disabled={saving} onClick={startNewAqlPlan}>
              <Plus size={16} aria-hidden="true" />إضافة نطاق
            </button>
          ) : null}
        </div>
        <p className="qms-muted">حد القبول والرفض هنا هو عدد العيوب المسموح بها داخل العينة، وليس كمية الإنتاج المقبول أو المرفوض.</p>
        <div className="qms-table-wrap">
          <table className="qms-table">
            <thead>
              <tr><th>كمية الدفعة من</th><th>إلى</th><th>حجم العينة</th><th>القبول (Ac)</th><th>الرفض (Re)</th><th>المستوى</th><th>ملاحظات</th><th>الحالة</th><th></th></tr>
            </thead>
            <tbody>
              {aqlPlans.map((plan) => (
                <tr key={plan.id}>
                  <td>{plan.batchMin}</td>
                  <td>{plan.batchMax}</td>
                  <td>{plan.sampleSize}</td>
                  <td>{plan.acceptLimit}</td>
                  <td>{plan.rejectLimit}</td>
                  <td>{plan.aqlLevel}</td>
                  <td>{plan.notes || '—'}</td>
                  <td>{plan.isActive === false ? 'موقوف' : 'نشط'}</td>
                  <td>
                    {canManage ? (
                      <div className="qms-row">
                        <button type="button" className="qms-btn qms-btn-ghost" disabled={saving} onClick={() => {
                          setEditingAqlPlanId(plan.id || '');
                          setAqlPlanDraft({ ...plan });
                        }}><Pencil size={16} aria-hidden="true" />تعديل</button>
                        <button
                          type="button"
                          className="qms-btn qms-btn-ghost"
                          disabled={saving || (plan.isActive !== false && aqlPlans.filter((row) => row.isActive !== false).length <= 1)}
                          onClick={() => void setAqlPlanActive(plan)}
                        >
                          <Power size={16} aria-hidden="true" />{plan.isActive === false ? 'تفعيل' : 'إيقاف'}
                        </button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {canManage ? (
          <div className="qms-row" style={{ marginTop: 12 }}>
            <label><span className="qms-label">كمية الدفعة من</span><input className="qms-input" type="number" min={1} step={1} value={aqlPlanDraft.batchMin} onChange={(event) => setAqlPlanDraft({ ...aqlPlanDraft, batchMin: Number(event.target.value) })} /></label>
            <label><span className="qms-label">كمية الدفعة إلى</span><input className="qms-input" type="number" min={1} step={1} value={aqlPlanDraft.batchMax} onChange={(event) => setAqlPlanDraft({ ...aqlPlanDraft, batchMax: Number(event.target.value) })} /></label>
            <label><span className="qms-label">حجم العينة</span><input className="qms-input" type="number" min={1} step={1} value={aqlPlanDraft.sampleSize} onChange={(event) => setAqlPlanDraft({ ...aqlPlanDraft, sampleSize: Number(event.target.value) })} /></label>
            <label><span className="qms-label">حد القبول (Ac)</span><input className="qms-input" type="number" min={0} step={1} value={aqlPlanDraft.acceptLimit} onChange={(event) => setAqlPlanDraft({ ...aqlPlanDraft, acceptLimit: Number(event.target.value) })} /></label>
            <label><span className="qms-label">حد الرفض (Re)</span><input className="qms-input" type="number" min={1} step={1} value={aqlPlanDraft.rejectLimit} onChange={(event) => setAqlPlanDraft({ ...aqlPlanDraft, rejectLimit: Number(event.target.value) })} /></label>
            <label><span className="qms-label">ملاحظات</span><input className="qms-input" maxLength={200} value={aqlPlanDraft.notes || ''} onChange={(event) => setAqlPlanDraft({ ...aqlPlanDraft, notes: event.target.value })} /></label>
            <button type="button" className="qms-btn qms-btn-primary" disabled={saving} onClick={() => void saveAqlPlan()}>{editingAqlPlanId ? 'حفظ تعديل النطاق' : 'حفظ النطاق'}</button>
            {editingAqlPlanId ? <button type="button" className="qms-btn qms-btn-ghost" disabled={saving} onClick={startNewAqlPlan}>إلغاء التعديل</button> : null}
          </div>
        ) : null}
      </section>

      <QualityNameCatalog
        title="أصناف الحقن"
        placeholder="اكتب اسم الصنف"
        names={items}
        canManage={canManage}
        emptyLabel="لا توجد أصناف مسجلة بعد."
        maxLength={150}
        onCreate={(name) => qualityInjectionItemService.create(name).then(load).then(() => undefined)}
        onRename={(id, name) => qualityInjectionItemService.rename(id, name).then(load).then(() => undefined)}
        onRemove={(id) => qualityInjectionItemService.remove(id).then(load).then(() => undefined)}
        onRemoveMany={(ids) => qualityInjectionItemService.removeMany(ids).then(load).then(() => undefined)}
        onSetActive={(id, isActive) => qualityInjectionItemService.setActive(id, isActive).then(load).then(() => undefined)}
      />
    </QmsPage>
  );
};

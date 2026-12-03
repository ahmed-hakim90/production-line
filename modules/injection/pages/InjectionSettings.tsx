import React, { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Power, X } from 'lucide-react';
import { toast } from 'sonner';
import { usePermission } from '@/utils/permissions';
import { QmsPage } from '@/modules/quality/qms/QmsChrome';
import { qualityInjectionService } from '@/modules/quality/services/qualityIncomingService';
import { qualityInjectionItemService } from '@/modules/quality/services/qualityCatalogService';
import { QualityNameCatalog } from '@/modules/quality/components/QualityNameCatalog';
import type { QualityInjectionMachine, QualityNamedReason } from '@/modules/quality/model';
import { injectionService, injectionUserMessage } from '../services/injectionService';
import type { InjectionShiftOption } from '../model';

export const InjectionSettings: React.FC = () => {
  const { can } = usePermission();
  const canManage = can('injection.settings.manage');
  const [machines, setMachines] = useState<QualityInjectionMachine[]>([]);
  const [items, setItems] = useState<QualityNamedReason[]>([]);
  const [shifts, setShifts] = useState<InjectionShiftOption[]>([]);
  const [machineDraft, setMachineDraft] = useState('');
  const [editingMachine, setEditingMachine] = useState('');
  const [editingMachineName, setEditingMachineName] = useState('');
  const [shiftDraft, setShiftDraft] = useState('');
  const [editingShift, setEditingShift] = useState('');
  const [editingShiftName, setEditingShiftName] = useState('');
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setPageError('');
    try {
      const [nextMachines, nextItems, nextShifts] = await Promise.all([
        qualityInjectionService.listMachines(true),
        qualityInjectionService.listItems(),
        injectionService.listShifts(),
      ]);
      setMachines(nextMachines);
      setItems(nextItems);
      setShifts(nextShifts);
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

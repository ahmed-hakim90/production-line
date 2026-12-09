import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, isConfigured } from '@/services/firebase';
import { activityLogService } from '@/services/activityLogService';
import { requireTenantIdOrThrow, assertSameTenant } from '@/core/auth/tenantContext';
import { checkPermission, type Permission } from '@/utils/permissions';
import { useAppStore } from '@/store/useAppStore';
import { normalizeInjectionProductionInput, normalizeInjectionShiftName, normalizeInjectionShifts, validateInjectionShifts, DEFAULT_INJECTION_SHIFTS } from '../domain/injection';
import { assertInjectionAqlPlans, normalizeInjectionAqlPlans } from '../domain/aql';
import { assertAqlPlanRange, type AqlPlanRange } from '@/modules/quality/domain/aql';
import type { InjectionProductionInput, InjectionProductionRecord, InjectionShiftOption } from '../model';

const SETTINGS_COLLECTION = 'injection_settings';
const PRODUCTION_COLLECTION = 'injection_production_records';
const MACHINES_COLLECTION = 'quality_injection_machines';
const ITEMS_COLLECTION = 'quality_injection_items';

function requireDb(): NonNullable<typeof db> {
  if (!isConfigured || !db) throw new Error('خدمة البيانات غير متاحة.');
  return db;
}

function tenantId(): string {
  return requireTenantIdOrThrow('تعذر تحديد الشركة الحالية.');
}

function assertAnyPermission(permissions: Permission[]): void {
  const current = useAppStore.getState().userPermissions;
  if (!permissions.some((permission) => checkPermission(current, permission))) {
    throw new Error('ليست لديك صلاحية تنفيذ هذا الإجراء.');
  }
}

function actor(): { uid: string; name: string } {
  const user = auth?.currentUser;
  if (!user?.uid) throw new Error('يلزم تسجيل الدخول.');
  const state = useAppStore.getState();
  return {
    uid: user.uid,
    name: state.userDisplayName || state.currentEmployee?.name || user.email || 'مستخدم',
  };
}

export function injectionUserMessage(error: unknown, fallback = 'تعذر تنفيذ العملية.'): string {
  const code = error && typeof error === 'object' && 'code' in error
    ? String(error.code || '')
    : '';
  const message = error instanceof Error ? error.message : '';
  if (code.includes('permission-denied') || message === 'Missing or insufficient permissions.') {
    return 'لا يمكن الوصول إلى بيانات قسم الحقن أو الكتالوج المشترك. راجع صلاحيات الحقن وقواعد Firestore المنشورة.';
  }
  return message || fallback;
}

function settingsRef(companyId: string) {
  return doc(requireDb(), SETTINGS_COLLECTION, companyId);
}

async function readShiftSettings(companyId: string): Promise<InjectionShiftOption[]> {
  const snapshot = await getDoc(settingsRef(companyId));
  if (!snapshot.exists()) return DEFAULT_INJECTION_SHIFTS.map((shift) => ({ ...shift }));
  assertSameTenant(snapshot.data().tenantId, 'لا يمكن الوصول لإعدادات حقن لشركة أخرى.');
  return normalizeInjectionShifts(snapshot.data().shifts);
}

async function updateShiftSettings(
  transform: (current: InjectionShiftOption[]) => InjectionShiftOption[],
  auditDescription: string,
): Promise<void> {
  assertAnyPermission(['injection.settings.manage']);
  const database = requireDb();
  const companyId = tenantId();
  const currentActor = actor();
  const reference = doc(database, SETTINGS_COLLECTION, companyId);
  await runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(reference);
    const current = snapshot.exists()
      ? normalizeInjectionShifts(snapshot.data().shifts)
      : DEFAULT_INJECTION_SHIFTS.map((shift) => ({ ...shift }));
    const shifts = transform(current);
    validateInjectionShifts(shifts);
    transaction.set(reference, {
      tenantId: companyId,
      shifts,
      activeShiftNames: shifts.filter((shift) => shift.isActive).map((shift) => shift.name),
      ...(snapshot.exists() ? {} : { createdAt: serverTimestamp(), createdByUid: currentActor.uid }),
      updatedAt: serverTimestamp(),
      updatedByUid: currentActor.uid,
      updatedByName: currentActor.name,
    }, { merge: true });
  });
  await activityLogService.logCurrentUser('INJECTION_SETTINGS', auditDescription, { shifts: true });
}

async function updateInjectionAqlPlan(input: AqlPlanRange): Promise<void> {
  assertAnyPermission(['injection.settings.manage']);
  assertAqlPlanRange(input);
  const notes = (input.notes || '').trim();
  if (notes.length > 200) throw new Error('ملاحظات النطاق أطول من المسموح.');
  const database = requireDb();
  const companyId = tenantId();
  const currentActor = actor();
  const reference = settingsRef(companyId);
  await runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(reference);
    const settings = snapshot.exists() ? snapshot.data() : {};
    if (snapshot.exists()) assertSameTenant(settings.tenantId, 'لا يمكن تعديل إعدادات حقن لشركة أخرى.');
    const shifts = normalizeInjectionShifts(settings.shifts);
    const plans = normalizeInjectionAqlPlans(settings.injectionAqlPlans);
    const plan: AqlPlanRange = {
      ...input,
      id: input.id || crypto.randomUUID(),
      aqlLevel: input.aqlLevel.trim() || 'المستوى العام الثاني (Level II)',
      notes,
      isActive: input.isActive !== false,
    };
    const existingIndex = plans.findIndex((row) => row.id === plan.id);
    const nextPlans = existingIndex < 0
      ? [...plans, plan]
      : plans.map((row, index) => index === existingIndex ? plan : row);
    assertInjectionAqlPlans(nextPlans);
    transaction.set(reference, {
      tenantId: companyId,
      shifts,
      activeShiftNames: shifts.filter((shift) => shift.isActive).map((shift) => shift.name),
      injectionAqlPlans: nextPlans,
      ...(snapshot.exists() ? {} : { createdAt: serverTimestamp(), createdByUid: currentActor.uid }),
      updatedAt: serverTimestamp(),
      updatedByUid: currentActor.uid,
      updatedByName: currentActor.name,
    }, { merge: true });
  });
  await activityLogService.logCurrentUser('INJECTION_SETTINGS', 'تحديث جدول AQL للحقن', {
    batchMin: input.batchMin,
    batchMax: input.batchMax,
  });
}

async function readCatalogSelection(
  collectionName: string,
  id: string,
  companyId: string,
  label: string,
): Promise<{ id: string; name: string; isActive: boolean }> {
  const snapshot = await getDoc(doc(requireDb(), collectionName, id));
  if (!snapshot.exists()) throw new Error(`${label} غير موجود.`);
  const data = snapshot.data();
  if (data.tenantId !== companyId) throw new Error(`${label} لا ينتمي إلى الشركة الحالية.`);
  if (typeof data.name !== 'string' || !data.name.trim()) throw new Error(`${label} غير صالح.`);
  return { id: snapshot.id, name: data.name, isActive: data.isActive !== false };
}

export const injectionService = {
  async listAqlPlans(): Promise<AqlPlanRange[]> {
    assertAnyPermission([
      'injection.view',
      'injection.settings.manage',
      'quality.incoming.view',
      'quality.incoming.manage',
    ]);
    const reference = settingsRef(tenantId());
    const snapshot = await getDoc(reference);
    if (!snapshot.exists()) return normalizeInjectionAqlPlans(undefined);
    assertSameTenant(snapshot.data().tenantId, 'لا يمكن الوصول لإعدادات حقن لشركة أخرى.');
    return normalizeInjectionAqlPlans(snapshot.data().injectionAqlPlans);
  },

  async saveAqlPlan(input: AqlPlanRange): Promise<void> {
    await updateInjectionAqlPlan(input);
  },

  async listShifts(): Promise<InjectionShiftOption[]> {
    assertAnyPermission([
      'injection.view',
      'injection.settings.manage',
      'injection.production.create',
      'injection.production.edit',
      'injection.production.delete',
      'quality.incoming.view',
      'quality.incoming.manage',
    ]);
    return readShiftSettings(tenantId());
  },

  async listActiveShiftNames(): Promise<string[]> {
    return (await this.listShifts()).filter((shift) => shift.isActive).map((shift) => shift.name);
  },

  async addShift(value: string): Promise<void> {
    const name = normalizeInjectionShiftName(value);
    if (!name || name.length > 80) throw new Error('اكتب اسم الوردية (80 حرفًا كحد أقصى).');
    await updateShiftSettings((current) => {
      if (current.some((shift) => shift.name.toLocaleLowerCase('ar') === name.toLocaleLowerCase('ar'))) {
        throw new Error('اسم الوردية موجود بالفعل.');
      }
      return [...current, { id: crypto.randomUUID(), name, isActive: true }];
    }, 'إضافة وردية حقن');
  },

  async renameShift(id: string, value: string): Promise<void> {
    const name = normalizeInjectionShiftName(value);
    if (!name || name.length > 80) throw new Error('اكتب اسم الوردية (80 حرفًا كحد أقصى).');
    await updateShiftSettings((current) => {
      if (current.some((shift) => shift.id !== id && shift.name.toLocaleLowerCase('ar') === name.toLocaleLowerCase('ar'))) {
        throw new Error('اسم الوردية موجود بالفعل.');
      }
      if (!current.some((shift) => shift.id === id)) throw new Error('الوردية غير موجودة.');
      return current.map((shift) => shift.id === id ? { ...shift, name } : shift);
    }, 'تعديل وردية حقن');
  },

  async setShiftActive(id: string, isActive: boolean): Promise<void> {
    await updateShiftSettings((current) => {
      if (!current.some((shift) => shift.id === id)) throw new Error('الوردية غير موجودة.');
      return current.map((shift) => shift.id === id ? { ...shift, isActive } : shift);
    }, isActive ? 'تفعيل وردية حقن' : 'إيقاف وردية حقن');
  },

  async listProductionRecords(): Promise<InjectionProductionRecord[]> {
    assertAnyPermission(['injection.view']);
    const companyId = tenantId();
    const snapshot = await getDocs(query(
      collection(requireDb(), PRODUCTION_COLLECTION),
      where('tenantId', '==', companyId),
    ));
    return snapshot.docs
      .map((item) => ({ id: item.id, ...item.data() }) as InjectionProductionRecord)
      .sort((left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id));
  },

  async saveProductionRecord(input: InjectionProductionInput): Promise<void> {
    assertAnyPermission([input.id ? 'injection.production.edit' : 'injection.production.create']);
    const database = requireDb();
    const companyId = tenantId();
    const activeShiftNames = await this.listActiveShiftNames();
    const existing = input.id
      ? await getDoc(doc(database, PRODUCTION_COLLECTION, input.id))
      : null;
    if (existing && !existing.exists()) throw new Error('سجل الإنتاج غير موجود.');
    if (existing) assertSameTenant(existing.data().tenantId, 'لا يمكن تعديل سجل إنتاج لشركة أخرى.');
    const previous = existing?.data() as InjectionProductionRecord | undefined;
    const normalizedShift = normalizeInjectionShiftName(input.shift);
    const record = normalizeInjectionProductionInput(
      input,
      activeShiftNames,
      previous?.shift === normalizedShift,
    );
    const [machine, item] = await Promise.all([
      readCatalogSelection(MACHINES_COLLECTION, record.machineId, companyId, 'الماكينة'),
      readCatalogSelection(ITEMS_COLLECTION, record.itemId, companyId, 'الصنف'),
    ]);
    const keepMachineSnapshot = previous?.machineId === machine.id;
    const keepItemSnapshot = previous?.itemId === item.id;
    if (!machine.isActive && !keepMachineSnapshot) throw new Error('الماكينة موقوفة.');
    if (!item.isActive && !keepItemSnapshot) throw new Error('الصنف موقوف.');
    const currentActor = actor();
    const payload = {
      ...record,
      machineName: keepMachineSnapshot ? previous.machineName : machine.name,
      itemName: keepItemSnapshot ? previous.itemName : item.name,
      tenantId: companyId,
      moduleSource: 'injection' as const,
      updatedAt: serverTimestamp(),
      updatedByUid: currentActor.uid,
      updatedByName: currentActor.name,
    };
    if (input.id) {
      const reference = doc(database, PRODUCTION_COLLECTION, input.id);
      await updateDoc(reference, payload);
    } else {
      await addDoc(collection(database, PRODUCTION_COLLECTION), {
        ...payload,
        createdAt: serverTimestamp(),
        createdByUid: currentActor.uid,
        createdByName: currentActor.name,
      });
    }
    await activityLogService.logCurrentUser('INJECTION_PRODUCTION', input.id ? 'تعديل سجل إنتاج حقن' : 'تسجيل إنتاج حقن', {
      machineName: machine.name,
      itemName: item.name,
      date: record.date,
      totalQuantity: record.totalQuantity,
    });
  },

  async removeProductionRecord(id: string): Promise<void> {
    assertAnyPermission(['injection.production.delete']);
    const database = requireDb();
    const reference = doc(database, PRODUCTION_COLLECTION, id);
    const snapshot = await getDoc(reference);
    if (!snapshot.exists()) throw new Error('سجل الإنتاج غير موجود.');
    assertSameTenant(snapshot.data().tenantId, 'لا يمكن حذف سجل إنتاج لشركة أخرى.');
    await deleteDoc(reference);
    await activityLogService.logCurrentUser('INJECTION_PRODUCTION', 'حذف سجل إنتاج حقن', {
      recordId: id,
      machineName: snapshot.data().machineName,
      itemName: snapshot.data().itemName,
      date: snapshot.data().date,
    });
  },
};

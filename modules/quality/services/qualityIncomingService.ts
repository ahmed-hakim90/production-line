import { addDoc, deleteDoc, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '@/services/firebase';
import { injectionMachineNumberKey, normalizeCartonReceipt, normalizeInjectionMachineNumber, normalizeInjectionQualityRecord, normalizePlasticReceipt, prepareCartonImport, type CartonReceiptInput, type InjectionQualityInput, type PlasticReceiptInput } from '../domain/incomingReceipt';
import { namedCatalogKey, normalizeNamedCatalogLabel } from '../domain/namedCatalog';
import { filterInjectionRecordsByDateRange, isMissingFirestoreIndexError } from '../domain/injectionRange';
import type { QualityCartonReceipt, QualityInjectionMachine, QualityInjectionRecord, QualityNamedReason, QualityPlasticReceipt } from '../model';
import {
  QMS_COLLECTIONS,
  activeTenantId,
  assertAnyQualityPermission,
  assertQualityPermission,
  auditQuality,
  currentQualityActor,
  listByTenant,
  listByTenantDate,
  listByTenantDateRange,
  qmsCollection,
  qmsDoc,
  readQualityDoc,
  stampTenant,
} from './qualityGateway';
import { injectionService } from '@/modules/injection/services/injectionService';

function activeNamed(rows: QualityNamedReason[], name: string): QualityNamedReason | undefined {
  return rows.find((row) => row.name === name && row.isActive !== false);
}

async function cartonDay(date: string): Promise<QualityCartonReceipt[]> {
  return listByTenantDate<QualityCartonReceipt>(QMS_COLLECTIONS.CARTON_RECEIPTS, activeTenantId(), 'receivedDate', date);
}

async function syncShipmentGroup(date: string, supplier: string, shipmentNumber: string): Promise<void> {
  if (!shipmentNumber) return;
  const rows = (await cartonDay(date))
    .filter((row) => row.supplier === supplier && row.shipmentNumber === shipmentNumber)
    .sort((left, right) => left.id.localeCompare(right.id));
  await Promise.all(rows.map((row, index) => {
    const shipmentCount = index === 0 ? 1 : 0;
    if (row.shipmentCount === shipmentCount) return Promise.resolve();
    return updateDoc(qmsDoc(QMS_COLLECTIONS.CARTON_RECEIPTS, row.id), { shipmentCount });
  }));
}

export const qualityCartonService = {
  async list(date: string): Promise<QualityCartonReceipt[]> {
    assertQualityPermission('quality.incoming.view');
    return cartonDay(date);
  },

  async listAll(): Promise<QualityCartonReceipt[]> {
    assertQualityPermission('quality.incoming.view');
    return listByTenant<QualityCartonReceipt>(QMS_COLLECTIONS.CARTON_RECEIPTS, activeTenantId());
  },

  async listRange(from: string, to: string): Promise<QualityCartonReceipt[]> {
    assertQualityPermission('quality.incoming.view');
    if (to < from) throw new Error('نطاق التاريخ غير صالح.');
    return listByTenantDateRange<QualityCartonReceipt>(QMS_COLLECTIONS.CARTON_RECEIPTS, activeTenantId(), 'receivedDate', from, to);
  },

  async save(input: CartonReceiptInput & { id?: string }): Promise<void> {
    assertQualityPermission('quality.incoming.manage');
    const receipt = normalizeCartonReceipt(input);
    const suppliers = await listByTenant<QualityNamedReason>(QMS_COLLECTIONS.CARTON_SUPPLIERS, activeTenantId());
    if (!suppliers.some((supplier) => supplier.name === receipt.supplier)) throw new Error('اختر مورداً من قائمة الكراتين');
    const day = await cartonDay(receipt.receivedDate);
    const duplicate = day.find((row) => row.id !== input.id
      && row.deliveryNoteNumber
      && row.deliveryNoteNumber === receipt.deliveryNoteNumber
      && row.supplier === receipt.supplier);
    if (duplicate) throw new Error('رقم إذن التسليم مكرر لنفس المورد والتاريخ');
    const previous = input.id ? await readQualityDoc<QualityCartonReceipt>(QMS_COLLECTIONS.CARTON_RECEIPTS, input.id) : null;
    const shipmentCount = !receipt.shipmentNumber || !day.some((row) => row.id !== input.id && row.supplier === receipt.supplier && row.shipmentNumber === receipt.shipmentNumber)
      ? 1
      : 0;
    const actor = currentQualityActor();
    const payload = stampTenant({
      moduleSource: 'qms' as const,
      ...receipt,
      shipmentCount,
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.name,
    });
    if (input.id) {
      await updateDoc(qmsDoc(QMS_COLLECTIONS.CARTON_RECEIPTS, input.id), payload);
    } else {
      await addDoc(qmsCollection(QMS_COLLECTIONS.CARTON_RECEIPTS), {
        ...payload,
        createdAt: serverTimestamp(),
        createdByUid: actor.uid,
        createdByName: actor.name,
      });
    }
    await syncShipmentGroup(receipt.receivedDate, receipt.supplier, receipt.shipmentNumber);
    if (previous && (previous.receivedDate !== receipt.receivedDate || previous.supplier !== receipt.supplier || previous.shipmentNumber !== receipt.shipmentNumber)) {
      await syncShipmentGroup(previous.receivedDate, previous.supplier, previous.shipmentNumber);
    }
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'حفظ وارد كراتين', { supplier: receipt.supplier, receivedDate: receipt.receivedDate });
  },

  async importRows(rows: CartonReceiptInput[]): Promise<number> {
    assertQualityPermission('quality.incoming.manage');
    if (rows.length === 0) return 0;
    if (rows.length > 400) throw new Error('الحد الأقصى للاستيراد في المرة الواحدة هو 400 إذن تسليم');
    const receipts = rows.map((row) => normalizeCartonReceipt({
      ...row,
      supplier: normalizeNamedCatalogLabel(row.supplier, 'اكتب اسم المورد.', 150),
    }));
    const tenantId = activeTenantId();
    const dates = [...new Set(receipts.map((row) => row.receivedDate))];
    const [suppliers, existingByDate] = await Promise.all([
      listByTenant<QualityNamedReason>(QMS_COLLECTIONS.CARTON_SUPPLIERS, tenantId),
      Promise.all(dates.map((date) => cartonDay(date))),
    ]);
    const existing = existingByDate.flat();
    const prepared = prepareCartonImport(receipts, existing);
    if (prepared.length === 0) return 0;
    if (!db) throw new Error('خدمة البيانات غير متاحة.');
    const knownSupplierKeys = new Set(suppliers.map((supplier) => supplier.nameKey || namedCatalogKey(supplier.name)));
    const missingSuppliers = new Map<string, string>();
    receipts.forEach((receipt) => {
      const nameKey = namedCatalogKey(receipt.supplier);
      if (!knownSupplierKeys.has(nameKey)) missingSuppliers.set(nameKey, receipt.supplier);
    });
    const actor = currentQualityActor();
    const receiptBatch = writeBatch(db);
    const sharedBatch = prepared.length + missingSuppliers.size <= 500;
    const supplierBatch = sharedBatch ? receiptBatch : writeBatch(db);
    missingSuppliers.forEach((name, nameKey) => {
      supplierBatch.set(doc(qmsCollection(QMS_COLLECTIONS.CARTON_SUPPLIERS)), stampTenant({
        name,
        nameKey,
        createdAt: serverTimestamp(),
        createdByUid: actor.uid,
        createdByName: actor.name,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.name,
      }));
    });
    prepared.forEach((row) => {
      const ref = doc(qmsCollection(QMS_COLLECTIONS.CARTON_RECEIPTS));
      receiptBatch.set(ref, stampTenant({
        moduleSource: 'qms',
        ...row,
        createdAt: serverTimestamp(),
        createdByUid: actor.uid,
        createdByName: actor.name,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.name,
      }));
    });
    if (!sharedBatch && missingSuppliers.size > 0) await supplierBatch.commit();
    await receiptBatch.commit();
    if (missingSuppliers.size > 0) {
      await auditQuality('QUALITY_INCOMING_CATALOG', 'إضافة موردين من استيراد وارد الكراتين', {
        count: missingSuppliers.size,
        names: [...missingSuppliers.values()],
      });
    }
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'استيراد وارد كراتين', { count: prepared.length });
    return prepared.length;
  },

  async remove(id: string): Promise<void> {
    assertQualityPermission('quality.records.delete');
    const current = await readQualityDoc<QualityCartonReceipt>(QMS_COLLECTIONS.CARTON_RECEIPTS, id);
    await deleteDoc(qmsDoc(QMS_COLLECTIONS.CARTON_RECEIPTS, id));
    await syncShipmentGroup(current.receivedDate, current.supplier, current.shipmentNumber);
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'حذف وارد كراتين', { receiptId: id });
  },

  async removeMany(ids: string[]): Promise<number> {
    assertQualityPermission('quality.records.delete');
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return 0;
    if (uniqueIds.length > 400) throw new Error('الحد الأقصى للحذف الجماعي هو 400 إذن تسليم.');
    if (!db) throw new Error('خدمة البيانات غير متاحة.');
    const rows = await Promise.all(uniqueIds.map((id) =>
      readQualityDoc<QualityCartonReceipt>(QMS_COLLECTIONS.CARTON_RECEIPTS, id),
    ));
    const batch = writeBatch(db);
    uniqueIds.forEach((id) => batch.delete(qmsDoc(QMS_COLLECTIONS.CARTON_RECEIPTS, id)));
    await batch.commit();
    const shipmentGroups = new Map<string, Pick<QualityCartonReceipt, 'receivedDate' | 'supplier' | 'shipmentNumber'>>();
    rows.forEach((row) => {
      if (!row.shipmentNumber) return;
      shipmentGroups.set(`${row.receivedDate}\u0000${row.supplier}\u0000${row.shipmentNumber}`, row);
    });
    await Promise.all([...shipmentGroups.values()].map((group) =>
      syncShipmentGroup(group.receivedDate, group.supplier, group.shipmentNumber),
    ));
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'حذف أذون وارد كراتين جماعي', { count: uniqueIds.length });
    return uniqueIds.length;
  },
};

export const qualityPlasticService = {
  async list(date: string): Promise<QualityPlasticReceipt[]> {
    assertQualityPermission('quality.incoming.view');
    return listByTenantDate<QualityPlasticReceipt>(QMS_COLLECTIONS.PLASTIC_RECEIPTS, activeTenantId(), 'receivedDate', date);
  },

  async listAll(): Promise<QualityPlasticReceipt[]> {
    assertQualityPermission('quality.incoming.view');
    return listByTenant<QualityPlasticReceipt>(QMS_COLLECTIONS.PLASTIC_RECEIPTS, activeTenantId());
  },

  async listRange(from: string, to: string): Promise<QualityPlasticReceipt[]> {
    assertQualityPermission('quality.incoming.view');
    if (to < from) throw new Error('نطاق التاريخ غير صالح.');
    return listByTenantDateRange<QualityPlasticReceipt>(QMS_COLLECTIONS.PLASTIC_RECEIPTS, activeTenantId(), 'receivedDate', from, to);
  },

  async importRows(rows: PlasticReceiptInput[]): Promise<number> {
    assertQualityPermission('quality.incoming.manage');
    if (rows.length === 0) return 0;
    if (rows.length > 400) throw new Error('الحد الأقصى للاستيراد في المرة الواحدة هو 400 سجل');
    if (!db) throw new Error('خدمة البيانات غير متاحة.');
    const tenantId = activeTenantId();
    const [items, reasons] = await Promise.all([
      listByTenant<QualityNamedReason>(QMS_COLLECTIONS.PLASTIC_ITEMS, tenantId),
      listByTenant<QualityNamedReason>(QMS_COLLECTIONS.PLASTIC_REASONS, tenantId),
    ]);
    const prepared = rows.map((row) => {
      const receipt = normalizePlasticReceipt(row);
      if (!activeNamed(items, receipt.productName)) throw new Error('اختيار الصنف مطلوب');
      const selected = receipt.reasonIds.map((id) => reasons.find((reason) => reason.id === id && reason.isActive !== false));
      if (selected.some((reason) => !reason)) throw new Error('سبب الرفض غير موجود في القائمة النشطة');
      return { receipt, reasonLabels: selected.map((reason) => reason?.name || '') };
    });
    const batch = writeBatch(db);
    const actor = currentQualityActor();
    prepared.forEach(({ receipt, reasonLabels }) => {
      batch.set(doc(qmsCollection(QMS_COLLECTIONS.PLASTIC_RECEIPTS)), stampTenant({
        moduleSource: 'qms',
        ...receipt,
        reasonLabels,
        createdAt: serverTimestamp(),
        createdByUid: actor.uid,
        createdByName: actor.name,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.name,
      }));
    });
    await batch.commit();
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'استيراد وارد بلاستيك', { count: prepared.length });
    return prepared.length;
  },

  async save(input: Parameters<typeof normalizePlasticReceipt>[0] & { id?: string }): Promise<void> {
    assertQualityPermission('quality.incoming.manage');
    const receipt = normalizePlasticReceipt(input);
    const tenantId = activeTenantId();
    const [items, reasons, suppliers] = await Promise.all([
      listByTenant<QualityNamedReason>(QMS_COLLECTIONS.PLASTIC_ITEMS, tenantId),
      listByTenant<QualityNamedReason>(QMS_COLLECTIONS.PLASTIC_REASONS, tenantId),
      listByTenant<QualityNamedReason>(QMS_COLLECTIONS.PLASTIC_SUPPLIERS, tenantId),
    ]);
    if (!suppliers.some((supplier) => supplier.name === receipt.supplier)) throw new Error('اختر مورداً من قائمة البلاستيك');
    if (!activeNamed(items, receipt.productName)) throw new Error('اختيار الصنف مطلوب');
    const selected = receipt.reasonIds.map((id) => reasons.find((reason) => reason.id === id && reason.isActive !== false));
    if (selected.some((reason) => !reason)) throw new Error('سبب الرفض غير موجود في القائمة النشطة');
    if (input.id) await readQualityDoc(QMS_COLLECTIONS.PLASTIC_RECEIPTS, input.id);
    const actor = currentQualityActor();
    const payload = stampTenant({
      moduleSource: 'qms' as const,
      ...receipt,
      reasonLabels: selected.map((reason) => reason?.name || ''),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.name,
    });
    if (input.id) {
      await updateDoc(qmsDoc(QMS_COLLECTIONS.PLASTIC_RECEIPTS, input.id), payload);
    } else {
      await addDoc(qmsCollection(QMS_COLLECTIONS.PLASTIC_RECEIPTS), {
        ...payload,
        createdAt: serverTimestamp(),
        createdByUid: actor.uid,
        createdByName: actor.name,
      });
    }
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'حفظ وارد بلاستيك', { supplier: receipt.supplier, receivedDate: receipt.receivedDate });
  },

  async remove(id: string): Promise<void> {
    assertQualityPermission('quality.records.delete');
    await readQualityDoc(QMS_COLLECTIONS.PLASTIC_RECEIPTS, id);
    await deleteDoc(qmsDoc(QMS_COLLECTIONS.PLASTIC_RECEIPTS, id));
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'حذف وارد بلاستيك', { receiptId: id });
  },

  async removeMany(ids: string[]): Promise<number> {
    assertQualityPermission('quality.records.delete');
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return 0;
    if (uniqueIds.length > 400) throw new Error('الحد الأقصى للحذف الجماعي هو 400 سجل بلاستيك.');
    if (!db) throw new Error('خدمة البيانات غير متاحة.');
    await Promise.all(uniqueIds.map((id) => readQualityDoc<QualityPlasticReceipt>(QMS_COLLECTIONS.PLASTIC_RECEIPTS, id)));
    const batch = writeBatch(db);
    uniqueIds.forEach((id) => batch.delete(qmsDoc(QMS_COLLECTIONS.PLASTIC_RECEIPTS, id)));
    await batch.commit();
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'حذف سجلات وارد البلاستيك جماعي', { count: uniqueIds.length });
    return uniqueIds.length;
  },
};

export const qualityInjectionService = {
  async listAll(): Promise<{ records: QualityInjectionRecord[]; usedFallback: false }> {
    assertQualityPermission('quality.incoming.view');
    return {
      records: await listByTenant<QualityInjectionRecord>(QMS_COLLECTIONS.INJECTION_RECORDS, activeTenantId()),
      usedFallback: false,
    };
  },

  async listMachines(includeInactive = false): Promise<QualityInjectionMachine[]> {
    assertAnyQualityPermission(['quality.incoming.view', 'injection.view', 'injection.settings.manage', 'injection.production.create', 'injection.production.edit']);
    const machines = await listByTenant<QualityInjectionMachine>(QMS_COLLECTIONS.INJECTION_MACHINES, activeTenantId());
    return machines
      .filter((machine) => includeInactive || machine.isActive !== false)
      .sort((left, right) => left.name.localeCompare(right.name, 'ar', { numeric: true }));
  },

  async saveMachineNumber(value: string): Promise<void> {
    assertAnyQualityPermission(['quality.incoming.manage', 'injection.settings.manage']);
    const name = normalizeInjectionMachineNumber(value);
    const tenantId = activeTenantId();
    const nameKey = injectionMachineNumberKey(name);
    const existing = (await listByTenant<QualityInjectionMachine>(QMS_COLLECTIONS.INJECTION_MACHINES, tenantId))
      .find((machine) => machine.nameKey === nameKey);
    const actor = currentQualityActor();
    if (existing) {
      if (existing.isActive !== false) throw new Error('رقم الماكينة موجود بالفعل في القائمة.');
      await updateDoc(qmsDoc(QMS_COLLECTIONS.INJECTION_MACHINES, existing.id), {
        isActive: true,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.name,
      });
    } else {
      const id = `${tenantId}__${encodeURIComponent(nameKey)}`;
      await setDoc(qmsDoc(QMS_COLLECTIONS.INJECTION_MACHINES, id), stampTenant({
        name,
        nameKey,
        isActive: true,
        createdAt: serverTimestamp(),
        createdByUid: actor.uid,
        createdByName: actor.name,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.name,
      }));
    }
    await auditQuality('INJECTION_SETTINGS', 'إضافة ماكينة حقن', { machineNumber: name });
  },

  async setMachineActive(machine: QualityInjectionMachine, isActive: boolean): Promise<void> {
    assertAnyQualityPermission(['quality.incoming.manage', 'injection.settings.manage']);
    const current = (await listByTenant<QualityInjectionMachine>(QMS_COLLECTIONS.INJECTION_MACHINES, activeTenantId()))
      .find((row) => row.id === machine.id);
    if (!current) throw new Error('رقم الماكينة غير موجود في الشركة الحالية.');
    const actor = currentQualityActor();
    await updateDoc(qmsDoc(QMS_COLLECTIONS.INJECTION_MACHINES, machine.id), {
      isActive,
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.name,
    });
    await auditQuality('INJECTION_SETTINGS', isActive ? 'تفعيل ماكينة حقن' : 'إيقاف ماكينة حقن', {
      machineNumber: current.name,
    });
  },

  async renameMachine(machineId: string, value: string): Promise<void> {
    assertAnyQualityPermission(['quality.incoming.manage', 'injection.settings.manage']);
    const name = normalizeInjectionMachineNumber(value);
    const nameKey = injectionMachineNumberKey(name);
    const tenantId = activeTenantId();
    const rows = await listByTenant<QualityInjectionMachine>(QMS_COLLECTIONS.INJECTION_MACHINES, tenantId);
    if (rows.some((machine) => machine.id !== machineId && machine.nameKey === nameKey)) {
      throw new Error('رقم الماكينة موجود بالفعل في القائمة.');
    }
    await updateDoc(qmsDoc(QMS_COLLECTIONS.INJECTION_MACHINES, machineId), {
      name,
      nameKey,
      updatedAt: serverTimestamp(),
      updatedByUid: currentQualityActor().uid,
      updatedByName: currentQualityActor().name,
    });
    await auditQuality('INJECTION_SETTINGS', 'تعديل ماكينة حقن', { machineId, machineNumber: name });
  },

  async removeMachine(machineId: string): Promise<void> {
    assertAnyQualityPermission(['quality.incoming.manage', 'injection.settings.manage']);
    await readQualityDoc<QualityInjectionMachine>(QMS_COLLECTIONS.INJECTION_MACHINES, machineId);
    await deleteDoc(qmsDoc(QMS_COLLECTIONS.INJECTION_MACHINES, machineId));
  },

  async removeManyMachines(machineIds: string[]): Promise<number> {
    assertAnyQualityPermission(['quality.incoming.manage', 'injection.settings.manage']);
    if (machineIds.length === 0) return 0;
    if (machineIds.length > 400) throw new Error('الحد الأقصى للحذف الجماعي هو 400 رقم ماكينة.');
    if (!db) throw new Error('خدمة البيانات غير متاحة.');
    const uniqueIds = [...new Set(machineIds)];
    await Promise.all(uniqueIds.map((id) => readQualityDoc<QualityInjectionMachine>(QMS_COLLECTIONS.INJECTION_MACHINES, id)));
    const batch = writeBatch(db);
    uniqueIds.forEach((id) => batch.delete(qmsDoc(QMS_COLLECTIONS.INJECTION_MACHINES, id)));
    await batch.commit();
    return uniqueIds.length;
  },

  async listItems(): Promise<QualityNamedReason[]> {
    assertAnyQualityPermission(['quality.incoming.view', 'injection.view', 'injection.settings.manage', 'injection.production.create', 'injection.production.edit']);
    const rows = await listByTenant<QualityNamedReason>(QMS_COLLECTIONS.INJECTION_ITEMS, activeTenantId());
    return rows.sort((left, right) => left.name.localeCompare(right.name, 'ar'));
  },

  async ensureDefaultItems(): Promise<void> {
    assertAnyQualityPermission(['quality.incoming.manage', 'injection.settings.manage']);
    if (!db) throw new Error('خدمة البيانات غير متاحة.');
    const defaults = [
      'رمضان كريم', 'فانوس 47', 'فانوس 70', 'هلال فانوس كبير', 'هلال * نجمة نيو',
      'فانوس اوبال P.P', 'قاعدة 666', 'بودى 666', 'هلال * نجمة ميدور', 'هلال فانوس جديد',
      'نجمة مدورة', 'نجمة فاكيوم', 'دائرة استيكر', 'فانوس استيكر', 'جامع كريستال',
      'بيفورم', 'جراب مكوة', 'قاعدة رمضان كريم PS', 'وش رمضان كريم جديد', 'هلال * نحمتين',
      'هلال * جامع', 'هلال استيكر جديد 49', 'فانوس 49 استيكر', 'هلال * جامع * نجمة نيو',
      'هلال * فانوس * نجمة', 'هلال P.P جديد', 'وش جريل 852', 'قاعدة جريل 852',
      'وش جريل 303', 'قاعدة جريل 303', 'وش جريل 907', 'قاعدة جريل 907',
      'هلال * نجمة مدورة', 'نجمة مفرغة', 'فانوس مفرغ', 'فانوس استيكر 49',
      'وش رمضان كريم', 'فانوس رمضان كريم', 'قاعدة فانوس ستارة',
    ];
    const tenantId = activeTenantId();
    const existing = await listByTenant<QualityNamedReason>(QMS_COLLECTIONS.INJECTION_ITEMS, tenantId);
    const existingKeys = new Set(existing.map((item) => item.nameKey));
    const actor = currentQualityActor();
    const batch = writeBatch(db);
    for (const value of defaults) {
      const name = normalizeNamedCatalogLabel(value, 'اكتب اسم الصنف.', 150);
      const nameKey = namedCatalogKey(name);
      if (existingKeys.has(nameKey)) continue;
      const id = `${tenantId}__${encodeURIComponent(nameKey)}`;
      batch.set(qmsDoc(QMS_COLLECTIONS.INJECTION_ITEMS, id), stampTenant({
        name,
        nameKey,
        isActive: true,
        createdAt: serverTimestamp(),
        createdByUid: actor.uid,
        createdByName: actor.name,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.name,
      }));
    }
    await batch.commit();
  },

  async listRange(from: string, to: string): Promise<{ records: QualityInjectionRecord[]; usedFallback: boolean }> {
    assertQualityPermission('quality.incoming.view');
    if (to < from) throw new Error('نطاق التاريخ غير صالح.');
    const tenantId = activeTenantId();
    try {
      return {
        records: await listByTenantDateRange<QualityInjectionRecord>(
          QMS_COLLECTIONS.INJECTION_RECORDS,
          tenantId,
          'date',
          from,
          to,
        ),
        usedFallback: false,
      };
    } catch (error) {
      if (!isMissingFirestoreIndexError(error)) throw error;
      const tenantRecords = await listByTenant<QualityInjectionRecord>(QMS_COLLECTIONS.INJECTION_RECORDS, tenantId);
      return {
        records: filterInjectionRecordsByDateRange(tenantRecords, from, to),
        usedFallback: true,
      };
    }
  },

  async save(input: InjectionQualityInput & { id?: string }): Promise<void> {
    assertQualityPermission('quality.incoming.manage');
    const previous = input.id
      ? await readQualityDoc<QualityInjectionRecord>(QMS_COLLECTIONS.INJECTION_RECORDS, input.id)
      : null;
    const allowedShifts = await injectionService.listActiveShiftNames();
    const shift = String(input.shift ?? '').trim().replace(/\s+/g, ' ');
    const allowLegacyShift = previous != null
      && !allowedShifts.includes(shift)
      && String(previous.shift ?? '').trim().replace(/\s+/g, ' ') === shift;
    const record = normalizeInjectionQualityRecord({ ...input, shift }, { allowLegacyShift, allowedShifts });
    const actor = currentQualityActor();
    const payload = stampTenant({
      moduleSource: 'qms' as const,
      ...record,
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.name,
    });
    if (input.id) {
      await updateDoc(qmsDoc(QMS_COLLECTIONS.INJECTION_RECORDS, input.id), payload);
    } else {
      await addDoc(qmsCollection(QMS_COLLECTIONS.INJECTION_RECORDS), {
        ...payload,
        createdAt: serverTimestamp(),
        createdByUid: actor.uid,
        createdByName: actor.name,
      });
    }
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'حفظ متابعة جودة قسم الحقن', {
      machineNumber: record.machineNumber,
      date: record.date,
    });
  },

  async importRows(rows: InjectionQualityInput[]): Promise<number> {
    assertQualityPermission('quality.incoming.manage');
    if (rows.length === 0) return 0;
    if (rows.length > 400) throw new Error('الحد الأقصى للاستيراد في المرة الواحدة هو 400 سجل');
    if (!db) throw new Error('خدمة البيانات غير متاحة.');
    const allowedShifts = await injectionService.listActiveShiftNames();
    const prepared = rows.map((row) => normalizeInjectionQualityRecord(row, { allowedShifts }));
    const batch = writeBatch(db);
    const actor = currentQualityActor();
    prepared.forEach((record) => {
      batch.set(doc(qmsCollection(QMS_COLLECTIONS.INJECTION_RECORDS)), stampTenant({
        moduleSource: 'qms',
        ...record,
        createdAt: serverTimestamp(),
        createdByUid: actor.uid,
        createdByName: actor.name,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.name,
      }));
    });
    await batch.commit();
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'استيراد متابعة جودة قسم الحقن', { count: prepared.length });
    return prepared.length;
  },

  async remove(id: string): Promise<void> {
    assertQualityPermission('quality.records.delete');
    await readQualityDoc<QualityInjectionRecord>(QMS_COLLECTIONS.INJECTION_RECORDS, id);
    await deleteDoc(qmsDoc(QMS_COLLECTIONS.INJECTION_RECORDS, id));
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'حذف سجل متابعة جودة قسم الحقن', { recordId: id });
  },

  async removeMany(ids: string[]): Promise<number> {
    assertQualityPermission('quality.records.delete');
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) throw new Error('حدد سجلًا واحدًا على الأقل للحذف.');
    if (uniqueIds.length > 400) throw new Error('يمكن حذف 400 سجل كحد أقصى في المرة الواحدة.');
    if (!db) throw new Error('خدمة البيانات غير متاحة.');
    await Promise.all(uniqueIds.map((id) => readQualityDoc<QualityInjectionRecord>(QMS_COLLECTIONS.INJECTION_RECORDS, id)));
    const batch = writeBatch(db);
    uniqueIds.forEach((id) => batch.delete(qmsDoc(QMS_COLLECTIONS.INJECTION_RECORDS, id)));
    await batch.commit();
    await auditQuality('QUALITY_INCOMING_RECEIPT', 'حذف مجموعة من سجلات متابعة جودة قسم الحقن', {
      count: uniqueIds.length,
    });
    return uniqueIds.length;
  },
};

import { namedCatalogKey } from './namedCatalog';

export const PLASTIC_DECISIONS = ['مقبول', 'مرفوض', 'في انتظار فحص المورد', 'مقبول بنسبة'] as const;
export type PlasticDecision = (typeof PLASTIC_DECISIONS)[number];

export const DEFAULT_PLASTIC_REJECTION_REASONS = [
  'Material & Raw Color',
  'Wrong Item',
  'Flash / Burrs',
  'Short Shot / Unfilled',
  'Sink Marks',
  'Weld Lines / Flow Marks',
  'Color Mismatch / Discoloration',
  'Scratches / Dirty / Stains',
  'Warpage/Deformation',
  'Silver Marks / Bubbles',
  'Ejector Marks / Cracks',
  'Assembly / Fitting Trial',
  'Weight & Wall Thickness',
  'Critical Dimensions (L, W, H/ Pin diameters)',
] as const;

export interface CartonReceiptInput {
  supplier: string;
  receivedDate: string;
  shipmentNumber: string;
  totalQuantity: number;
  deliveryNoteNumber: string;
  totalItems: number;
  acceptedItems: number;
  rejectedItems: number;
  rejectedItemCode: string;
  notes: string;
}

export interface PlasticReceiptInput {
  supplier: string;
  receivedDate: string;
  productName: string;
  partName: string;
  quantity: number;
  inspectedSamples: number;
  rejectedSamples: number;
  reasonIds: string[];
  notes: string;
  finalDecision: PlasticDecision;
  acceptedPercentage: number | null;
}

export interface InjectionQualityInput {
  machineNumber: string;
  itemName: string;
  date: string;
  shift: string;
  totalQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  notes: string;
}

export function normalizeInjectionMachineNumber(value: unknown): string {
  const machineNumber = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!machineNumber || machineNumber.length > 80) {
    throw new Error('رقم الماكينة مطلوب وبحد أقصى 80 حرفًا');
  }
  return machineNumber;
}

export function injectionMachineNumberKey(value: unknown): string {
  return normalizeInjectionMachineNumber(value).toLocaleLowerCase();
}

export const INJECTION_SHIFTS = ['نهاري', 'ليلي'] as const;

export function normalizeInjectionShift(value: unknown): string {
  const shift = String(value ?? '').trim().replace(/\s+/g, ' ');
  const withoutPrefix = shift.replace(/^(?:الشيفت|شيفت|الوردية|وردية)\s*/, '');
  if (['نهاري', 'نهارية', 'نهاريه', 'صباحي', 'صباحية'].includes(withoutPrefix)) return 'نهاري';
  if (['ليلي', 'ليلية', 'ليليه', 'مسائي', 'مسائية'].includes(withoutPrefix)) return 'ليلي';
  return shift;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function requireDate(value: string, label = 'تاريخ الاستلام'): string {
  const date = value.trim();
  if (!isValidIsoDate(date)) throw new Error(`${label} غير صالح`);
  return date;
}

function isValidIsoDate(value: string): boolean {
  const parsed = ISO.test(value) ? new Date(`${value}T00:00:00.000Z`) : null;
  return Boolean(parsed && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value);
}

export function parseIncomingDateRange(from: string | null, to: string | null): { from: string; to: string } | null {
  if (!from || !to || from > to || !isValidIsoDate(from) || !isValidIsoDate(to)) return null;
  return { from, to };
}

function requireInteger(value: unknown, label: string): number {
  const text = typeof value === 'string' ? value.trim() : null;
  const number = typeof value === 'number' ? value : text && /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isSafeInteger(number) || number < 0) throw new Error(`${label} يجب أن يكون رقمًا صحيحًا غير سالب`);
  return number;
}

export function excelSerialToIsoDate(value: unknown, label = 'تاريخ الاستلام'): string {
  if (typeof value === 'string') {
    const text = value.trim().replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
    const isoDate = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(text);
    if (isoDate) {
      const [, year, month, day] = isoDate;
      const normalized = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
      const parsed = new Date(`${normalized}T00:00:00.000Z`);
      if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === normalized) return normalized;
      throw new Error(`${label} غير صالح`);
    }
    const dayFirst = /^(\d{1,2})[/. -](\d{1,2})[/. -]?(\d{4})(?:[ T].*)?$/.exec(text);
    if (dayFirst) {
      const [, firstText, secondText, year] = dayFirst;
      const monthFirst = Number(secondText) > 12;
      const month = monthFirst ? firstText : secondText;
      const day = monthFirst ? secondText : firstText;
      const normalized = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
      const parsed = new Date(`${normalized}T00:00:00.000Z`);
      if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === normalized) return normalized;
      throw new Error(`${label} غير صالح`);
    }
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const serial = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isFinite(serial) || serial < 1) throw new Error(`${label} غير صالح`);
  const utc = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000);
  return utc.toISOString().slice(0, 10);
}

export function normalizeCartonReceipt(data: {
  supplier?: unknown;
  receivedDate?: unknown;
  shipmentNumber?: unknown;
  totalQuantity?: unknown;
  deliveryNoteNumber?: unknown;
  totalItems?: unknown;
  acceptedItems?: unknown;
  rejectedItems?: unknown;
  rejectedItemCode?: unknown;
  notes?: unknown;
}): CartonReceiptInput {
  const supplier = String(data.supplier ?? '').trim();
  if (!supplier || supplier.length > 150) throw new Error('اسم المورد مطلوب وبحد أقصى 150 حرفًا');
  const receipt: CartonReceiptInput = {
    supplier,
    receivedDate: requireDate(String(data.receivedDate ?? '')),
    shipmentNumber: String(data.shipmentNumber ?? '').trim(),
    totalQuantity: requireInteger(data.totalQuantity, 'إجمالي الكمية'),
    deliveryNoteNumber: String(data.deliveryNoteNumber ?? '').trim(),
    totalItems: requireInteger(data.totalItems, 'إجمالي الأصناف'),
    acceptedItems: requireInteger(data.acceptedItems, 'الأصناف المقبولة'),
    rejectedItems: requireInteger(data.rejectedItems, 'الأصناف المرفوضة'),
    rejectedItemCode: String(data.rejectedItemCode ?? '').trim(),
    notes: String(data.notes ?? '').trim(),
  };
  if (receipt.notes.length > 1000) throw new Error('الملاحظات يجب ألا تتجاوز 1000 حرف');
  if (receipt.shipmentNumber.length > 80) throw new Error('رقم الشحنة يتجاوز 80 حرفًا');
  if (receipt.deliveryNoteNumber.length > 100) throw new Error('رقم إذن التسليم يتجاوز 100 حرفًا');
  if (receipt.rejectedItemCode.length > 150) throw new Error('كود الصنف المرفوض يتجاوز 150 حرفًا');
  if (receipt.acceptedItems + receipt.rejectedItems !== receipt.totalItems) {
    throw new Error('إجمالي الأصناف يجب أن يساوي مجموع الأصناف المقبولة والمرفوضة');
  }
  return receipt;
}

export function normalizePlasticReceipt(data: {
  supplier?: unknown;
  receivedDate?: unknown;
  productName?: unknown;
  partName?: unknown;
  quantity?: unknown;
  inspectedSamples?: unknown;
  rejectedSamples?: unknown;
  reasonIds?: unknown;
  notes?: unknown;
  finalDecision?: unknown;
  acceptedPercentage?: unknown;
}): PlasticReceiptInput {
  const supplier = String(data.supplier ?? '').trim();
  const productName = String(data.productName ?? '').trim();
  const partName = String(data.partName ?? '').trim();
  const notes = String(data.notes ?? '').trim();
  const finalDecision = String(data.finalDecision ?? '').trim();
  if (!supplier || supplier.length > 150) throw new Error('اسم المورد مطلوب وبحد أقصى 150 حرفًا');
  if (!productName || productName.length > 150) throw new Error('اختيار الصنف مطلوب');
  if (partName.length > 150) throw new Error('اسم الجزء يجب ألا يتجاوز 150 حرفًا');
  if (notes.length > 1000) throw new Error('الملاحظات يجب ألا تتجاوز 1000 حرف');
  if (!PLASTIC_DECISIONS.includes(finalDecision as PlasticDecision)) throw new Error('القرار النهائي غير صالح');
  const inspectedSamples = requireInteger(data.inspectedSamples, 'عدد العينات المفحوصة');
  const rejectedSamples = requireInteger(data.rejectedSamples, 'عدد العينات المرفوضة');
  if (rejectedSamples > inspectedSamples) throw new Error('عدد العينات المرفوضة يجب أن يكون بين صفر وعدد العينات المفحوصة');
  const reasonIds = [...new Set(Array.isArray(data.reasonIds) ? data.reasonIds.map((id) => String(id)) : [])].filter(Boolean);
  if (rejectedSamples > 0 && reasonIds.length === 0) throw new Error('اختر سبب رفض واحدًا على الأقل');
  let acceptedPercentage: number | null = null;
  if (finalDecision === 'مقبول بنسبة') {
    acceptedPercentage = Number(data.acceptedPercentage);
    if (!Number.isFinite(acceptedPercentage) || acceptedPercentage < 0 || acceptedPercentage > 100) {
      throw new Error('نسبة القبول يجب أن تكون من 0 إلى 100');
    }
  }
  return {
    supplier,
    receivedDate: requireDate(String(data.receivedDate ?? '')),
    productName,
    partName,
    quantity: requireInteger(data.quantity, 'الكمية'),
    inspectedSamples,
    rejectedSamples,
    reasonIds,
    notes,
    finalDecision: finalDecision as PlasticDecision,
    acceptedPercentage,
  };
}

const CARTON_HEADERS: Record<string, keyof CartonReceiptInput> = {
  'المورد': 'supplier',
  'الشركة': 'supplier',
  'تاريخ الاستلام': 'receivedDate',
  'التاريخ': 'receivedDate',
  'رقم الشحنة': 'shipmentNumber',
  'إجمالي الكمية': 'totalQuantity',
  'الكمية': 'totalQuantity',
  'رقم إذن التسليم': 'deliveryNoteNumber',
  'رقم الإذن': 'deliveryNoteNumber',
  'إجمالي الأصناف': 'totalItems',
  'الأصناف المقبولة': 'acceptedItems',
  'المقبول': 'acceptedItems',
  'الأصناف المرفوضة': 'rejectedItems',
  'المرفوض': 'rejectedItems',
  'كود الصنف': 'rejectedItemCode',
  'كود الصنف المرفوض': 'rejectedItemCode',
  'ملاحظات': 'notes',
  'الملاحظات': 'notes',
};

export function cartonRowsFromSheet(rows: Array<Record<string, unknown>>): CartonReceiptInput[] {
  const nonEmptyRows = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => Object.values(row).some((value) => value != null && String(value).trim() !== ''));
  if (nonEmptyRows.length === 0) throw new Error('لم يتم العثور على سجلات صالحة للاستيراد');
  if (nonEmptyRows.length > 400) throw new Error('الحد الأقصى للاستيراد في المرة الواحدة هو 400 سجل');
  return nonEmptyRows.map(({ row, index }) => {
    const mapped: Record<string, unknown> = {};
    Object.entries(row).forEach(([header, value]) => {
      const field = CARTON_HEADERS[header.trim()];
      if (!field) return;
      mapped[field] = value;
    });
    try {
      return normalizeCartonReceipt({
        ...mapped,
        receivedDate: excelSerialToIsoDate(mapped.receivedDate),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'سجل غير صالح';
      throw new Error(`الصف ${index + 2}: ${message}`);
    }
  });
}

export interface PreparedCartonReceipt extends CartonReceiptInput {
  shipmentCount: 0 | 1;
}

export function sortIncomingByDate<T extends { receivedDate: string }>(rows: T[], direction: 'asc' | 'desc'): T[] {
  return [...rows].sort((left, right) => direction === 'asc'
    ? left.receivedDate.localeCompare(right.receivedDate)
    : right.receivedDate.localeCompare(left.receivedDate));
}

export function prepareCartonImport(
  rows: CartonReceiptInput[],
  existing: Array<Pick<CartonReceiptInput, 'supplier' | 'receivedDate' | 'shipmentNumber' | 'deliveryNoteNumber'>>,
): PreparedCartonReceipt[] {
  const existingNoteKeys = new Set(existing
    .filter((row) => row.deliveryNoteNumber)
    .map((row) => `${row.supplier}\u0000${row.receivedDate}\u0000${row.deliveryNoteNumber}`));
  const importedNoteKeys = new Set<string>();
  rows.forEach((row, index) => {
    if (!row.deliveryNoteNumber) return;
    const key = `${row.supplier}\u0000${row.receivedDate}\u0000${row.deliveryNoteNumber}`;
    if (existingNoteKeys.has(key)) {
      throw new Error(`الصف ${index + 2}: إذن التسليم «${row.deliveryNoteNumber}» مسجل مسبقًا لنفس المورد والتاريخ`);
    }
    if (importedNoteKeys.has(key)) {
      throw new Error(`الصف ${index + 2}: إذن التسليم «${row.deliveryNoteNumber}» مكرر داخل ملف الإكسل لنفس المورد والتاريخ`);
    }
    importedNoteKeys.add(key);
  });
  const flags = firstShipmentFlags(rows, new Set(existing
    .filter((row) => row.shipmentNumber)
    .map((row) => `${row.supplier}\u0000${row.receivedDate}\u0000${row.shipmentNumber}`)));
  return rows.map((row, index) => ({ ...row, shipmentCount: flags[index] === 1 ? 1 : 0 }));
}

const PLASTIC_HEADERS: Record<string, string> = {
  'التاريخ': 'receivedDate',
  'تاريخ الاستلام': 'receivedDate',
  'اسم المورد': 'supplier',
  'المورد': 'supplier',
  'اسم المنتج': 'productName',
  'المنتج': 'productName',
  'اسم الصنف': 'productName',
  'الصنف': 'productName',
  'اسم الجزء': 'partName',
  'الجزء': 'partName',
  'الكمية': 'quantity',
  'العينات المفحوصة': 'inspectedSamples',
  'عدد العينات المفحوصة': 'inspectedSamples',
  'العينات المرفوضة': 'rejectedSamples',
  'عدد العينات المرفوضة': 'rejectedSamples',
  'أسباب الرفض': 'reasons',
  'اسباب الرفض': 'reasons',
  'القرار النهائي': 'finalDecision',
  'القرار': 'finalDecision',
  'نسبة القبول': 'acceptedPercentage',
  'ملاحظات': 'notes',
  'الملاحظات': 'notes',
};

export function plasticRowsFromSheet(
  rows: Array<Record<string, unknown>>,
  catalogs: { items: Array<{ id: string; name: string; isActive?: boolean }>; reasons: Array<{ id: string; name: string; isActive?: boolean }> },
): PlasticReceiptInput[] {
  const nonEmptyRows = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => Object.values(row).some((value) => value != null && String(value).trim() !== ''));
  if (nonEmptyRows.length === 0) throw new Error('لم يتم العثور على سجلات صالحة للاستيراد');
  if (nonEmptyRows.length > 400) throw new Error('الحد الأقصى للاستيراد في المرة الواحدة هو 400 سجل');
  const activeItems = catalogs.items.filter((item) => item.isActive !== false);
  const activeReasons = catalogs.reasons.filter((reason) => reason.isActive !== false);
  return nonEmptyRows.map(({ row, index }) => {
    const mapped: Record<string, unknown> = {};
    try {
      Object.entries(row).forEach(([header, value]) => {
        const key = header.replace(/^\uFEFF/, '').trim().replace(/\s+/g, ' ');
        const field = PLASTIC_HEADERS[key];
        if (!field) return;
        mapped[field] = value;
      });
      const productName = String(mapped.productName ?? '').trim().replace(/\s+/g, ' ');
      const item = activeItems.find((entry) => namedCatalogKey(entry.name.trim().replace(/\s+/g, ' ')) === namedCatalogKey(productName));
      if (!productName) throw new Error('اسم الصنف غير موجود؛ تأكد من وجود عمود «اسم الصنف» أو «اسم المنتج»');
      if (!item) throw new Error(`الصنف «${productName}» غير موجود أو موقوف؛ أضفه أو فعّله من قائمة أصناف البلاستيك`);
      mapped.receivedDate = excelSerialToIsoDate(mapped.receivedDate);
      const reasonNames = String(mapped.reasons ?? '').split('|').map((name) => name.trim()).filter(Boolean);
      const reasonIds = reasonNames.map((name) => activeReasons.find((reason) => namedCatalogKey(reason.name.trim()) === namedCatalogKey(name))?.id || '');
      const missingReason = reasonNames.find((name, reasonIndex) => !reasonIds[reasonIndex]);
      if (missingReason) throw new Error(`سبب الرفض «${missingReason}» غير موجود في القائمة النشطة`);
      return normalizePlasticReceipt({ ...mapped, productName: item.name, reasonIds });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'سجل غير صالح';
      throw new Error(`الصف ${index + 2}: ${message}`);
    }
  });
}

export function normalizeInjectionQualityRecord(data: {
  machineNumber?: unknown;
  itemName?: unknown;
  date?: unknown;
  shift?: unknown;
  totalQuantity?: unknown;
  acceptedQuantity?: unknown;
  rejectedQuantity?: unknown;
  notes?: unknown;
}, options: { allowLegacyShift?: boolean; allowedShifts?: readonly string[] } = {}): InjectionQualityInput {
  const machineNumber = String(data.machineNumber ?? '').trim();
  const itemName = String(data.itemName ?? '').trim();
  const rawShift = String(data.shift ?? '').trim().replace(/\s+/g, ' ');
  const allowedShifts = options.allowedShifts ?? INJECTION_SHIFTS;
  const shift = options.allowLegacyShift || allowedShifts.includes(rawShift)
    ? rawShift
    : normalizeInjectionShift(rawShift);
  const notes = String(data.notes ?? '').trim();
  if (!machineNumber || machineNumber.length > 80) throw new Error('رقم الماكينة مطلوب وبحد أقصى 80 حرفًا');
  if (!itemName || itemName.length > 150) throw new Error('اسم الصنف مطلوب وبحد أقصى 150 حرفًا');
  if (!shift || shift.length > 80) throw new Error('الوردية مطلوبة وبحد أقصى 80 حرفًا');
  if (notes.length > 1000) throw new Error('الملاحظات يجب ألا تتجاوز 1000 حرف');
  const totalQuantity = requireInteger(data.totalQuantity, 'إجمالي الكمية');
  const acceptedQuantity = requireInteger(data.acceptedQuantity, 'الكمية المقبولة');
  const rejectedQuantity = requireInteger(data.rejectedQuantity, 'الكمية المرفوضة');
  if (acceptedQuantity + rejectedQuantity !== totalQuantity) {
    throw new Error('إجمالي الكمية يجب أن يساوي مجموع الكمية المقبولة والمرفوضة');
  }
  if (!allowedShifts.includes(shift) && !options.allowLegacyShift) {
    throw new Error('اختر وردية نشطة من القائمة');
  }
  return {
    machineNumber,
    itemName,
    date: requireDate(String(data.date ?? '')),
    shift,
    totalQuantity,
    acceptedQuantity,
    rejectedQuantity,
    notes,
  };
}

const INJECTION_HEADERS: Record<string, keyof InjectionQualityInput> = {
  'رقم الماكينة': 'machineNumber',
  'رقم الماكينه': 'machineNumber',
  'رقم ماكينة': 'machineNumber',
  'اسم الصنف': 'itemName',
  'الصنف': 'itemName',
  'التاريخ': 'date',
  'تاريخ الإنتاج': 'date',
  'الوردية': 'shift',
  'الورديه': 'shift',
  'الشيفت': 'shift',
  'الشفت': 'shift',
  'إجمالي الكمية': 'totalQuantity',
  'اجمالي الكمية': 'totalQuantity',
  'إجمالي الكميه': 'totalQuantity',
  'الكمية الإجمالية': 'totalQuantity',
  'الكمية المقبولة': 'acceptedQuantity',
  'الكمية المقبول': 'acceptedQuantity',
  'كمية المقبول': 'acceptedQuantity',
  'المقبول كمية': 'acceptedQuantity',
  'الكمية المرفوضة': 'rejectedQuantity',
  'الكمية المرفوض': 'rejectedQuantity',
  'كمية المرفوض': 'rejectedQuantity',
  'المرفوض كمية': 'rejectedQuantity',
  'ملاحظات': 'notes',
  'الملاحظات': 'notes',
};

function injectionSheetDate(value: unknown): string {
  if (typeof value === 'string') {
    const text = value.trim();
    const dayFirst = /^(\d{1,2})[/. -](\d{1,2})[/. -]?(\d{4})$/.exec(text);
    if (dayFirst) {
      const [, day, month, year] = dayFirst;
      return requireDate(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`, 'تاريخ الإنتاج');
    }
  }
  return requireDate(excelSerialToIsoDate(value, 'تاريخ الإنتاج'), 'تاريخ الإنتاج');
}

export function injectionRowsFromSheet(
  rows: Array<Record<string, unknown>>,
  options: { allowedShifts?: readonly string[] } = {},
): InjectionQualityInput[] {
  if (rows.length === 0) throw new Error('لم يتم العثور على سجلات صالحة للاستيراد');
  const parsedRows: InjectionQualityInput[] = [];
  rows.forEach((row, index) => {
    const mapped: Record<string, unknown> = {};
    Object.entries(row).forEach(([header, value]) => {
      const key = header.trim().replace(/\s+/g, ' ');
      const field = INJECTION_HEADERS[key];
      if (!field) return;
      mapped[field] = value;
    });
    const hasData = Object.entries(mapped).some(([field, value]) => {
      if (value == null || String(value).trim() === '') return false;
      return !['totalQuantity', 'acceptedQuantity', 'rejectedQuantity'].includes(field) || Number(value) !== 0;
    });
    if (!hasData) return;
    try {
      parsedRows.push(normalizeInjectionQualityRecord({
        ...mapped,
        date: injectionSheetDate(mapped.date),
      }, options));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'سجل غير صالح';
      throw new Error(`الصف ${index + 2}: ${message}`);
    }
  });
  if (parsedRows.length === 0) throw new Error('لم يتم العثور على سجلات صالحة للاستيراد');
  if (parsedRows.length > 400) throw new Error('الحد الأقصى للاستيراد في المرة الواحدة هو 400 سجل');
  return parsedRows;
}

export function summarizeCartons(rows: Array<Pick<CartonReceiptInput, 'supplier' | 'totalQuantity' | 'totalItems' | 'acceptedItems' | 'rejectedItems'> & { shipmentCount?: number }>) {
  const bySupplier = new Map<string, { records: number; shipments: number; quantity: number; items: number; accepted: number; rejected: number }>();
  rows.forEach((row) => {
    const current = bySupplier.get(row.supplier) || { records: 0, shipments: 0, quantity: 0, items: 0, accepted: 0, rejected: 0 };
    current.records += 1;
    current.shipments += Number(row.shipmentCount || 0);
    current.quantity += row.totalQuantity;
    current.items += row.totalItems;
    current.accepted += row.acceptedItems;
    current.rejected += row.rejectedItems;
    bySupplier.set(row.supplier, current);
  });
  return {
    records: rows.length,
    quantity: rows.reduce((sum, row) => sum + row.totalQuantity, 0),
    accepted: rows.reduce((sum, row) => sum + row.acceptedItems, 0),
    rejected: rows.reduce((sum, row) => sum + row.rejectedItems, 0),
    shipments: rows.reduce((sum, row) => sum + Number(row.shipmentCount || 0), 0),
    suppliers: [...bySupplier.entries()].map(([supplier, value]) => ({ supplier, ...value })).sort((left, right) => right.quantity - left.quantity),
  };
}

export function summarizePlastic(rows: PlasticReceiptInput[]) {
  const bySupplier = new Map<string, { records: number; quantity: number; inspected: number; rejected: number }>();
  const byReason = new Map<string, number>();
  rows.forEach((row) => {
    const current = bySupplier.get(row.supplier) || { records: 0, quantity: 0, inspected: 0, rejected: 0 };
    current.records += 1;
    current.quantity += row.quantity;
    current.inspected += row.inspectedSamples;
    current.rejected += row.rejectedSamples;
    bySupplier.set(row.supplier, current);
    row.reasonIds.forEach((reasonId) => byReason.set(reasonId, (byReason.get(reasonId) || 0) + 1));
  });
  return {
    records: rows.length,
    quantity: rows.reduce((sum, row) => sum + row.quantity, 0),
    inspected: rows.reduce((sum, row) => sum + row.inspectedSamples, 0),
    rejected: rows.reduce((sum, row) => sum + row.rejectedSamples, 0),
    suppliers: [...bySupplier.entries()].map(([supplier, value]) => ({ supplier, ...value })).sort((left, right) => right.quantity - left.quantity),
    reasons: [...byReason.entries()].map(([reasonId, count]) => ({ reasonId, count })).sort((left, right) => right.count - left.count),
  };
}

export function firstShipmentFlags(rows: Array<{ supplier: string; receivedDate: string; shipmentNumber: string }>, existingKeys: Set<string>): number[] {
  const seen = new Set(existingKeys);
  return rows.map((row) => {
    if (!row.shipmentNumber) return 1;
    const key = `${row.supplier}\u0000${row.receivedDate}\u0000${row.shipmentNumber}`;
    if (seen.has(key)) return 0;
    seen.add(key);
    return 1;
  });
}

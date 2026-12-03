import type { InjectionProductionInput, InjectionShiftOption } from '../model';

export const DEFAULT_INJECTION_SHIFTS: InjectionShiftOption[] = [
  { id: 'day', name: 'نهاري', isActive: true },
  { id: 'night', name: 'ليلي', isActive: true },
];

export function normalizeInjectionShiftName(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

export function normalizeInjectionShifts(value: unknown): InjectionShiftOption[] {
  if (!Array.isArray(value)) return DEFAULT_INJECTION_SHIFTS.map((shift) => ({ ...shift }));
  const shifts = value.map((entry): InjectionShiftOption => {
    if (!entry || typeof entry !== 'object') throw new Error('إعدادات الورديات غير صالحة.');
    const option = entry as Record<string, unknown>;
    const id = String(option.id ?? '').trim();
    const name = normalizeInjectionShiftName(option.name);
    if (!id || id.length > 80 || !name || name.length > 80 || typeof option.isActive !== 'boolean') {
      throw new Error('إعدادات الورديات غير صالحة.');
    }
    return { id, name, isActive: option.isActive };
  });
  validateInjectionShifts(shifts);
  return shifts;
}

export function validateInjectionShifts(shifts: InjectionShiftOption[]): void {
  if (shifts.length === 0 || shifts.length > 20 || !shifts.some((shift) => shift.isActive)) {
    throw new Error('يجب وجود وردية نشطة واحدة على الأقل، والحد الأقصى 20 وردية.');
  }
  const names = new Set<string>();
  const ids = new Set<string>();
  shifts.forEach((shift) => {
    const normalized = normalizeInjectionShiftName(shift.name).toLocaleLowerCase('ar');
    if (!normalized || normalized.length > 80 || names.has(normalized) || ids.has(shift.id)) {
      throw new Error('أسماء الورديات يجب أن تكون صحيحة وغير مكررة.');
    }
    names.add(normalized);
    ids.add(shift.id);
  });
}

export function normalizeInjectionProductionInput(
  input: InjectionProductionInput,
  activeShiftNames: readonly string[],
  allowLegacyShift = false,
): Omit<InjectionProductionInput, 'id'> {
  const machineId = String(input.machineId ?? '').trim();
  const itemId = String(input.itemId ?? '').trim();
  const shift = normalizeInjectionShiftName(input.shift);
  const date = String(input.date ?? '').trim();
  const notes = String(input.notes ?? '').trim();
  const totalQuantity = Number(input.totalQuantity);
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00.000Z`) : null;
  if (!machineId || !itemId) throw new Error('اختر ماكينة وصنفًا.');
  if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    throw new Error('تاريخ الإنتاج غير صالح.');
  }
  if (!shift || (!activeShiftNames.includes(shift) && !allowLegacyShift)) {
    throw new Error('اختر وردية نشطة من القائمة.');
  }
  if (!Number.isSafeInteger(totalQuantity) || totalQuantity < 0) {
    throw new Error('إجمالي الإنتاج يجب أن يكون عددًا صحيحًا غير سالب.');
  }
  if (notes.length > 1000) throw new Error('الملاحظات يجب ألا تتجاوز 1000 حرف.');
  return { machineId, itemId, date, shift, totalQuantity, notes };
}

import assert from 'node:assert/strict';
import {
  DEFAULT_INJECTION_SHIFTS,
  normalizeInjectionProductionInput,
  normalizeInjectionShifts,
  validateInjectionShifts,
} from '../modules/injection/domain/injection.ts';

assert.deepEqual(DEFAULT_INJECTION_SHIFTS.map((shift) => shift.name), ['نهاري', 'ليلي']);
assert.deepEqual(
  normalizeInjectionShifts([{ id: 'evening', name: 'مسائي', isActive: true }]),
  [{ id: 'evening', name: 'مسائي', isActive: true }],
);
assert.throws(
  () => validateInjectionShifts([{ id: 'off', name: 'موقوفة', isActive: false }]),
  /وردية نشطة واحدة على الأقل/,
);
assert.throws(
  () => validateInjectionShifts([
    { id: 'one', name: 'ليلية', isActive: true },
    { id: 'two', name: 'ليلية', isActive: true },
  ]),
  /غير مكررة/,
);

const production = normalizeInjectionProductionInput({
  machineId: 'machine-1',
  itemId: 'item-1',
  date: '2026-11-25',
  shift: 'مسائي',
  totalQuantity: 1250,
  notes: '',
}, ['مسائي']);
assert.deepEqual(production, {
  machineId: 'machine-1',
  itemId: 'item-1',
  date: '2026-11-25',
  shift: 'مسائي',
  totalQuantity: 1250,
  notes: '',
});
assert.throws(
  () => normalizeInjectionProductionInput({ ...production, shift: 'نهاري' }, ['مسائي']),
  /اختر وردية نشطة/,
);
assert.throws(
  () => normalizeInjectionProductionInput({ ...production, totalQuantity: -1 }, ['مسائي']),
  /غير سالب/,
);
assert.equal(normalizeInjectionProductionInput({ ...production, totalQuantity: 0 }, ['مسائي']).totalQuantity, 0);
assert.throws(
  () => normalizeInjectionProductionInput({ ...production, date: '2026-02-30' }, ['مسائي']),
  /تاريخ الإنتاج غير صالح/,
);

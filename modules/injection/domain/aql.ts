import {
  assertAqlPlanRange,
  STANDARD_AQL_LEVEL_II,
  type AqlPlanRange,
} from '@/modules/quality/domain/aql';

export const DEFAULT_INJECTION_AQL_PLANS: AqlPlanRange[] = STANDARD_AQL_LEVEL_II.map((plan, index) => ({
  ...plan,
  id: `injection-aql-${index + 1}`,
}));

export function normalizeInjectionAqlPlans(value: unknown): AqlPlanRange[] {
  if (value == null) return DEFAULT_INJECTION_AQL_PLANS.map((plan) => ({ ...plan }));
  if (!Array.isArray(value)) throw new Error('جدول AQL لإعدادات الحقن غير صالح.');
  if (value.length === 0) return DEFAULT_INJECTION_AQL_PLANS.map((plan) => ({ ...plan }));

  const plans = value.map((entry, index): AqlPlanRange => {
    if (!entry || typeof entry !== 'object') throw new Error('أحد نطاقات AQL غير صالح.');
    const row = entry as Record<string, unknown>;
    const plan: AqlPlanRange = {
      id: String(row.id ?? `injection-aql-${index + 1}`),
      batchMin: Number(row.batchMin),
      batchMax: Number(row.batchMax),
      sampleSize: Number(row.sampleSize),
      acceptLimit: Number(row.acceptLimit),
      rejectLimit: Number(row.rejectLimit),
      aqlLevel: String(row.aqlLevel ?? ''),
      notes: String(row.notes ?? ''),
      isActive: row.isActive !== false,
    };
    assertAqlPlanRange(plan);
    if (!plan.id.trim() || plan.id.length > 100 || !plan.aqlLevel.trim() || plan.aqlLevel.length > 100) {
      throw new Error('بيانات نطاق AQL غير صالحة.');
    }
    if ((plan.notes || '').length > 200) throw new Error('ملاحظات نطاق AQL أطول من المسموح.');
    return plan;
  });

  assertInjectionAqlPlans(plans);
  return plans.sort((left, right) => left.batchMin - right.batchMin);
}

export function assertInjectionAqlPlans(plans: AqlPlanRange[]): void {
  if (plans.length === 0 || plans.length > 50) {
    throw new Error('يجب أن يحتوي جدول AQL على نطاق واحد على الأقل وبحد أقصى 50 نطاقًا.');
  }
  const ids = new Set<string>();
  const active = plans.filter((plan) => plan.isActive !== false).sort((a, b) => a.batchMin - b.batchMin);
  if (active.length === 0) throw new Error('يجب إبقاء نطاق AQL واحد نشطًا على الأقل.');
  plans.forEach((plan) => {
    assertAqlPlanRange(plan);
    if (!plan.id || ids.has(plan.id)) throw new Error('معرفات نطاقات AQL يجب أن تكون فريدة.');
    ids.add(plan.id);
  });
  for (let index = 1; index < active.length; index += 1) {
    if (active[index].batchMin <= active[index - 1].batchMax) {
      throw new Error('نطاقات AQL النشطة لا يجوز أن تتداخل.');
    }
  }
}

import type { QualitySector } from './sector';

type ProductionTagOrderItem = {
  id: string;
  sector: QualitySector;
  displayOrder: number;
};

export function applyProductionTagOrder<T extends ProductionTagOrderItem>(
  tags: T[],
  sector: QualitySector | 'all',
  orderedIds: string[],
): T[] {
  const currentOrder = [...tags].sort((a, b) => a.displayOrder - b.displayOrder);
  const movableTags = currentOrder.filter((tag) => sector === 'all' || tag.sector === sector);
  const movableIds = new Set(movableTags.map((tag) => tag.id));
  if (
    orderedIds.length !== movableTags.length
    || new Set(orderedIds).size !== orderedIds.length
    || orderedIds.some((id) => !movableIds.has(id))
  ) {
    throw new Error('تعذر تغيير ترتيب الأوسمة؛ حدّث القائمة ثم حاول مرة أخرى.');
  }

  const byId = new Map(movableTags.map((tag) => [tag.id, tag]));
  const orderedTags = orderedIds.map((id) => {
    const tag = byId.get(id);
    if (!tag) throw new Error('تعذر تغيير ترتيب الأوسمة؛ حدّث القائمة ثم حاول مرة أخرى.');
    return tag;
  });
  let orderedIndex = 0;
  const nextTags = sector === 'all'
    ? orderedTags
    : currentOrder.map((tag) => (
      tag.sector === sector ? orderedTags[orderedIndex++] : tag
    ));

  return nextTags.map((tag, index) => ({ ...tag, displayOrder: index + 1 }));
}

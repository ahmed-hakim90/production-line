import type { QualityProductionTag } from '../model';

export interface ProductionLineOrderItem {
  id?: string;
  name?: string;
  code?: string;
  sortOrder?: number;
}

export function sortPalletAcceptanceTags(
  tags: QualityProductionTag[],
  lines: ProductionLineOrderItem[],
): QualityProductionTag[] {
  const lineIndex = new Map<string, number>();
  [...lines]
    .sort((a, b) => {
      const aOrder = Number(a.sortOrder || 0) || Number.MAX_SAFE_INTEGER;
      const bOrder = Number(b.sortOrder || 0) || Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
      const codeCompare = (a.code || '').localeCompare((b.code || ''), 'en', {
        numeric: true,
        sensitivity: 'base',
      });
      if (codeCompare !== 0) return codeCompare;
      return (a.name || '').localeCompare((b.name || ''), 'ar');
    })
    .forEach((line, index) => {
    if (line.id) lineIndex.set(line.id, index);
    });
  return [...tags].sort((a, b) => {
    const aIndex = a.lineId ? lineIndex.get(a.lineId) : undefined;
    const bIndex = b.lineId ? lineIndex.get(b.lineId) : undefined;
    if (aIndex !== undefined || bIndex !== undefined) {
      if (aIndex === undefined) return 1;
      if (bIndex === undefined) return -1;
      if (aIndex !== bIndex) return aIndex - bIndex;
    }
    const aLine = (a.lineName || '').trim();
    const bLine = (b.lineName || '').trim();
    if (aLine !== bLine) return aLine.localeCompare(bLine, 'ar');
    const orderDiff = (a.displayOrder || 0) - (b.displayOrder || 0);
    if (orderDiff !== 0) return orderDiff;
    return (a.productName || '').localeCompare(b.productName || '', 'ar');
  });
}

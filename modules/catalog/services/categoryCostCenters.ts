import type { CostCenter } from '../../../types';
import { costCenterService } from '../../costs/services/costCenterService';
import { formatCategoryBreadcrumb } from '../lib/categoryTree';
import { relabelCategoryBreadcrumbs } from '../lib/categoryProducts';
import type { ProductCategory } from './categoryService';

const usesCategoryScope = (center: CostCenter): boolean =>
  center.productScope === 'category' && (center.productCategories?.length ?? 0) > 0;

/** Cost centers whose cost is spread over the products of this category. */
export async function findCostCentersUsingCategory(
  categoryId: string,
  categories: ProductCategory[],
): Promise<CostCenter[]> {
  const label = formatCategoryBreadcrumb(categories, categoryId);
  if (!label) return [];
  const centers = await costCenterService.getAll();
  return centers.filter(
    (center) => usesCategoryScope(center) && center.productCategories!.includes(label),
  );
}

/**
 * Cost centers store category breadcrumbs as text, so a rename or move would silently drop
 * the products from their allocation. Returns the names of centers left with the old text.
 */
export async function syncCostCenterCategoryLabels(
  before: ProductCategory[],
  after: ProductCategory[],
  canManage: boolean,
): Promise<{ updated: number; pending: string[] }> {
  let updated = 0;
  const pending: string[] = [];
  for (const center of (await costCenterService.getAll()).filter(usesCategoryScope)) {
    const productCategories = relabelCategoryBreadcrumbs(center.productCategories!, before, after);
    if (!productCategories || !center.id) continue;
    if (!canManage) {
      pending.push(center.name);
      continue;
    }
    try {
      // The callable resets type, productionCostingEnabled and manualAdjustment when omitted.
      await costCenterService.update(center.id, {
        type: center.type,
        productionCostingEnabled: center.productionCostingEnabled,
        manualAdjustment: center.manualAdjustment ?? 0,
        productCategories,
      });
      updated += 1;
    } catch {
      pending.push(center.name);
    }
  }
  return { updated, pending };
}

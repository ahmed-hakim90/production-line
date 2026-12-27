import type { FirestoreProduct } from '../../../types';
import type { ProductCategory } from '../services/categoryService';
import { formatCategoryBreadcrumb, normalizeCategoryName } from './categoryTree';

type CategoryRow = Pick<ProductCategory, 'id' | 'name' | 'parentId'>;
type ProductCategoryFields = Pick<
  FirestoreProduct,
  'id' | 'categoryId' | 'categoryName' | 'category' | 'model'
>;

/**
 * Products that belong to a category: linked by `categoryId`, or legacy rows that only
 * carry the category name. A name shared by several categories is ambiguous, so legacy
 * rows are not attributed to any of them.
 */
export function findCategoryProducts<T extends ProductCategoryFields>(
  category: CategoryRow,
  categories: CategoryRow[],
  products: T[],
): T[] {
  const nameKey = normalizeCategoryName(category.name);
  const nameIsUnique =
    Boolean(nameKey) &&
    categories.filter((row) => normalizeCategoryName(row.name) === nameKey).length === 1;

  return products.filter((product) => {
    const linkedId = product.categoryId?.trim();
    if (linkedId) return linkedId === category.id;
    if (!nameIsUnique) return false;
    const legacyName = product.categoryName || product.category || product.model || '';
    return normalizeCategoryName(legacyName) === nameKey;
  });
}

/**
 * Cost centers scoped by category store the category breadcrumb text, not its id.
 * Rewrites those labels after a rename or move; returns null when nothing changed.
 */
export function relabelCategoryBreadcrumbs(
  labels: string[],
  before: CategoryRow[],
  after: CategoryRow[],
): string[] | null {
  const renamed = new Map<string, string>();
  for (const row of before) {
    if (!row.id) continue;
    const from = formatCategoryBreadcrumb(before, row.id);
    const to = formatCategoryBreadcrumb(after, row.id);
    if (from && to && from !== to) renamed.set(from, to);
  }
  if (!labels.some((label) => renamed.has(label))) return null;
  return Array.from(new Set(labels.map((label) => renamed.get(label) ?? label)));
}

import assert from 'node:assert/strict';
import {
  findCategoryProducts,
  relabelCategoryBreadcrumbs,
} from '../modules/catalog/lib/categoryProducts.ts';

const categories = [
  { id: 'kitchen', name: 'أجهزة مطبخ', parentId: null },
  { id: 'blender', name: 'خلاطات', parentId: 'kitchen' },
  { id: 'iron', name: 'مكاوي', parentId: null },
  { id: 'dup1', name: 'أخرى', parentId: null },
  { id: 'dup2', name: 'أخرى', parentId: 'kitchen' },
];
const products = [
  { id: 'linked', categoryId: 'blender', model: 'خلاطات' },
  { id: 'linked-stale-name', categoryId: 'blender', model: 'مكاوي' },
  { id: 'legacy', model: 'خلاطات ' },
  { id: 'legacy-ambiguous', model: 'أخرى' },
  { id: 'none', model: '' },
];
const idsIn = (categoryId: string) =>
  findCategoryProducts(categories.find((c) => c.id === categoryId)!, categories, products).map(
    (p) => p.id,
  );

assert.deepEqual(idsIn('blender'), ['linked', 'linked-stale-name', 'legacy']);
assert.deepEqual(idsIn('iron'), [], 'categoryId wins over a stale copied name');
assert.deepEqual(idsIn('dup1'), [], 'a shared name is ambiguous');
assert.deepEqual(idsIn('dup2'), []);

const renamed = categories.map((c) => (c.id === 'kitchen' ? { ...c, name: 'المطبخ' } : c));
assert.deepEqual(
  relabelCategoryBreadcrumbs(['أجهزة مطبخ > خلاطات', 'مكاوي'], categories, renamed),
  ['المطبخ > خلاطات', 'مكاوي'],
  'renaming a parent rewrites the breadcrumbs of its children',
);
assert.equal(relabelCategoryBreadcrumbs(['مكاوي'], categories, renamed), null);

console.log('category-products.test.ts: ok');

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '../../production/components/UI';
import type { ProductCategory } from '../services/categoryService';
import { CategoryTreeSelect } from './CategoryTreeSelect';

type Props = {
  category: ProductCategory | null;
  productCount: number;
  childrenCount: number;
  /** Cost centers that spread their cost over this category's products. */
  costCenterNames: string[];
  deleting: boolean;
  onConfirm: (moveProductsTo: string | null) => void;
  onClose: () => void;
};

export const DeleteCategoryDialog: React.FC<Props> = ({
  category,
  productCount,
  childrenCount,
  costCenterNames,
  deleting,
  onConfirm,
  onClose,
}) => {
  const [targetId, setTargetId] = useState<string | null>(null);

  useEffect(() => {
    setTargetId(null);
  }, [category?.id]);

  const hasChildren = childrenCount > 0;
  const needsTarget = !hasChildren && productCount > 0;

  return (
    <Dialog open={category !== null} onOpenChange={(open) => !open && !deleting && onClose()}>
      <DialogContent dir="rtl">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>حذف فئة «{category?.name}»</DialogTitle>
          <DialogDescription>
            {hasChildren
              ? `للفئة ${childrenCount} فئة فرعية. انقل الفئات الفرعية أو احذفها أولاً.`
              : needsTarget
                ? `الفئة بها ${productCount} منتج. اختر الفئة التي ستنتقل إليها المنتجات قبل الحذف.`
                : 'لا توجد منتجات في هذه الفئة. الحذف نهائي.'}
          </DialogDescription>
        </DialogHeader>

        {needsTarget && (
          <div className="space-y-2">
            <label htmlFor="delete-category-target" className="block text-sm font-bold">
              نقل المنتجات إلى
            </label>
            <CategoryTreeSelect
              id="delete-category-target"
              value={targetId}
              onChange={(id) => setTargetId(id)}
              excludeId={category?.id}
              disabled={deleting}
              required
              placeholder="اختر الفئة"
            />
          </div>
        )}

        {!hasChildren && costCenterNames.length > 0 && (
          <p className="rounded-md bg-[rgb(var(--color-warning)/0.1)] p-3 text-sm text-[rgb(var(--color-warning))]">
            مراكز تكلفة توزّع على هذه الفئة: {costCenterNames.join('، ')}. راجع فئاتها بعد الحذف.
          </p>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={deleting} onClick={onClose}>
            {hasChildren ? 'إغلاق' : 'إلغاء'}
          </Button>
          {!hasChildren && (
            <Button
              type="button"
              variant="danger"
              iconName="delete"
              tone="delete"
              disabled={deleting || (needsTarget && !targetId)}
              onClick={() => onConfirm(needsTarget ? targetId : null)}
            >
              {deleting ? 'جاري الحذف...' : needsTarget ? 'نقل المنتجات وحذف الفئة' : 'حذف الفئة'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

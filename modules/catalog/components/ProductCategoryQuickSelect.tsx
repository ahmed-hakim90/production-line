import React from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const NO_CATEGORY = '__none__';

type Props = {
  productName: string;
  categoryId: string | null | undefined;
  /** Shown when the product has no linked category, or its category is not selectable. */
  categoryLabel: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  onChange: (categoryId: string | null) => void;
};

/** Changes one product's category from inside a clickable product row or card. */
export const ProductCategoryQuickSelect: React.FC<Props> = ({
  productName,
  categoryId,
  categoryLabel,
  options,
  disabled = false,
  onChange,
}) => {
  const current = categoryId || '';
  const isListed = options.some((option) => option.value === current);

  return (
    // The menu is portaled, but React still bubbles its events to the row.
    <span
      className="inline-block max-w-full"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Select
        value={isListed ? current : ''}
        disabled={disabled}
        onValueChange={(value) => {
          if (!value) return;
          onChange(value === NO_CATEGORY ? null : value);
        }}
      >
        <SelectTrigger
          aria-label={`فئة ${productName}`}
          className="h-8 min-h-8 w-auto max-w-[220px] gap-1 px-2 py-1 text-xs font-bold"
        >
          <SelectValue placeholder={categoryLabel || 'بلا فئة'} />
        </SelectTrigger>
        <SelectContent dir="rtl" position="popper" className="max-h-72">
          {categoryLabel ? <SelectItem value={NO_CATEGORY}>بلا فئة</SelectItem> : null}
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  );
};

import type { QualityScrapReport } from '../model';

export interface QualityScrapAnalyticsItem {
  key: string;
  name: string;
  quantity: number;
  records: number;
}

export interface QualityScrapAnalytics {
  recordCount: number;
  totalQuantity: number;
  reasons: QualityScrapAnalyticsItem[];
  responsibles: QualityScrapAnalyticsItem[];
  products: QualityScrapAnalyticsItem[];
  lines: QualityScrapAnalyticsItem[];
}

function addToTotals(
  totals: Map<string, QualityScrapAnalyticsItem>,
  key: string,
  name: string,
  quantity: number,
  records = 1,
) {
  if (quantity <= 0) return;
  const current = totals.get(key);
  totals.set(key, {
    key,
    name,
    quantity: (current?.quantity || 0) + quantity,
    records: (current?.records || 0) + records,
  });
}

function sortedTotals(totals: Map<string, QualityScrapAnalyticsItem>) {
  return [...totals.values()].sort(
    (left, right) => right.quantity - left.quantity || left.name.localeCompare(right.name, 'ar'),
  );
}

export function buildQualityScrapAnalytics(rows: QualityScrapReport[]): QualityScrapAnalytics {
  const reasons = new Map<string, QualityScrapAnalyticsItem>();
  const responsibles = new Map<string, QualityScrapAnalyticsItem>();
  const products = new Map<string, QualityScrapAnalyticsItem>();
  const lines = new Map<string, QualityScrapAnalyticsItem>();
  let totalQuantity = 0;

  rows.forEach((row) => {
    const quantity = Math.max(0, Number(row.quantity) || 0);
    if (!quantity) return;
    totalQuantity += quantity;

    const reasonPeriods = row.periods?.filter((period) => period.quantity > 0) || [];
    if (reasonPeriods.length > 0) {
      reasonPeriods.forEach((period) => {
        const name = period.reasonLabel.trim() || 'غير محدد';
        addToTotals(reasons, name, name, period.quantity);
      });
    } else {
      const name = row.reasonLabel.trim() || 'غير محدد';
      addToTotals(reasons, name, name, quantity);
    }

    const responsible = row.responsibleName?.trim() || 'غير محدد';
    addToTotals(responsibles, responsible, responsible, quantity);

    const productName = row.productName.trim() || 'غير محدد';
    addToTotals(products, row.productId || productName, productName, quantity);

    const lineName = row.lineName.trim() || 'غير محدد';
    addToTotals(lines, row.lineId || lineName, lineName, quantity);
  });

  return {
    recordCount: rows.filter((row) => Number(row.quantity) > 0).length,
    totalQuantity,
    reasons: sortedTotals(reasons),
    responsibles: sortedTotals(responsibles),
    products: sortedTotals(products),
    lines: sortedTotals(lines),
  };
}

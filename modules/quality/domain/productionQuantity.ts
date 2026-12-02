export interface ProductionQuantityRow {
  date: string;
  lineId: string;
  productId: string;
  productName?: string;
  productCode?: string;
  quantityProduced: number;
}

export interface ProductionQualityContext {
  produced: number | null;
  pullCount: number;
  completedPullCount: number;
  pendingPullCount: number;
  inspectedSamples: number;
  defectCount: number;
  sampleSharePercent: number | null;
  defectRatePercent: number | null;
  defectDetails: Array<{ reasonId: string; reasonLabel: string; count: number }>;
}

/** Sum Hakim production-report quantities. Returns null when no report exists for that key. */
export function reportedProductionQuantity(
  reports: ProductionQuantityRow[],
  date: string,
  lineId: string,
  productId: string,
): number | null {
  const rows = reports.filter((row) => row.date === date && row.lineId === lineId && row.productId === productId);
  if (rows.length === 0) return null;
  return rows.reduce((sum, row) => sum + (Number(row.quantityProduced) || 0), 0);
}

export function buildProductionQualityContext(input: {
  reports: ProductionQuantityRow[];
  pulls: Array<{
    date: string;
    lineId: string;
    productId: string;
    status: 'pending' | 'completed';
    sampleCount: number;
    additionalSampleCount?: number;
    sampleCountSemantics?: 'base_plus_additional';
    defectCount: number;
    defects?: Array<{ reasonId?: string; reasonLabel?: string; count: number }>;
  }>;
  date: string;
  lineId: string;
  productId: string;
}): ProductionQualityContext {
  const produced = reportedProductionQuantity(input.reports, input.date, input.lineId, input.productId);
  const pulls = input.pulls.filter((row) =>
    row.date === input.date
    && row.lineId === input.lineId
    && row.productId === input.productId,
  );
  const completed = pulls.filter((row) => row.status === 'completed');
  const inspectedSamples = completed.reduce((sum, row) => {
    const base = Number(row.sampleCount) || 0;
    const additional = Number(row.additionalSampleCount) || 0;
    return sum + (row.sampleCountSemantics === 'base_plus_additional' ? base + additional : base);
  }, 0);
  const defectCount = completed.reduce((sum, row) => sum + (Number(row.defectCount) || 0), 0);
  const details = new Map<string, { reasonId: string; reasonLabel: string; count: number }>();
  completed.forEach((row) => {
    (row.defects || []).forEach((defect) => {
      const count = Number(defect.count) || 0;
      if (count <= 0) return;
      const reasonId = String(defect.reasonId || defect.reasonLabel || 'unknown');
      const reasonLabel = String(defect.reasonLabel || 'عيب غير محدد');
      const current = details.get(reasonId) || { reasonId, reasonLabel, count: 0 };
      current.count += count;
      details.set(reasonId, current);
    });
  });
  return {
    produced,
    pullCount: pulls.length,
    completedPullCount: completed.length,
    pendingPullCount: pulls.length - completed.length,
    inspectedSamples,
    defectCount,
    sampleSharePercent: produced != null && produced > 0
      ? Number(((inspectedSamples / produced) * 100).toFixed(2))
      : null,
    defectRatePercent: inspectedSamples > 0
      ? Number(((defectCount / inspectedSamples) * 100).toFixed(2))
      : null,
    defectDetails: [...details.values()].sort((left, right) =>
      right.count - left.count || left.reasonLabel.localeCompare(right.reasonLabel, 'ar')),
  };
}

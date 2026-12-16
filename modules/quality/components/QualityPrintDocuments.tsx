import { forwardRef, type ReactNode } from 'react';
import { FactoryPrintShell } from '@/src/components/erp/FactoryPrintShell';
import { FactoryPrintTable } from '@/src/components/erp/FactoryPrintTable';
import type { PrintTemplateSettings } from '@/types';
import { resolvePrintAccentHex } from '@/utils/printTheme';
import { resolvePrintDocumentConfig } from '@/utils/print/resolvePrintDocumentConfig';
import type { QualityPallet, QualitySecondSortReport, QualitySecondSortReturn } from '../model';
import { qualitySectorLabel, type QualitySector } from '../domain/sector';
import {
  QUALITY_PRINT_EMPTY,
  SECOND_SORT_PAPER,
  formatQualityCount,
  formatQualityDate,
  formatQualityRange,
  formatQualityShare,
  hourlyPrintRows,
  linePullPrintRows,
  palletDefectSummary,
  periodStatusPrintRows,
  type QualityReportTotals,
  type ScrapPrintRow,
} from '../print/qualityPrintModel';
import type { QualityHourlySample, QualityLinePull, QualityPeriodStatus } from '../model';

type FrameProps = {
  title: string;
  scope: string;
  printSettings?: PrintTemplateSettings;
  paperWidth?: string;
  minHeight?: string;
  dense?: boolean;
  fontSize?: string;
  meta?: Array<{ label: string; value: string }>;
  kpis?: Array<{ label: string; value: string }>;
  signatures?: Array<{ title: string; detail?: string }>;
  children: ReactNode;
};

const QualityPrintFrame = forwardRef<HTMLDivElement, FrameProps>(function QualityPrintFrame({
  title,
  scope,
  printSettings,
  paperWidth,
  minHeight,
  dense,
  fontSize,
  meta,
  kpis,
  signatures,
  children,
}, ref) {
  const doc = resolvePrintDocumentConfig(printSettings, 'qualityReport');
  return (
    <FactoryPrintShell
      ref={ref}
      companyName={doc.headerText}
      documentType={title}
      printDate={scope}
      footerTagline={doc.footerText}
      extraLines={doc.customLines}
      brandAccent={resolvePrintAccentHex(printSettings?.primaryColor)}
      paperWidth={paperWidth}
      minHeight={minHeight}
      dense={dense}
      fontSize={fontSize}
      headerVariant="letterhead"
      metaCards={doc.isFieldVisible('meta') ? meta : undefined}
      kpis={doc.isFieldVisible('kpis') ? kpis?.map((item) => ({ label: item.label, value: item.value })) : undefined}
      signatures={doc.isFieldVisible('signatures') ? signatures : undefined}
    >
      {children}
    </FactoryPrintShell>
  );
});

function EmptyPrint({ message = QUALITY_PRINT_EMPTY }: { message?: string }) {
  return <p>{message}</p>;
}

export const QualityHourlyPrint = forwardRef<HTMLDivElement, {
  date: string;
  rows: QualityHourlySample[];
  printSettings?: PrintTemplateSettings;
}>(function QualityHourlyPrint({ date, rows, printSettings }, ref) {
  const printable = hourlyPrintRows(rows);
  const defects = printable.flatMap((row) => row.defects.map((defect) => ({ ...defect, slotName: row.slotName, lineName: row.lineName })));
  return (
    <QualityPrintFrame
      ref={ref}
      title="تقرير العينات الساعية"
      scope={formatQualityDate(date)}
      printSettings={printSettings}
      meta={[{ label: 'التاريخ', value: formatQualityDate(date) }, { label: 'السجلات', value: formatQualityCount(printable.length) }]}
    >
      {printable.length === 0 ? <EmptyPrint /> : (
        <FactoryPrintTable
          printSettings={printSettings}
          tableLayout="auto"
          columns={[
            { key: 'slot', header: 'الفترة' },
            { key: 'line', header: 'الخط' },
            { key: 'product', header: 'المنتج' },
            { key: 'shift', header: 'الوردية' },
            { key: 'inspector', header: 'المراقب' },
            { key: 'samples', header: 'العينات' },
            { key: 'defects', header: 'العيوب' },
            { key: 'decision', header: 'القرار' },
            { key: 'notes', header: 'ملاحظات' },
          ]}
          rows={printable.map((row) => ({
            key: row.id,
            cells: {
              slot: row.slotName,
              line: row.lineName,
              product: row.productName,
              shift: row.shiftName,
              inspector: row.inspectorName,
              samples: formatQualityCount(row.sampleCount),
              defects: formatQualityCount(row.defectCount),
              decision: row.decision,
              notes: row.notes || '—',
            },
          }))}
        />
      )}
      {defects.length > 0 ? (
        <>
          <p>أسباب العيوب المسجلة</p>
          <FactoryPrintTable
            printSettings={printSettings}
            tableLayout="auto"
            columns={[
              { key: 'slot', header: 'الفترة' },
              { key: 'line', header: 'الخط' },
              { key: 'code', header: 'الكود' },
              { key: 'label', header: 'الوصف' },
              { key: 'count', header: 'العدد' },
              { key: 'notes', header: 'ملاحظة' },
              { key: 'inspector', header: 'اكتشفه المراقب' },
            ]}
            rows={defects.map((defect, index) => ({
              key: `${defect.slotName}-${index}`,
              cells: {
                slot: defect.slotName,
                line: defect.lineName,
                code: defect.code || '—',
                label: defect.label || '—',
                count: formatQualityCount(defect.count),
                notes: defect.notes || '—',
                inspector: defect.inspectorName || '—',
              },
            }))}
          />
        </>
      ) : null}
    </QualityPrintFrame>
  );
});

export const QualityLinePullPrint = forwardRef<HTMLDivElement, {
  date: string;
  rows: QualityLinePull[];
  periods: QualityPeriodStatus[];
  lineNames?: Record<string, string>;
  printSettings?: PrintTemplateSettings;
}>(function QualityLinePullPrint({ date, rows, periods, lineNames, printSettings }, ref) {
  const printable = linePullPrintRows(rows);
  const periodRows = periodStatusPrintRows(periods, lineNames);
  const defects = printable.flatMap((row) => row.defects.map((defect) => ({ ...defect, period: row.period, lineName: row.lineName })));
  const lineSummaries = [...new Set(printable.map((row) => `${row.period}|${row.lineName}`))].map((key) => {
    const matching = printable.filter((row) => `${row.period}|${row.lineName}` === key);
    return {
      id: key,
      period: matching[0]?.period || '',
      lineName: matching[0]?.lineName || '',
      pulls: matching.length,
      samples: matching.reduce((sum, row) => sum + row.sampleCount, 0),
      defects: matching.reduce((sum, row) => sum + row.defectCount, 0),
      accepted: matching.filter((row) => row.result === 'مقبولة').length,
      rejected: matching.filter((row) => row.result === 'مرفوضة').length,
      pending: matching.filter((row) => row.result === 'قيد الفحص').length,
    };
  }).sort((a, b) => b.period.localeCompare(a.period, 'ar', { numeric: true })
    || a.lineName.localeCompare(b.lineName, 'ar', { numeric: true }));
  return (
    <QualityPrintFrame
      ref={ref}
      title="تقرير سحب عينات الخطوط"
      scope={formatQualityDate(date)}
      printSettings={printSettings}
      meta={[{ label: 'التاريخ', value: formatQualityDate(date) }, { label: 'السحبات', value: formatQualityCount(printable.length) }]}
    >
      {printable.length === 0 ? <EmptyPrint /> : (
        <FactoryPrintTable
          printSettings={printSettings}
          tableLayout="auto"
          columns={[
            { key: 'period', header: 'الفترة' },
            { key: 'line', header: 'الخط' },
            { key: 'product', header: 'المنتج' },
            { key: 'station', header: 'المحطة' },
            { key: 'inspector', header: 'المراقب' },
            { key: 'samples', header: 'العينات' },
            { key: 'extra', header: 'الإضافي' },
            { key: 'primary', header: 'الأساسي' },
            { key: 'defects', header: 'العيوب' },
            { key: 'result', header: 'النتيجة' },
          ]}
          rows={printable.map((row) => ({
            key: row.id,
            cells: {
              period: row.period,
              line: row.lineName,
              product: row.productName,
              station: row.stationName,
              inspector: row.additionalInspectorName ? `${row.inspectorName} + ${row.additionalInspectorName}` : row.inspectorName,
              samples: formatQualityCount(row.sampleCount),
              extra: formatQualityCount(row.additionalSampleCount),
              primary: formatQualityCount(row.primarySampleCount),
              defects: formatQualityCount(row.defectCount),
              result: row.result,
            },
          }))}
        />
      )}
      {lineSummaries.length > 0 ? (
        <>
          <p>ملخص الخطوط بكل فترة</p>
          <FactoryPrintTable
            printSettings={printSettings}
            tableLayout="auto"
            columns={[
              { key: 'period', header: 'الفترة' },
              { key: 'line', header: 'الخط' },
              { key: 'pulls', header: 'السحبات' },
              { key: 'samples', header: 'العينات' },
              { key: 'defects', header: 'العيوب' },
              { key: 'accepted', header: 'مقبولة' },
              { key: 'rejected', header: 'مرفوضة' },
              { key: 'pending', header: 'قيد الفحص' },
            ]}
            rows={lineSummaries.map((summary) => ({
              key: summary.id,
              cells: {
                period: summary.period,
                line: summary.lineName,
                pulls: formatQualityCount(summary.pulls),
                samples: formatQualityCount(summary.samples),
                defects: formatQualityCount(summary.defects),
                accepted: formatQualityCount(summary.accepted),
                rejected: formatQualityCount(summary.rejected),
                pending: formatQualityCount(summary.pending),
              },
            }))}
          />
        </>
      ) : null}
      {printable.some((row) => row.notes || row.reopenReason) ? (
        <p>
          {printable.filter((row) => row.notes || row.reopenReason).map((row) => (
            `${row.period} / ${row.lineName}: ${row.notes || '—'}${row.reopenReason ? ` — إعادة فتح: ${row.reopenReason}` : ''}`
          )).join(' · ')}
        </p>
      ) : null}
      {defects.length > 0 ? (
        <FactoryPrintTable
          printSettings={printSettings}
          tableLayout="auto"
          columns={[
            { key: 'period', header: 'الفترة' },
            { key: 'line', header: 'الخط' },
            { key: 'code', header: 'الكود' },
            { key: 'label', header: 'الوصف' },
            { key: 'count', header: 'العدد' },
            { key: 'inspector', header: 'اكتشفه المراقب' },
          ]}
          rows={defects.map((defect, index) => ({
            key: `${defect.period}-${index}`,
            cells: {
              period: defect.period,
              line: defect.lineName,
              code: defect.code || '—',
              label: defect.label || '—',
              count: formatQualityCount(defect.count),
              inspector: defect.inspectorName || '—',
            },
          }))}
        />
      ) : null}
      {periodRows.length > 0 ? (
        <>
          <p>فترات متوقفة أو بدون سحب</p>
          <FactoryPrintTable
            printSettings={printSettings}
            tableLayout="auto"
            columns={[
              { key: 'slot', header: 'الفترة' },
              { key: 'line', header: 'الخط' },
              { key: 'stopped', header: 'الحالة' },
              { key: 'reason', header: 'السبب' },
            ]}
            rows={periodRows.map((row) => ({
              key: row.id,
              cells: {
                slot: row.slotKey,
                line: row.lineName,
                stopped: row.stopped ? 'متوقف' : 'بدون سحب',
                reason: row.reason || '—',
              },
            }))}
          />
        </>
      ) : null}
    </QualityPrintFrame>
  );
});

export const QualityScrapPrint = forwardRef<HTMLDivElement, {
  from: string;
  to: string;
  sector: QualitySector;
  rows: ScrapPrintRow[];
  printSettings?: PrintTemplateSettings;
}>(function QualityScrapPrint({ from, to, sector, rows, printSettings }, ref) {
  const showDate = from !== to;
  return (
    <QualityPrintFrame
      ref={ref}
      title="تقرير الهالك"
      scope={`${qualitySectorLabel(sector)} - ${formatQualityDate(from)}${from === to ? '' : ` إلى ${formatQualityDate(to)}`}`}
      printSettings={printSettings}
      meta={from === to ? [{ label: 'التاريخ', value: formatQualityDate(from) }] : []}
      kpis={[
        { label: 'عدد السجلات', value: formatQualityCount(rows.length) },
        { label: 'إجمالي الهالك', value: formatQualityCount(rows.reduce((sum, row) => sum + row.quantity, 0)) },
      ]}
    >
      {rows.length === 0 ? <EmptyPrint /> : (
        <FactoryPrintTable
          printSettings={printSettings}
          tableLayout="auto"
          columns={[
            ...(showDate ? [{ key: 'date', header: 'التاريخ' }] : []),
            { key: 'line', header: 'الخط' },
            { key: 'product', header: 'المنتج' },
            { key: 'part', header: 'اسم القطعة' },
            { key: 'reason', header: 'سبب الهالك' },
            { key: 'responsible', header: 'مسبب الهالك' },
            { key: 'quantity', header: 'الكمية' },
          ]}
          rows={rows.map((row) => ({
            key: row.id,
            cells: {
              date: formatQualityDate(row.reportDate),
              line: row.lineName,
              product: row.productName,
              part: row.partName || '—',
              reason: row.reasonLabel,
              responsible: row.responsibleName || '—',
              quantity: formatQualityCount(row.quantity),
            },
          }))}
        />
      )}
    </QualityPrintFrame>
  );
});

const totalLabel = (value: number | null, missing: string) =>
  value == null ? missing : formatQualityCount(value);

export const QualityPalletReportPrint = forwardRef<HTMLDivElement, {
  from: string;
  to: string;
  filters: string[];
  pallets: QualityPallet[];
  totals: QualityReportTotals;
  scrapDenied: boolean;
  printSettings?: PrintTemplateSettings;
}>(function QualityPalletReportPrint({ from, to, filters, pallets, totals, scrapDenied, printSettings }, ref) {
  const defects = palletDefectSummary(pallets);
  const doc = resolvePrintDocumentConfig(printSettings, 'qualityReport');
  return (
    <QualityPrintFrame
      ref={ref}
      title="تقرير الجودة"
      scope={formatQualityRange(from, to)}
      printSettings={printSettings}
      meta={[
        { label: 'النطاق', value: formatQualityRange(from, to) },
        { label: 'التصفية', value: filters.length ? filters.join(' · ') : 'بدون تصفية إضافية' },
      ]}
      kpis={doc.isFieldVisible('kpis') ? [
        { label: 'إنتاج التقارير', value: totalLabel(totals.reportedProduction, 'لا توجد تقارير أو التصفية لا تشمله') },
        { label: 'حجم الدفعات', value: formatQualityCount(totals.lotUnits) },
        { label: 'العينة المفحوصة', value: formatQualityCount(totals.inspected) },
        { label: 'عيوب الفحص', value: formatQualityCount(totals.defects) },
        { label: 'هالك', value: scrapDenied ? 'غير متاح' : totalLabel(totals.scrap, 'لا توجد سجلات هالك') },
      ] : undefined}
    >
      <p>إنتاج التقارير وحجم دفعة البالتة والعينة المفحوصة وعيوب الفحص والهالك أرقام مستقلة ولا تُجمع معاً.</p>
      {pallets.length === 0 ? <EmptyPrint /> : (
        <FactoryPrintTable
          printSettings={printSettings}
          tableLayout="auto"
          columns={[
            { key: 'date', header: 'التاريخ' },
            { key: 'pallet', header: 'البالتة' },
            { key: 'line', header: 'الخط' },
            { key: 'product', header: 'المنتج' },
            { key: 'order', header: 'أمر الشغل' },
            { key: 'lot', header: 'الدفعة' },
            { key: 'sample', header: 'العينة' },
            { key: 'defects', header: 'العيوب' },
            { key: 'status', header: 'الحالة' },
            { key: 'decision', header: 'القرار' },
          ]}
          rows={pallets.map((row) => ({
            key: row.id,
            cells: {
              date: formatQualityDate(row.date),
              pallet: formatQualityCount(row.palletNumber),
              line: row.lineName,
              product: row.productCode ? `${row.productName} (${row.productCode})` : row.productName,
              order: row.workOrderNumber || '—',
              lot: formatQualityCount(row.quantityOnPallet),
              sample: formatQualityCount(row.inspectedQuantity),
              defects: formatQualityCount(row.rejectedQuantity),
              status: row.inspectionStatus,
              decision: row.palletDecision,
            },
          }))}
        />
      )}
      {doc.isFieldVisible('defects') && defects.length > 0 ? (
        <FactoryPrintTable
          printSettings={printSettings}
          tableLayout="auto"
          columns={[
            { key: 'code', header: 'الكود' },
            { key: 'label', header: 'الوصف' },
            { key: 'count', header: 'العدد' },
          ]}
          rows={defects.map((defect) => ({
            key: `${defect.code}-${defect.label}`,
            cells: {
              code: defect.code || '—',
              label: defect.label || '—',
              count: formatQualityCount(defect.count),
            },
          }))}
        />
      ) : null}
    </QualityPrintFrame>
  );
});

export interface QualityAcceptanceBypassReportDraft {
  id: string;
  from: string;
  to: string;
  status: 'مقبول' | 'مرفوض';
  observations: string;
  defectDescription: string;
  notes: string;
  imageUrls: string[];
  reportImageUrls: string[];
  imageRefs?: Array<{ storagePath: string; imageUrl: string; createdAt: string }>;
  reportImageRefs?: Array<{ storagePath: string; imageUrl: string; createdAt: string }>;
  sampleFiles?: File[];
  reportFiles?: File[];
  qualityName?: string;
  productionName?: string;
  handlingName?: string;
  productName?: string;
  productCode?: string;
  lineName?: string;
  workOrderNumber?: string;
  quantity?: number;
  palletNumber?: number;
  inspectedQuantity?: number;
  rejectedQuantity?: number;
  overrideReason?: string;
}

export const QualityAcceptanceBypassPrint = forwardRef<HTMLDivElement, {
  draft: QualityAcceptanceBypassReportDraft;
  printSettings?: PrintTemplateSettings;
}>(function QualityAcceptanceBypassPrint({ draft, printSettings }, ref) {
  const model = draft.productCode
    ? `${draft.productName || 'موديل غير محدد'} (${draft.productCode})`
    : (draft.productName || 'موديل غير محدد');
  return (
    <QualityPrintFrame
      ref={ref}
      title="تقرير قبول بتجاوز"
      scope={`${formatQualityRange(draft.from, draft.to)} · ${draft.workOrderNumber || draft.id}`}
      printSettings={printSettings}
      paperWidth="297mm"
      minHeight="210mm"
      meta={[
        { label: 'الكمية', value: formatQualityCount(draft.quantity || 0) },
        { label: 'الخط', value: draft.lineName || '—' },
        { label: 'أمر الشغل', value: draft.workOrderNumber || '—' },
        { label: 'البالتة', value: formatQualityCount(draft.palletNumber || 0) },
      ]}
      signatures={[
        { title: 'أخصائي الجودة', detail: draft.qualityName || 'الاسم / التوقيع' },
        { title: 'مدير الإنتاج', detail: draft.productionName || 'الاسم / التوقيع' },
        { title: 'مسؤول الخطة', detail: draft.handlingName || 'الاسم / التوقيع' },
      ]}
    >
      <table style={{ width: '100%', borderCollapse: 'collapse', direction: 'rtl', tableLayout: 'fixed', border: '1.5px solid #334155' }}>
        <thead>
          <tr>
            {[
              ['الملاحظات', '17%'],
              ['القرار', '17%'],
              ['الكود', '11%'],
              ['اسم الموديل', '55%'],
            ].map(([label, width]) => (
              <th key={label} style={{ width, border: '1px solid #334155', background: '#f8fafc', padding: '8px 6px', textAlign: 'center', fontSize: '11px' }}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ border: '1px solid #334155', padding: '9px 7px', verticalAlign: 'top', minHeight: '42px' }}>{draft.observations || '—'}</td>
            <td style={{ border: '1px solid #334155', padding: '9px 7px', textAlign: 'center', fontWeight: 800 }}>
              <span style={{ marginInlineEnd: 10 }}>مقبول</span><span>{draft.status === 'مقبول' ? '☑' : '☐'}</span>
              <span style={{ marginInlineStart: 10 }}>مرفوض</span><span>{draft.status === 'مرفوض' ? '☑' : '☐'}</span>
            </td>
            <td style={{ border: '1px solid #334155', padding: '9px 7px', textAlign: 'center', direction: 'ltr' }}>{draft.productCode || '—'}</td>
            <td style={{ border: '1px solid #334155', padding: '9px 7px', textAlign: 'center', fontWeight: 800 }}>{model}</td>
          </tr>
        </tbody>
      </table>

      <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: '1fr 220px', gap: 12, direction: 'rtl' }}>
        <div>
          <div style={{ border: '1.5px solid #334155', borderRadius: 8, padding: '9px 10px', minHeight: 70 }}>
            <strong style={{ display: 'block', fontSize: 11, marginBottom: 5 }}>وصف السبب والتجاوز</strong>
            <span>{draft.defectDescription || draft.overrideReason || 'تم قبول القرار يدويًا دون وصف إضافي'}</span>
          </div>
          <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div style={{ border: '1px solid #94a3b8', borderRadius: 8, padding: '7px 9px' }}>
              <strong style={{ fontSize: 10 }}>الكمية المفحوصة</strong>
              <div style={{ fontSize: 15, fontWeight: 800, marginTop: 3 }}>{formatQualityCount(draft.inspectedQuantity || 0)}</div>
            </div>
            <div style={{ border: '1px solid #94a3b8', borderRadius: 8, padding: '7px 9px' }}>
              <strong style={{ fontSize: 10 }}>عدد العيوب المسجلة</strong>
              <div style={{ fontSize: 15, fontWeight: 800, marginTop: 3 }}>{formatQualityCount(draft.rejectedQuantity || 0)}</div>
            </div>
          </div>
          {draft.notes ? (
            <div style={{ marginTop: 8, border: '1px solid #94a3b8', borderRadius: 8, padding: '7px 9px', fontSize: 11 }}>
              <strong>الملاحظات:</strong> {draft.notes}
            </div>
          ) : null}
          {draft.reportImageUrls?.length ? (
            <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              {draft.reportImageUrls.slice(0, 6).map((url, index) => (
                <img key={`${url.slice(0, 24)}-${index}`} src={url} alt={`صورة التقرير الورقي ${index + 1}`} style={{ width: '100%', height: 110, border: '1px solid #cbd5e1', borderRadius: 8, objectFit: 'contain', background: '#fff' }} />
              ))}
            </div>
          ) : null}
        </div>
        <div style={{ border: '1.5px solid #334155', borderRadius: 10, minHeight: 150, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', background: '#fff' }}>
          {draft.imageUrls?.length ? (
            <div style={{ display: 'grid', width: '100%', gridTemplateColumns: draft.imageUrls.length > 1 ? '1fr 1fr' : '1fr', gap: 4, padding: 4 }}>
              {draft.imageUrls.slice(0, 4).map((url, index) => (
                <img key={`${url.slice(0, 24)}-${index}`} src={url} alt={`${model}-${index + 1}`} style={{ width: '100%', height: draft.imageUrls.length > 1 ? 72 : 150, objectFit: 'contain' }} />
              ))}
            </div>
          ) : (
            <span style={{ color: '#94a3b8', fontSize: 11, fontWeight: 700 }}>صورة العينة</span>
          )}
        </div>
      </div>
    </QualityPrintFrame>
  );
});

export const QualityPalletInspectionPrint = forwardRef<HTMLDivElement, {
  row: QualityPallet;
  printSettings?: PrintTemplateSettings;
}>(function QualityPalletInspectionPrint({ row, printSettings }, ref) {
  const defects = (row.defects || []).filter((defect) => defect.reasonLabel.trim() || defect.reasonCode.trim());
  return (
    <QualityPrintFrame
      ref={ref}
      title="تقرير فحص بالته AQL"
      scope={formatQualityDate(row.date)}
      printSettings={printSettings}
      meta={[
        { label: 'الخط', value: row.lineName },
        { label: 'المنتج', value: row.productCode ? `${row.productName} (${row.productCode})` : row.productName },
        { label: 'الوردية', value: row.shiftName || '—' },
        { label: 'أمر الشغل', value: row.workOrderNumber || '—' },
      ]}
    >
      <FactoryPrintTable
        printSettings={printSettings}
        tableLayout="auto"
        columns={[
          { key: 'pallet', header: 'البالتة' },
          { key: 'lot', header: 'الدفعة' },
          { key: 'sample', header: 'العينة' },
          { key: 'accept', header: 'القبول' },
          { key: 'reject', header: 'الرفض' },
          { key: 'inspected', header: 'المفحوص' },
          { key: 'defects', header: 'العيوب' },
          { key: 'status', header: 'الحالة' },
          { key: 'decision', header: 'القرار' },
        ]}
        rows={[{
          key: row.id,
          cells: {
            pallet: formatQualityCount(row.palletNumber),
            lot: formatQualityCount(row.quantityOnPallet),
            sample: formatQualityCount(row.sampleSizeRequired),
            accept: formatQualityCount(row.maxAllowedDefects),
            reject: formatQualityCount(row.rejectLimit),
            inspected: formatQualityCount(row.inspectedQuantity),
            defects: formatQualityCount(row.rejectedQuantity),
            status: row.inspectionStatus,
            decision: row.palletDecision,
          },
        }]}
      />
      <p>
        {`الاستلام ${row.receivedTime || '—'}`}
        {row.inspectionStartedAt ? ` — البدء ${row.inspectionStartedAt}` : ''}
        {row.inspectionCompletedAt ? ` — الإنهاء ${row.inspectionCompletedAt}` : ''}
        {row.inspectorName ? ` — المراقب ${row.inspectorName}` : ''}
      </p>
      {row.notes ? <p>{`ملاحظات: ${row.notes}`}</p> : null}
      {row.overrideReason ? <p>{`سبب التجاوز: ${row.overrideReason}`}</p> : null}
      {row.reopenReason ? <p>{`سبب إعادة الفتح: ${row.reopenReason}`}</p> : null}
      {defects.length > 0 ? (
        <FactoryPrintTable
          printSettings={printSettings}
          tableLayout="auto"
          columns={[
            { key: 'code', header: 'الكود' },
            { key: 'label', header: 'الوصف' },
            { key: 'count', header: 'العدد' },
            { key: 'notes', header: 'ملاحظة' },
          ]}
          rows={defects.map((defect, index) => ({
            key: defect.id || `${defect.reasonCode}-${index}`,
            cells: {
              code: defect.reasonCode || '—',
              label: defect.reasonLabel || '—',
              count: formatQualityCount(defect.count),
              notes: defect.notes || '—',
            },
          }))}
        />
      ) : null}
    </QualityPrintFrame>
  );
});

export const QualitySecondSortPrint = forwardRef<HTMLDivElement, {
  row: QualitySecondSortReport;
  includePhotos: boolean;
  printSettings?: PrintTemplateSettings;
}>(function QualitySecondSortPrint({ row, includePhotos, printSettings }, ref) {
  const fontPt = Math.round((row.fontScale || 100) / 10);
  return (
    <QualityPrintFrame
      ref={ref}
      title="تسليم الفرز الثاني"
      scope={formatQualityDate(row.reportDate)}
      printSettings={printSettings}
      paperWidth={SECOND_SORT_PAPER.width}
      minHeight={SECOND_SORT_PAPER.height}
      dense
      fontSize={`${fontPt}pt`}
      meta={[
        { label: 'الموديل', value: row.productCode ? `${row.productName} (${row.productCode})` : row.productName },
        { label: 'الكمية', value: formatQualityCount(row.quantity) },
        { label: 'نسبة الخصم', value: formatQualityShare(row.discountPercent / 100) },
        { label: 'الورق', value: SECOND_SORT_PAPER.labelAr },
      ]}
      signatures={(row.signatures || []).map((signature) => ({
        title: signature.title,
        detail: signature.name || 'الاسم / التوقيع',
      }))}
    >
      <p>{`المشكلة: ${row.problem}`}</p>
      <p>{`الاعتماد: ${row.approval || '—'}`}</p>
      {includePhotos && row.photos.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {row.photos.map((photo) => (
            <img key={photo.storagePath} src={photo.imageUrl} alt={row.problem} style={{ width: 120, maxWidth: '100%', height: 90, objectFit: 'contain' }} />
          ))}
        </div>
      ) : null}
      {!includePhotos && row.photos.length > 0 ? <p>الصور محفوظة في التخزين الخاص ولا تُعرض بهذه الصلاحية.</p> : null}
    </QualityPrintFrame>
  );
});

export const QualitySecondSortReturnPrint = forwardRef<HTMLDivElement, {
  row: QualitySecondSortReturn;
  printSettings?: PrintTemplateSettings;
}>(function QualitySecondSortReturnPrint({ row, printSettings }, ref) {
  return (
    <QualityPrintFrame
      ref={ref}
      title="إرجاع فرز ثاني لفرز أول"
      scope={formatQualityDate(row.reportDate)}
      printSettings={printSettings}
      paperWidth={SECOND_SORT_PAPER.width}
      minHeight={SECOND_SORT_PAPER.height}
      dense
      meta={[
        { label: 'المنتج', value: row.productCode ? `${row.productName} (${row.productCode})` : row.productName },
        { label: 'الكمية', value: formatQualityCount(row.quantity) },
        { label: 'الورق', value: SECOND_SORT_PAPER.labelAr },
      ]}
      signatures={(row.signatures || []).map((signature) => ({
        title: signature.title,
        detail: signature.name || 'الاسم / التوقيع',
      }))}
    >
      <p>{`الملاحظات: ${row.notes || '—'}`}</p>
    </QualityPrintFrame>
  );
});

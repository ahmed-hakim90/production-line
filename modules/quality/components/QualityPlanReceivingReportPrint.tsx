import { forwardRef } from 'react';
import { FactoryPrintShell } from '@/src/components/erp/FactoryPrintShell';
import type { PrintTemplateSettings } from '@/types';
import { resolvePrintDocumentConfig } from '@/utils/print/resolvePrintDocumentConfig';
import { resolvePrintAccentHex } from '@/utils/printTheme';

export interface QualityPlanReceivingReportRow {
  componentId: string;
  name: string;
  code: string;
  requiredQuantity: number;
  unitQuantity: number;
  defect: boolean;
  defectQuantity: number;
  defectReason: string;
  replacementQuantity: number;
  remainingQuantity: number;
  accepted: boolean;
  rejected: boolean;
}

export interface QualityPlanReceivingReportData {
  date: string;
  quantity: number;
  productName: string;
  productCode: string;
  lineName: string;
  rows: QualityPlanReceivingReportRow[];
}

const cell = {
  border: '1px solid #111827',
  padding: '7px 5px',
  textAlign: 'center' as const,
  verticalAlign: 'middle' as const,
};

export const QualityPlanReceivingReportPrint = forwardRef<HTMLDivElement, {
  data: QualityPlanReceivingReportData;
  printSettings?: PrintTemplateSettings;
}>(function QualityPlanReceivingReportPrint({ data, printSettings }, ref) {
  const doc = resolvePrintDocumentConfig(printSettings, 'qualityReport');
  const visibleRows = [...data.rows];
  while (visibleRows.length < 6) {
    visibleRows.push({ componentId: '', name: '', code: '', requiredQuantity: 0, unitQuantity: 0, defect: false, defectQuantity: 0, defectReason: '', replacementQuantity: 0, remainingQuantity: 0, accepted: false, rejected: false });
  }

  return (
    <FactoryPrintShell
      ref={ref}
      companyName={doc.headerText}
      documentType="تقرير استلام خطة"
      printDate=""
      footerTagline={doc.footerText}
      extraLines={doc.customLines}
      brandAccent={resolvePrintAccentHex(printSettings?.primaryColor)}
      paperWidth="297mm"
      minHeight="210mm"
      headerVariant="letterhead"
      showPrintDate={false}
    >
      <table style={{ width: '100%', borderCollapse: 'collapse', direction: 'rtl', tableLayout: 'fixed', border: '1.5px solid #111827', marginBottom: 24 }}>
        <tbody>
          <tr>
            <th style={{ ...cell, width: '16%', background: '#f8fafc' }}>التاريخ</th>
            <td style={{ ...cell, width: '34%', direction: 'ltr' }}>{data.date || '—'}</td>
            <th style={{ ...cell, width: '16%', background: '#f8fafc' }}>الصنف - الموديل</th>
            <td style={{ ...cell, width: '34%' }}>{data.productName}{data.productCode ? ` - ${data.productCode}` : ''}</td>
          </tr>
          <tr>
            <th style={{ ...cell, background: '#f8fafc' }}>الكمية</th>
            <td style={cell}>{data.quantity || '—'}</td>
            <th style={{ ...cell, background: '#f8fafc' }}>الخط</th>
            <td style={cell}>{data.lineName || '—'}</td>
          </tr>
        </tbody>
      </table>

      <table style={{ width: '100%', borderCollapse: 'collapse', direction: 'rtl', tableLayout: 'fixed', border: '1.5px solid #111827' }}>
        <thead>
          <tr>
            {[
              ['م', '4%'],
              ['اسم القطعة', '18%'],
              ['كود القطعة', '11%'],
              ['المطلوب', '8%'],
              ['عيب', '5%'],
              ['كمية العيب', '8%'],
              ['سبب العيب', '15%'],
              ['الاستبدال', '8%'],
              ['المتبقي', '8%'],
              ['قبول', '7%'],
              ['رفض', '8%'],
            ].map(([label, width]) => (
              <th key={label} style={{ ...cell, width, background: '#f8fafc', fontWeight: 800 }}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row, index) => (
            <tr key={`${row.code}-${index}`} style={{ height: 52 }}>
              <td style={cell}>{index + 1}</td>
              <td style={cell}>{row.name || '—'}</td>
              <td style={{ ...cell, direction: 'ltr' }}>{row.code || '—'}</td>
              <td style={cell}>{row.requiredQuantity || '—'}</td>
              <td style={cell}>{row.defect ? '☑' : '☐'}</td>
              <td style={cell}>{row.defectQuantity || ''}</td>
              <td style={cell}>{row.defectReason || ''}</td>
              <td style={cell}>{row.replacementQuantity || ''}</td>
              <td style={cell}>{row.remainingQuantity || ''}</td>
              <td style={{ ...cell, fontSize: 18 }}>{row.accepted ? '☑' : '☐'}</td>
              <td style={{ ...cell, fontSize: 18 }}>{row.rejected ? '☑' : '☐'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </FactoryPrintShell>
  );
});

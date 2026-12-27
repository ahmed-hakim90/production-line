import { forwardRef } from 'react';
import { FactoryPrintShell } from '@/src/components/erp/FactoryPrintShell';
import type { PrintTemplateSettings } from '@/types';
import { resolvePrintDocumentConfig } from '@/utils/print/resolvePrintDocumentConfig';
import { resolvePrintAccentHex } from '@/utils/printTheme';
import type { QualityPlanReceiving } from '../services/qualityPlanReceivingService';

export const QualityPlanReceivingPrint = forwardRef<HTMLDivElement, {
  plan: QualityPlanReceiving;
  printSettings?: PrintTemplateSettings;
}>(function QualityPlanReceivingPrint({ plan, printSettings }, ref) {
  const doc = resolvePrintDocumentConfig(printSettings, 'qualityReport');
  return (
    <FactoryPrintShell
      ref={ref}
      companyName={doc.headerText}
      documentType="تقرير استلام خطة المنتج"
      printDate={`${plan.productName}${plan.productCode ? ` (${plan.productCode})` : ''}`}
      footerTagline={doc.footerText}
      extraLines={doc.customLines}
      brandAccent={resolvePrintAccentHex(printSettings?.primaryColor)}
      paperWidth="297mm"
      minHeight="210mm"
      headerVariant="letterhead"
      metaCards={[
        { label: 'المنتج', value: plan.productName },
        { label: 'الكود', value: plan.productCode || '—' },
        { label: 'عدد الأجزاء', value: String(plan.components.length) },
      ]}
    >
      <table style={{ width: '100%', borderCollapse: 'collapse', direction: 'rtl', tableLayout: 'fixed', border: '1.5px solid #334155' }}>
        <thead>
          <tr>
            {[
              ['الجزء', '30%'],
              ['كود الجزء', '20%'],
              ['العدد', '12%'],
              ['الصورة', '38%'],
            ].map(([label, width]) => (
              <th key={label} style={{ width, border: '1px solid #334155', background: '#f8fafc', padding: '8px 6px', textAlign: 'center' }}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {plan.components.map((component) => (
            <tr key={component.id}>
              <td style={{ border: '1px solid #334155', padding: '8px', fontWeight: 800 }}>{component.name}</td>
              <td style={{ border: '1px solid #334155', padding: '8px', direction: 'ltr', textAlign: 'center' }}>{component.code || '—'}</td>
              <td style={{ border: '1px solid #334155', padding: '8px', textAlign: 'center', fontWeight: 800 }}>{component.quantity}</td>
              <td style={{ border: '1px solid #334155', padding: '5px', textAlign: 'center', height: 115 }}>
                {component.imageRef?.imageUrl
                  ? <img src={component.imageRef.imageUrl} alt={component.name} style={{ width: '100%', height: 105, objectFit: 'contain' }} />
                  : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </FactoryPrintShell>
  );
});

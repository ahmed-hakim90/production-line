import React from 'react';
import type { QualitySector } from '../domain/sector';
import { FactoryPrintShell } from '@/src/components/erp/FactoryPrintShell';

export interface PalletAcceptanceReportPrintData {
  reportDate: string;
  reportTime: string;
  lineName: string;
  productName: string;
  productCode: string;
  sector: QualitySector;
  palletNumber: number;
  quantity: number;
  decision: 'مقبول' | 'مرفوض';
  signatureDataUrl: string;
}

const englishNumber = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 });
const englishDate = (value: string) => {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${year}/${month}/${day}` : value;
};

export const PalletAcceptanceReportPrint = React.forwardRef<HTMLDivElement, { data: PalletAcceptanceReportPrintData }>(
  ({ data }, ref) => (
    <FactoryPrintShell
      ref={ref}
      companyName="مؤسسة المغربي"
      documentType="تقرير قبول ورفض البلتات"
      printDate={`${englishDate(data.reportDate)} - ${data.reportTime}`}
      paperWidth="210mm"
      minHeight="297mm"
      padding="12mm"
      fontFamily="Arial, sans-serif"
      fontSize="13px"
      metaCards={[
        { label: 'التاريخ', value: englishDate(data.reportDate) },
        { label: 'الوقت', value: data.reportTime },
        { label: 'القسم', value: data.sector === 'seria' ? 'السريا' : 'الأجهزة المنزلية' },
        { label: 'الخط', value: data.lineName },
      ]}
    >
      <table style={{ width: '100%', borderCollapse: 'collapse', direction: 'rtl', marginTop: 18, border: '1px solid #111' }}>
        <thead>
          <tr style={{ background: '#f1f5f9' }}>
            <th style={{ border: '1px solid #111', padding: 10 }}>المنتج / الكود</th>
            <th style={{ border: '1px solid #111', padding: 10 }}>رقم البلته</th>
            <th style={{ border: '1px solid #111', padding: 10 }}>الكمية</th>
            <th style={{ border: '1px solid #111', padding: 10 }}>القرار</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ border: '1px solid #111', padding: 12, textAlign: 'center' }}>{data.productName}{data.productCode ? ` / ${data.productCode}` : ''}</td>
            <td style={{ border: '1px solid #111', padding: 12, textAlign: 'center', direction: 'ltr', unicodeBidi: 'isolate' }}>{englishNumber(data.palletNumber)}</td>
            <td style={{ border: '1px solid #111', padding: 12, textAlign: 'center', direction: 'ltr', unicodeBidi: 'isolate' }}>{englishNumber(data.quantity)}</td>
            <td style={{ border: '1px solid #111', padding: 12, textAlign: 'center', color: data.decision === 'مقبول' ? '#047857' : '#b91c1c', fontWeight: 900 }}>{data.decision}</td>
          </tr>
        </tbody>
      </table>
      <div style={{ marginTop: 48, display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: 260, textAlign: 'center' }}>
          <p style={{ fontWeight: 900, marginBottom: 8 }}>توقيع أخصائي الجودة</p>
          {data.signatureDataUrl
            ? <img src={data.signatureDataUrl} alt="توقيع أخصائي الجودة" style={{ width: 240, height: 90, objectFit: 'contain' }} />
            : <div style={{ borderBottom: '1px dotted #111', height: 90 }} />}
        </div>
      </div>
    </FactoryPrintShell>
  ),
);

PalletAcceptanceReportPrint.displayName = 'PalletAcceptanceReportPrint';

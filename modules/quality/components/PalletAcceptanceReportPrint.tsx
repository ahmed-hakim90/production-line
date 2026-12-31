import React from 'react';
import type { QualitySector } from '../domain/sector';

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

const englishNumber = (value: number) =>
  value.toLocaleString('en-US', { maximumFractionDigits: 3 });

const englishDate = (value: string) => {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${year}/${month}/${day}` : value;
};

export const PalletAcceptanceReportPrint = React.forwardRef<
  HTMLDivElement,
  { data: PalletAcceptanceReportPrintData }
>(({ data }, ref) => (
  <div
    ref={ref}
    dir="rtl"
    style={{
      width: '297mm',
      height: '210mm',
      boxSizing: 'border-box',
      overflow: 'hidden',
      position: 'relative',
      background: '#fff',
      color: '#111827',
      fontFamily: '"Cairo", "Tajawal", "IBM Plex Sans Arabic", Arial, sans-serif',
      padding: '12mm 14mm',
      direction: 'rtl',
    }}
  >
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        height: '28mm',
        borderBottom: '2px solid #111',
        marginBottom: '6mm',
        paddingBottom: '4mm',
      }}
    >
      <div style={{ display: 'grid', gap: '2mm', textAlign: 'start' }}>
        <strong style={{ fontSize: '15pt', lineHeight: 1 }}>تقرير قبول ورفض البلته</strong>
        <span style={{ fontSize: '9pt', color: '#64748b', direction: 'ltr', unicodeBidi: 'isolate' }}>
          {englishDate(data.reportDate)} - {data.reportTime}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '5mm', marginInlineStart: 'auto' }}>
        <div style={{ display: 'grid', gap: '1mm', textAlign: 'end' }}>
          <strong style={{ fontSize: '20pt', lineHeight: 1 }}>المغربي</strong>
          <span style={{ fontSize: '11pt', fontWeight: 800, direction: 'ltr', unicodeBidi: 'isolate' }}>EL MAGHRABY</span>
        </div>
        <img src="/brand/elmaghraby-emblem.png" alt="" style={{ width: '26mm', height: '18mm', objectFit: 'contain' }} />
      </div>
    </header>
    <div style={{ textAlign: 'center', marginBottom: '10mm' }}>
      <div
        style={{
          display: 'inline-flex',
          width: '100%',
          minHeight: '65mm',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '18mm',
          border: '3mm solid',
          borderColor: data.decision === 'مقبول' ? '#16a34a' : '#dc2626',
          background: data.decision === 'مقبول' ? '#f0fdf4' : '#fef2f2',
          color: data.decision === 'مقبول' ? '#15803d' : '#b91c1c',
          fontSize: '82pt',
          fontWeight: 900,
          lineHeight: 1,
          padding: '5mm 12mm',
        }}
      >
        {data.decision === 'مقبول' ? 'مقبول' : 'مرفوض'}
      </div>
    </div>

    <table
      style={{
        width: '100%',
        borderCollapse: 'collapse',
        direction: 'rtl',
        border: '1px solid #cbd5e1',
        tableLayout: 'fixed',
      }}
    >
      <thead>
        <tr style={{ background: '#f1f5f9' }}>
          <th style={{ border: '1px solid #cbd5e1', padding: '4mm 2mm', fontSize: '17pt', fontWeight: 900 }}>الكمية</th>
          <th style={{ border: '1px solid #cbd5e1', padding: '4mm 2mm', fontSize: '17pt', fontWeight: 900, width: '27%' }}>المنتج</th>
          <th style={{ border: '1px solid #cbd5e1', padding: '4mm 2mm', fontSize: '17pt', fontWeight: 900 }}>التاريخ</th>
          <th style={{ border: '1px solid #cbd5e1', padding: '4mm 2mm', fontSize: '17pt', fontWeight: 900 }}>الخط</th>
          <th style={{ border: '1px solid #cbd5e1', padding: '4mm 2mm', fontSize: '17pt', fontWeight: 900 }}>الوقت</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style={{ border: '1px solid #cbd5e1', padding: '7mm 2mm', textAlign: 'center', direction: 'ltr', unicodeBidi: 'isolate', fontVariantNumeric: 'tabular-nums', fontSize: '22pt', fontWeight: 800 }}>{englishNumber(data.quantity)}</td>
          <td style={{ border: '1px solid #cbd5e1', padding: '7mm 2mm', textAlign: 'center', fontSize: '20pt', fontWeight: 900, lineHeight: 1.15, overflowWrap: 'anywhere' }}>{data.productName}</td>
          <td style={{ border: '1px solid #cbd5e1', padding: '7mm 2mm', textAlign: 'center', direction: 'ltr', unicodeBidi: 'isolate', fontVariantNumeric: 'tabular-nums', fontSize: '22pt', fontWeight: 800 }}>{englishDate(data.reportDate)}</td>
          <td style={{ border: '1px solid #cbd5e1', padding: '7mm 2mm', textAlign: 'center', fontSize: '20pt', fontWeight: 800, overflowWrap: 'anywhere' }}>{data.lineName}</td>
          <td style={{ border: '1px solid #cbd5e1', padding: '7mm 2mm', textAlign: 'center', direction: 'ltr', unicodeBidi: 'isolate', fontVariantNumeric: 'tabular-nums', fontSize: '22pt', fontWeight: 800 }}>{data.reportTime}</td>
        </tr>
      </tbody>
    </table>

    <div style={{ position: 'absolute', left: 0, right: 0, bottom: '12mm', display: 'flex', justifyContent: 'center' }}>
      <div style={{ width: '95mm', textAlign: 'center' }}>
        <p style={{ fontWeight: 900, margin: '0 0 2mm', fontSize: '22pt', textAlign: 'center' }}>أخصائي الجودة</p>
        {data.signatureDataUrl
          ? <img src={data.signatureDataUrl} alt="توقيع أخصائي الجودة" style={{ width: '95mm', height: '18mm', objectFit: 'contain' }} />
          : <div style={{ borderBottom: '1px dotted #111', height: '8mm' }} />}
      </div>
    </div>
  </div>
));

PalletAcceptanceReportPrint.displayName = 'PalletAcceptanceReportPrint';

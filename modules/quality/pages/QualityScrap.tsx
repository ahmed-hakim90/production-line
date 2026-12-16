import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Factory, House, Pencil, Printer, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAppStore } from '@/store/useAppStore';
import { usePermission } from '@/utils/permissions';
import { usePrintEngine } from '@/utils/printManager';
import { QualityNameCatalog } from '../components/QualityNameCatalog';
import { QualityScrapPrint } from '../components/QualityPrintDocuments';
import { monthBounds } from '../domain/qualityAnalytics';
import { localDateIso } from '../domain/time';
import type { QualityNamedReason, QualityScrapReport } from '../model';
import type { QualitySector } from '../domain/sector';
import { formatQualityDate, qualityRecordPrintAllowed, rowsMatchingTenant } from '../print/qualityPrintModel';
import { activeTenantId, qualityUserMessage } from '../services/qualityGateway';
import { qualityScrapReasonService, qualityScrapResponsibleService } from '../services/qualityCatalogService';
import { qualityScrapService } from '../services/qualitySecondSortService';
import { MasterSelect, QmsPage, useQualityMasters } from '../qms/QmsChrome';

const sectorLabels: Record<QualitySector, string> = {
  home: 'المنزلي',
  seria: 'السريا',
};

function scrapReason(row: QualityScrapReport): string {
  if (!row.periods?.length) return row.reasonLabel;
  return [...new Set(row.periods.map((period) => period.reasonLabel.trim()).filter(Boolean))].join('، ');
}

function rangeFor(
  mode: 'month' | 'range',
  month: string,
  fromDate: string,
  toDate: string,
): { from: string; to: string } | null {
  if (mode === 'month') return month ? monthBounds(month) : null;
  if (!fromDate || !toDate || fromDate > toDate) return null;
  return { from: fromDate, to: toDate };
}

export const QualityScrap: React.FC = () => {
  const { can } = usePermission();
  const permissions = useAppStore((state) => state.userPermissions);
  const printTemplate = useAppStore((state) => state.systemSettings.printTemplate);
  const { printDocument } = usePrintEngine();
  const masters = useQualityMasters();
  const canPrintScrap = qualityRecordPrintAllowed(permissions, 'quality.scrap.view');
  const canDeleteScrap = can('quality.records.delete');
  const today = localDateIso();
  const [rows, setRows] = useState<QualityScrapReport[]>([]);
  const [reasons, setReasons] = useState<QualityNamedReason[]>([]);
  const [responsibles, setResponsibles] = useState<QualityNamedReason[]>([]);
  const [sector, setSector] = useState<QualitySector>('home');
  const [periodMode, setPeriodMode] = useState<'month' | 'range'>('month');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [reportDate, setReportDate] = useState(today);
  const [lineId, setLineId] = useState('');
  const [productId, setProductId] = useState('');
  const [partName, setPartName] = useState('');
  const [reasonId, setReasonId] = useState('');
  const [responsibleName, setResponsibleName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [lineFilterId, setLineFilterId] = useState('');
  const [productFilterId, setProductFilterId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const activeRange = rangeFor(periodMode, month, fromDate, toDate);
  const sectorRows = useMemo(() => rows.filter((row) => row.sector === sector), [rows, sector]);
  const lineFilterOptions = useMemo(() => [...new Map(sectorRows.map((row) => {
    const value = row.lineId || row.lineName;
    return [value, { value, label: row.lineName }] as const;
  })).values()].sort((left, right) => left.label.localeCompare(right.label, 'ar')), [sectorRows]);
  const productFilterOptions = useMemo(() => [...new Map(sectorRows.map((row) => {
    const value = row.productId || row.productName;
    return [value, { value, label: row.productName }] as const;
  })).values()].sort((left, right) => left.label.localeCompare(right.label, 'ar')), [sectorRows]);
  const legacyResponsible = editingId
    ? rows.find((row) => row.id === editingId)?.responsibleName || ''
    : '';
  const legacyResponsibleValue = `legacy:${editingId}`;
  const hasLegacyResponsible = Boolean(
    legacyResponsible
      && !responsibles.some((responsible) => responsible.name === legacyResponsible),
  );
  const visibleRows = useMemo(() => sectorRows
    .filter((row) => !lineFilterId || (row.lineId || row.lineName) === lineFilterId)
    .filter((row) => !productFilterId || (row.productId || row.productName) === productFilterId)
    .sort((left, right) => left.reportDate.localeCompare(right.reportDate) || left.lineName.localeCompare(right.lineName, 'ar')),
  [sectorRows, lineFilterId, productFilterId]);
  const allVisibleSelected = visibleRows.length > 0 && visibleRows.every((row) => selectedIds.includes(row.id));

  const reloadRows = async () => {
    if (!activeRange) return;
    setLoading(true);
    try {
      setRows(await qualityScrapService.listRange(activeRange.from, activeRange.to));
    } finally {
      setLoading(false);
    }
  };

  const loadCatalogs = async () => {
    const [reasonRows, responsibleRows] = await Promise.all([
      qualityScrapReasonService.list(),
      qualityScrapResponsibleService.list(),
    ]);
    setReasons(reasonRows);
    setResponsibles(responsibleRows);
  };

  useEffect(() => {
    setSelectedIds([]);
    if (!activeRange) {
      setRows([]);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void qualityScrapService.listRange(activeRange.from, activeRange.to)
      .then((result) => { if (active) setRows(result); })
      .catch((error: unknown) => {
        if (active) {
          setRows([]);
          toast.error(qualityUserMessage(error, 'تعذر تحميل سجلات الهالك'));
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [periodMode, month, fromDate, toDate]);

  useEffect(() => {
    void loadCatalogs().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تحميل قوائم الهالك')));
  }, []);

  useEffect(() => {
    setSelectedIds([]);
  }, [sector, lineFilterId, productFilterId]);

  useEffect(() => {
    if (lineFilterId && !lineFilterOptions.some((option) => option.value === lineFilterId)) setLineFilterId('');
    if (productFilterId && !productFilterOptions.some((option) => option.value === productFilterId)) setProductFilterId('');
  }, [lineFilterOptions, productFilterOptions, lineFilterId, productFilterId]);

  const resetForm = () => {
    setEditingId('');
    setLineId('');
    setProductId('');
    setPartName('');
    setReasonId('');
    setResponsibleName('');
    setQuantity('');
    setReportDate(today);
  };

  const editRow = (row: QualityScrapReport) => {
    setEditingId(row.id);
    setSector(row.sector);
    setReportDate(row.reportDate);
    setLineId(row.lineId);
    setProductId(row.productId || '');
    setPartName(row.partName || '');
    setReasonId(row.reasonId || reasons.find((reason) => reason.name === row.reasonLabel)?.id || '');
    setResponsibleName(
      responsibles.find((responsible) => responsible.name === row.responsibleName)?.id
      || (row.responsibleName ? `legacy:${row.id}` : ''),
    );
    setQuantity(String(row.quantity));
    setSelectedIds([]);
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const line = masters.lines.find((item) => item.id === lineId);
    const product = masters.products.find((item) => item.id === productId);
    const reason = reasons.find((item) => item.id === reasonId);
    const responsible = responsibles.find((item) => item.id === responsibleName);
    const savedLegacyResponsible = responsibleName === legacyResponsibleValue ? legacyResponsible : '';
    const chosenResponsibleName = responsible?.name || savedLegacyResponsible;
    const parsedQuantity = Number(quantity);
    if (!line || !product || !reason || !chosenResponsibleName || !Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
      toast.error('أكمل الخط والمنتج وسبب الهالك ومسببه والكمية الصحيحة.');
      return;
    }

    setSaving(true);
    try {
      await qualityScrapService.save({
        id: editingId || undefined,
        reportDate,
        reportType: 'manual',
        lineId: line.id || '',
        lineName: line.name,
        productId: product.id || '',
        productName: product.name,
        partName: partName.trim(),
        sector,
        quantity: parsedQuantity,
        reasonId: reason.id,
        reasonLabel: reason.name,
        responsibleName: chosenResponsibleName,
        productionSupervisorName: '',
        qualitySupervisorName: '',
        recommendation: '',
      });
    } catch (error: unknown) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ سجل الهالك'));
      setSaving(false);
      return;
    }
    setSaving(false);
    toast.success(editingId ? 'تم تعديل سجل الهالك' : 'تم تسجيل الهالك');
    resetForm();
    await reloadRows().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تحديث السجلات')));
  };

  const toggleRow = (id: string) => {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((selectedId) => selectedId !== id);
      if (current.length >= 400) {
        toast.error('يمكن تحديد 400 سجل كحد أقصى؛ ضيّق الفترة ثم حاول مرة أخرى.');
        return current;
      }
      return [...current, id];
    });
  };

  const toggleVisibleSelection = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
      return;
    }
    if (visibleRows.length > 400) {
      toast.error('يمكن تحديد 400 سجل كحد أقصى؛ ضيّق الفترة ثم حاول مرة أخرى.');
      return;
    }
    setSelectedIds(visibleRows.map((row) => row.id));
  };

  const deleteSelected = async () => {
    if (!canDeleteScrap || selectedIds.length === 0) return;
    if (!window.confirm(`هل تريد حذف ${selectedIds.length} سجل هالك محدد؟`)) return;

    setDeleting(true);
    let deletedCount = 0;
    try {
      for (const id of selectedIds) {
        await qualityScrapService.remove(id);
        deletedCount += 1;
      }
      toast.success('تم حذف السجلات المحددة');
    } catch (error: unknown) {
      toast.error(
        deletedCount > 0
          ? `تم حذف ${deletedCount} سجل، وتعذر إكمال الحذف: ${qualityUserMessage(error, 'خطأ غير معروف')}`
          : qualityUserMessage(error, 'تعذر حذف السجلات المحددة'),
      );
    } finally {
      setDeleting(false);
      setSelectedIds([]);
      await reloadRows().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تحديث السجلات')));
    }
  };

  const printDailyReport = () => {
    const scoped = rowsMatchingTenant(visibleRows, activeTenantId());
    if (!canPrintScrap) {
      toast.error('تحتاج إلى صلاحية «طباعة مستندات الجودة» لطباعة التقرير.');
      return;
    }
    if (scoped.length === 0 || !activeRange) return;
    printDocument({
      documentTitle: `هالك-${sector}-${activeRange.from}-${activeRange.to}`,
      printSettings: printTemplate,
      render: (ref) => (
        <QualityScrapPrint
          ref={ref}
          from={activeRange.from}
          to={activeRange.to}
          sector={sector}
          printSettings={printTemplate}
          rows={scoped.map((row) => ({
            id: row.id,
            reportDate: row.reportDate,
            lineName: row.lineName,
            productName: row.productName,
            partName: row.partName || '',
            reasonLabel: scrapReason(row),
            reasonCode: '',
            responsibleName: row.responsibleName || '',
            quantity: row.quantity,
            slotName: '',
          }))}
        />
      ),
    });
  };

  return (
    <QmsPage title="الهالك" actions={
      <div className="qms-scrap-sectors" role="group" aria-label="قسم الهالك">
        {(['home', 'seria'] as const).map((option) => (
          <button
            key={option}
            type="button"
            className={sector === option ? 'qms-btn qms-btn-primary' : 'qms-btn qms-btn-ghost'}
            aria-pressed={sector === option}
            disabled={deleting || saving}
            onClick={() => {
              setSector(option);
              setLineFilterId('');
              setProductFilterId('');
            }}
          >
            {option === 'home' ? <House size={16} aria-hidden="true" /> : <Factory size={16} aria-hidden="true" />}
            {sectorLabels[option]}
          </button>
        ))}
      </div>
    }>
      <div className="qms-scrap-toolbar">
        <div className="qms-scrap-period-toggle" role="group" aria-label="فترة عرض سجلات الهالك">
          <button type="button" className={periodMode === 'month' ? 'qms-btn qms-btn-primary' : 'qms-btn qms-btn-ghost'} aria-pressed={periodMode === 'month'} onClick={() => setPeriodMode('month')}>شهر</button>
          <button type="button" className={periodMode === 'range' ? 'qms-btn qms-btn-primary' : 'qms-btn qms-btn-ghost'} aria-pressed={periodMode === 'range'} onClick={() => setPeriodMode('range')}>من يوم إلى يوم</button>
        </div>
        {periodMode === 'month' ? (
          <label>
            <span className="qms-label">الشهر</span>
            <input className="qms-input" type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
          </label>
        ) : (
          <>
            <label>
              <span className="qms-label">من يوم</span>
              <input className="qms-input" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
            </label>
            <label>
              <span className="qms-label">إلى يوم</span>
              <input className="qms-input" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
            </label>
          </>
        )}
        <label>
          <span className="qms-label">الخط المسجل له هالك</span>
          <select className="qms-input" value={lineFilterId} onChange={(event) => setLineFilterId(event.target.value)} disabled={loading || lineFilterOptions.length === 0}>
            <option value="">كل الخطوط المسجل لها</option>
            {lineFilterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label>
          <span className="qms-label">المنتج المسجل له هالك</span>
          <select className="qms-input" value={productFilterId} onChange={(event) => setProductFilterId(event.target.value)} disabled={loading || productFilterOptions.length === 0}>
            <option value="">كل المنتجات المسجل لها</option>
            {productFilterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <button type="button" className="qms-btn qms-btn-ghost" onClick={printDailyReport} disabled={visibleRows.length === 0 || loading}>
          <Printer size={17} aria-hidden="true" />
          طباعة التقرير
        </button>
      </div>
      {!activeRange ? <p className="qms-scrap-filter-error" role="alert">اختر الشهر أو نطاقاً صحيحاً من يوم إلى يوم.</p> : null}

      <form className="qms-card qms-scrap-form" onSubmit={(event) => void save(event)}>
        <MasterSelect
          label="الخط"
          value={lineId}
          onChange={setLineId}
          placeholder="اختر الخط"
          options={masters.lines.map((line) => ({ value: line.id || '', label: line.code ? `${line.name} (${line.code})` : line.name }))}
        />
        <MasterSelect
          label="المنتج"
          value={productId}
          onChange={setProductId}
          placeholder="اختر المنتج"
          options={masters.products.map((product) => ({ value: product.id || '', label: product.code ? `${product.name} (${product.code})` : product.name }))}
        />
        <label>
          <span className="qms-label">اسم القطعة <small>(اختياري)</small></span>
          <input className="qms-input" type="text" maxLength={150} value={partName} onChange={(event) => setPartName(event.target.value)} placeholder="اكتب اسم القطعة" />
        </label>
        <MasterSelect
          label="سبب الهالك"
          value={reasonId}
          onChange={setReasonId}
          placeholder="اختر السبب"
          emptyMessage="أضف سبباً من قائمة أسباب الهالك."
          options={reasons.map((reason) => ({ value: reason.id, label: reason.name }))}
        />
        <MasterSelect
          label="مسبب الهالك"
          value={responsibleName}
          onChange={setResponsibleName}
          placeholder="اختر مسبب الهالك"
          emptyMessage="أضف مسبباً من قائمة مسببي الهالك."
          options={[
            ...responsibles.map((responsible) => ({ value: responsible.id, label: responsible.name })),
            ...(hasLegacyResponsible ? [{ value: legacyResponsibleValue, label: `${legacyResponsible} (مسجل سابقاً)` }] : []),
          ]}
        />
        <label>
          <span className="qms-label">عدد الهالك</span>
          <input className="qms-input" type="number" min={1} step={1} value={quantity} onChange={(event) => setQuantity(event.target.value)} required placeholder="0" />
        </label>
        <label>
          <span className="qms-label">تاريخ تسجيل الهالك</span>
          <input className="qms-input" type="date" value={reportDate} onChange={(event) => setReportDate(event.target.value)} required disabled={Boolean(editingId) || saving} />
        </label>
        <div className="qms-scrap-form-actions">
          <button type="submit" className="qms-btn qms-btn-primary" disabled={saving || masters.referenceLoading || !can('quality.scrap.manage')}>
            {saving ? 'جارٍ الحفظ…' : editingId ? 'حفظ التعديل' : 'تسجيل الهالك'}
          </button>
          {editingId ? (
            <button type="button" className="qms-btn qms-btn-ghost" onClick={resetForm} disabled={saving}>
              <X size={16} aria-hidden="true" />
              إلغاء
            </button>
          ) : null}
        </div>
      </form>

      <section className="qms-card qms-scrap-records" aria-label={`سجلات الهالك - ${sectorLabels[sector]}`}>
        <div className="qms-scrap-records-toolbar">
          <span>{sectorLabels[sector]} — {activeRange ? `${activeRange.from} إلى ${activeRange.to}` : 'نطاق غير محدد'}</span>
          {selectedIds.length > 0 ? (
            <div className="qms-scrap-selection">
              <span>{selectedIds.length} محدد</span>
              {canDeleteScrap ? (
                <button type="button" className="qms-btn qms-btn-danger" onClick={() => void deleteSelected()} disabled={deleting}>
                  <Trash2 size={16} aria-hidden="true" />
                  {deleting ? 'جارٍ الحذف…' : 'حذف المحدد'}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="qms-table-wrap">
          <table className="qms-table qms-scrap-table">
            <thead>
              <tr>
                <th>
                  {canDeleteScrap ? (
                    <input type="checkbox" aria-label="تحديد كل السجلات" checked={allVisibleSelected} disabled={visibleRows.length === 0 || loading || deleting} onChange={toggleVisibleSelection} />
                  ) : null}
                </th>
                <th>الخط</th>
                <th>المنتج</th>
                <th>اسم القطعة</th>
                <th>سبب الهالك</th>
                <th>مسبب الهالك</th>
                <th>عدد الهالك</th>
                <th>تاريخ التسجيل</th>
                <th>تعديل</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr key={row.id} className={selectedIds.includes(row.id) ? 'qms-scrap-row-selected' : undefined}>
                  <td>
                    {canDeleteScrap ? (
                      <input type="checkbox" aria-label={`تحديد سجل ${row.lineName} - ${row.productName}`} checked={selectedIds.includes(row.id)} disabled={loading || deleting} onChange={() => toggleRow(row.id)} />
                    ) : null}
                  </td>
                  <td>{row.lineName}</td>
                  <td>{row.productName}</td>
                  <td>{row.partName || '—'}</td>
                  <td>{scrapReason(row)}</td>
                  <td>{row.responsibleName || '—'}</td>
                  <td>{row.quantity.toLocaleString('ar-EG')}</td>
                  <td>{formatQualityDate(row.reportDate)}</td>
                  <td>
                    {can('quality.scrap.manage') ? (
                      <button type="button" className="qms-btn qms-btn-ghost qms-scrap-edit" onClick={() => editRow(row)} disabled={(Boolean(editingId) && editingId !== row.id) || deleting} aria-label={`تعديل سجل ${row.lineName} - ${row.productName}`}>
                        <Pencil size={16} aria-hidden="true" />
                        تعديل
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && visibleRows.length === 0 ? <p className="qms-scrap-empty">لا توجد سجلات هالك مطابقة للفلاتر في هذا القسم.</p> : null}
        {loading ? <p className="qms-scrap-empty" role="status">جارٍ تحميل السجلات…</p> : null}
      </section>

      <section className="qms-scrap-catalogs" aria-label="قوائم الهالك">
        <details name="scrap-reasons-catalog" className="qms-card qms-scrap-catalog-disclosure">
          <summary>
            <span>قائمة أسباب الهالك <small>{reasons.length}</small></span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <QualityNameCatalog
            title="قائمة أسباب الهالك"
            showTitle={false}
            className="qms-scrap-catalog-inner"
            placeholder="اكتب سبب الهالك الجديد"
            names={reasons}
            canManage={can('quality.scrap.manage')}
            onCreate={(name) => qualityScrapReasonService.create(name).then(loadCatalogs)}
            onRename={(id, name) => qualityScrapReasonService.rename(id, name).then(loadCatalogs)}
            onRemove={async (id) => {
              await qualityScrapReasonService.remove(id);
              if (reasonId === id) setReasonId('');
              await loadCatalogs();
            }}
            onRemoveMany={async (ids) => {
              await qualityScrapReasonService.removeMany(ids);
              if (ids.includes(reasonId)) setReasonId('');
              await loadCatalogs();
            }}
          />
        </details>
        <details name="scrap-responsibles-catalog" className="qms-card qms-scrap-catalog-disclosure">
          <summary>
            <span>قائمة مسببي الهالك <small>{responsibles.length}</small></span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <QualityNameCatalog
            title="قائمة مسببي الهالك"
            showTitle={false}
            className="qms-scrap-catalog-inner"
            placeholder="اكتب اسم مسبب الهالك"
            emptyLabel="لا يوجد مسببو هالك محفوظون بعد."
            names={responsibles}
            canManage={can('quality.scrap.manage')}
            onCreate={(name) => qualityScrapResponsibleService.create(name).then(loadCatalogs)}
            onRename={(id, name) => qualityScrapResponsibleService.rename(id, name).then(loadCatalogs)}
            onRemove={async (id) => {
              await qualityScrapResponsibleService.remove(id);
              if (responsibleName === id) setResponsibleName('');
              await loadCatalogs();
            }}
            onRemoveMany={async (ids) => {
              await qualityScrapResponsibleService.removeMany(ids);
              if (ids.includes(responsibleName)) setResponsibleName('');
              await loadCatalogs();
            }}
          />
        </details>
      </section>
    </QmsPage>
  );
};

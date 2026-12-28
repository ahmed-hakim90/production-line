import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CheckCircle2, ChevronDown, ClipboardList, ClipboardPlus, Clock3, Download, Minus, PackageCheck, Plus, Settings2, XCircle } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermission } from '@/utils/permissions';
import { usePrintEngine } from '@/utils/printManager';
import { exportAsImage } from '@/utils/reportExport';
import { QualityLinePullPrint } from '../components/QualityPrintDocuments';
import { qualityRecordPrintAllowed, rowsMatchingTenant } from '../print/qualityPrintModel';
import { activeTenantId, qualityUserMessage } from '../services/qualityGateway';
import {
  distributeInspectorSampleCounts,
  totalLinePullSampleCount,
  validateAdditionalInspectorAssignments,
} from '../domain/samples';
import { formatTime12Hour, localDateIso } from '../domain/time';
import type {
  QualityDefectLine,
  QualityLinePull,
  QualityAdditionalInspector,
  QualityProductionTag,
  QualityReason,
  QualitySampleSlot,
  QualityStation,
  QualityTechnician,
} from '../model';
import { type QualitySector } from '../domain/sector';
import { qualitySampleService } from '../services/qualitySampleService';
import { qualitySettingsService, type QualityPolicySettings } from '../services/qualitySettingsService';
import { MasterSelect, QmsPage, SectorSwitch, matchesSector, useQualityMasters } from '../qms/QmsChrome';

interface PullEditDraft {
  id: string;
  originalStatus: QualityLinePull['status'];
  date: string;
  slotKey: string;
  startTime: string;
  endTime: string;
  productionTagId: string;
  lineId: string;
  lineName: string;
  productId: string;
  productName: string;
  sector: QualitySector;
  stationId: string;
  inspectorEmployeeId: string;
  inspectorName: string;
  additionalInspectorEmployeeId: string;
  additionalInspectors: QualityAdditionalInspector[];
  autoInspectorDistribution: boolean;
  sampleCount: number;
  additionalSampleCount: number;
  rejectLimit: number;
  defects: QualityDefectLine[];
  decisionMode: 'auto' | 'manual_accept' | 'manual_reject';
}

function formatEvaluationTime(time: string): string {
  return formatTime12Hour(time);
}


export const QualityLineSamples: React.FC = () => {
  const { can } = usePermission();
  const location = useLocation();
  const dailySummaryView = location.pathname.endsWith('/quality/hourly-evaluation');
  const permissions = useAppStore((state) => state.userPermissions);
  const printTemplate = useAppStore((state) => state.systemSettings.printTemplate);
  const { printDocument, printFromRef } = usePrintEngine();
  const canPrintSamples = qualityRecordPrintAllowed(permissions, 'quality.samples.view');
  const canCreatePull = can('quality.samples.inspect') || can('quality.settings.manage');
  const masters = useQualityMasters();
  const [date, setDate] = useState(localDateIso());
  const [slots, setSlots] = useState<QualitySampleSlot[]>([]);
  const [stations, setStations] = useState<QualityStation[]>([]);
  const [managedStations, setManagedStations] = useState<QualityStation[]>([]);
  const [technicians, setTechnicians] = useState<QualityTechnician[]>([]);
  const [managedSlots, setManagedSlots] = useState<QualitySampleSlot[]>([]);
  const [productionTags, setProductionTags] = useState<QualityProductionTag[]>([]);
  const [tagSampleCountDrafts, setTagSampleCountDrafts] = useState<Record<string, number>>({});
  const [rows, setRows] = useState<QualityLinePull[]>([]);
  const [policies, setPolicies] = useState<QualityPolicySettings>({ closeRequiresQualityApproval: false, lineSampleRejectLimit: 1 });
  const [slotKey, setSlotKey] = useState(() => {
    try {
      return localStorage.getItem(`quality:line-sample-slot:${activeTenantId()}`) || '';
    } catch {
      return '';
    }
  });
  const [sector, setSector] = useState<QualitySector | 'all'>('all');
  const [productionTagId, setProductionTagId] = useState('');
  const [lineId, setLineId] = useState('');
  const [stationId, setStationId] = useState('');
  const [expandedInspectorStationId, setExpandedInspectorStationId] = useState('');
  const [inspectorId, setInspectorId] = useState('');
  const [additionalInspectors, setAdditionalInspectors] = useState<QualityAdditionalInspector[]>([]);
  const [autoInspectorDistribution, setAutoInspectorDistribution] = useState(true);
  const [sampleCount, setSampleCount] = useState(10);
  const [rejectLimit, setRejectLimit] = useState(1);
  const [reasonId, setReasonId] = useState('');
  const [defectCount, setDefectCount] = useState(1);
  const [defectNotes, setDefectNotes] = useState('');
  const [defectInspectorId, setDefectInspectorId] = useState('');
  const [defects, setDefects] = useState<QualityDefectLine[]>([]);
  const [activeId, setActiveId] = useState('');
  const [completionRejectLimit, setCompletionRejectLimit] = useState(1);
  const [decisionMode, setDecisionMode] = useState<'auto' | 'manual_accept' | 'manual_reject'>('auto');
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [lineFilter, setLineFilter] = useState('');
  const [slotFilter, setSlotFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [collapsedSlotKeys, setCollapsedSlotKeys] = useState<Set<string> | null>(null);
  const [stationDialogOpen, setStationDialogOpen] = useState(false);
  const [stationDraft, setStationDraft] = useState({ id: '', name: '', technicianId: '' });
  const [slotDialogOpen, setSlotDialogOpen] = useState(false);
  const [slotDraft, setSlotDraft] = useState({ startTime: '', endTime: '' });
  const [editDraft, setEditDraft] = useState<PullEditDraft | null>(null);
  const [editReasonId, setEditReasonId] = useState('');
  const [editDefectCount, setEditDefectCount] = useState(1);
  const [editDefectNotes, setEditDefectNotes] = useState('');
  const [editDefectInspectorId, setEditDefectInspectorId] = useState('');
  const [newReasonDraft, setNewReasonDraft] = useState<Pick<QualityReason, 'labelAr' | 'category'>>({
    labelAr: '',
    category: '',
  });
  const [newReasonOpen, setNewReasonOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState('');
  const hourlySummaryRefs = useRef(new Map<string, HTMLElement>());
  const hourlySummaryDocumentRef = useRef<HTMLDivElement>(null);
  const [selectedPendingIds, setSelectedPendingIds] = useState<string[]>([]);
  const [evaluationScale, setEvaluationScale] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('quality:hourly-evaluation-scale') || 'null');
      if (saved && typeof saved.goodMax === 'number' && typeof saved.fairMax === 'number' && typeof saved.poorMax === 'number') return saved;
    } catch {}
    return { goodMax: 3, fairMax: 6, poorMax: 9 };
  });
  const [evaluationSignatures, setEvaluationSignatures] = useState<Array<{ title: string; name: string }>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('quality:hourly-evaluation-signatures') || 'null');
      if (Array.isArray(saved) && saved.every((item) => typeof item.title === 'string')) return saved;
    } catch {}
    return [
      { title: 'مدير الإنتاج', name: '' },
      { title: 'أخصائي الجودة', name: '' },
      { title: 'مشرف الخط', name: '' },
    ];
  });

  const load = async () => {
    setLoadingData(true);
    setLoadError('');
    try {
      const [nextSlots, nextStations, nextManagedStations, nextManagedSlots, nextRows, nextPolicies, nextProductionTags, nextTechnicians] = await Promise.all([
        qualitySettingsService.listSlots('line'),
        qualitySettingsService.listStations(),
        qualitySettingsService.listStations({ includeInactive: true, includeDeleted: true }),
        qualitySettingsService.listManagedSlots('line'),
        qualitySampleService.listPulls(date),
        qualitySettingsService.getPolicies(),
        qualitySettingsService.listProductionTags({ includeInactive: true }),
        qualitySettingsService.listTechnicians(),
      ]);
      setSlots(nextSlots);
      setStations(nextStations);
      setManagedStations(nextManagedStations);
      setManagedSlots(nextManagedSlots);
      const completedRows = nextRows.filter((row) => row.status === 'completed');
      const detailedRows = completedRows.length > 0
        ? await qualitySampleService.withPullDefects(completedRows)
        : [];
      const detailedRowsById = new Map(detailedRows.map((row) => [row.id, row]));
      setRows(nextRows.map((row) => ({
        ...row,
        defects: detailedRowsById.get(row.id)?.defects || [],
      })));
      setPolicies(nextPolicies);
      setProductionTags(nextProductionTags);
      setTechnicians(nextTechnicians);
      setRejectLimit(nextPolicies.lineSampleRejectLimit);
    } catch (error) {
      setLoadError(qualityUserMessage(error, 'تعذر تحميل بيانات الجودة'));
      throw error;
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    void load().catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تحميل بيانات سحب العينات')));
  }, [date]);

  useEffect(() => {
    setDefects([]);
    setReasonId('');
    setDefectCount(1);
    setDefectNotes('');
    const active = rows.find((row) => row.id === activeId);
    if (active) {
      setCompletionRejectLimit(active.rejectLimit ?? policies.lineSampleRejectLimit);
      setDecisionMode(active.decisionMode || 'auto');
    }
  }, [activeId]);

  useEffect(() => {
    setSelectedPendingIds([]);
  }, [date, lineFilter, slotFilter, statusFilter, sector]);

  const active = rows.find((row) => row.id === activeId);
  const visibleProductionTags = productionTags
    .filter((tag) => tag.isActive !== false)
    .filter((tag) => matchesSector(sector, tag.sector))
    .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
  const additionalAssignedCount = additionalInspectors.reduce((sum, item) => sum + item.sampleCount, 0);
  let primarySampleCount = Math.max(0, sampleCount - additionalAssignedCount);
  if (autoInspectorDistribution && additionalInspectors.length > 0) {
    const inspectorCount = additionalInspectors.length + 1;
    if (sampleCount >= inspectorCount) {
      primarySampleCount = distributeInspectorSampleCounts(sampleCount, inspectorCount)[0];
    } else {
      primarySampleCount = 0;
    }
  }
  const totalSampleCount = sampleCount;
  const visibleRows = rows.filter((row) => (
    (!lineFilter || row.lineId === lineFilter)
    && (!slotFilter || row.slotKey === slotFilter)
    && (statusFilter === 'all' || row.status === statusFilter)
    && (sector === 'all' || row.sector === sector)
  )).sort((a, b) =>
    (b.startTime || '').localeCompare(a.startTime || '', 'ar', { numeric: true })
    || (b.endTime || '').localeCompare(a.endTime || '', 'ar', { numeric: true })
    || (typeof b.createdAt === 'string' ? Date.parse(b.createdAt) : b.createdAt?.toMillis?.() || 0)
      - (typeof a.createdAt === 'string' ? Date.parse(a.createdAt) : a.createdAt?.toMillis?.() || 0)
    || a.lineName.localeCompare(b.lineName, 'ar', { numeric: true }));
  const lineFilterOptions = [...new Map(rows.map((row) => [row.lineId, { id: row.lineId, name: row.lineName }])).values()];

  const saveRejectLimit = async () => {
    setSaving(true);
    try {
      await qualitySettingsService.setPolicies({ lineSampleRejectLimit: rejectLimit });
      setPolicies((current) => ({ ...current, lineSampleRejectLimit: rejectLimit }));
      toast.success('تم حفظ حد الرفض التلقائي.');
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ حد الرفض.'));
    } finally {
      setSaving(false);
    }
  };

  const saveTagSampleCount = async (tag: QualityProductionTag) => {
    if (!can('quality.settings.manage')) return;
    const nextCount = tagSampleCountDrafts[tag.id] ?? tag.defaultSampleCount ?? 10;
    if (!Number.isInteger(nextCount) || nextCount < 1) {
      toast.error('عدد العينات يجب أن يكون عددًا صحيحًا أكبر من صفر.');
      return;
    }
    if (nextCount === (tag.defaultSampleCount || 10)) return;
    setSaving(true);
    try {
      await qualitySettingsService.updateProductionTagSampleCount(tag.id, nextCount);
      setProductionTags((current) => current.map((item) => item.id === tag.id
        ? { ...item, defaultSampleCount: nextCount }
        : item));
      toast.success(`تم حفظ عدد العينات الافتراضي لوسم ${tag.lineName}.`);
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ عدد العينات الافتراضي.'));
    } finally {
      setSaving(false);
    }
  };

  const applyCreateInspectorDistribution = (
    inspectors: QualityAdditionalInspector[],
    totalSampleCount = sampleCount,
  ) => {
    if (!autoInspectorDistribution || inspectors.length === 0) return inspectors;
    if (totalSampleCount < inspectors.length + 1) return inspectors;
    const counts = distributeInspectorSampleCounts(totalSampleCount, inspectors.length + 1).slice(1);
    return inspectors.map((item, index) => ({ ...item, sampleCount: counts[index] }));
  };

  const toggleAdditionalInspector = (technicianId: string) => {
    if (!technicianId) return;
    if (technicianId === selectedStation?.defaultInspectorTechnicianId) {
      toast.error('المراقب الإضافي يجب أن يكون مختلفًا عن المراقب الأساسي.');
      return;
    }
    const inspector = technicians.find((item) => item.id === technicianId && item.isActive !== false);
    if (!inspector) {
      toast.error('اختر فنيًا نشطًا من قائمة فنيي الجودة في الإعدادات.');
      return;
    }
    setAdditionalInspectors((current) => {
      const exists = current.some((item) => item.employeeId === technicianId);
      const next = exists
        ? current.filter((item) => item.employeeId !== technicianId)
        : [...current, { employeeId: inspector.id, employeeName: inspector.name, sampleCount: 1 }];
      return applyCreateInspectorDistribution(next);
    });
  };

  const updateAdditionalInspectorCount = (employeeId: string, count: number) => {
    setAdditionalInspectors((current) => current.map((item) => item.employeeId === employeeId
      ? { ...item, sampleCount: Math.max(0, Math.floor(count)) }
      : item));
  };

  const create = async () => {
    const slot = slots.find((item) => item.slotKey === slotKey);
    const tag = visibleProductionTags.find((item) => item.id === productionTagId);
    const line = tag
      ? { id: tag.lineId || `quality-tag:${tag.id}`, name: tag.lineName }
      : null;
    const product = tag
      ? { id: tag.productId, name: tag.productName }
      : null;
    const station = stations.find((item) => item.id === stationId);
    const inspectorRecord = technicians.find((item) => item.id === station?.defaultInspectorTechnicianId);
    const inspector = station
      ? {
        id: station.defaultInspectorEmployeeId || inspectorId || station.id,
        name: station.defaultInspectorName || inspectorRecord?.name || '',
      }
      : null;
    if (!slot || !tag || !line || !product || !station || !inspector) {
      toast.error('أكمل التاريخ والفترة ووسم الخط والمنتج ومحطة الفحص.');
      return;
    }
    try {
      validateAdditionalInspectorAssignments(additionalInspectors, inspector.id || '', sampleCount);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تحقق من توزيع عينات المراقبين.');
      return;
    }

    setSaving(true);
    try {
      await qualitySampleService.createPull({
        date,
        slotKey: slot.slotKey,
        startTime: slot.startTime,
        endTime: slot.endTime,
        lineId: line.id,
        lineName: line.name,
        productionTagId: tag.id,
        productId: product.id,
        productName: product.name,
        stationId: station.id,
        stationName: station.name,
        inspectorEmployeeId: inspector.id || '',
        inspectorName: inspector.name,
        additionalInspectors,
        additionalInspectorEmployeeId: additionalInspectors[0]?.employeeId,
        additionalInspectorName: additionalInspectors[0]?.employeeName,
        sampleCount,
        rejectLimit,
        sector: tag.sector,
      });
      toast.success('تم تسجيل السحبة وبدء الفحص.');
      setAdditionalInspectors([]);
      try {
        await load();
      } catch {
        toast.error('تم تسجيل السحبة، لكن تعذر تحديث القائمة. حدّث الصفحة وتأكد من ظهورها قبل إعادة التسجيل.');
      }
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر تسجيل السحبة.'));
    } finally {
      setSaving(false);
    }
  };

  const addDefect = () => {
    const reason = masters.reasons.find((item) => item.id === reasonId);
    if (!reason || !Number.isInteger(defectCount) || defectCount < 1) {
      toast.error('اختر سبب العيب وأدخل عددًا صحيحًا موجبًا.');
      return;
    }
    const defectInspector = defectInspectorId
      ? [
        { id: active?.inspectorEmployeeId || '', name: active?.inspectorName || '' },
        ...(active?.additionalInspectors || []).map((item) => ({ id: item.employeeId, name: item.employeeName })),
      ].find((item) => item.id === defectInspectorId)
      : null;
    setDefects((current) => [...current, {
      tenantId: '',
      reasonId: reason.id,
      reasonCode: reason.code,
      reasonLabel: reason.labelAr,
      count: defectCount,
      notes: defectNotes.trim(),
      inspectorEmployeeId: defectInspector?.id,
      inspectorName: defectInspector?.name,
    }]);
    setReasonId('');
    setDefectCount(1);
    setDefectNotes('');
    setDefectInspectorId('');
  };

  const updateDefectCount = (index: number, count: number) => {
    setDefects((current) => current.map((defect, itemIndex) => itemIndex === index
      ? { ...defect, count: Math.max(1, Math.floor(count)) }
      : defect));
  };

  const complete = async () => {
    if (!active) return;
    setSaving(true);
    try {
      const result = await qualitySampleService.completePull(active.id, {
        defects,
        rejectLimit: completionRejectLimit,
        decisionMode,
      });
      toast.success(result.palletRejected ? 'تم إنهاء السحبة بقرار: مرفوضة.' : 'تم إنهاء السحبة بقرار: مقبولة.');
      setDefects([]);
      setActiveId('');
      setInspectionOpen(false);
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر إنهاء الفحص.'));
    } finally {
      setSaving(false);
    }
  };

  const completeSelectedWithoutDefects = async () => {
    if (!can('quality.samples.inspect') || selectedPendingIds.length === 0) return;
    setSaving(true);
    let completedCount = 0;
    try {
      for (const id of selectedPendingIds) {
        const row = visibleRows.find((item) => item.id === id);
        if (!row || row.status !== 'pending') continue;
        await qualitySampleService.completePull(id, {
          defects: [],
          rejectLimit: row.rejectLimit ?? policies.lineSampleRejectLimit,
          decisionMode: 'manual_accept',
        });
        completedCount += 1;
      }
      setSelectedPendingIds([]);
      await load();
      toast.success(`تم إنهاء ${completedCount} سحبة بلا عيوب.`);
    } catch (error) {
      await load();
      toast.error(qualityUserMessage(error, 'تعذر إنهاء السحبات المحددة.'));
    } finally {
      setSaving(false);
    }
  };

  const openInspection = async (row: QualityLinePull) => {
    setActiveId(row.id);
    setDefects([]);
    setInspectionOpen(true);
    try {
      setDefects(await qualitySampleService.loadPullDefects(row.id));
    } catch (error) {
      // An empty form here would look like a clean pull and could be saved over the recorded defects.
      setInspectionOpen(false);
      toast.error(qualityUserMessage(error, 'تعذر تحميل عيوب السحبة.'));
    }
  };

  const openEdit = async (row: QualityLinePull) => {
    if (!can('quality.samples.inspect')) return;
    setSaving(true);
    try {
      const detailedDefects = await qualitySampleService.loadPullDefects(row.id);
      setEditDraft({
        id: row.id,
        originalStatus: row.status,
        date: row.date,
        slotKey: row.slotKey,
        startTime: row.startTime,
        endTime: row.endTime,
        productionTagId: row.productionTagId || `legacy:${row.id}`,
        lineId: row.lineId,
        lineName: row.lineName,
        productId: row.productId,
        productName: row.productName,
        sector: row.sector,
        stationId: row.stationId,
        inspectorEmployeeId: row.inspectorEmployeeId,
        inspectorName: row.inspectorName,
        additionalInspectorEmployeeId: row.additionalInspectorEmployeeId || '',
        additionalInspectors: row.additionalInspectors?.map((item) => ({ ...item }))
          || (row.additionalInspectorEmployeeId
            ? [{
              employeeId: row.additionalInspectorEmployeeId,
              employeeName: row.additionalInspectorName || '',
              sampleCount: row.additionalSampleCount || 0,
            }]
            : []),
        autoInspectorDistribution: false,
        sampleCount: totalLinePullSampleCount(row),
        additionalSampleCount: row.additionalSampleCount || 0,
        rejectLimit: row.rejectLimit ?? policies.lineSampleRejectLimit,
        defects: detailedDefects,
        decisionMode: row.decisionMode || 'auto',
      });
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر تحميل بيانات السحبة للتعديل.'));
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async () => {
    if (!editDraft) return;
    const tag = productionTags.find((item) => item.id === editDraft.productionTagId);
    const line = tag
      ? { id: tag.lineId || `quality-tag:${tag.id}`, name: tag.lineName }
      : { id: editDraft.lineId, name: editDraft.lineName };
    const product = tag
      ? { id: tag.productId, name: tag.productName }
      : { id: editDraft.productId, name: editDraft.productName };
    const sector = tag?.sector || editDraft.sector;
    const station = [...stations, ...managedStations].find((item) => item.id === editDraft.stationId);
    const inspectorRecord = technicians.find((item) => item.id === station?.defaultInspectorTechnicianId);
    const inspector = station
      ? {
        id: station.defaultInspectorEmployeeId || editDraft.inspectorEmployeeId || station.id,
        name: station.defaultInspectorName || inspectorRecord?.name || editDraft.inspectorName,
      }
      : null;
    const slot = [...slots, ...managedSlots].find((item) => item.slotKey === editDraft.slotKey);
    if (!line.id || !product.id || !station || !inspector || !slot) {
      toast.error('تحقق من اختيار الفترة ووسم الخط والمنتج والمحطة.');
      return;
    }
    try {
      validateAdditionalInspectorAssignments(editDraft.additionalInspectors, inspector?.id || '', editDraft.sampleCount);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تحقق من توزيع عينات المراقبين.');
      return;
    }
    setSaving(true);
    try {
      await qualitySampleService.savePullEdit(editDraft.id, {
        date: editDraft.date,
        slotKey: slot.slotKey,
        startTime: slot.startTime,
        endTime: slot.endTime,
        productionTagId: editDraft.productionTagId.startsWith('legacy:') ? undefined : editDraft.productionTagId,
        lineId: line.id,
        lineName: line.name,
        productId: product.id,
        productName: product.name,
        stationId: station.id,
        stationName: station.name,
        inspectorEmployeeId: inspector.id || '',
        inspectorName: inspector.name,
        additionalInspectors: editDraft.additionalInspectors,
        additionalInspectorEmployeeId: editDraft.additionalInspectors[0]?.employeeId,
        additionalInspectorName: editDraft.additionalInspectors[0]?.employeeName,
        sampleCount: editDraft.sampleCount,
        rejectLimit: editDraft.rejectLimit,
        sector,
        defects: editDraft.defects,
        decisionMode: editDraft.decisionMode,
      });
      toast.success('تم حفظ تعديلات السحبة بنجاح.');
      const dateChanged = date !== editDraft.date;
      setDate(editDraft.date);
      setEditDraft(null);
      if (!dateChanged) await load();
    } catch (error) {
      const message = qualityUserMessage(error, 'تعذر حفظ تعديلات السحبة.');
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const deletePull = async (row: QualityLinePull) => {
    if (!window.confirm(`هل تريد حذف سحبة ${row.lineName} للفترة ${formatEvaluationTime(row.startTime)}–${formatEvaluationTime(row.endTime)}؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    setSaving(true);
    try {
      await qualitySampleService.deletePull(row.id);
      toast.success('تم حذف السحبة.');
      if (activeId === row.id) {
        setActiveId('');
        setInspectionOpen(false);
      }
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حذف السحبة.'));
    } finally {
      setSaving(false);
    }
  };

  const updateEditDraft = <K extends keyof PullEditDraft,>(key: K, value: PullEditDraft[K]) => {
    setEditDraft((current) => current ? { ...current, [key]: value } : current);
  };

  const addEditDefect = () => {
    const reason = masters.reasons.find((item) => item.id === editReasonId);
    if (!reason || !Number.isInteger(editDefectCount) || editDefectCount < 1) {
      toast.error('اختر سبب العيب وأدخل عددًا صحيحًا موجبًا.');
      return;
    }
    const inspector = editDraft?.additionalInspectors.find((item) => item.employeeId === editDefectInspectorId);
    const defectInspector = editDefectInspectorId
      ? {
        id: inspector?.employeeId || editDraft?.inspectorEmployeeId || '',
        name: inspector?.employeeName || editDraft?.inspectorName || '',
      }
      : null;
    setEditDraft((current) => current ? {
      ...current,
      defects: [...current.defects, {
        tenantId: '',
        reasonId: reason.id,
        reasonCode: reason.code,
        reasonLabel: reason.labelAr,
        count: editDefectCount,
        notes: editDefectNotes.trim(),
        inspectorEmployeeId: defectInspector?.id,
        inspectorName: defectInspector?.name,
      }],
    } : current);
    setEditReasonId('');
    setEditDefectCount(1);
    setEditDefectNotes('');
    setEditDefectInspectorId('');
  };

  const saveNewReason = async () => {
    if (!can('quality.settings.manage')) return;
    setSaving(true);
    try {
      await qualitySettingsService.saveReason({
        ...newReasonDraft,
        category: newReasonDraft.category || 'عام',
        isActive: true,
      });
      await masters.reloadAux();
      const saved = (await qualitySettingsService.listReasons()).find((reason) => reason.labelAr === newReasonDraft.labelAr.trim());
      if (saved) {
        if (editDraft) setEditReasonId(saved.id);
        else setReasonId(saved.id);
      }
      toast.success('تمت إضافة سبب العيب.');
      setNewReasonDraft({ labelAr: '', category: '' });
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر إضافة سبب العيب.'));
    } finally {
      setSaving(false);
    }
  };

  const saveStation = async () => {
    setSaving(true);
    try {
      await qualitySettingsService.saveStation({
        id: stationDraft.id || undefined,
        name: stationDraft.name,
        defaultInspectorTechnicianId: stationDraft.technicianId,
      });
      toast.success('تم حفظ محطة الفحص.');
      setStationDraft({ id: '', name: '', technicianId: '' });
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ محطة الفحص.'));
    } finally {
      setSaving(false);
    }
  };

  const hideStation = async (station: QualityStation) => {
    if (!window.confirm(`إيقاف محطة «${station.name}»؟ ستظل بيانات السحبات السابقة محفوظة.`)) return;
    setSaving(true);
    try {
      await qualitySettingsService.hideStation(station.id);
      toast.success('تم إيقاف المحطة مع الاحتفاظ بالسجلات السابقة.');
      setStationDraft((current) => current.id === station.id ? { id: '', name: '', technicianId: '' } : current);
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر إيقاف محطة الفحص.'));
    } finally {
      setSaving(false);
    }
  };

  const activateStation = async (station: QualityStation) => {
    setSaving(true);
    try {
      await qualitySettingsService.activateStation(station.id);
      toast.success('تم تشغيل المحطة.');
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر تشغيل محطة الفحص.'));
    } finally {
      setSaving(false);
    }
  };

  const deleteStation = async (station: QualityStation) => {
    if (!window.confirm(`حذف محطة «${station.name}» من الإعدادات؟ ستظل السحبات السابقة محفوظة، ولن تظهر المحطة في الاختيارات الجديدة.`)) return;
    setSaving(true);
    try {
      await qualitySettingsService.deleteStation(station.id);
      toast.success('تم حذف المحطة مع الاحتفاظ بالسحبات السابقة.');
      setStationDraft((current) => current.id === station.id ? { id: '', name: '', technicianId: '' } : current);
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حذف محطة الفحص.'));
    } finally {
      setSaving(false);
    }
  };

  const saveSlot = async () => {
    setSaving(true);
    try {
      await qualitySettingsService.saveSlot({
        kind: 'line',
        slotKey: `line-${slotDraft.startTime}-${slotDraft.endTime}`,
        slotName: `${slotDraft.startTime} - ${slotDraft.endTime}`,
        startTime: slotDraft.startTime,
        endTime: slotDraft.endTime,
        displayOrder: managedSlots.length + 1,
        isActive: true,
      });
      toast.success('تم حفظ فترة السحب.');
      setSlotDraft({ startTime: '', endTime: '' });
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ فترة السحب.'));
    } finally {
      setSaving(false);
    }
  };

  const hideSlot = async (slot: QualitySampleSlot) => {
    if (!slot.id || slot.id.startsWith('standard-')) {
      toast.error('الفترات الافتراضية لا يمكن حذفها؛ أضف فترات مخصصة بدلًا منها.');
      return;
    }
    if (!window.confirm(`إيقاف الفترة ${formatEvaluationTime(slot.startTime)}–${formatEvaluationTime(slot.endTime)}؟ ستظل السحبات السابقة محفوظة.`)) return;
    setSaving(true);
    try {
      await qualitySettingsService.hideSlot(slot.id);
      toast.success('تم إيقاف الفترة مع الاحتفاظ بالسحبات السابقة.');
      await load();
    } catch (error) {
      toast.error(qualityUserMessage(error, 'تعذر إيقاف فترة السحب.'));
    } finally {
      setSaving(false);
    }
  };

  const editSlotOptions = editDraft
    ? [...slots, ...managedSlots.filter((slot) => slot.slotKey === editDraft.slotKey && !slots.some((activeSlot) => activeSlot.slotKey === slot.slotKey))]
    : slots;
  const editStations = editDraft
    ? [...stations, ...managedStations.filter((station) => station.id === editDraft.stationId && !stations.some((activeStation) => activeStation.id === station.id))]
    : stations;
  const editProductionTags = editDraft ? [
    ...productionTags.filter((tag) => tag.isActive !== false || tag.id === editDraft.productionTagId),
    ...(productionTags.some((tag) => tag.id === editDraft.productionTagId) ? [] : [{
      id: editDraft.productionTagId,
      tenantId: '',
      lineId: editDraft.lineId,
      lineName: editDraft.lineName,
      productId: editDraft.productId,
      productName: editDraft.productName,
      sector: editDraft.sector,
      isActive: true,
      displayOrder: 0,
    }]),
  ] : [];
  const editStation = editDraft ? editStations.find((station) => station.id === editDraft.stationId) : undefined;
  const editStationInspectorName = editDraft?.inspectorName
    || editStation?.defaultInspectorName
    || technicians.find((technician) => technician.id === editStation?.defaultInspectorTechnicianId)?.name
    || '';
  const editTotalSamples = editDraft?.sampleCount || 0;
  const editDefectTotal = editDraft?.defects.reduce((sum, defect) => sum + defect.count, 0) || 0;
  const pullSlotOptions = [...slots, ...managedSlots, ...rows.map((row) => ({
    id: row.slotKey,
    tenantId: row.tenantId,
    slotKey: row.slotKey,
    slotName: `${row.startTime} - ${row.endTime}`,
    startTime: row.startTime,
    endTime: row.endTime,
    displayOrder: 0,
    kind: 'line' as const,
    isActive: false,
  }))].filter((slot, index, all) => all.findIndex((candidate) => candidate.slotKey === slot.slotKey) === index);
  const selectedProductionTag = visibleProductionTags.find((tag) => tag.id === productionTagId);
  const selectedStation = stations.find((station) => station.id === stationId);
  const additionalInspectorChoices = technicians
    .filter((technician) => technician.isActive !== false
      && technician.id !== selectedStation?.defaultInspectorTechnicianId
      && !additionalInspectors.some((item) => item.employeeId === technician.id))
    .map((technician) => ({
      value: technician.id,
      label: `${technician.name} (${technician.code})`,
    }));
  const additionalInspectorHelp = loadError
    ? loadError
    : loadingData
      ? 'جارٍ تحميل فنيي الجودة...'
      : !stationId
        ? 'اختر محطة الفحص أولاً.'
        : technicians.length === 0
          ? 'أضف الفنيين من قسم «فنيون الجودة» في إعدادات الجودة أولاً.'
          : additionalInspectorChoices.length === 0
            ? 'لا يوجد فني آخر غير فني المحطة؛ اختر فنيًا آخر من قائمة فنيي الجودة.'
            : 'يظهر هنا الفنيون النشطون المسجلون في قسم «فنيون الجودة» بإعدادات الجودة.';
  const selectedSlot = slots.find((slot) => slot.slotKey === slotKey);
  const summaryCounts = {
    pending: visibleRows.filter((row) => row.status !== 'completed').length,
    accepted: visibleRows.filter((row) => row.status === 'completed' && !row.palletRejected).length,
    rejected: visibleRows.filter((row) => row.status === 'completed' && row.palletRejected).length,
    samples: visibleRows.reduce((sum, row) => sum + totalLinePullSampleCount(row), 0),
  };
  const hourlySummaries = [...new Set(visibleRows.map((row) => row.slotKey))].map((slotKey) => {
    const slotRows = visibleRows.filter((row) => row.slotKey === slotKey);
    const lineSummaries = [...new Set(slotRows.map((row) => row.lineId))].map((lineId) => {
      const lineRows = slotRows.filter((row) => row.lineId === lineId);
      const defectTotals = new Map<string, { label: string; count: number; inspectors: string[] }>();
      lineRows.forEach((row) => {
        (row.defects || []).forEach((defect) => {
          const current = defectTotals.get(defect.reasonId) || { label: defect.reasonLabel, count: 0, inspectors: [] };
          current.count += Number(defect.count || 0);
          if (defect.inspectorName && !current.inspectors.includes(defect.inspectorName)) {
            current.inspectors.push(defect.inspectorName);
          }
          defectTotals.set(defect.reasonId, current);
        });
      });
      const productNames = [...new Set(lineRows.map((row) => row.productName).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'ar', { numeric: true }));
      const inspectorNames = [...new Set(lineRows.flatMap((row) => [
        row.inspectorName,
        ...(row.additionalInspectors?.map((item) => item.employeeName) || []),
        ...(row.additionalInspectorName ? [row.additionalInspectorName] : []),
      ].filter((name): name is string => Boolean(name))))]
        .sort((a, b) => a.localeCompare(b, 'ar', { numeric: true }));
      return {
        lineId,
        lineName: lineRows[0]?.lineName || 'خط غير محدد',
        productNames,
        inspectorNames,
        pulls: lineRows.length,
        samples: lineRows.reduce((sum, row) => sum + totalLinePullSampleCount(row), 0),
        defects: lineRows.reduce((sum, row) => sum + row.defectCount, 0),
        accepted: lineRows.filter((row) => row.status === 'completed' && !row.palletRejected).length,
        rejected: lineRows.filter((row) => row.status === 'completed' && row.palletRejected).length,
        pending: lineRows.filter((row) => row.status !== 'completed').length,
        defectDetails: [...defectTotals.values()].sort((a, b) => b.count - a.count),
      };
    }).sort((a, b) => a.lineName.localeCompare(b.lineName, 'ar', { numeric: true }));
    return {
      slotKey,
      period: slotRows[0] ? `${slotRows[0].startTime}–${slotRows[0].endTime}` : '',
      pulls: slotRows.length,
      samples: slotRows.reduce((sum, row) => sum + totalLinePullSampleCount(row), 0),
      defects: slotRows.reduce((sum, row) => sum + row.defectCount, 0),
      rejected: slotRows.filter((row) => row.status === 'completed' && row.palletRejected).length,
      accepted: slotRows.filter((row) => row.status === 'completed' && !row.palletRejected).length,
      lineSummaries,
    };
  }).sort((a, b) => b.period.localeCompare(a.period, 'ar', { numeric: true }));
  const pullSetupSteps = [
    { label: 'الخط والمنتج', value: selectedProductionTag?.lineName || 'لم يتم الاختيار', complete: Boolean(selectedProductionTag) },
    { label: 'محطة الفحص', value: selectedStation?.name || 'لم يتم الاختيار', complete: Boolean(selectedStation) },
    { label: 'فترة السحب', value: selectedSlot ? `${formatEvaluationTime(selectedSlot.startTime)}–${formatEvaluationTime(selectedSlot.endTime)}` : 'لم يتم الاختيار', complete: Boolean(selectedSlot) },
  ];

  if (dailySummaryView) {
    const selectedLineName = masters.lines.find((line) => line.id === lineFilter)?.name || 'جميع الخطوط';
    const orderedLines = [...masters.lines].sort((left, right) =>
      (left.sortOrder ?? 0) - (right.sortOrder ?? 0)
      || left.name.localeCompare(right.name, 'ar', { numeric: true }));
    const activeLineIds = new Set(visibleRows.map((row) => row.lineId).filter(Boolean));
    const sectorLines = orderedLines
      .filter((line) => matchesSector(sector, masters.sectorOf('line', line.id)))
      .filter((line) => activeLineIds.has(line.id));
    const evaluationLines = lineFilter
      ? sectorLines.filter((line) => line.id === lineFilter)
      : sectorLines;
    const printSlots = [...slots]
      .sort((left, right) => left.startTime.localeCompare(right.startTime))
      .slice(0, 8);
    if (printSlots.length === 0) {
      printSlots.push(
        ...hourlySummaries
          .map((summary) => {
            const row = visibleRows.find((item) => item.slotKey === summary.slotKey);
            return row
              ? { id: row.slotKey, slotKey: row.slotKey, startTime: row.startTime, endTime: row.endTime }
              : null;
          })
          .filter((slot): slot is QualitySampleSlot => Boolean(slot))
          .sort((left, right) => left.startTime.localeCompare(right.startTime)),
      );
    }
    const lineDocuments = evaluationLines.map((line) => {
      const lineRows = visibleRows.filter((row) => row.lineId === line.id);
      const totalDefects = lineRows.reduce((sum, row) => sum + Number(row.defectCount || 0), 0);
      const totalSamples = lineRows.reduce((sum, row) => sum + totalLinePullSampleCount(row), 0);
      const totalAccepted = lineRows.filter((row) => row.status === 'completed' && !row.palletRejected).length;
      const totalRejected = lineRows.filter((row) => row.status === 'completed' && row.palletRejected).length;
      const pending = lineRows.filter((row) => row.status !== 'completed').length;
      return { line, lineRows, totalDefects, totalSamples, totalAccepted, totalRejected, pending };
    });
    return (
      <QmsPage
        title="ملخص الخطوط اليومي"
        subtitle="نموذج تقييم جودة سحب عينات الخطوط مع تجميع كل فترة بعرض الصفحة."
        actions={
          <div className="qms-row">
            <input className="qms-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
            <label>
              <span className="qms-label">الخط</span>
              <select
                className="qms-input"
                value={lineFilter}
                onChange={(event) => setLineFilter(event.target.value)}
              >
                <option value="">جميع الخطوط</option>
                {orderedLines
                  .filter((line) => activeLineIds.has(line.id))
                  .filter((line) => matchesSector(sector, masters.sectorOf('line', line.id)))
                  .map((line) => (
                  <option key={line.id} value={line.id || ''}>{line.name}</option>
                ))}
              </select>
            </label>
            <div>
              <span className="qms-label">القسم للطباعة</span>
              <SectorSwitch
                value={sector}
                onChange={(value) => {
                  setSector(value);
                  setLineFilter('');
                }}
              />
            </div>
            <button
              type="button"
              className="qms-btn qms-btn-ghost"
              onClick={() => {
                if (!hourlySummaryDocumentRef.current) {
                  toast.error('تعذر تجهيز نماذج تقييم الجودة للطباعة.');
                  return;
                }
                printFromRef(hourlySummaryDocumentRef, {
                  documentTitle: `تقييم-جودة-${selectedLineName}-${date}`,
                  pageStyle: '@page { size: A4 landscape; margin: 6mm; }',
                  ignoreGlobalStyles: false,
                });
              }}
            >
              طباعة A4 بالعرض
            </button>
            <button
              type="button"
              className="qms-btn qms-btn-primary"
              onClick={async () => {
                const node = hourlySummaryDocumentRef.current;
                if (!node) return;
                node.classList.add('is-exporting-hour');
                try {
                  await exportAsImage(node, `تقييم-جودة-${selectedLineName}-${date}`, { width: 1080, windowHeight: 1400 });
                  toast.success('تم تنزيل نموذج تقييم الخطوط اليومي.');
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'تعذر تنزيل النموذج.');
                } finally {
                  node.classList.remove('is-exporting-hour');
                }
              }}
            >
              <Download size={15} aria-hidden="true" />
              تنزيل النموذج
            </button>
          </div>
        }
      >
        <details className="qms-card qms-hourly-evaluation-settings no-print" style={{ marginBottom: 12 }}>
          <summary className="qms-label" style={{ cursor: 'pointer' }}>معادلة التقييم والتوقيعات</summary>
          <div className="qms-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(150px, 1fr))', marginTop: 10 }}>
            <label><span className="qms-label">تقييم 4 حتى العيوب</span><input className="qms-input" type="number" min={1} value={evaluationScale.goodMax} onChange={(event) => setEvaluationScale((current) => ({ ...current, goodMax: Math.max(1, Number(event.target.value) || 1) }))} /></label>
            <label><span className="qms-label">تقييم 3 حتى العيوب</span><input className="qms-input" type="number" min={1} value={evaluationScale.fairMax} onChange={(event) => setEvaluationScale((current) => ({ ...current, fairMax: Math.max(current.goodMax, Number(event.target.value) || current.goodMax) }))} /></label>
            <label><span className="qms-label">تقييم 2 حتى العيوب</span><input className="qms-input" type="number" min={1} value={evaluationScale.poorMax} onChange={(event) => setEvaluationScale((current) => ({ ...current, poorMax: Math.max(current.fairMax, Number(event.target.value) || current.fairMax) }))} /></label>
          </div>
          <div className="qms-row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="qms-btn qms-btn-primary" onClick={() => {
              localStorage.setItem('quality:hourly-evaluation-scale', JSON.stringify(evaluationScale));
              localStorage.setItem('quality:hourly-evaluation-signatures', JSON.stringify(evaluationSignatures));
              toast.success('تم حفظ معادلة التقييم والتوقيعات.');
            }}>حفظ إعدادات النموذج</button>
          </div>
          <div className="qms-hourly-evaluation-signature-settings">
            {evaluationSignatures.map((signature, index) => (
              <div className="qms-row" key={`${signature.title}-${index}`}>
                <label><span className="qms-label">عنوان التوقيع</span><input className="qms-input" maxLength={80} value={signature.title} onChange={(event) => setEvaluationSignatures((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item))} /></label>
                <label><span className="qms-label">الاسم</span><input className="qms-input" maxLength={80} value={signature.name} onChange={(event) => setEvaluationSignatures((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))} /></label>
                <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setEvaluationSignatures((current) => current.filter((_, itemIndex) => itemIndex !== index))}>حذف التوقيع</button>
              </div>
            ))}
            <button type="button" className="qms-btn qms-btn-ghost" disabled={evaluationSignatures.length >= 8} onClick={() => setEvaluationSignatures((current) => [...current, { title: 'توقيع', name: '' }])}>إضافة توقيع</button>
          </div>
        </details>
        <div
          className="qms-hourly-evaluation-pages"
          dir="rtl"
          ref={hourlySummaryDocumentRef}
          aria-label="نماذج تقييم جودة الخطوط اليومية"
        >
          {lineDocuments.map((document, documentIndex) => (
            <section
              className="qms-hourly-evaluation-document"
              key={document.line.id || 'all-lines'}
              aria-label={`نموذج تقييم جودة خط ${document.line.name}`}
            >
              <header className="qms-hourly-evaluation-header">
                <div>
                  <strong>نموذج تقييم الجودة اليومية لكل ساعة</strong>
                  <span>قسم الجودة — سحب عينات الخطوط</span>
                </div>
                <div className="qms-hourly-evaluation-brand" aria-label="المغربي EL MAGHRABY">
                  <b>المغربي</b>
                  <span>EL MAGHRABY</span>
                </div>
              </header>
              <div className="qms-hourly-evaluation-meta">
                <span><small>التاريخ</small><strong>{date}</strong></span>
                <span>
                  <small>الخط / المنتج</small>
                  <strong>
                    {document.line.name}
                    {' — '}
                    {[...new Set(document.lineRows.map((row) => row.productName).filter(Boolean))]
                      .sort((left, right) => left.localeCompare(right, 'ar', { numeric: true }))
                      .join('، ') || 'غير محدد'}
                  </strong>
                </span>
              </div>
              <div className="qms-hourly-evaluation-product-tables">
                {(() => {
                  const productNames = [...new Set(document.lineRows.map((row) => row.productName).filter(Boolean))]
                    .sort((left, right) => left.localeCompare(right, 'ar', { numeric: true }));
                  const products = productNames.length > 0 ? productNames : ['غير محدد'];
                  const hourlyEvaluations: number[] = [];
                  return products.map((productName) => (
                    <section className="qms-hourly-evaluation-product-table" key={productName}>
                      <h4>المنتج: {productName}</h4>
                      <table className="qms-hourly-evaluation-table">
                        <thead>
                          <tr>
                            <th>الفترة الزمنية</th>
                            <th>عدد السحبات</th>
                            <th>عدد العينات</th>
                            <th>عدد العيوب</th>
                            <th>العيوب</th>
                            <th>حالة الفحص</th>
                            <th>الإجراء التصحيحي</th>
                            <th>التقييم</th>
                          </tr>
                        </thead>
                        <tbody>
                          {printSlots.map((slot) => {
                            const slotRows = document.lineRows.filter((row) =>
                              row.slotKey === slot.slotKey
                              && (productName === 'غير محدد' ? !row.productName : row.productName === productName),
                            );
                            const defects = new Map<string, { label: string; count: number }>();
                            slotRows.forEach((row) => {
                              (row.defects || []).forEach((defect) => {
                                const key = defect.reasonId || defect.reasonLabel;
                                const current = defects.get(key) || { label: defect.reasonLabel, count: 0 };
                                current.count += Number(defect.count || 0);
                                defects.set(key, current);
                              });
                            });
                            const defectText = [...defects.values()]
                              .sort((left, right) => right.count - left.count)
                              .map((defect) => `${defect.label}: ${defect.count}`)
                              .join(' • ');
                            const completedRows = slotRows.filter((row) => row.status === 'completed');
                            const rejected = completedRows.filter((row) => row.palletRejected).length > 0;
                            const pending = slotRows.some((row) => row.status !== 'completed');
                            const defectCount = slotRows.reduce((sum, row) => sum + Number(row.defectCount || 0), 0);
                            const sampleCount = slotRows.reduce((sum, row) => sum + totalLinePullSampleCount(row), 0);
                            const result = rejected
                              ? 'مرفوض'
                              : pending
                                ? 'قيد الفحص'
                                : completedRows.length > 0
                                  ? 'مقبول'
                                  : 'لا توجد سحبة';
                            let evaluation: number | null = null;
                            if (completedRows.length > 0) {
                              evaluation = rejected
                                ? 0
                                : defectCount === 0
                                  ? 5
                                  : defectCount <= evaluationScale.goodMax
                                    ? 4
                                    : defectCount <= evaluationScale.fairMax
                                      ? 3
                                      : defectCount <= evaluationScale.poorMax
                                        ? 2
                                        : 1;
                              hourlyEvaluations.push(evaluation);
                            }
                            return (
                              <tr key={slot.slotKey}>
                                <td>{formatEvaluationTime(slot.startTime)}–{formatEvaluationTime(slot.endTime)}</td>
                                <td>{slotRows.length || '—'}</td>
                                <td>{sampleCount || '—'}</td>
                                <td>{completedRows.length ? defectCount : '—'}</td>
                                <td>{defectText || 'لا توجد عيوب'}</td>
                                <td className={rejected ? 'is-rejected' : pending ? 'is-pending' : completedRows.length > 0 ? 'is-accepted' : ''}>
                                  {rejected ? <span className="qms-rejected-circle">مرفوض</span> : result}
                                </td>
                                <td className="qms-evaluation-corrective">........................</td>
                                <td>{evaluation ?? '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </section>
                  ));
                })()}
              </div>
              <div className="qms-hourly-evaluation-totals">
                <div className="qms-hourly-evaluation-equation-title">
                  <strong>معادلة التقييم</strong>
                  <small>تعتمد النتيجة على نسبة العيوب وعدد السحبات المرفوضة</small>
                </div>
                <div className="qms-hourly-evaluation-equation-grid">
                  {(() => {
                    const evaluations: number[] = [];
                    const productNames = [...new Set(document.lineRows.map((row) => row.productName).filter(Boolean))];
                    const products = productNames.length > 0 ? productNames : ['غير محدد'];
                    products.forEach((productName) => {
                      printSlots.forEach((slot) => {
                        const rows = document.lineRows.filter((row) =>
                          row.slotKey === slot.slotKey
                          && (productName === 'غير محدد' ? !row.productName : row.productName === productName),
                        );
                        const completed = rows.filter((row) => row.status === 'completed');
                        if (completed.length === 0) return;
                        const rejected = completed.some((row) => row.palletRejected);
                        const defectCount = rows.reduce((sum, row) => sum + Number(row.defectCount || 0), 0);
                        evaluations.push(rejected
                          ? 0
                          : defectCount === 0
                            ? 5
                            : defectCount <= evaluationScale.goodMax
                              ? 4
                              : defectCount <= evaluationScale.fairMax
                                ? 3
                                : defectCount <= evaluationScale.poorMax
                                  ? 2
                                  : 1);
                      });
                    });
                    const average = evaluations.length > 0
                      ? evaluations.reduce((sum, value) => sum + value, 0) / evaluations.length
                      : null;
                    return (
                      <>
                        <span><small>التقييم العام</small><strong>{average == null ? '—' : average.toFixed(2)}</strong></span>
                      </>
                    );
                  })()}
                  <span><small>نسبة العيوب</small><strong>{document.totalSamples > 0 ? `${((document.totalDefects / document.totalSamples) * 100).toFixed(2)}%` : '0.00%'}</strong></span>
                  <span><small>العيوب المسجلة</small><strong>{document.totalDefects}</strong></span>
                  <span><small>إجمالي العينات</small><strong>{document.totalSamples}</strong></span>
                  <span><small>السحبات المقبولة</small><strong>{document.totalAccepted}</strong></span>
                  <span><small>السحبات المرفوضة</small><strong>{document.totalRejected}</strong></span>
                </div>
              </div>
              <footer className="qms-hourly-evaluation-signatures">
                {evaluationSignatures.map((signature, index) => (
                  <div key={`${signature.title}-${index}`}>
                    <span>{signature.title || 'توقيع'}</span>
                    <b>{signature.name || '........................'}</b>
                  </div>
                ))}
              </footer>
            </section>
          ))}
        </div>
      </QmsPage>
    );
  }

  return (
    <QmsPage
      title="سحب عينات الخطوط"
      subtitle="اختر وسم الخط والمنتج حسب القسم، ثم سجّل السحبة وابدأ الفحص."
      actions={
        <>
          {can('quality.settings.manage') ? (
            <button type="button" className="qms-btn qms-btn-dark qms-action-link" onClick={() => setStationDialogOpen(true)}>
              <Settings2 size={16} aria-hidden="true" />
              إدارة محطات الفحص
            </button>
          ) : null}
          {can('quality.settings.manage') ? (
            <button type="button" className="qms-btn qms-btn-primary qms-action-link" onClick={() => setSlotDialogOpen(true)}>
              <Clock3 size={16} aria-hidden="true" />
              إدارة فترات السحب
            </button>
          ) : null}
        </>
      }
    >
      <section className="qms-line-pull-overview" aria-label="ملخص سحبات العينات المعروضة">
        <div className="qms-line-stat qms-line-stat--total">
          <span className="qms-line-stat-icon" aria-hidden="true"><ClipboardList size={20} /></span>
          <span className="qms-line-stat-copy"><span>السحبات المعروضة</span><strong>{visibleRows.length}</strong></span>
        </div>
        <div className="qms-line-stat qms-line-stat--pending">
          <span className="qms-line-stat-icon" aria-hidden="true"><Clock3 size={20} /></span>
          <span className="qms-line-stat-copy"><span>قيد الفحص</span><strong>{summaryCounts.pending}</strong></span>
        </div>
        <div className="qms-line-stat qms-line-stat--accepted">
          <span className="qms-line-stat-icon" aria-hidden="true"><CheckCircle2 size={20} /></span>
          <span className="qms-line-stat-copy"><span>مقبولة</span><strong>{summaryCounts.accepted}</strong></span>
        </div>
        <div className="qms-line-stat qms-line-stat--rejected">
          <span className="qms-line-stat-icon" aria-hidden="true"><XCircle size={20} /></span>
          <span className="qms-line-stat-copy"><span>مرفوضة</span><strong>{summaryCounts.rejected}</strong></span>
        </div>
        <div className="qms-line-stat qms-line-stat--samples">
          <span className="qms-line-stat-icon" aria-hidden="true"><PackageCheck size={20} /></span>
          <span className="qms-line-stat-copy"><span>إجمالي العينات</span><strong>{summaryCounts.samples}</strong></span>
        </div>
      </section>

      <section className="qms-card qms-sticky-sector-switch">
        <div className="qms-sector-switch-heading">
          <h2 className="qms-title">القسم</h2>
          {canCreatePull ? (
            <button type="button" className="qms-btn qms-btn-primary qms-action-link" onClick={() => {
              document.getElementById('qms-pull-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}>
              <ClipboardPlus size={16} aria-hidden="true" />
              تسجيل السحبة
            </button>
          ) : null}
        </div>
        <SectorSwitch value={sector} onChange={(value) => {
          setSector(value);
          setProductionTagId('');
          setLineId('');
          setLineFilter('');
        }} />
        {visibleProductionTags.length === 0 ? (
          <p className="qms-muted">لا توجد أوسمة نشطة لهذا القسم. أضف وسم الخط والمنتج من إعدادات الجودة.</p>
        ) : null}
      </section>
      <section className="qms-card qms-reject-limit">
        <div className="qms-reject-limit-control">
          <label>
            <span className="qms-label">حد العيوب للرفض التلقائي للبالتة</span>
            <input
              className="qms-input"
              type="number"
              min={0}
              step={1}
              value={rejectLimit}
              disabled={!can('quality.settings.manage')}
              onChange={(event) => setRejectLimit(Math.max(0, Number(event.target.value)))}
            />
          </label>
          <p className="qms-muted">تُرفض البالتة تلقائيًا إذا تجاوز مجموع العيوب هذا الحد. يمكنك تعديل الحد لكل سحبة عند إنهاء الفحص.</p>
        </div>
        {can('quality.settings.manage') ? (
          <button type="button" className="qms-btn qms-btn-primary" disabled={saving} onClick={() => void saveRejectLimit()}>
            حفظ حد الرفض
          </button>
        ) : null}
      </section>

      <section
        id="qms-pull-form"
        className="qms-card qms-pull-form"
        onKeyDown={(event) => {
          const isControlShiftChord = (event.key === 'Shift' && event.ctrlKey)
            || (event.key === 'Control' && event.shiftKey);
          if (!isControlShiftChord || event.repeat || event.nativeEvent.isComposing) return;
          if (event.target instanceof HTMLElement && event.target.closest('textarea, [contenteditable="true"]')) return;
          event.preventDefault();
          if (!saving && canCreatePull) void create();
        }}
      >
        <div className="qms-pull-form-heading">
          <span className="qms-pull-form-mark" aria-hidden="true"><ClipboardPlus size={21} /></span>
          <div>
            <h2 className="qms-title">تسجيل سحبة عينات جديدة</h2>
            <p className="qms-muted">اختَر بيانات التشغيل أولًا، ثم حدّد حجم العينة وسجّل السحبة.</p>
          </div>
        </div>
        <div className="qms-form-actions qms-form-actions--quick">
          <button type="button" className="qms-btn qms-btn-primary" disabled={saving || !canCreatePull} onClick={() => void create()}>
            <ClipboardPlus size={16} aria-hidden="true" />
            تسجيل السحبة
          </button>
          <small className="qms-form-shortcut-hint">اختصار التسجيل: <kbd dir="ltr">Ctrl + Shift</kbd></small>
        </div>
        <div className="qms-pull-setup" aria-label="اكتمال بيانات السحبة">
          {pullSetupSteps.map((step, index) => (
            <div className={`qms-pull-setup-step${step.complete ? ' is-complete' : ''}`} key={step.label}>
              <span className="qms-pull-setup-number">{step.complete ? <CheckCircle2 size={17} aria-hidden="true" /> : index + 1}</span>
              <span><strong>{step.label}</strong><small>{step.value}</small></span>
            </div>
          ))}
        </div>
        <div className="qms-pull-selection-box">
          <div className="qms-pull-selection-column">
            <span className="qms-pull-selection-title">وسم الخط والمنتج</span>
            <div className="qms-pull-card-list">
              {visibleProductionTags.map((tag) => (
                <div className={`qms-pull-tag-card${productionTagId === tag.id ? ' is-selected' : ''}`} key={tag.id}>
                  <button
                    type="button"
                    className={`qms-pull-option-card${productionTagId === tag.id ? ' is-selected' : ''}`}
                    onClick={() => {
                      if (productionTagId !== tag.id) {
                        setSampleCount(tagSampleCountDrafts[tag.id] ?? tag.defaultSampleCount ?? 10);
                      }
                      setProductionTagId(tag.id);
                      setLineId(tag.lineId || `quality-tag:${tag.id}`);
                      const station = stations.find((item) => item.id === stationId);
                      setInspectorId(station?.defaultInspectorEmployeeId || '');
                    }}
                  >
                    <span className="qms-pull-option-mark">خط</span>
                    <span><strong>{tag.lineName}</strong><small>{tag.productName}</small></span>
                    {productionTagId === tag.id ? <CheckCircle2 size={18} aria-hidden="true" /> : null}
                  </button>
                  <label className="qms-pull-tag-sample-count">
                    <span>عدد العينات</span>
                    <input
                      className="qms-input"
                      type="number"
                      min={1}
                      step={1}
                      value={tagSampleCountDrafts[tag.id] ?? tag.defaultSampleCount ?? 10}
                      disabled={!can('quality.settings.manage') || saving}
                      aria-label={`عدد العينات الافتراضي ل${tag.lineName} - ${tag.productName}`}
                      onChange={(event) => {
                        const nextCount = Number(event.target.value);
                        setTagSampleCountDrafts((current) => ({ ...current, [tag.id]: nextCount }));
                        if (productionTagId === tag.id) setSampleCount(nextCount);
                      }}
                      onBlur={() => void saveTagSampleCount(tag)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                          event.preventDefault();
                          event.stopPropagation();
                          void saveTagSampleCount(tag);
                        }
                      }}
                    />
                  </label>
                </div>
              ))}
              {visibleProductionTags.length === 0 ? <p className="qms-muted">لا توجد أوسمة نشطة لهذا القسم.</p> : null}
            </div>
          </div>
          <div className="qms-pull-selection-column">
            <span className="qms-pull-selection-title">محطة الفحص والمراقب</span>
            <div className="qms-pull-card-list">
              {stations.map((station) => (
                <div
                  key={station.id}
                  className={`qms-station-option${stationId === station.id ? ' is-selected' : ''}`}
                >
                  <button
                    type="button"
                    className="qms-pull-option-card"
                    onClick={() => {
                      setStationId(station.id);
                      setInspectorId(station.defaultInspectorEmployeeId || '');
                      setAdditionalInspectors((current) => {
                        const next = current.filter((item) => item.employeeId !== station.defaultInspectorTechnicianId);
                        return applyCreateInspectorDistribution(next);
                      });
                    }}
                  >
                    <span className="qms-pull-option-mark is-station">محطة</span>
                    <span><strong>{station.name}</strong><small>{station.defaultInspectorName || 'المراقب غير محدد'}</small></span>
                  </button>
                  <button
                    type="button"
                    className="qms-station-expand"
                    aria-expanded={expandedInspectorStationId === station.id}
                    aria-label={expandedInspectorStationId === station.id ? `إغلاق مراقبي محطة ${station.name}` : `فتح مراقبي محطة ${station.name}`}
                    onClick={() => {
                      setStationId(station.id);
                      setInspectorId(station.defaultInspectorEmployeeId || '');
                      setExpandedInspectorStationId((current) => current === station.id ? '' : station.id);
                      setAdditionalInspectors((current) => {
                        const next = current.filter((item) => item.employeeId !== station.defaultInspectorTechnicianId);
                        return applyCreateInspectorDistribution(next);
                      });
                    }}
                  >
                    {expandedInspectorStationId === station.id ? <Minus size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                  </button>
                  {expandedInspectorStationId === station.id ? (
                    <div className="qms-station-inspector-picker">
                      <div className="qms-station-inspector-primary">
                        <span className="qms-pull-option-mark is-primary">أساسي</span>
                        <strong>{station.defaultInspectorName || 'المراقب الأساسي'}</strong>
                        {autoInspectorDistribution && additionalInspectors.length > 0 && sampleCount >= additionalInspectors.length + 1
                          ? <b>{distributeInspectorSampleCounts(sampleCount, additionalInspectors.length + 1)[0]} عينة</b>
                          : <b>{primarySampleCount} عينة</b>}
                      </div>
                      <div className="qms-station-inspector-options">
                        {technicians
                          .filter((technician) => technician.isActive !== false
                            && technician.id !== station.defaultInspectorTechnicianId)
                          .map((technician) => {
                            const selected = additionalInspectors.some((item) => item.employeeId === technician.id);
                            const assigned = additionalInspectors.find((item) => item.employeeId === technician.id);
                            return (
                              <label key={technician.id} className={selected ? 'is-selected' : ''}>
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={() => toggleAdditionalInspector(technician.id)}
                                />
                                <span><strong>{technician.name}</strong><small>{technician.code}</small></span>
                                {selected ? <b>{assigned?.sampleCount || 0} عينة</b> : null}
                              </label>
                            );
                          })}
                      </div>
                      {additionalInspectorHelp && technicians.length === 0 ? (
                        <small className="qms-muted">{additionalInspectorHelp}</small>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
              {stations.length === 0 ? <p className="qms-muted">لا توجد محطات نشطة.</p> : null}
            </div>
          </div>
        </div>
        <div className="qms-pull-form-grid">
          <label>
            <span className="qms-label">تاريخ السحب</span>
            <input className="qms-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <MasterSelect
            label="فترة السحب"
            value={slotKey}
            onChange={(value) => {
              setSlotKey(value);
              try {
                localStorage.setItem(`quality:line-sample-slot:${activeTenantId()}`, value);
              } catch {
                // localStorage can be unavailable in restricted browser sessions.
              }
            }}
            placeholder="اختر فترة السحب..."
            options={slots.map((slot) => ({ value: slot.slotKey, label: `${formatEvaluationTime(slot.startTime)}–${formatEvaluationTime(slot.endTime)}` }))}
          />
          <label>
            <span className="qms-label">إجمالي عينات السحبة</span>
            <input
              className="qms-input"
              type="number"
              min={1}
              step={1}
              value={sampleCount}
              onChange={(event) => {
                const nextCount = Number(event.target.value);
                setSampleCount(nextCount);
                if (autoInspectorDistribution) {
                  setAdditionalInspectors((current) => applyCreateInspectorDistribution(current, nextCount));
                }
              }}
            />
          </label>
        </div>
        <div className="qms-inspector-distribution">
          <div className="qms-inspector-distribution-header">
            <div>
              <strong>توزيع العينات على المراقبين</strong>
              <small>إجمالي السحبة {totalSampleCount} عينة؛ الباقي يُسجّل للآخر في القائمة.</small>
            </div>
            <label className="qms-auto-distribution">
              <input
                type="checkbox"
                checked={autoInspectorDistribution}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setAutoInspectorDistribution(enabled);
                  if (enabled) {
                    setAdditionalInspectors((current) => {
                      if (current.length === 0 || sampleCount < current.length + 1) return current;
                      const counts = distributeInspectorSampleCounts(sampleCount, current.length + 1).slice(1);
                      return current.map((item, index) => ({ ...item, sampleCount: counts[index] }));
                    });
                  }
                }}
              />
              <span>توزيع تلقائي</span>
            </label>
          </div>
          <div className="qms-inspector-split">
            <div className="qms-inspector-primary">
              <span className="qms-pull-option-mark is-primary">أساسي</span>
              <span><strong>{selectedStation?.defaultInspectorName || 'المراقب الأساسي للمحطة'}</strong><small>العدد التلقائي: {primarySampleCount} عينة</small></span>
            </div>
            {additionalInspectors.map((item) => (
              <div className="qms-inspector-additional" key={item.employeeId}>
                <span className="qms-pull-option-mark is-additional">إضافي</span>
                <span className="qms-inspector-additional-name"><strong>{item.employeeName}</strong><small>مراقب إضافي</small></span>
                <label>
                  <span>العدد</span>
                  <input
                    className="qms-input"
                    type="number"
                    min={1}
                    step={1}
                    value={item.sampleCount}
                    disabled={autoInspectorDistribution}
                    onChange={(event) => updateAdditionalInspectorCount(item.employeeId, Number(event.target.value))}
                  />
                </label>
                <button
                  type="button"
                  className="qms-btn qms-btn-ghost qms-btn-danger"
                  onClick={() => toggleAdditionalInspector(item.employeeId)}
                >
                  إلغاء الاختيار
                </button>
              </div>
            ))}
          </div>
          {additionalAssignedCount >= sampleCount ? (
            <p className="qms-error qms-inline-error">توزيع المراقبين الإضافيين يستهلك كامل السحبة؛ يجب ترك عينة للمراقب الأساسي.</p>
          ) : null}
        </div>
      </section>

      <section className="qms-card qms-pull-records">
        <div className="qms-row qms-record-heading">
          <h2 className="qms-title">ملخص الخطوط</h2>
          {canPrintSamples ? (
            <button type="button" className="qms-btn qms-btn-ghost" disabled={rows.length === 0} onClick={() => {
              const scoped = rowsMatchingTenant(rows, activeTenantId());
              if (scoped.length === 0) return;
              void Promise.all([
                qualitySampleService.withPullDefects(scoped),
                qualitySampleService.listPeriodStatuses(date),
              ]).then(([detailed, periods]) => {
                const lineNames = Object.fromEntries(masters.lines.map((line) => [line.id || '', line.name]));
                printDocument({
                  documentTitle: `سحب-خطوط-${date}`,
                  printSettings: printTemplate,
                  render: (ref) => (
                    <QualityLinePullPrint
                      ref={ref}
                      date={date}
                      rows={detailed}
                      periods={rowsMatchingTenant(periods, activeTenantId())}
                      lineNames={lineNames}
                      printSettings={printTemplate}
                    />
                  ),
                });
              }).catch((error: unknown) => toast.error(qualityUserMessage(error, 'تعذر تجهيز الطباعة')));
            }}>طباعة</button>
          ) : null}
        </div>
        <div className="qms-line-pull-filters">
          <label>
            <span className="qms-label">تاريخ السحب</span>
            <input className="qms-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label>
            <span className="qms-label">خط الإنتاج</span>
            <select className="qms-input" value={lineFilter} onChange={(event) => setLineFilter(event.target.value)}>
              <option value="">كل الخطوط</option>
              {lineFilterOptions.map((line) => <option key={line.id} value={line.id}>{line.name}</option>)}
            </select>
          </label>
          <label>
            <span className="qms-label">فترة السحب</span>
            <select className="qms-input" value={slotFilter} onChange={(event) => setSlotFilter(event.target.value)}>
              <option value="">كل الفترات</option>
              {pullSlotOptions.map((slot) => <option key={slot.slotKey} value={slot.slotKey}>{formatEvaluationTime(slot.startTime)}–{formatEvaluationTime(slot.endTime)}{slot.isActive ? '' : ' (متوقفة)'}</option>)}
            </select>
          </label>
          <label>
            <span className="qms-label">حالة الفحص</span>
            <select className="qms-input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}>
              <option value="all">كل الحالات</option>
              <option value="pending">قيد الفحص</option>
              <option value="completed">مكتملة</option>
            </select>
          </label>
          <button type="button" className="qms-btn qms-btn-ghost" onClick={() => {
            setLineFilter('');
            setSlotFilter('');
            setStatusFilter('all');
          }}>إعادة ضبط الفلاتر</button>
        </div>
        <div className="qms-line-status-legend" aria-label="دليل ألوان حالات الفحص">
          <span><i className="qms-line-status-dot is-pending" />قيد الفحص</span>
          <span><i className="qms-line-status-dot is-accepted" />مقبولة</span>
          <span><i className="qms-line-status-dot is-rejected" />مرفوضة</span>
        </div>
        {can('quality.samples.inspect') ? (
          <div className="qms-bulk-pull-actions">
            <label>
              <input
                type="checkbox"
                checked={visibleRows.filter((row) => row.status === 'pending').length > 0
                  && visibleRows.filter((row) => row.status === 'pending').every((row) => selectedPendingIds.includes(row.id))}
                onChange={(event) => {
                  const pendingIds = visibleRows.filter((row) => row.status === 'pending').map((row) => row.id);
                  setSelectedPendingIds(event.target.checked ? pendingIds : []);
                }}
              />
              تحديد الكل
            </label>
            <span>المحدد: {selectedPendingIds.length}</span>
            <button
              type="button"
              className="qms-btn qms-btn-primary"
              disabled={saving || selectedPendingIds.length === 0}
              onClick={() => void completeSelectedWithoutDefects()}
            >
              إنهاء المحدد بلا عيوب
            </button>
          </div>
        ) : null}
        <div className="qms-table-wrap">
          <table className="qms-table qms-line-pull-table">
            <thead><tr><th>تحديد</th><th>التاريخ</th><th>الفترة</th><th>خط الإنتاج</th><th>المنتج</th><th>محطة الفحص</th><th>المراقب</th><th>العينات</th><th>العيوب</th><th>الحالة</th><th>الإجراءات</th></tr></thead>
            <tbody>
              {visibleRows.map((row, index) => {
                const previous = visibleRows[index - 1];
                const startsHourGroup = !previous || previous.slotKey !== row.slotKey;
                const hourCollapsed = collapsedSlotKeys === null || collapsedSlotKeys.has(row.slotKey);
                return (
                <React.Fragment key={row.id}>
                  {startsHourGroup ? (
                    <tr className="qms-hour-separator" key={`hour-${row.slotKey}`}>
                      <td colSpan={11}>
                        <button
                          type="button"
                          className="qms-hour-separator-toggle"
                          aria-expanded={!hourCollapsed}
                          aria-label={`${hourCollapsed ? 'فتح' : 'إغلاق'} سحبات الفترة ${formatEvaluationTime(row.startTime)}–${formatEvaluationTime(row.endTime)}`}
                          onClick={() => setCollapsedSlotKeys((current) => {
                            const next = new Set(current || visibleRows.map((item) => item.slotKey));
                            if (next.has(row.slotKey)) next.delete(row.slotKey);
                            else next.add(row.slotKey);
                            return next;
                          })}
                        >
                          <span className="qms-hour-separator-dot" />
                          <strong>{formatEvaluationTime(row.startTime)}–{formatEvaluationTime(row.endTime)}</strong>
                          <small>{visibleRows.filter((item) => item.slotKey === row.slotKey).length} سحبات مسجلة</small>
                          <ChevronDown size={18} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ) : null}
                  {hourCollapsed ? null : (
                  <tr className={`qms-line-pull-row ${row.status !== 'completed' ? 'is-pending' : row.palletRejected ? 'is-rejected' : 'is-accepted'}`}>
                  <td>
                    {row.status === 'pending' ? (
                      <input
                        type="checkbox"
                        checked={selectedPendingIds.includes(row.id)}
                        onChange={(event) => setSelectedPendingIds((current) => event.target.checked
                          ? [...current, row.id]
                          : current.filter((id) => id !== row.id))}
                        aria-label={`تحديد سحبة ${row.lineName} ${formatEvaluationTime(row.startTime)}-${formatEvaluationTime(row.endTime)}`}
                      />
                    ) : <span className="qms-muted">—</span>}
                  </td>
                  <td>{row.date}</td>
                  <td>{formatEvaluationTime(row.startTime)}–{formatEvaluationTime(row.endTime)}</td>
                  <td>{row.lineName}</td>
                  <td>{row.productName}</td>
                  <td>{row.stationName}</td>
                  <td>{row.inspectorName}{row.additionalInspectors?.length
                    ? ` + ${row.additionalInspectors.map((item) => `${item.employeeName} (${item.sampleCount})`).join(' + ')}`
                    : row.additionalInspectorName ? ` + ${row.additionalInspectorName} (${row.additionalSampleCount} عينة)` : ''}</td>
                  <td><span className="qms-line-count qms-line-count--samples">{totalLinePullSampleCount(row)}</span></td>
                  <td className="qms-line-defects-cell">
                    <span className={`qms-line-count${row.defectCount > 0 ? ' qms-line-count--defects' : ''}`}>{row.defectCount}</span>
                    {row.status !== 'completed' ? (
                      <span className="qms-line-defect-empty">الفحص لم يكتمل</span>
                    ) : row.defects?.length ? (
                      <ul className="qms-line-defect-details">
                        {row.defects.map((defect, defectIndex) => (
                          <li key={`${defect.reasonId}-${defectIndex}`}>
                            <strong>{defect.reasonLabel}</strong>
                            <span>× {defect.count}</span>
                            {defect.inspectorName ? <small>المراقب: {defect.inspectorName}</small> : null}
                            {defect.notes ? <small>{defect.notes}</small> : null}
                          </li>
                        ))}
                      </ul>
                    ) : row.defectCount > 0 ? (
                      <span className="qms-line-defect-empty">تفاصيل العيوب غير متاحة</span>
                    ) : (
                      <span className="qms-line-defect-empty is-clear">لا توجد عيوب مسجلة</span>
                    )}
                  </td>
                  <td>
                    <span className={`qms-line-status${row.status !== 'completed' ? ' is-pending' : row.palletRejected ? ' is-rejected' : ' is-accepted'}`}>
                      <i className={`qms-line-status-dot${row.status !== 'completed' ? ' is-pending' : row.palletRejected ? ' is-rejected' : ' is-accepted'}`} />
                      {row.status !== 'completed' ? 'قيد الفحص' : row.palletRejected ? 'مرفوضة' : 'مقبولة'}
                    </span>
                  </td>
                  <td className="qms-line-pull-actions">
                    <button type="button" className="qms-btn qms-btn-ghost qms-btn-compact" onClick={() => void openInspection(row)}>
                      {row.status === 'completed' ? 'عرض الفحص' : 'فتح الفحص'}
                    </button>
                    {can('quality.samples.inspect')
                      && (row.status !== 'completed' || can('quality.records.reopen'))
                      && (row.defectCount === 0 || can('quality.defects.record')) ? (
                        <button type="button" className="qms-btn qms-btn-ghost qms-btn-compact" disabled={saving} onClick={() => void openEdit(row)}>تعديل</button>
                      ) : null}
                    {can('quality.records.delete') ? (
                      <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger qms-btn-compact" disabled={saving} onClick={() => void deletePull(row)}>
                        {row.status === 'pending' ? 'إلغاء الفحص' : 'حذف'}
                      </button>
                    ) : null}
                  </td>
                  </tr>
                  )}
                </React.Fragment>
                );
              })}
            </tbody>
            {visibleRows.length > 0 ? (
              <tfoot>
                <tr className="qms-hourly-total-row">
                  <td colSpan={7}>إجمالي السحبات المعروضة</td>
                  <td>{summaryCounts.samples}</td>
                  <td>{visibleRows.reduce((sum, row) => sum + row.defectCount, 0)}</td>
                  <td>
                    مقبولة: {summaryCounts.accepted} · مرفوضة: {summaryCounts.rejected}
                    {summaryCounts.pending > 0 ? ` · قيد الفحص: ${summaryCounts.pending}` : ''}
                  </td>
                  <td>{visibleRows.length} سحبة</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
          {visibleRows.length === 0 ? <p className="qms-muted">لا توجد سحبات تطابق الفلاتر المحددة.</p> : null}
        </div>
        {hourlySummaries.length > 0 ? (
          <section className="qms-hourly-pull-summary-section" aria-labelledby="hourly-line-summary-title">
            <h3 id="hourly-line-summary-title" className="qms-subtitle">ملخص الخطوط بكل ساعة</h3>
            <div className="qms-hourly-pull-summary" dir="rtl" aria-label="ملخص السحبات حسب الساعة">
              {hourlySummaries.map((summary) => (
                <article
                  className="qms-hourly-pull-summary-card"
                  key={summary.slotKey}
                  ref={(node) => {
                    if (node) hourlySummaryRefs.current.set(summary.slotKey, node);
                    else hourlySummaryRefs.current.delete(summary.slotKey);
                  }}
                >
                  <div className="qms-hourly-pull-summary-head">
                    <strong>{summary.period.split('–').map(formatEvaluationTime).join('–')}</strong>
                    <span>{summary.pulls} سحبات</span>
                    <button
                      type="button"
                      className="qms-btn qms-btn-ghost qms-hour-download"
                      onClick={async () => {
                        const node = hourlySummaryRefs.current.get(summary.slotKey);
                        if (!node) return;
                        node.classList.add('is-exporting-hour');
                        try {
                          await exportAsImage(node, `ملخص-الخطوط-${date}-${summary.period.replace(/[–:-]/g, '-')}`, {
                            width: 1080,
                            windowHeight: 1200,
                          });
                          toast.success('تم تنزيل صورة ملخص الساعة.');
                        } catch (error) {
                          toast.error(error instanceof Error ? error.message : 'تعذر تنزيل صورة ملخص الساعة.');
                        } finally {
                          node.classList.remove('is-exporting-hour');
                        }
                      }}
                    >
                      <Download size={15} aria-hidden="true" />
                      تنزيل صورة الساعة
                    </button>
                  </div>
                  <div className="qms-hourly-pull-summary-metrics">
                    <span><small>عينات</small><strong>{summary.samples}</strong></span>
                    <span><small>عيوب</small><strong>{summary.defects}</strong></span>
                    <span className="is-accepted"><small>مقبولة</small><strong>{summary.accepted}</strong></span>
                    <span className="is-rejected"><small>مرفوضة</small><strong>{summary.rejected}</strong></span>
                  </div>
                  <div className="qms-hourly-line-summaries" aria-label={`ملخص خطوط الفترة ${summary.period.split('–').map(formatEvaluationTime).join('–')}`}>
                    {summary.lineSummaries.map((line) => (
                      <div
                        className={`qms-hourly-line-summary${line.rejected > 0 ? ' is-rejected' : ''}${line.accepted > 0 && line.rejected === 0 ? ' is-accepted' : ''}`}
                        key={line.lineId}
                      >
                        <div className="qms-hourly-line-summary-head">
                          <strong>{line.lineName}</strong>
                          <span>{line.pulls} {line.pulls > 1 ? 'سحبات' : 'سحبة'}</span>
                        </div>
                        <div className="qms-hourly-line-summary-details">
                          <span><small>المنتج</small><strong>{line.productNames.join('، ') || 'غير محدد'}</strong></span>
                          <span><small>قام بالفحص</small><strong>{line.inspectorNames.join('، ') || 'غير محدد'}</strong></span>
                        </div>
                        <div className="qms-hourly-line-summary-metrics">
                          <span><small>العينات</small><strong>{line.samples}</strong></span>
                          <span><small>العيوب</small><strong>{line.defects}</strong></span>
                          <span className="is-accepted"><small>مقبولة</small><strong>{line.accepted}</strong></span>
                          <span className="is-rejected"><small>مرفوضة</small><strong>{line.rejected}</strong></span>
                        </div>
                        {line.defectDetails.length > 0 ? (
                          <div className="qms-hourly-line-defects">
                            {line.defectDetails.map((defect) => (
                              <span className="qms-hourly-line-defect" key={defect.label}>
                                <strong>{defect.label}</strong>
                                <b>× {defect.count}</b>
                                {defect.inspectors.length > 0 ? (
                                  <small>المراقب: {defect.inspectors.join('، ')}</small>
                                ) : null}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="qms-hourly-line-no-defects">لا توجد عيوب مسجلة</span>
                        )}
                        {line.pending > 0 ? <small className="qms-hourly-line-pending">قيد الفحص: {line.pending}</small> : null}
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}
      </section>

      <Dialog open={inspectionOpen} onOpenChange={setInspectionOpen}>
        <DialogContent dir="rtl" className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{active ? `فحص السحبة — ${active.lineName} / ${formatEvaluationTime(active.startTime)}–${formatEvaluationTime(active.endTime)}` : 'فحص السحبة'}</DialogTitle>
            <DialogDescription>سجّل أسباب العيوب واتخذ قرار السحبة قبل اعتمادها.</DialogDescription>
          </DialogHeader>
          {active ? (
            <div className="qms-dialog-body">
              <div className="qms-inspection-meta" aria-label="بيانات السحبة">
                <span><small>الخط</small><strong>{active.lineName}</strong></span>
                <span><small>المنتج</small><strong>{active.productName}</strong></span>
                <span><small>الفاحص</small><strong>{active.inspectorName || 'غير محدد'}</strong></span>
                <span><small>رقم السحبة</small><strong dir="ltr">{active.id}</strong></span>
                <span><small>الفترة</small><strong>{formatEvaluationTime(active.startTime)}–{formatEvaluationTime(active.endTime)}</strong></span>
                <span><small>التاريخ والعينات</small><strong>{active.date} · {totalLinePullSampleCount(active)} قطعة</strong></span>
              </div>
              {active.status === 'completed' ? (
                <p className={active.palletRejected ? 'qms-inspection-result qms-inspection-rejected' : 'qms-inspection-result qms-inspection-accepted'}>
                  الفحص مكتمل — القرار: {active.palletRejected ? 'مرفوض' : 'مقبول'} — طريقة القرار: {active.decisionMode === 'manual_accept' ? 'قبول يدوي' : active.decisionMode === 'manual_reject' ? 'رفض يدوي' : 'تلقائي'}
                </p>
              ) : can('quality.samples.inspect') ? (
                <>
                  {can('quality.defects.record') ? (
                    <div className="qms-line-defect-form">
                      <MasterSelect
                        label="سبب العيب"
                        value={reasonId}
                        onChange={setReasonId}
                        placeholder="ابحث عن سبب العيب..."
                        options={masters.reasons.map((reason) => ({
                          value: reason.id,
                          label: reason.labelAr,
                          keywords: reason.category,
                        }))}
                      />
                      <label><span className="qms-label">عدد مرات الظهور</span><input className="qms-input" type="number" min={1} step={1} value={defectCount} onChange={(event) => setDefectCount(Number(event.target.value))} /></label>
                      <label><span className="qms-label">ملاحظة فنية</span><input className="qms-input" value={defectNotes} onChange={(event) => setDefectNotes(event.target.value)} /></label>
                      {active.additionalInspectors?.length || active.additionalInspectorEmployeeId ? (
                        <MasterSelect
                          label="المراقب الذي اكتشف العيب"
                          value={defectInspectorId}
                          onChange={setDefectInspectorId}
                          placeholder="اختر المراقب..."
                          options={[
                            { value: active.inspectorEmployeeId, label: active.inspectorName },
                            ...(active.additionalInspectors?.length
                              ? active.additionalInspectors.map((item) => ({
                                value: item.employeeId,
                                label: item.employeeName,
                              }))
                              : active.additionalInspectorEmployeeId
                                ? [{
                                  value: active.additionalInspectorEmployeeId,
                                  label: active.additionalInspectorName || '',
                                }]
                                : []),
                          ].filter((item) => Boolean(item.value))}
                        />
                      ) : null}
                      <button type="button" className="qms-btn qms-btn-primary" disabled={saving} onClick={addDefect}>إضافة العيب</button>
                    </div>
                  ) : <p className="qms-muted">ليست لديك صلاحية تسجيل العيوب.</p>}
                  {can('quality.settings.manage') ? (
                    <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setNewReasonOpen((current) => !current)}>
                      {newReasonOpen ? 'إلغاء إضافة سبب' : 'العيب غير موجود؟ أضف سببًا جديدًا'}
                    </button>
                  ) : null}
                  {newReasonOpen ? (
                    <div className="qms-new-reason-form">
                      <label><span className="qms-label">اسم العيب</span><input className="qms-input" value={newReasonDraft.labelAr} onChange={(event) => setNewReasonDraft((current) => ({ ...current, labelAr: event.target.value }))} /></label>
                      <label><span className="qms-label">التصنيف</span><input className="qms-input" value={newReasonDraft.category} onChange={(event) => setNewReasonDraft((current) => ({ ...current, category: event.target.value }))} /></label>
                      <button type="button" className="qms-btn qms-btn-primary" disabled={saving} onClick={() => void saveNewReason()}>حفظ السبب</button>
                    </div>
                  ) : null}
                </>
              ) : <p className="qms-muted">ليست لديك صلاحية إنهاء الفحص.</p>}

              <div className={`qms-line-defect-list${active.status === 'completed' ? active.palletRejected ? ' is-rejected' : ' is-accepted' : ' is-pending'}`}>
                {defects.length > 0 ? defects.map((defect, index) => (
                  <div className="qms-row qms-defect-entry" key={`${defect.reasonId}-${index}`}>
                    <span className="qms-defect-edit-row">
                      <strong>{defect.reasonLabel}</strong>
                      {defect.notes ? <small>{defect.notes}</small> : null}
                      {defect.inspectorName ? <small>اكتشفه: {defect.inspectorName}</small> : null}
                      {active.status === 'pending' && can('quality.defects.record') ? (
                        <label>
                          <span>العدد</span>
                          <input className="qms-input" type="number" min={1} step={1} value={defect.count} onChange={(event) => updateDefectCount(index, Number(event.target.value))} />
                        </label>
                      ) : <b>× {defect.count}</b>}
                    </span>
                    {active.status === 'pending' && can('quality.defects.record') ? (
                      <button type="button" className="qms-btn qms-btn-ghost" disabled={saving} onClick={() => setDefects((current) => current.filter((_, itemIndex) => itemIndex !== index))}>حذف</button>
                    ) : null}
                  </div>
                )                ) : (
                  <p className="qms-no-defects">
                    <CheckCircle2 size={18} aria-hidden="true" />
                    لا توجد عيوب مسجلة لهذه السحبة
                  </p>
                )}
              </div>

              {active.status === 'pending' && can('quality.samples.inspect') ? (
                <>
                  <div className="qms-decision-grid">
                    <label><span className="qms-label">حد الرفض لهذه السحبة</span><input className="qms-input" type="number" min={0} step={1} value={completionRejectLimit} onChange={(event) => setCompletionRejectLimit(Math.max(0, Number(event.target.value)))} /></label>
                    <p className="qms-muted">إجمالي العيوب: {defects.reduce((sum, defect) => sum + defect.count, 0)} — الرفض التلقائي عند تجاوز {completionRejectLimit}</p>
                  </div>
                  <fieldset className="qms-decision-options">
                    <legend className="qms-label">قرار السحبة</legend>
                    <label><input type="radio" name="pull-decision" checked={decisionMode === 'auto'} onChange={() => setDecisionMode('auto')} /> تلقائي حسب حد الرفض</label>
                    <label><input type="radio" name="pull-decision" checked={decisionMode === 'manual_accept'} onChange={() => setDecisionMode('manual_accept')} /> قبول يدوي</label>
                    <label><input type="radio" name="pull-decision" checked={decisionMode === 'manual_reject'} onChange={() => setDecisionMode('manual_reject')} /> رفض يدوي</label>
                  </fieldset>
                  {decisionMode === 'manual_accept' ? <p className="qms-muted">القبول اليدوي يتجاوز نتيجة حد الرفض التلقائي، ويُحفظ كقرار يدوي.</p> : null}
                  {decisionMode === 'manual_reject' ? <p className="qms-muted">الرفض اليدوي يتجاوز نتيجة حد الرفض التلقائي، ويُحفظ كقرار يدوي.</p> : null}
                </>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setInspectionOpen(false)}>إغلاق</button>
            {active?.status === 'pending' && can('quality.samples.inspect') ? (
              <button type="button" className="qms-btn qms-btn-primary" disabled={saving} onClick={() => void complete()}>إنهاء الفحص واعتماد القرار</button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={stationDialogOpen} onOpenChange={setStationDialogOpen}>
        <DialogContent dir="rtl" className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>إدارة محطات الفحص</DialogTitle>
            <DialogDescription>أضف المحطة واختر فنيًا من دليل فنيي الجودة. إيقاف المحطة لا يحذف السجلات السابقة.</DialogDescription>
          </DialogHeader>
          <div className="qms-dialog-body">
            <div className="qms-station-form">
              <label><span className="qms-label">اسم محطة الفحص</span><input className="qms-input" value={stationDraft.name} onChange={(event) => setStationDraft((current) => ({ ...current, name: event.target.value }))} /></label>
              <MasterSelect
                label="فني الجودة"
                value={stationDraft.technicianId}
                onChange={(technicianId) => setStationDraft((current) => ({ ...current, technicianId }))}
                placeholder="اختر فنيًا مسجلًا"
                options={technicians.map((technician) => ({
                  value: technician.id,
                  label: `${technician.name} (${technician.code})`,
                }))}
              />
              <button type="button" className="qms-btn qms-btn-primary" disabled={saving || !stationDraft.name.trim() || !stationDraft.technicianId} onClick={() => void saveStation()}>
                {stationDraft.id ? 'حفظ التعديل' : 'إضافة المحطة'}
              </button>
              {stationDraft.id ? <button type="button" className="qms-btn qms-btn-ghost" onClick={() => setStationDraft({ id: '', name: '', technicianId: '' })}>إلغاء التعديل</button> : null}
            </div>
            <div className="qms-master-list">
              {managedStations.filter((station) => station.isDeleted !== true).map((station) => (
                <div className="qms-master-list-item" key={station.id}>
                  <span>
                    <strong>{station.name}</strong>{station.isActive === false ? ' — متوقفة' : ''}
                    <small className="qms-muted">
                      {' '}— الفني: {technicians.find((item) => item.id === station.defaultInspectorTechnicianId)?.name || station.defaultInspectorName || 'غير محدد'}
                    </small>
                  </span>
                  <div className="qms-row">
                    <button type="button" className="qms-btn qms-btn-ghost" disabled={station.isActive === false} onClick={() => setStationDraft({
                      id: station.id,
                      name: station.name,
                      technicianId: station.defaultInspectorTechnicianId || '',
                    })}>تعديل</button>
                    {station.isActive !== false ? <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger" disabled={saving} onClick={() => void hideStation(station)}>إيقاف</button> : null}
                    {station.isActive === false && station.isDeleted !== true ? <button type="button" className="qms-btn qms-btn-ghost" disabled={saving} onClick={() => void activateStation(station)}>تشغيل</button> : null}
                    <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger" disabled={saving} onClick={() => void deleteStation(station)}>حذف</button>
                  </div>
                </div>
              ))}
              {managedStations.every((station) => station.isDeleted === true) ? <p className="qms-muted">لا توجد محطات فحص بعد.</p> : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={slotDialogOpen} onOpenChange={setSlotDialogOpen}>
        <DialogContent dir="rtl" className="max-w-xl">
          <DialogHeader>
            <DialogTitle>إدارة فترات السحب</DialogTitle>
            <DialogDescription>حدد وقت بداية ونهاية كل فترة. الفترات التي أُوقف استخدامها تبقى مرتبطة بالسحبات السابقة.</DialogDescription>
          </DialogHeader>
          <div className="qms-dialog-body">
            <div className="qms-slot-form">
              <label><span className="qms-label">من</span><input className="qms-input" type="time" value={slotDraft.startTime} onChange={(event) => setSlotDraft((current) => ({ ...current, startTime: event.target.value }))} /></label>
              <label><span className="qms-label">إلى</span><input className="qms-input" type="time" value={slotDraft.endTime} onChange={(event) => setSlotDraft((current) => ({ ...current, endTime: event.target.value }))} /></label>
              <button type="button" className="qms-btn qms-btn-primary" disabled={saving || !slotDraft.startTime || !slotDraft.endTime} onClick={() => void saveSlot()}>إضافة الفترة</button>
            </div>
            <div className="qms-master-list">
              {managedSlots.map((slot) => (
                <div className="qms-master-list-item" key={slot.id}>
                  <span><strong>{formatEvaluationTime(slot.startTime)}–{formatEvaluationTime(slot.endTime)}</strong>{slot.isActive ? '' : ' — متوقفة'}</span>
                  {slot.isActive && !slot.id.startsWith('standard-') ? (
                    <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger" disabled={saving} onClick={() => void hideSlot(slot)}>إيقاف</button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editDraft} onOpenChange={(open) => { if (!open && !saving) setEditDraft(null); }}>
        <DialogContent dir="rtl" className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>تعديل سحبة العينات</DialogTitle>
            <DialogDescription>عدّل سياق الفحص والعينة والعيوب. تعديل السحبة المكتملة يتطلب سبب إعادة الفتح ثم يعيد اعتمادها بالقرار المحدد.</DialogDescription>
          </DialogHeader>
          {editDraft ? (
            <div className="qms-dialog-body">
              <div className="qms-edit-pull-grid">
                <label><span className="qms-label">تاريخ السحب</span><input className="qms-input" type="date" value={editDraft.date} onChange={(event) => updateEditDraft('date', event.target.value)} /></label>
                <MasterSelect
                  label="وسم الخط والمنتج"
                  value={editDraft.productionTagId}
                  onChange={(value) => {
                    const tag = editProductionTags.find((item) => item.id === value);
                    if (!tag) return;
                    setEditDraft((current) => current ? {
                      ...current,
                      productionTagId: value,
                      lineId: tag.lineId || `quality-tag:${tag.id}`,
                      lineName: tag.lineName,
                      productId: tag.productId,
                      productName: tag.productName,
                      sector: tag.sector,
                    } : current);
                  }}
                  placeholder="اختر الوسم..."
                  options={editProductionTags.map((tag) => ({
                    value: tag.id,
                    label: `${tag.lineName} — ${tag.productName}${tag.isActive === false ? ' (موقوف)' : ''}`,
                  }))}
                />
                <MasterSelect label="محطة الفحص" value={editDraft.stationId} onChange={(value) => {
                  const station = editStations.find((item) => item.id === value);
                  setEditDraft((current) => current ? {
                    ...current,
                    stationId: value,
                    inspectorEmployeeId: station?.defaultInspectorEmployeeId || '',
                    inspectorName: station?.defaultInspectorName || '',
                    additionalInspectors: current.additionalInspectors
                      .filter((item) => item.employeeId !== station?.defaultInspectorTechnicianId)
                  } : current);
                }} placeholder="اختر المحطة..." options={editStations.map((station) => ({ value: station.id, label: station.isActive === false ? `${station.name} (متوقفة)` : station.name }))} />
                <MasterSelect label="الفترة" value={editDraft.slotKey} onChange={(value) => updateEditDraft('slotKey', value)} placeholder="اختر الفترة..." options={editSlotOptions.map((slot) => ({ value: slot.slotKey, label: `${formatEvaluationTime(slot.startTime)}–${formatEvaluationTime(slot.endTime)}${slot.isActive ? '' : ' (متوقفة)'}` }))} />
                <label><span className="qms-label">مراقب المحطة</span><input className="qms-input" value={editStationInspectorName} readOnly placeholder="اختر محطة الفحص أولاً" /></label>
                <label>
                  <span className="qms-label">إجمالي عينات السحبة</span>
                  <input
                    className="qms-input"
                    type="number"
                    min={1}
                    step={1}
                    value={editDraft.sampleCount}
                    onChange={(event) => {
                      const nextCount = Number(event.target.value);
                      setEditDraft((current) => {
                        if (!current) return current;
                        const inspectors = current.additionalInspectors;
                        if (!current.autoInspectorDistribution || inspectors.length === 0 || nextCount < inspectors.length + 1) {
                          return { ...current, sampleCount: nextCount };
                        }
                        const counts = distributeInspectorSampleCounts(nextCount, inspectors.length + 1).slice(1);
                        return {
                          ...current,
                          sampleCount: nextCount,
                          additionalInspectors: inspectors.map((item, index) => ({ ...item, sampleCount: counts[index] })),
                        };
                      });
                    }}
                  />
                </label>
                <label><span className="qms-label">حد الرفض</span><input className="qms-input" type="number" min={0} step={1} value={editDraft.rejectLimit} onChange={(event) => updateEditDraft('rejectLimit', Math.max(0, Number(event.target.value)))} /></label>
              </div>
              <div className="qms-inspector-distribution">
                <div className="qms-inspector-distribution-header">
                  <strong>توزيع العينات على المراقبين</strong>
                  <label className="qms-auto-distribution">
                    <input
                      type="checkbox"
                      checked={editDraft.autoInspectorDistribution}
                      onChange={(event) => {
                        const enabled = event.target.checked;
                        setEditDraft((current) => {
                          if (!current) return current;
                          if (!enabled || current.additionalInspectors.length === 0 || current.sampleCount < current.additionalInspectors.length + 1) {
                            return { ...current, autoInspectorDistribution: enabled };
                          }
                          const counts = distributeInspectorSampleCounts(current.sampleCount, current.additionalInspectors.length + 1).slice(1);
                          return {
                            ...current,
                            autoInspectorDistribution: enabled,
                            additionalInspectors: current.additionalInspectors.map((item, index) => ({ ...item, sampleCount: counts[index] })),
                          };
                        });
                      }}
                    />
                    <span>توزيع تلقائي</span>
                  </label>
                </div>
                <div className="qms-inspector-split">
                  <div className="qms-inspector-primary">
                    <span className="qms-pull-option-mark is-primary">أساسي</span>
                    <span>
                      <strong>{editStationInspectorName || 'المراقب الأساسي'}</strong>
                      <small>
                        {editDraft.autoInspectorDistribution && editDraft.additionalInspectors.length > 0 && editDraft.sampleCount >= editDraft.additionalInspectors.length + 1
                          ? `العدد التلقائي: ${distributeInspectorSampleCounts(editDraft.sampleCount, editDraft.additionalInspectors.length + 1)[0]} عينة`
                          : `المتبقي: ${editDraft.sampleCount - editDraft.additionalInspectors.reduce((sum, item) => sum + item.sampleCount, 0)} عينة`}
                      </small>
                    </span>
                  </div>
                  {editDraft.additionalInspectors.map((item) => (
                    <div className="qms-inspector-additional" key={item.employeeId}>
                      <span className="qms-pull-option-mark is-additional">إضافي</span>
                      <span className="qms-inspector-additional-name"><strong>{item.employeeName}</strong></span>
                      <label><span>العدد</span><input className="qms-input" type="number" min={1} step={1} value={item.sampleCount} disabled={editDraft.autoInspectorDistribution} onChange={(event) => updateEditDraft('additionalInspectors', editDraft.additionalInspectors.map((entry) => entry.employeeId === item.employeeId
                        ? { ...entry, sampleCount: Math.max(0, Math.floor(Number(event.target.value))) }
                        : entry))} /></label>
                      <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger" onClick={() => {
                        setEditDraft((current) => {
                          if (!current) return current;
                          const next = current.additionalInspectors.filter((entry) => entry.employeeId !== item.employeeId);
                          if (!current.autoInspectorDistribution || next.length === 0 || current.sampleCount < next.length + 1) {
                            return { ...current, additionalInspectors: next };
                          }
                          const counts = distributeInspectorSampleCounts(current.sampleCount, next.length + 1).slice(1);
                          return { ...current, additionalInspectors: next.map((entry, index) => ({ ...entry, sampleCount: counts[index] })) };
                        });
                      }}>إلغاء الاختيار</button>
                    </div>
                  ))}
                </div>
                <fieldset className="qms-inspector-checkboxes">
                  <legend>اختر المراقبين الإضافيين</legend>
                  {technicians
                    .filter((technician) => technician.isActive !== false
                      && technician.id !== editStation?.defaultInspectorTechnicianId)
                    .map((technician) => (
                      <label key={technician.id}>
                        <input
                          type="checkbox"
                          checked={editDraft.additionalInspectors.some((item) => item.employeeId === technician.id)}
                          onChange={() => {
                            setEditDraft((current) => {
                              if (!current) return current;
                              const exists = current.additionalInspectors.some((item) => item.employeeId === technician.id);
                              const next = exists
                                ? current.additionalInspectors.filter((item) => item.employeeId !== technician.id)
                                : [...current.additionalInspectors, { employeeId: technician.id, employeeName: technician.name, sampleCount: 1 }];
                              if (!current.autoInspectorDistribution || next.length === 0 || current.sampleCount < next.length + 1) {
                                return { ...current, additionalInspectors: next };
                              }
                              const counts = distributeInspectorSampleCounts(current.sampleCount, next.length + 1).slice(1);
                              return { ...current, additionalInspectors: next.map((item, index) => ({ ...item, sampleCount: counts[index] })) };
                            });
                          }}
                        />
                        <span>{technician.name}</span>
                        <small>{technician.code}</small>
                      </label>
                    ))}
                </fieldset>
              </div>
              <h3 className="qms-subtitle">العيوب المسجلة</h3>
              {can('quality.defects.record') ? (
                <div className="qms-line-defect-form">
                  <MasterSelect label="سبب العيب" value={editReasonId} onChange={setEditReasonId} placeholder="ابحث عن سبب العيب..." options={masters.reasons.map((reason) => ({ value: reason.id, label: `${reason.labelAr} (${reason.code})`, keywords: reason.category }))} />
                  <label><span className="qms-label">العدد</span><input className="qms-input" type="number" min={1} step={1} value={editDefectCount} onChange={(event) => setEditDefectCount(Number(event.target.value))} /></label>
                  <label><span className="qms-label">ملاحظات</span><input className="qms-input" value={editDefectNotes} onChange={(event) => setEditDefectNotes(event.target.value)} /></label>
                  {editDraft.additionalInspectors.length > 0 ? (
                    <MasterSelect
                      label="المراقب الذي اكتشف العيب"
                      value={editDefectInspectorId}
                      onChange={setEditDefectInspectorId}
                      placeholder="اختر المراقب..."
                      options={[
                        { value: editDraft.inspectorEmployeeId, label: editDraft.inspectorName },
                        ...editDraft.additionalInspectors.map((item) => ({ value: item.employeeId, label: item.employeeName })),
                      ].filter((item) => item.value).map((item) => ({ value: item.value, label: item.label }))}
                    />
                  ) : null}
                  <button type="button" className="qms-btn qms-btn-ghost" onClick={addEditDefect}>إضافة</button>
                </div>
              ) : null}
              <div className="qms-line-defect-list">
                {editDraft.defects.map((defect, index) => (
                  <div className="qms-row qms-defect-entry" key={`${defect.reasonId}-${index}`}>
                    <span className="qms-defect-edit-row">
                      <strong>{defect.reasonLabel}</strong>
                      {defect.notes ? <small>{defect.notes}</small> : null}
                      {can('quality.defects.record') ? (
                        <label>
                          <span>العدد</span>
                          <input className="qms-input" type="number" min={1} step={1} value={defect.count} onChange={(event) => {
                            const count = Math.max(1, Math.floor(Number(event.target.value)));
                            updateEditDraft('defects', editDraft.defects.map((item, itemIndex) => itemIndex === index
                              ? { ...item, count }
                              : item));
                          }} />
                        </label>
                      ) : <b>× {defect.count}</b>}
                    </span>
                    {can('quality.defects.record') ? (
                      <button type="button" className="qms-btn qms-btn-ghost" onClick={() => updateEditDraft('defects', editDraft.defects.filter((_, itemIndex) => itemIndex !== index))}>حذف</button>
                    ) : null}
                  </div>
                ))}
                {editDraft.defects.length === 0 ? <p className="qms-muted">لا توجد عيوب مسجلة.</p> : null}
              </div>
              <p className="qms-muted">إجمالي العيوب: {editDefectTotal}</p>
              {editDraft.originalStatus === 'completed' ? (
                <fieldset className="qms-decision-options">
                  <legend className="qms-label">قرار السحبة بعد التعديل</legend>
                  <label><input type="radio" name="edit-pull-decision" checked={editDraft.decisionMode === 'auto'} onChange={() => updateEditDraft('decisionMode', 'auto')} /> تلقائي حسب حد الرفض</label>
                  <label><input type="radio" name="edit-pull-decision" checked={editDraft.decisionMode === 'manual_accept'} onChange={() => updateEditDraft('decisionMode', 'manual_accept')} /> قبول يدوي</label>
                  <label><input type="radio" name="edit-pull-decision" checked={editDraft.decisionMode === 'manual_reject'} onChange={() => updateEditDraft('decisionMode', 'manual_reject')} /> رفض يدوي</label>
                </fieldset>
              ) : null}
              {editDraft.originalStatus === 'completed' && editDraft.decisionMode === 'manual_accept' ? <p className="qms-muted">القبول اليدوي يتجاوز نتيجة حد الرفض التلقائي.</p> : null}
              {editDraft.originalStatus === 'completed' && editDraft.decisionMode === 'manual_reject' ? <p className="qms-muted">الرفض اليدوي يتجاوز نتيجة حد الرفض التلقائي.</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <button type="button" className="qms-btn qms-btn-ghost" disabled={saving} onClick={() => setEditDraft(null)}>إلغاء</button>
            <button type="button" className="qms-btn qms-btn-primary" disabled={saving || !can('quality.samples.inspect')} onClick={() => void saveEdit()}>
              حفظ التعديلات
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </QmsPage>
  );
};

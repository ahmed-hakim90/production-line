import {
  collection,
  doc,
  getDocs,
  getDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  onSnapshot,
  writeBatch,
  Unsubscribe,
  startAfter,
  QueryDocumentSnapshot,
  runTransaction,
  deleteField,
  documentId,
} from 'firebase/firestore';
import { db, isConfigured } from '../../auth/services/firebase';
import { ProductionReport } from '../../../types';
import { getCurrentTenantId } from '../../../lib/currentTenant';
import { tenantQuery } from '../../../lib/tenantFirestore';
import { createReportDuplicateError } from '../utils/reportDuplicateError';
import { normalizeInjectionShift } from '../utils/injectionReportShift';
import { resolveReportType } from '../utils/reportTypes';
import { productionAttendanceService } from './productionAttendanceService';
import { REPORT_LIST_MAX_PAGES } from '../lib/reportListLimits';
import { assertProductionProductId } from '../utils/assertProductionProductId';

const COLLECTION = 'production_reports';
const UNIQUE_COLLECTION = 'production_report_uniques';
/** Max docs per query page; callers paginate until hasMore is false. */
const MAX_PAGE_SIZE = 500;

export { REPORT_LIST_MAX_PAGES };

function isMissingIndexError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  const message = String((error as { message?: string })?.message || '').toLowerCase();
  return (
    code.includes('failed-precondition')
    || message.includes('requires an index')
    || message.includes('create it here')
    || message.includes('failed precondition')
  );
}

const normalizeKeyPart = (value: string) =>
  encodeURIComponent(String(value || '').trim().toLowerCase());

type ReportUniqueKeySource = Pick<
  ProductionReport,
  'date' | 'lineId' | 'employeeId' | 'productId' | 'reportType' | 'shift' | 'workOrderId'
>;

const buildReportUniqueKey = (data: ReportUniqueKeySource, includeInjectionShift = true): string => {
  const reportType = resolveReportType(data.reportType);
  const parts = [
    normalizeKeyPart(data.date),
    normalizeKeyPart(data.lineId),
    normalizeKeyPart(data.employeeId),
    normalizeKeyPart(data.productId),
    normalizeKeyPart(reportType),
  ];
  if (includeInjectionShift && reportType === 'component_injection') {
    parts.push(normalizeKeyPart(normalizeInjectionShift(data.shift)));
  }
  const workOrderId = String(data.workOrderId || '').trim();
  if (workOrderId) parts.push(`wo_${normalizeKeyPart(workOrderId)}`);
  return parts.join('__');
};

/** Pre-shift-injection reports used a key without a shift segment (treated as morning). */
const buildLegacyInjectionUniqueKey = (data: ReportUniqueKeySource): string | null => {
  if (resolveReportType(data.reportType) !== 'component_injection') return null;
  return buildReportUniqueKey(data, false);
};

const getInjectionUniqueKeysToCheckOnCreate = (data: ReportUniqueKeySource): string[] => {
  const keys = [buildReportUniqueKey(data)];
  const legacyKey = buildLegacyInjectionUniqueKey(data);
  if (legacyKey && legacyKey !== keys[0] && normalizeInjectionShift(data.shift) === 'morning') {
    keys.push(legacyKey);
  }
  return keys;
};

const getReportUniqueKeysForCleanup = (data: ReportUniqueKeySource): string[] => {
  const keys = [buildReportUniqueKey(data)];
  const legacyKey = buildLegacyInjectionUniqueKey(data);
  if (legacyKey && legacyKey !== keys[0] && normalizeInjectionShift(data.shift) === 'morning') {
    keys.push(legacyKey);
  }
  return keys;
};

const buildUniqueDocPayload = (reportId: string, data: ReportUniqueKeySource) => ({
  tenantId: getCurrentTenantId(),
  reportId,
  date: data.date,
  lineId: data.lineId,
  employeeId: data.employeeId,
  productId: data.productId,
  reportType: resolveReportType(data.reportType),
  workOrderId: String(data.workOrderId || '').trim(),
  ...(resolveReportType(data.reportType) === 'component_injection'
    ? { shift: normalizeInjectionShift(data.shift) }
    : {}),
  updatedAt: serverTimestamp(),
});

const skipsReportUniqueConstraint = (rt: ProductionReport['reportType'] | undefined) => {
  const reportType = resolveReportType(rt);
  return reportType === 'packaging' || reportType === 'component_waste';
};

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

const stripUndefinedDeep = <T>(value: T): T => {
  if (value === undefined) return undefined as T;
  if (Array.isArray(value)) {
    return value
      .map((item) => stripUndefinedDeep(item))
      .filter((item) => item !== undefined) as T;
  }
  if (!isPlainObject(value)) return value;

  return Object.entries(value).reduce<Record<string, unknown>>((acc, [key, item]) => {
    const cleaned = stripUndefinedDeep(item);
    if (cleaned !== undefined) acc[key] = cleaned;
    return acc;
  }, {}) as T;
};

export type FirestoreCursor = QueryDocumentSnapshot | null;
export interface FirestorePageResult<T> {
  items: T[];
  nextCursor: FirestoreCursor;
  hasMore: boolean;
}

export interface ReportPagedParams {
  startDate: string;
  endDate: string;
  limit?: number;
  cursor?: FirestoreCursor;
  lineId?: string;
  productId?: string;
  employeeId?: string;
}

export interface ReportSupplyCyclePagedParams {
  supplyCycleId: string;
  limit?: number;
  cursor?: FirestoreCursor;
}

async function generateNextReportCode(): Promise<string> {
  const year = new Date().getFullYear();
  try {
    const q = tenantQuery(db, COLLECTION, orderBy('createdAt', 'desc'), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) return `PR-${year}-0001`;

    const latest = snap.docs[0].data() as Partial<ProductionReport>;
    const latestCode = latest.reportCode ?? '';
    const match = /^PR-(\d{4})-(\d+)$/.exec(latestCode);

    if (!match) return `PR-${year}-0001`;
    const codeYear = Number(match[1]);
    const codeSeq = Number(match[2]) || 0;
    if (codeYear !== year) return `PR-${year}-0001`;

    return `PR-${year}-${String(codeSeq + 1).padStart(4, '0')}`;
  } catch {
    return `PR-${year}-${Date.now().toString().slice(-4)}`;
  }
}

export const reportService = {
  async listByDateRangePaged(params: ReportPagedParams): Promise<FirestorePageResult<ProductionReport>> {
    if (!isConfigured) return { items: [], nextCursor: null, hasMore: false };
    const pageSize = Math.max(1, Math.min(Number(params.limit || 25), MAX_PAGE_SIZE));
    // startAfter must come before limit (Firestore cursor pagination); limit-before-startAfter only returns the first page.
    const constraints: any[] = [
      where('date', '>=', params.startDate),
      where('date', '<=', params.endDate),
      orderBy('date', 'desc'),
      orderBy(documentId()),
    ];
    if (params.lineId) constraints.unshift(where('lineId', '==', params.lineId));
    if (params.productId) constraints.unshift(where('productId', '==', params.productId));
    if (params.employeeId) constraints.unshift(where('employeeId', '==', params.employeeId));
    if (params.cursor) constraints.push(startAfter(params.cursor));
    constraints.push(limit(pageSize + 1));
    const q = tenantQuery(db, COLLECTION, ...constraints);
    const snap = await getDocs(q);
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const items = docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
    const nextCursor = docs.length > 0 ? docs[docs.length - 1] : null;
    return { items, nextCursor, hasMore };
  },

  async listBySupplyCycleIdPaged(
    params: ReportSupplyCyclePagedParams,
  ): Promise<FirestorePageResult<ProductionReport>> {
    if (!isConfigured || !params.supplyCycleId?.trim()) {
      return { items: [], nextCursor: null, hasMore: false };
    }
    const pageSize = Math.max(1, Math.min(Number(params.limit || 25), MAX_PAGE_SIZE));
    const constraints: any[] = [
      where('supplyCycleId', '==', params.supplyCycleId.trim()),
      orderBy('date', 'desc'),
      orderBy(documentId()),
    ];
    if (params.cursor) constraints.push(startAfter(params.cursor));
    constraints.push(limit(pageSize + 1));
    const q = tenantQuery(db, COLLECTION, ...constraints);
    const snap = await getDocs(q);
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const items = docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
    const nextCursor = docs.length > 0 ? docs[docs.length - 1] : null;
    return { items, nextCursor, hasMore };
  },

  async listAllBySupplyCycleId(supplyCycleId: string): Promise<ProductionReport[]> {
    if (!isConfigured || !supplyCycleId.trim()) return [];
    const all: ProductionReport[] = [];
    let cursor: FirestoreCursor = null;
    do {
      const page = await this.listBySupplyCycleIdPaged({
        supplyCycleId: supplyCycleId.trim(),
        limit: MAX_PAGE_SIZE,
        cursor,
      });
      all.push(...page.items);
      if (!page.hasMore || !page.nextCursor) break;
      cursor = page.nextCursor;
    } while (true);
    return all;
  },

  async getAll(): Promise<ProductionReport[]> {
    if (!isConfigured) return [];
    try {
      const reports: ProductionReport[] = [];
      let cursor: FirestoreCursor = null;
      // Cap pages — same bound as getByDateRange (see REPORT_LIST_MAX_PAGES).
      for (let page = 0; page < REPORT_LIST_MAX_PAGES; page += 1) {
        const res = await this.listByDateRangePaged({
          startDate: '1900-01-01',
          endDate: '2999-12-31',
          limit: MAX_PAGE_SIZE,
          cursor,
        });
        reports.push(...res.items);
        if (!res.hasMore || !res.nextCursor) break;
        cursor = res.nextCursor;
      }
      return reports;
    } catch (error) {
      console.error('reportService.getAll error:', error);
      throw error;
    }
  },

  async getById(id: string): Promise<ProductionReport | null> {
    if (!isConfigured) return null;
    try {
      const snap = await getDoc(doc(db, COLLECTION, id));
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as ProductionReport;
    } catch (error) {
      console.error('reportService.getById error:', error);
      throw error;
    }
  },

  async getByDateRange(startDate: string, endDate: string): Promise<ProductionReport[]> {
    if (!isConfigured) return [];
    try {
      const all: ProductionReport[] = [];
      let cursor: FirestoreCursor = null;
      // Bound pagination — avoid unbounded Firestore scans on wide date ranges.
      for (let page = 0; page < REPORT_LIST_MAX_PAGES; page += 1) {
        const res = await this.listByDateRangePaged({
          startDate,
          endDate,
          limit: MAX_PAGE_SIZE,
          cursor,
        });
        all.push(...res.items);
        if (!res.hasMore || !res.nextCursor) break;
        cursor = res.nextCursor;
      }
      return all;
    } catch (error) {
      console.error('reportService.getByDateRange error:', error);
      throw error;
    }
  },

  /**
   * Every report in the range, with no page cap. For user-requested exports only:
   * getByDateRange stops at REPORT_LIST_MAX_PAGES and silently drops the oldest reports.
   */
  async getAllByDateRange(startDate: string, endDate: string): Promise<ProductionReport[]> {
    if (!isConfigured) return [];
    const all: ProductionReport[] = [];
    let cursor: FirestoreCursor = null;
    do {
      const page = await this.listByDateRangePaged({
        startDate,
        endDate,
        limit: MAX_PAGE_SIZE,
        cursor,
      });
      all.push(...page.items);
      cursor = page.hasMore ? page.nextCursor : null;
    } while (cursor);
    return all;
  },

  async existsForLineAndDate(lineId: string, date: string): Promise<boolean> {
    if (!isConfigured) return false;
    try {
      const q = tenantQuery(db, COLLECTION, where('lineId', '==', lineId), where('date', '==', date));
      const snap = await getDocs(q);
      return !snap.empty;
    } catch (error) {
      console.error('reportService.existsForLineAndDate error:', error);
      throw error;
    }
  },

  /**
   * Fast duplicate check via unique-key docs (1–2 reads) instead of scanning the day's reports.
   * Pass `excludeReportId` when updating an existing report so its own key is ignored.
   */
  async hasConflictingUniqueKey(
    data: Pick<ProductionReport, 'date' | 'lineId' | 'employeeId' | 'productId' | 'reportType' | 'shift' | 'workOrderId'>,
    excludeReportId?: string | null,
  ): Promise<boolean> {
    if (!isConfigured) return false;
    if (skipsReportUniqueConstraint(data.reportType)) return false;
    const keys =
      resolveReportType(data.reportType) === 'component_injection'
        ? getInjectionUniqueKeysToCheckOnCreate(data)
        : [buildReportUniqueKey(data)];
    const snaps = await Promise.all(keys.map((key) => getDoc(doc(db, UNIQUE_COLLECTION, key))));
    const exclude = String(excludeReportId || '').trim();
    return snaps.some((snap) => {
      if (!snap.exists()) return false;
      if (exclude && String(snap.data()?.reportId || '') === exclude) return false;
      return true;
    });
  },

  async create(
    data: Omit<ProductionReport, 'id' | 'createdAt'>,
    options?: { enforceUnique?: boolean },
  ): Promise<string | null> {
    if (!isConfigured) return null;

    const required: (keyof typeof data)[] = [
      'employeeId',
      'productId',
      'lineId',
      'date',
      'quantityProduced',
      'workersCount',
      'workHours',
    ];
    for (const field of required) {
      if (data[field] === undefined || data[field] === null || data[field] === '') {
        throw new Error(`Missing required field: ${field}`);
      }
    }

    const reportType = resolveReportType(data.reportType);
    if (reportType !== 'component_injection') {
      await assertProductionProductId(String(data.productId || ''));
      const packagingLines = Array.isArray(data.packagingLines) ? data.packagingLines : [];
      for (const line of packagingLines) {
        const lineProductId = String(line?.productId || '').trim();
        if (lineProductId) await assertProductionProductId(lineProductId);
      }
    }

    try {
      const reportCode = data.reportCode || await generateNextReportCode();
      const reportRef = doc(collection(db, COLLECTION));
      const uniqueKey = buildReportUniqueKey({
        date: data.date,
        lineId: data.lineId,
        employeeId: data.employeeId,
        productId: data.productId,
        reportType: data.reportType,
        shift: data.shift,
        workOrderId: data.workOrderId,
      });
      const uniqueRef = doc(db, UNIQUE_COLLECTION, uniqueKey);
      const injectionKeysToCheck = resolveReportType(data.reportType) === 'component_injection'
        ? getInjectionUniqueKeysToCheckOnCreate({
          date: data.date,
          lineId: data.lineId,
          employeeId: data.employeeId,
          productId: data.productId,
          reportType: data.reportType,
          shift: data.shift,
          workOrderId: data.workOrderId,
        })
        : [uniqueKey];

      await runTransaction(db, async (tx) => {
        const skipUnique = skipsReportUniqueConstraint(data.reportType) || options?.enforceUnique === false;
        if (!skipUnique) {
          for (const key of injectionKeysToCheck) {
            const keyRef = key === uniqueKey ? uniqueRef : doc(db, UNIQUE_COLLECTION, key);
            const uniqueSnap = await tx.get(keyRef);
            if (uniqueSnap.exists()) {
              throw createReportDuplicateError();
            }
          }
        }

        const supplyCycleId =
          typeof data.supplyCycleId === 'string' && data.supplyCycleId.trim()
            ? data.supplyCycleId.trim()
            : undefined;
        const { supplyCycleId: _sc, ...dataWithoutCycle } = data as typeof data & { supplyCycleId?: string };
        const payload = stripUndefinedDeep({
          ...dataWithoutCycle,
          ...(supplyCycleId ? { supplyCycleId } : {}),
          tenantId: getCurrentTenantId(),
          reportType: resolveReportType(data.reportType),
          reportCode,
          workersProductionCount: data.workersProductionCount ?? 0,
          workersPackagingCount: data.workersPackagingCount ?? 0,
          workersQualityCount: data.workersQualityCount ?? 0,
          workersMaintenanceCount: data.workersMaintenanceCount ?? 0,
          workersExternalCount: data.workersExternalCount ?? 0,
          createdAt: serverTimestamp(),
        });
        tx.set(reportRef, payload);
        if (!skipUnique) {
          tx.set(uniqueRef, {
            ...buildUniqueDocPayload(reportRef.id, {
              date: data.date,
              lineId: data.lineId,
              employeeId: data.employeeId,
              productId: data.productId,
              reportType: data.reportType,
              shift: data.shift,
              workOrderId: data.workOrderId,
            }),
            createdAt: serverTimestamp(),
          });
        }
      });
      await productionAttendanceService.replaceForReport({
        ...data,
        id: reportRef.id,
        reportType: resolveReportType(data.reportType),
        reportCode,
      } as ProductionReport);
      return reportRef.id;
    } catch (error) {
      console.error('reportService.create error:', error);
      throw error;
    }
  },

  async createOpenShift(data: Omit<ProductionReport, 'id' | 'createdAt'>): Promise<string | null> {
    if (!isConfigured) return null;

    const required: (keyof typeof data)[] = ['employeeId', 'productId', 'lineId', 'date'];
    for (const field of required) {
      if (data[field] === undefined || data[field] === null || data[field] === '') {
        throw new Error(`Missing required field: ${field}`);
      }
    }

    try {
      const reportCode = data.reportCode || await generateNextReportCode();
      const reportRef = doc(collection(db, COLLECTION));
      await runTransaction(db, async (tx) => {
        const payload = stripUndefinedDeep({
          ...data,
          tenantId: getCurrentTenantId(),
          reportType: resolveReportType(data.reportType),
          reportCode,
          lifecycleStatus: 'open',
          quantityProduced: Number(data.quantityProduced || 0),
          workersCount: Number(data.workersCount || 0),
          workersProductionCount: data.workersProductionCount ?? 0,
          workersPackagingCount: data.workersPackagingCount ?? 0,
          workersQualityCount: data.workersQualityCount ?? 0,
          workersMaintenanceCount: data.workersMaintenanceCount ?? 0,
          workersExternalCount: data.workersExternalCount ?? 0,
          workHours: Number(data.workHours || 0),
          createdAt: serverTimestamp(),
        });
        tx.set(reportRef, payload);
      });
      return reportRef.id;
    } catch (error) {
      console.error('reportService.createOpenShift error:', error);
      throw error;
    }
  },

  async update(id: string, data: Partial<ProductionReport>): Promise<void> {
    if (!isConfigured) return;
    try {
      const { id: _id, createdAt: _ts, ...fields } = data as any;
      if (Object.prototype.hasOwnProperty.call(fields, 'supplyCycleId') && fields.supplyCycleId === '') {
        fields.supplyCycleId = deleteField();
      } else if (typeof fields.supplyCycleId === 'string' && fields.supplyCycleId.trim()) {
        fields.supplyCycleId = fields.supplyCycleId.trim();
      }
      if (Object.keys(fields).length === 0) return;

      if (Object.prototype.hasOwnProperty.call(fields, 'reportType')) {
        fields.reportType = resolveReportType(fields.reportType);
      }
      const cleanedFields = stripUndefinedDeep(fields);
      if (Object.keys(cleanedFields).length === 0) return;

      const reportRef = doc(db, COLLECTION, id);
      let attendanceReport: ProductionReport | null = null;
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(reportRef);
        if (!snap.exists()) {
          throw new Error('التقرير غير موجود أو تم حذفه بالفعل.');
        }

        const current = { id: snap.id, ...snap.data() } as ProductionReport;
        const next = { ...current, ...cleanedFields } as ProductionReport;
        attendanceReport = next;
        const oldSkipsUnique = skipsReportUniqueConstraint(current.reportType);
        const nextSkipsUnique = skipsReportUniqueConstraint(next.reportType);

        if (!oldSkipsUnique && !nextSkipsUnique) {
          const oldKeys = getReportUniqueKeysForCleanup(current);
          const nextKey = buildReportUniqueKey(next);
          const keysChanged = !oldKeys.includes(nextKey) || oldKeys.length > 1;

          if (keysChanged) {
            const keysToCheck = resolveReportType(next.reportType) === 'component_injection'
              ? getInjectionUniqueKeysToCheckOnCreate(next)
              : [nextKey];
            const reservedKeys = new Set(oldKeys);
            for (const key of keysToCheck) {
              if (reservedKeys.has(key)) continue;
              const keySnap = await tx.get(doc(db, UNIQUE_COLLECTION, key));
              if (keySnap.exists()) {
                const ownerId = String((keySnap.data() as { reportId?: string })?.reportId || '');
                if (!ownerId || ownerId !== id) {
                  throw createReportDuplicateError();
                }
              }
            }

            for (const oldKey of oldKeys) {
              if (oldKey === nextKey) continue;
              const oldUniqueRef = doc(db, UNIQUE_COLLECTION, oldKey);
              const oldSnap = await tx.get(oldUniqueRef);
              if (oldSnap.exists()) {
                const ownerId = String((oldSnap.data() as { reportId?: string })?.reportId || '');
                if (ownerId === id) tx.delete(oldUniqueRef);
              }
            }

            const nextUniqueRef = doc(db, UNIQUE_COLLECTION, nextKey);
            tx.set(
              nextUniqueRef,
              {
                ...buildUniqueDocPayload(id, next),
                createdAt: serverTimestamp(),
              },
              { merge: true },
            );
          } else {
            const sameUniqueRef = doc(db, UNIQUE_COLLECTION, nextKey);
            tx.set(sameUniqueRef, { reportId: id, updatedAt: serverTimestamp() }, { merge: true });
          }
        } else if (oldSkipsUnique && !nextSkipsUnique) {
          const legacyUniqueRef = doc(db, UNIQUE_COLLECTION, buildReportUniqueKey(current));
          const legacySnap = await tx.get(legacyUniqueRef);
          if (legacySnap.exists()) {
            const ownerId = String((legacySnap.data() as { reportId?: string })?.reportId || '');
            if (ownerId === id) tx.delete(legacyUniqueRef);
          }
          const nextKey = buildReportUniqueKey(next);
          const keysToCheck = resolveReportType(next.reportType) === 'component_injection'
            ? getInjectionUniqueKeysToCheckOnCreate(next)
            : [nextKey];
          for (const key of keysToCheck) {
            const keySnap = await tx.get(doc(db, UNIQUE_COLLECTION, key));
            if (keySnap.exists()) {
              const ownerId = String((keySnap.data() as { reportId?: string })?.reportId || '');
              if (!ownerId || ownerId !== id) {
                throw createReportDuplicateError();
              }
            }
          }
          tx.set(
            doc(db, UNIQUE_COLLECTION, nextKey),
            {
              ...buildUniqueDocPayload(id, next),
              createdAt: serverTimestamp(),
            },
            { merge: true },
          );
        } else if (!oldSkipsUnique && nextSkipsUnique) {
          for (const oldKey of getReportUniqueKeysForCleanup(current)) {
            const oldUniqueRef = doc(db, UNIQUE_COLLECTION, oldKey);
            const oldSnap = await tx.get(oldUniqueRef);
            if (oldSnap.exists()) {
              const ownerId = String((oldSnap.data() as { reportId?: string })?.reportId || '');
              if (ownerId === id) tx.delete(oldUniqueRef);
            }
          }
        }

        tx.update(reportRef, cleanedFields);
      });
      if (attendanceReport) {
        await productionAttendanceService.replaceForReport(attendanceReport);
      }
    } catch (error) {
      console.error('reportService.update error:', error);
      throw error;
    }
  },

  async getByReportCode(reportCode: string): Promise<ProductionReport | null> {
    const normalizedCode = String(reportCode || '').trim();
    if (!isConfigured || !normalizedCode) return null;
    try {
      const q = tenantQuery(
        db,
        COLLECTION,
        where('reportCode', '==', normalizedCode),
        limit(1),
      );
      const snap = await getDocs(q);
      if (snap.empty) return null;
      return { id: snap.docs[0].id, ...snap.docs[0].data() } as ProductionReport;
    } catch (error) {
      console.error('reportService.getByReportCode error:', error);
      throw error;
    }
  },

  async delete(id: string): Promise<void> {
    if (!isConfigured) return;
    try {
      const reportRef = doc(db, COLLECTION, id);
      let reportDate = '';
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(reportRef);
        if (!snap.exists()) return;
        const current = { id: snap.id, ...snap.data() } as ProductionReport;
        reportDate = String(current.date || '').trim();
        const uniqueKeys = getReportUniqueKeysForCleanup(current);

        // Firestore: all tx.get() calls must run before any writes.
        let deleteUniqueDoc = !skipsReportUniqueConstraint(current.reportType);
        const uniqueSnaps: Array<{ key: string; ownerId: string }> = [];
        if (deleteUniqueDoc) {
          for (const key of uniqueKeys) {
            const uniqueRef = doc(db, UNIQUE_COLLECTION, key);
            const uniqueSnap = await tx.get(uniqueRef);
            if (uniqueSnap.exists()) {
              uniqueSnaps.push({
                key,
                ownerId: String((uniqueSnap.data() as { reportId?: string })?.reportId || ''),
              });
            }
          }
        } else if (skipsReportUniqueConstraint(current.reportType)) {
          for (const key of uniqueKeys) {
            const uniqueRef = doc(db, UNIQUE_COLLECTION, key);
            const uniqueSnap = await tx.get(uniqueRef);
            if (uniqueSnap.exists()) {
              const ownerId = String((uniqueSnap.data() as { reportId?: string })?.reportId || '');
              if (ownerId === snap.id) deleteUniqueDoc = true;
              uniqueSnaps.push({ key, ownerId });
            }
          }
        }

        tx.delete(reportRef);
        if (deleteUniqueDoc) {
          for (const { key, ownerId } of uniqueSnaps) {
            if (ownerId === snap.id) {
              tx.delete(doc(db, UNIQUE_COLLECTION, key));
            }
          }
        }
      });
      await productionAttendanceService.deleteForReport(id, reportDate);
    } catch (error) {
      console.error('reportService.delete error:', error);
      throw error;
    }
  },

  async getByLineAndProduct(lineId: string, productId: string, fromDate?: string): Promise<ProductionReport[]> {
    if (!isConfigured) return [];
    const normalizedLineId = String(lineId || '').trim();
    const normalizedProductId = String(productId || '').trim();
    if (!normalizedLineId || !normalizedProductId) return [];
    try {
      const constraints: any[] = [
        where('lineId', '==', normalizedLineId),
        where('productId', '==', normalizedProductId),
        orderBy('date', 'desc'),
        limit(MAX_PAGE_SIZE),
      ];
      if (fromDate) constraints.unshift(where('date', '>=', fromDate));
      const q = tenantQuery(db, COLLECTION, ...constraints);
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
    } catch (error) {
      const requiresIndex = isMissingIndexError(error);
      if (!requiresIndex) {
        console.error('reportService.getByLineAndProduct error:', error);
        throw error;
      }

      // Fallback for live environments where composite index is not yet deployed.
      // Uses index-free query (lineId only), then filters/sorts client-side.
      try {
        const fallbackQ = tenantQuery(
          db,
          COLLECTION,
          where('lineId', '==', normalizedLineId),
          limit(Math.max(MAX_PAGE_SIZE * 5, 500)),
        );
        const fallbackSnap = await getDocs(fallbackQ);
        let rows = fallbackSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
        rows = rows.filter((r) => r.productId === normalizedProductId);
        if (fromDate) rows = rows.filter((r) => (r.date || '') >= fromDate);
        rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        return rows.slice(0, MAX_PAGE_SIZE);
      } catch (fallbackError) {
        console.error('reportService.getByLineAndProduct fallback error:', fallbackError);
        throw fallbackError;
      }
    }
  },

  async getByProduct(productId: string): Promise<ProductionReport[]> {
    if (!isConfigured) return [];
    try {
      const q = tenantQuery(db, COLLECTION, where('productId', '==', productId), orderBy('date', 'desc'), limit(MAX_PAGE_SIZE));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
    } catch (error) {
      const requiresIndex = isMissingIndexError(error);
      if (!requiresIndex) {
        console.error('reportService.getByProduct error:', error);
        throw error;
      }

      // Fallback for environments where the productId+date index is not deployed yet.
      // Uses index-free query (productId only), then sorts client-side by date.
      try {
        const fallbackQ = tenantQuery(
          db,
          COLLECTION,
          where('productId', '==', productId),
          limit(Math.max(MAX_PAGE_SIZE * 5, 500)),
        );
        const fallbackSnap = await getDocs(fallbackQ);
        const rows = fallbackSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
        rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        return rows.slice(0, MAX_PAGE_SIZE);
      } catch (fallbackError) {
        console.error('reportService.getByProduct fallback error:', fallbackError);
        throw fallbackError;
      }
    }
  },

  async getByLine(lineId: string): Promise<ProductionReport[]> {
    if (!isConfigured) return [];
    try {
      const q = tenantQuery(db, COLLECTION, where('lineId', '==', lineId), orderBy('date', 'desc'), limit(MAX_PAGE_SIZE));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
    } catch (error) {
      const requiresIndex = isMissingIndexError(error);
      if (!requiresIndex) {
        console.error('reportService.getByLine error:', error);
        throw error;
      }

      // Fallback for environments where lineId+date index is not deployed yet.
      // Uses index-free query (lineId only), then sorts client-side by date.
      try {
        const fallbackQ = tenantQuery(
          db,
          COLLECTION,
          where('lineId', '==', lineId),
          limit(Math.max(MAX_PAGE_SIZE * 5, 500)),
        );
        const fallbackSnap = await getDocs(fallbackQ);
        const rows = fallbackSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
        rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        return rows.slice(0, MAX_PAGE_SIZE);
      } catch (fallbackError) {
        console.error('reportService.getByLine fallback error:', fallbackError);
        throw fallbackError;
      }
    }
  },

  async getByEmployee(employeeId: string): Promise<ProductionReport[]> {
    if (!isConfigured) return [];
    try {
      const q = tenantQuery(db, COLLECTION, where('employeeId', '==', employeeId), orderBy('date', 'desc'), limit(MAX_PAGE_SIZE));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
    } catch (error) {
      const requiresIndex = isMissingIndexError(error);
      if (!requiresIndex) {
        console.error('reportService.getByEmployee error:', error);
        throw error;
      }

      // Fallback for environments where employeeId+date index is not deployed yet.
      // Uses index-free query (employeeId only), then sorts client-side by date.
      try {
        const fallbackQ = tenantQuery(
          db,
          COLLECTION,
          where('employeeId', '==', employeeId),
          limit(Math.max(MAX_PAGE_SIZE * 5, 500)),
        );
        const fallbackSnap = await getDocs(fallbackQ);
        const rows = fallbackSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
        rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        return rows.slice(0, MAX_PAGE_SIZE);
      } catch (fallbackError) {
        console.error('reportService.getByEmployee fallback error:', fallbackError);
        throw fallbackError;
      }
    }
  },

  async getByWorkOrderId(workOrderId: string): Promise<ProductionReport[]> {
    if (!isConfigured || !workOrderId) return [];
    try {
      const q = tenantQuery(db, COLLECTION, where('workOrderId', '==', workOrderId), orderBy('date', 'desc'), limit(MAX_PAGE_SIZE));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
    } catch (error) {
      const requiresIndex = isMissingIndexError(error);
      if (!requiresIndex) {
        console.error('reportService.getByWorkOrderId error:', error);
        throw error;
      }

      // Fallback for environments where workOrderId+date index is not deployed yet.
      // Uses index-free query (workOrderId only), then sorts client-side by date.
      try {
        const fallbackQ = tenantQuery(
          db,
          COLLECTION,
          where('workOrderId', '==', workOrderId),
          limit(Math.max(MAX_PAGE_SIZE * 5, 500)),
        );
        const fallbackSnap = await getDocs(fallbackQ);
        const rows = fallbackSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
        rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        return rows.slice(0, MAX_PAGE_SIZE);
      } catch (fallbackError) {
        console.error('reportService.getByWorkOrderId fallback error:', fallbackError);
        throw fallbackError;
      }
    }
  },

  async backfillMissingReportCodes(): Promise<number> {
    if (!isConfigured) return 0;
    try {
      const snap = await getDocs(tenantQuery(db, COLLECTION));
      if (snap.empty) return 0;

      const codeRegex = /^PR-(\d{4})-(\d+)$/;
      const maxSeqByYear = new Map<number, number>();

      const records = snap.docs.map((d) => {
        const data = d.data() as ProductionReport;
        return { id: d.id, ref: d.ref, data };
      });

      records.forEach(({ data }) => {
        const code = data.reportCode || '';
        const match = codeRegex.exec(code);
        if (!match) return;
        const year = Number(match[1]);
        const seq = Number(match[2]) || 0;
        const prev = maxSeqByYear.get(year) || 0;
        if (seq > prev) maxSeqByYear.set(year, seq);
      });

      const getMs = (r: ProductionReport): number => {
        const createdAt = r.createdAt as any;
        if (createdAt?.toDate) return createdAt.toDate().getTime();
        if (typeof createdAt?.seconds === 'number') return createdAt.seconds * 1000;
        if (createdAt) {
          const parsed = new Date(createdAt).getTime();
          if (!Number.isNaN(parsed)) return parsed;
        }
        const parsedDate = new Date(r.date).getTime();
        return Number.isNaN(parsedDate) ? 0 : parsedDate;
      };

      const getYear = (r: ProductionReport): number => {
        if (typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
          return Number(r.date.slice(0, 4));
        }
        const ms = getMs(r);
        if (ms > 0) return new Date(ms).getFullYear();
        return new Date().getFullYear();
      };

      const missing = records
        .filter(({ data }) => !data.reportCode)
        .sort((a, b) => {
          const t = getMs(a.data) - getMs(b.data);
          if (t !== 0) return t;
          return a.id.localeCompare(b.id);
        });

      if (missing.length === 0) return 0;

      let updated = 0;
      let batch = writeBatch(db);
      let batchOps = 0;

      for (const rec of missing) {
        const year = getYear(rec.data);
        const nextSeq = (maxSeqByYear.get(year) || 0) + 1;
        maxSeqByYear.set(year, nextSeq);
        const reportCode = `PR-${year}-${String(nextSeq).padStart(4, '0')}`;

        batch.update(rec.ref, { reportCode });
        batchOps++;
        updated++;

        if (batchOps >= 450) {
          await batch.commit();
          batch = writeBatch(db);
          batchOps = 0;
        }
      }

      if (batchOps > 0) await batch.commit();
      return updated;
    } catch (error) {
      console.error('reportService.backfillMissingReportCodes error:', error);
      throw error;
    }
  },

  subscribeToday(todayStr: string, onData: (reports: ProductionReport[]) => void): Unsubscribe {
    if (!isConfigured) return () => {};
    const q = tenantQuery(db, COLLECTION, where('date', '==', todayStr));
    return onSnapshot(q, (snap) => {
      const reports = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductionReport));
      onData(reports);
    });
  },
};

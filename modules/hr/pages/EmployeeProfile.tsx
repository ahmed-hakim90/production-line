import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { useTenantNavigate } from '@/lib/useTenantNavigate';
import { useAppStore } from '../../../store/useAppStore';
import { Button, Badge } from '../components/UI';
import { ModuleOpsPageShell } from '@/modules/dashboards/components/ModuleOpsPageShell';
import { ManagedModalPortal } from '@/components/modal-manager/ManagedModalPortal';
import { OpsDashPanel } from '@/modules/dashboards/components/OperationsDashboardBoard';
import { PageContentSkeleton } from '@/src/shared/ui/skeletons';
import type { FirestoreEmployee } from '../../../types';
import { EMPLOYMENT_TYPE_LABELS } from '../../../types';
import { usePermission } from '../../../utils/permissions';
import { EmployeeProductionTab } from '@/modules/production/components/EmployeeProductionTab';
import { employeeService } from '../employeeService';
import { attendanceProcessingService } from '@/modules/hr/attendance/services/attendanceProcessingService';
import { leaveRequestService, leaveBalanceService, getEmployeeLeaveUsageSummary } from '../leaveService';
import { loanService } from '../loanService';
import {
  employeeAllowanceService,
  employeeDeductionService,
  summarizeAllowances,
  summarizeDeductions,
} from '../employeeFinancialsService';
import { JOB_LEVEL_LABELS, type JobLevel } from '../types';
import { getDocs } from 'firebase/firestore';
import { departmentsRef, jobPositionsRef, shiftsRef, allowanceTypesRef } from '../collections';
import type {
  FirestoreDepartment,
  FirestoreJobPosition,
  FirestoreShift,
  FirestoreVehicle,
  FirestoreLeaveRequest,
  FirestoreEmployeeLoan,
  FirestoreEmployeeAllowance,
  FirestoreEmployeeDeduction,
  FirestoreAllowanceType,
  DeductionCategory,
} from '../types';
import type { AttendanceRecord } from '@/modules/hr/attendance/types';
import { vehicleService } from '../vehicleService';
import { LEAVE_TYPE_LABELS } from '../types';
import { formatNumber } from '../../../utils/calculations';
import { useRegisterModalOpener } from '../../../components/modal-manager/useRegisterModalOpener';
import { MODAL_KEYS } from '../../../components/modal-manager/modalKeys';
import { tenantScoped } from '@/lib/tenantFirestore';

type ProfileTab = 'overview' | 'hierarchy' | 'attendance' | 'payroll' | 'financials' | 'leaves' | 'loans' | 'production';

const TABS: { id: ProfileTab; label: string; icon: string }[] = [
  { id: 'overview', label: 'نظرة عامة', icon: 'dashboard' },
  { id: 'hierarchy', label: 'التسلسل الوظيفي', icon: 'account_tree' },
  { id: 'attendance', label: 'الحضور', icon: 'fingerprint' },
  { id: 'financials', label: 'البدلات والخصومات', icon: 'account_balance_wallet' },
  { id: 'payroll', label: 'الرواتب', icon: 'receipt_long' },
  { id: 'leaves', label: 'الإجازات', icon: 'beach_access' },
  { id: 'loans', label: 'السُلف', icon: 'payments' },
  { id: 'production', label: 'الإنتاج', icon: 'precision_manufacturing' },
];

function formatTime(ts: any): string {
  if (!ts) return '—';
  const date = ts && typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  return date.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

function formatDateAr(dateStr: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
}

const APPROVAL_STATUS_LABELS: Record<string, string> = {
  pending: 'قيد المراجعة',
  approved: 'موافق',
  rejected: 'مرفوض',
};

const LOAN_STATUS_LABELS: Record<string, string> = {
  pending: 'قيد المراجعة',
  active: 'نشط',
  closed: 'مغلقة',
  rejected: 'مرفوض',
  cancelled: 'ملغي',
};

// â”€â”€â”€ Financials Tab Component â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

interface FinancialsTabProps {
  employee: FirestoreEmployee;
  empAllowances: FirestoreEmployeeAllowance[];
  empDeductions: FirestoreEmployeeDeduction[];
  allowanceTypes: FirestoreAllowanceType[];
  loans: FirestoreEmployeeLoan[];
  canEdit: boolean;
  showAllowanceModal: boolean;
  setShowAllowanceModal: (v: boolean) => void;
  showDeductionModal: boolean;
  setShowDeductionModal: (v: boolean) => void;
  financialSaving: boolean;
  setFinancialSaving: (v: boolean) => void;
  onRefresh: () => Promise<void>;
}

const DEDUCTION_CATEGORIES: { value: DeductionCategory; label: string }[] = [
  { value: 'manual', label: 'يدوي' },
  { value: 'disciplinary', label: 'جزائي' },
  { value: 'transport', label: 'نقل' },
  { value: 'override', label: 'تجاوز افتراضي' },
  { value: 'other', label: 'أخرى' },
];

const FinancialsTab: React.FC<FinancialsTabProps> = ({
  employee,
  empAllowances,
  empDeductions,
  allowanceTypes,
  loans,
  canEdit,
  showAllowanceModal,
  setShowAllowanceModal,
  showDeductionModal,
  setShowDeductionModal,
  financialSaving,
  setFinancialSaving,
  onRefresh,
}) => {
  const uid = useAppStore((s) => s.uid);
  const currentMonth = new Date().toISOString().slice(0, 7);

  // Allowance form state
  const [alType, setAlType] = useState('');
  const [alAmount, setAlAmount] = useState<number>(0);
  const [alRecurring, setAlRecurring] = useState(true);
  const [alMonth, setAlMonth] = useState(currentMonth);
  const [alError, setAlError] = useState('');
  const [alSuccess, setAlSuccess] = useState('');

  // Deduction form state
  const [dedName, setDedName] = useState('');
  const [dedAmount, setDedAmount] = useState<number>(0);
  const [dedRecurring, setDedRecurring] = useState(true);
  const [dedMonth, setDedMonth] = useState(currentMonth);
  const [dedReason, setDedReason] = useState('');
  const [dedCategory, setDedCategory] = useState<DeductionCategory>('manual');
  const [dedError, setDedError] = useState('');
  const [dedSuccess, setDedSuccess] = useState('');

  const handleAddAllowance = async () => {
    if (!alType || alAmount <= 0) {
      setAlError('يرجى اختيار النوع وإدخال المبلغ');
      return;
    }
    setAlError('');
    setAlSuccess('');
    setFinancialSaving(true);
    try {
      const typeObj = allowanceTypes.find((t) => t.id === alType);
      await employeeAllowanceService.create({
        employeeId: employee.id!,
        allowanceTypeId: alType,
        allowanceTypeName: typeObj?.name ?? alType,
        amount: alAmount,
        isRecurring: alRecurring,
        startMonth: alRecurring ? currentMonth : alMonth,
        endMonth: null,
        status: 'active',
        createdBy: uid,
      });
      setAlSuccess('تم حفظ البدل بنجاح');
      setAlType('');
      setAlAmount(0);
      setAlRecurring(true);
      setAlMonth(currentMonth);
      await onRefresh();
    } catch (err: any) {
      setAlError(err.message || 'حدث خطأ');
    } finally {
      setFinancialSaving(false);
    }
  };

  const handleAddDeduction = async () => {
    if (!dedName || dedAmount <= 0) {
      setDedError('يرجى إدخال اسم الخصم والمبلغ');
      return;
    }
    setDedError('');
    setDedSuccess('');
    setFinancialSaving(true);
    try {
      await employeeDeductionService.create({
        employeeId: employee.id!,
        deductionTypeId: dedName.replace(/\s+/g, '_').toLowerCase(),
        deductionTypeName: dedName,
        amount: dedAmount,
        isRecurring: dedRecurring,
        startMonth: dedRecurring ? currentMonth : dedMonth,
        endMonth: null,
        reason: dedReason,
        category: dedCategory,
        status: 'active',
        createdBy: uid,
      });
      setDedSuccess('تم حفظ الخصم بنجاح');
      setDedName('');
      setDedAmount(0);
      setDedRecurring(true);
      setDedMonth(currentMonth);
      setDedReason('');
      setDedCategory('manual');
      await onRefresh();
    } catch (err: any) {
      setDedError(err.message || 'حدث خطأ');
    } finally {
      setFinancialSaving(false);
    }
  };

  const handleStopAllowance = async (id: string) => {
    setFinancialSaving(true);
    try {
      await employeeAllowanceService.stop(id);
      await onRefresh();
    } finally {
      setFinancialSaving(false);
    }
  };

  const handleDeleteAllowance = async (id: string) => {
    setFinancialSaving(true);
    try {
      await employeeAllowanceService.delete(id);
      await onRefresh();
    } finally {
      setFinancialSaving(false);
    }
  };

  const handleStopDeduction = async (id: string) => {
    setFinancialSaving(true);
    try {
      await employeeDeductionService.stop(id);
      await onRefresh();
    } finally {
      setFinancialSaving(false);
    }
  };

  const handleDeleteDeduction = async (id: string) => {
    setFinancialSaving(true);
    try {
      await employeeDeductionService.delete(id);
      await onRefresh();
    } finally {
      setFinancialSaving(false);
    }
  };

  const inputCls = 'w-full px-4 py-2.5 rounded-[var(--border-radius-base)] border border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-text)] text-sm';
  const labelCls = 'block text-sm font-bold text-[var(--color-text)] mb-1';

  return (
    <div className="space-y-6">
      {/* Allowances Section */}
      <OpsDashPanel
        title="البدلات المخصصة"
        accent="hr"
        action={canEdit ? (
          <Button
            onClick={() => { setAlError(''); setAlSuccess(''); setShowAllowanceModal(true); }}
            data-modal-key={MODAL_KEYS.EMPLOYEE_ALLOWANCE_CREATE}
            disabled={financialSaving}
          >
            إضافة بدل
          </Button>
        ) : undefined}
      >
        <div className="overflow-x-auto rounded-[var(--border-radius-base)] border border-[var(--color-border)]">
          <table className="erp-table w-full text-sm text-right">
            <thead className="erp-thead">
              <tr>
                <th className="erp-th">النوع</th>
                <th className="erp-th">المبلغ</th>
                <th className="erp-th">التكرار</th>
                <th className="erp-th">شهر البد،</th>
                <th className="erp-th">الحالة</th>
                {canEdit && <th className="erp-th">إجراءات</th>}
              </tr>
            </thead>
            <tbody>
              {empAllowances.map((a) => (
                <tr key={a.id} className="border-t border-[var(--color-border)]">
                  <td className="p-3 font-medium">{a.allowanceTypeName}</td>
                  <td className="p-3 font-bold text-[rgb(var(--color-success))]">{formatNumber(a.amount)} ج.م</td>
                  <td className="p-3">
                    <Badge variant={a.isRecurring ? 'info' : 'warning'}>
                      {a.isRecurring ? 'متكرر' : 'لمرة واحدة'}
                    </Badge>
                  </td>
                  <td className="p-3 font-mono text-xs" dir="ltr">{a.startMonth}</td>
                  <td className="p-3">
                    <Badge variant={a.status === 'active' ? 'success' : 'neutral'}>
                      {a.status === 'active' ? 'نشط' : 'متوقف'}
                    </Badge>
                  </td>
                  {canEdit && (
                    <td className="p-3">
                      <div className="flex items-center gap-1">
                        {a.status === 'active' && a.isRecurring && (
                          <button
                            onClick={() => a.id && handleStopAllowance(a.id)}
                            className="p-1.5 text-[rgb(var(--color-warning))] hover:bg-[rgb(var(--color-warning)/0.1)] dark:hover:bg-[rgb(var(--color-warning))]/20 rounded-[var(--border-radius-base)]"
                            title="إيقاف"
                            disabled={financialSaving}
                          >
                            <span className="material-icons-round text-lg">pause_circle</span>
                          </button>
                        )}
                        <button
                          onClick={() => a.id && handleDeleteAllowance(a.id)}
                          className="p-1.5 text-[rgb(var(--color-danger))] hover:bg-[rgb(var(--color-danger)/0.1)] dark:hover:bg-[rgb(var(--color-danger))]/20 rounded-[var(--border-radius-base)]"
                          title="حذف"
                          disabled={financialSaving}
                        >
                          <span className="material-icons-round text-lg">delete</span>
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {empAllowances.length === 0 && (
                <tr>
                  <td colSpan={canEdit ? 6 : 5} className="p-6 text-center text-[var(--color-text-muted)]">
                    لا توجد بدلات مخصصة
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </OpsDashPanel>

      {/* Deductions Section */}
      <OpsDashPanel
        title="الخصومات المخصصة"
        accent="hr"
        action={canEdit ? (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setDedError('');
                setDedSuccess('');
                setDedCategory('disciplinary');
                setDedName('جزاء تأديبي');
                setDedRecurring(false);
                setShowDeductionModal(true);
              }}
              data-modal-key={MODAL_KEYS.EMPLOYEE_DEDUCTION_CREATE}
              disabled={financialSaving}
            >
              جزاء تأديبي
            </Button>
            <Button
              onClick={() => { setDedError(''); setDedSuccess(''); setShowDeductionModal(true); }}
              data-modal-key={MODAL_KEYS.EMPLOYEE_DEDUCTION_CREATE}
              disabled={financialSaving}
            >
              إضافة خصم
            </Button>
          </div>
        ) : undefined}
      >
        <div className="overflow-x-auto rounded-[var(--border-radius-base)] border border-[var(--color-border)]">
          <table className="erp-table w-full text-sm text-right">
            <thead className="erp-thead">
              <tr>
                <th className="erp-th">النوع</th>
                <th className="erp-th">المبلغ</th>
                <th className="erp-th">التكرار</th>
                <th className="erp-th">التصنيف</th>
                <th className="erp-th">شهر البد،</th>
                <th className="erp-th">الحالة</th>
                <th className="erp-th">السبب</th>
                {canEdit && <th className="erp-th">إجراءات</th>}
              </tr>
            </thead>
            <tbody>
              {empDeductions.map((d) => (
                <tr key={d.id} className="border-t border-[var(--color-border)]">
                  <td className="p-3 font-medium">{d.deductionTypeName}</td>
                  <td className="p-3 font-bold text-[rgb(var(--color-danger))]">{formatNumber(d.amount)} ج.م</td>
                  <td className="p-3">
                    <Badge variant={d.isRecurring ? 'info' : 'warning'}>
                      {d.isRecurring ? 'متكرر' : 'لمرة واحدة'}
                    </Badge>
                  </td>
                  <td className="p-3">
                    <Badge variant="neutral">
                      {DEDUCTION_CATEGORIES.find((c) => c.value === d.category)?.label ?? d.category}
                    </Badge>
                  </td>
                  <td className="p-3 font-mono text-xs" dir="ltr">{d.startMonth}</td>
                  <td className="p-3">
                    <Badge variant={d.status === 'active' ? 'success' : 'neutral'}>
                      {d.status === 'active' ? 'نشط' : 'متوقف'}
                    </Badge>
                  </td>
                  <td className="p-3 max-w-[150px] truncate text-[var(--color-text-muted)]">{d.reason || '—'}</td>
                  {canEdit && (
                    <td className="p-3">
                      <div className="flex items-center gap-1">
                        {d.status === 'active' && d.isRecurring && (
                          <button
                            onClick={() => d.id && handleStopDeduction(d.id)}
                            className="p-1.5 text-[rgb(var(--color-warning))] hover:bg-[rgb(var(--color-warning)/0.1)] dark:hover:bg-[rgb(var(--color-warning))]/20 rounded-[var(--border-radius-base)]"
                            title="إيقاف"
                            disabled={financialSaving}
                          >
                            <span className="material-icons-round text-lg">pause_circle</span>
                          </button>
                        )}
                        <button
                          onClick={() => d.id && handleDeleteDeduction(d.id)}
                          className="p-1.5 text-[rgb(var(--color-danger))] hover:bg-[rgb(var(--color-danger)/0.1)] dark:hover:bg-[rgb(var(--color-danger))]/20 rounded-[var(--border-radius-base)]"
                          title="حذف"
                          disabled={financialSaving}
                        >
                          <span className="material-icons-round text-lg">delete</span>
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {empDeductions.length === 0 && (
                <tr>
                  <td colSpan={canEdit ? 8 : 7} className="p-6 text-center text-[var(--color-text-muted)]">
                    لا توجد خصومات مخصصة
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </OpsDashPanel>

      {/* Add Allowance Modal */}
      {showAllowanceModal && (
        <ManagedModalPortal>
        <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => { setShowAllowanceModal(false); setAlError(''); setAlSuccess(''); }}>
          <div className="bg-[var(--color-card)] rounded-[var(--border-radius-xl)] border border-[var(--color-border)] p-6 max-w-md w-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-bold flex items-center gap-2">
                <span className="material-icons-round text-[rgb(var(--color-success))]">add_circle</span>
                إضافة بدل جديد
              </h3>
              <button onClick={() => { setShowAllowanceModal(false); setAlError(''); setAlSuccess(''); }} className="p-1.5 text-[var(--color-text-muted)] hover:text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] rounded-[var(--border-radius-base)]">
                <span className="material-icons-round">close</span>
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className={labelCls}>نوع البدل</label>
                <select value={alType} onChange={(e) => setAlType(e.target.value)} className={inputCls}>
                  <option value="">اختر النوع...</option>
                  {allowanceTypes.filter((t) => t.isActive).map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>المبلغ (ج.م)</label>
                <input type="number" min={1} value={alAmount || ''} onChange={(e) => setAlAmount(e.target.valueAsNumber || 0)} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>التكرار</label>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" checked={alRecurring} onChange={() => setAlRecurring(true)} className="accent-primary" />
                    <span className="text-sm font-medium">متكرر شهرياً</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" checked={!alRecurring} onChange={() => setAlRecurring(false)} className="accent-primary" />
                    <span className="text-sm font-medium">لمرة واحدة</span>
                  </label>
                </div>
              </div>
              {!alRecurring && (
                <div>
                  <label className={labelCls}>الشهر</label>
                  <input type="month" value={alMonth} onChange={(e) => setAlMonth(e.target.value)} className={inputCls} />
                </div>
              )}
              {alSuccess && <p className="text-sm text-[rgb(var(--color-success))] font-bold">{alSuccess}</p>}
              {alError && <p className="text-sm text-[rgb(var(--color-danger))]">{alError}</p>}
              <div className="flex items-center gap-2 pt-2">
                <Button onClick={handleAddAllowance} disabled={financialSaving}>
                  {financialSaving ? 'جاري الحفظ...' : 'حفظ'}
                </Button>
                <Button variant="outline" onClick={() => { setShowAllowanceModal(false); setAlError(''); setAlSuccess(''); }}>إلغاء</Button>
              </div>
            </div>
          </div>
        </div>
        </ManagedModalPortal>
      )}

      {/* Add Deduction Modal */}
      {showDeductionModal && (
        <ManagedModalPortal>
        <div className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => { setShowDeductionModal(false); setDedError(''); setDedSuccess(''); }}>
          <div className="bg-[var(--color-card)] rounded-[var(--border-radius-xl)] border border-[var(--color-border)] p-6 max-w-md w-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-bold flex items-center gap-2">
                <span className="material-icons-round text-[rgb(var(--color-danger))]">remove_circle</span>
                إضافة خصم جديد
              </h3>
              <button onClick={() => { setShowDeductionModal(false); setDedError(''); setDedSuccess(''); }} className="p-1.5 text-[var(--color-text-muted)] hover:text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] rounded-[var(--border-radius-base)]">
                <span className="material-icons-round">close</span>
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className={labelCls}>اسم الخصم</label>
                <input type="text" value={dedName} onChange={(e) => setDedName(e.target.value)} className={inputCls} placeholder="مثال: خصم سكن، جزاء تأديبي" />
              </div>
              <div>
                <label className={labelCls}>المبلغ (ج.م)</label>
                <input type="number" min={1} value={dedAmount || ''} onChange={(e) => setDedAmount(e.target.valueAsNumber || 0)} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>التصنيف</label>
                <select value={dedCategory} onChange={(e) => setDedCategory(e.target.value as DeductionCategory)} className={inputCls}>
                  {DEDUCTION_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>التكرار</label>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" checked={dedRecurring} onChange={() => setDedRecurring(true)} className="accent-primary" />
                    <span className="text-sm font-medium">متكرر شهرياً</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" checked={!dedRecurring} onChange={() => setDedRecurring(false)} className="accent-primary" />
                    <span className="text-sm font-medium">لمرة واحدة</span>
                  </label>
                </div>
              </div>
              {!dedRecurring && (
                <div>
                  <label className={labelCls}>الشهر</label>
                  <input type="month" value={dedMonth} onChange={(e) => setDedMonth(e.target.value)} className={inputCls} />
                </div>
              )}
              <div>
                <label className={labelCls}>السبب (اختياري)</label>
                <textarea value={dedReason} onChange={(e) => setDedReason(e.target.value)} rows={2} className={`${inputCls} resize-none`} placeholder="سبب الخصم" />
              </div>
              {dedSuccess && <p className="text-sm text-[rgb(var(--color-success))] font-bold">{dedSuccess}</p>}
              {dedError && <p className="text-sm text-[rgb(var(--color-danger))]">{dedError}</p>}
              <div className="flex items-center gap-2 pt-2">
                <Button onClick={handleAddDeduction} disabled={financialSaving}>
                  {financialSaving ? 'جاري الحفظ...' : 'حفظ'}
                </Button>
                <Button variant="outline" onClick={() => { setShowDeductionModal(false); setDedError(''); setDedSuccess(''); }}>إلغاء</Button>
              </div>
            </div>
          </div>
        </div>
        </ManagedModalPortal>
      )}
    </div>
  );
};

// â”€â”€â”€ Main EmployeeProfile â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const EmployeeProfile: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useTenantNavigate();
  const { can } = usePermission();
  const updateEmployee = useAppStore((s) => s.updateEmployee);

  const [employee, setEmployee] = useState<FirestoreEmployee | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ProfileTab>('overview');

  const [departments, setDepartments] = useState<FirestoreDepartment[]>([]);
  const [jobPositions, setJobPositions] = useState<FirestoreJobPosition[]>([]);
  const [shifts, setShifts] = useState<FirestoreShift[]>([]);
  const [vehicles, setVehicles] = useState<FirestoreVehicle[]>([]);

  const [managerChain, setManagerChain] = useState<FirestoreEmployee[]>([]);
  const [directReports, setDirectReports] = useState<FirestoreEmployee[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<FirestoreLeaveRequest[]>([]);
  const [leaveUsageSummary, setLeaveUsageSummary] = useState<Awaited<ReturnType<typeof getEmployeeLeaveUsageSummary>> | null>(null);
  const [loans, setLoans] = useState<FirestoreEmployeeLoan[]>([]);

  const [empAllowances, setEmpAllowances] = useState<FirestoreEmployeeAllowance[]>([]);
  const [empDeductions, setEmpDeductions] = useState<FirestoreEmployeeDeduction[]>([]);
  const [allowanceTypes, setAllowanceTypes] = useState<FirestoreAllowanceType[]>([]);
  const [showAllowanceModal, setShowAllowanceModal] = useState(false);
  const [showDeductionModal, setShowDeductionModal] = useState(false);
  const [financialSaving, setFinancialSaving] = useState(false);

  const [tabLoading, setTabLoading] = useState(false);
  const [toggling, setToggling] = useState(false);
  const openAllowanceModal = useCallback(() => {
    setActiveTab('financials');
    setShowAllowanceModal(true);
  }, []);
  const openDeductionModal = useCallback(() => {
    setActiveTab('financials');
    setShowDeductionModal(true);
  }, []);
  useRegisterModalOpener(MODAL_KEYS.EMPLOYEE_ALLOWANCE_CREATE, () => openAllowanceModal());
  useRegisterModalOpener(MODAL_KEYS.EMPLOYEE_DEDUCTION_CREATE, () => openDeductionModal());

  const getDepartmentName = useCallback(
    (departmentId: string) => departments.find((d) => d.id === departmentId)?.name ?? '—',
    [departments]
  );
  const getJobPositionTitle = useCallback(
    (jobPositionId: string) => jobPositions.find((p) => p.id === jobPositionId)?.title ?? '—',
    [jobPositions]
  );
  const getShiftName = useCallback(
    (shiftId: string) => shifts.find((s) => s.id === shiftId)?.name ?? '—',
    [shifts]
  );
  const getVehicleName = useCallback(
    (vehicleId: string) => {
      const v = vehicles.find((v) => v.id === vehicleId);
      return v ? `${v.name} — ${v.plateNumber}` : '—';
    },
    [vehicles]
  );

  // Fetch employee + ref data + financial data on mount
  useEffect(() => {
    if (!id) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [emp, deptSnap, posSnap, shiftSnap, vehiclesList, allowances, deductions, loansList, alTypeSnap] = await Promise.all([
          employeeService.getById(id),
          getDocs(tenantScoped(departmentsRef())),
          getDocs(tenantScoped(jobPositionsRef())),
          getDocs(tenantScoped(shiftsRef())),
          vehicleService.getAll(),
          employeeAllowanceService.getByEmployee(id),
          employeeDeductionService.getByEmployee(id),
          loanService.getByEmployee(id),
          getDocs(tenantScoped(allowanceTypesRef())),
        ]);
        if (cancelled) return;
        setEmployee(emp ?? null);
        setDepartments(deptSnap.docs.map((d) => ({ id: d.id, ...d.data() } as FirestoreDepartment)));
        setJobPositions(posSnap.docs.map((d) => ({ id: d.id, ...d.data() } as FirestoreJobPosition)));
        setShifts(shiftSnap.docs.map((d) => ({ id: d.id, ...d.data() } as FirestoreShift)));
        setVehicles(vehiclesList);
        setEmpAllowances(allowances);
        setEmpDeductions(deductions);
        setLoans(loansList);
        setAllowanceTypes(alTypeSnap.docs.map((d) => ({ id: d.id, ...d.data() } as FirestoreAllowanceType)));
      } catch (e) {
        console.error('EmployeeProfile load error:', e);
        if (!cancelled) setEmployee(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Tab-specific data
  useEffect(() => {
    if (!id || !employee) return;
    let cancelled = false;
    setTabLoading(true);
    (async () => {
      try {
        const tasks: Promise<unknown>[] = [];
        const results: { hierarchy?: FirestoreEmployee[]; directReports?: FirestoreEmployee[]; attendance?: AttendanceRecord[]; leaveReqs?: FirestoreLeaveRequest[]; loansList?: FirestoreEmployeeLoan[] } = {};

        if (activeTab === 'hierarchy') {
          tasks.push(
            employeeService.getHierarchy(id).then((chain) => {
              if (!cancelled) results.hierarchy = chain;
            }),
            employeeService.getByManager(id).then((reports) => {
              if (!cancelled) results.directReports = reports;
            })
          );
        } else if (activeTab === 'attendance') {
          tasks.push(
            attendanceProcessingService.getRecordsByEmployee(id).then((logs) => {
              if (!cancelled) results.attendance = logs;
            })
          );
        } else if (activeTab === 'financials') {
          tasks.push(
            employeeAllowanceService.getByEmployee(id).then((list) => {
              if (!cancelled) setEmpAllowances(list);
            }),
            employeeDeductionService.getByEmployee(id).then((list) => {
              if (!cancelled) setEmpDeductions(list);
            }),
            getDocs(tenantScoped(allowanceTypesRef())).then((snap) => {
              if (!cancelled) setAllowanceTypes(snap.docs.map((d) => ({ id: d.id, ...d.data() } as FirestoreAllowanceType)));
            }),
            loanService.getByEmployee(id).then((list) => {
              if (!cancelled) results.loansList = list;
            }),
          );
        } else if (activeTab === 'leaves') {
          tasks.push(
            Promise.all([
              leaveRequestService.getByEmployee(id),
              leaveBalanceService.getOrCreate(id),
            ]).then(async ([reqs, bal]) => {
              if (cancelled) return;
              results.leaveReqs = reqs;
              const usage = await getEmployeeLeaveUsageSummary(id, {
                approvedRequests: reqs,
                leaveBalance: bal,
              });
              if (!cancelled) setLeaveUsageSummary(usage);
            }),
          );
        } else if (activeTab === 'loans') {
          tasks.push(
            loanService.getByEmployee(id).then((list) => {
              if (!cancelled) results.loansList = list;
            })
          );
        } else if (activeTab === 'overview') {
          tasks.push(
            employeeService.getHierarchy(id).then((chain) => {
              if (!cancelled) results.hierarchy = chain;
            }),
            employeeService.getByManager(id).then((dr) => {
              if (!cancelled) results.directReports = dr;
            })
          );
        }

        await Promise.all(tasks);
        if (cancelled) return;
        if (results.hierarchy != null) setManagerChain(results.hierarchy);
        if (results.directReports != null) setDirectReports(results.directReports);
        if (results.attendance != null) setAttendanceLogs(results.attendance);
        if (results.leaveReqs != null) setLeaveRequests(results.leaveReqs);
        if (results.loansList != null) setLoans(results.loansList);
      } catch (e) {
        console.error('EmployeeProfile tab data error:', e);
      } finally {
        if (!cancelled) setTabLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, employee, activeTab]);

  const handleToggleStatus = useCallback(async () => {
    if (!employee?.id || toggling) return;
    setToggling(true);
    try {
      await updateEmployee(employee.id, { isActive: !employee.isActive });
      setEmployee((prev) => (prev ? { ...prev, isActive: !prev.isActive } : null));
    } catch (e) {
      console.error('Toggle status error:', e);
    } finally {
      setToggling(false);
    }
  }, [employee, toggling, updateEmployee]);

  const managerName = useMemo(() => {
    if (!employee?.managerId) return '—';
    const chain = managerChain.length ? managerChain : [];
    const immediate = chain[0];
    return immediate?.name ?? '—';
  }, [employee?.managerId, managerChain]);

  const attendanceSummary = useMemo(() => {
    let totalDays = attendanceLogs.length;
    let present = 0;
    let absent = 0;
    let late = 0;
    let totalHours = 0;
    attendanceLogs.forEach((log) => {
      if (log.status === 'absent') absent++;
      else present++;
      if (log.lateMinutes > 0) late++;
      totalHours += (log.workedMinutes || 0) / 60;
    });
    return { totalDays, present, absent, late, totalHours };
  }, [attendanceLogs]);

  const activeLoans = useMemo(() => loans.filter((l) => l.status === 'active'), [loans]);

  const currentMonth = new Date().toISOString().slice(0, 7);
  const salaryPreview = useMemo(() => {
    if (!employee) return null;
    const baseSalary = employee.baseSalary || 0;
    const activeAllowances = empAllowances.filter((a) => a.status === 'active');
    const activeDeductions = empDeductions.filter((d) => d.status === 'active');

    const monthlyAllowances = activeAllowances.filter((a) => {
      if (a.isRecurring) {
        if (a.startMonth > currentMonth) return false;
        if (a.endMonth && a.endMonth < currentMonth) return false;
        return true;
      }
      return a.startMonth === currentMonth;
    });
    const totalAllowances = monthlyAllowances.reduce((s, a) => s + a.amount, 0);

    const monthlyDeductions = activeDeductions.filter((d) => {
      if (d.isRecurring) {
        if (d.startMonth > currentMonth) return false;
        if (d.endMonth && d.endMonth < currentMonth) return false;
        return true;
      }
      return d.startMonth === currentMonth;
    });
    const totalCustomDeductions = monthlyDeductions.reduce((s, d) => s + d.amount, 0);

    const activeLoansNow = loans.filter((l) => l.status === 'active');
    const totalLoanInstallments = activeLoansNow.reduce((s, l) => s + l.installmentAmount, 0);

    const grossSalary = baseSalary + totalAllowances;
    const totalDeductions = totalCustomDeductions + totalLoanInstallments;
    const estimatedNet = Math.max(0, grossSalary - totalDeductions);

    return { baseSalary, totalAllowances, totalDeductions, totalCustomDeductions, totalLoanInstallments, estimatedNet };
  }, [employee, empAllowances, empDeductions, loans, currentMonth]);

  const shellBackAction = (
    <Button variant="outline" onClick={() => navigate('/hr/employees')}>
      <span className="material-icons-round text-sm">arrow_back</span>
      العودة للموظفين
    </Button>
  );

  if (loading) {
    return (
      <ModuleOpsPageShell className="w-full min-w-0" eyebrow="ملف الموظف" actions={shellBackAction}>
        <PageContentSkeleton variant="detail" />
      </ModuleOpsPageShell>
    );
  }

  if (!employee) {
    return (
      <ModuleOpsPageShell className="w-full min-w-0" eyebrow="ملف الموظف" actions={shellBackAction}>
        <OpsDashPanel title="موظف غير موجود" accent="hr">
          <div className="text-center py-8">
            <span className="material-icons-round text-6xl text-[var(--color-text-muted)] dark:text-[var(--color-text-muted)]">person_off</span>
            <h2 className="text-xl font-bold mt-4">موظف غير موجود</h2>
            <p className="text-[var(--color-text-muted)] mt-2">لم يتم العثور على الموظف المطلوب.</p>
            <Button className="mt-6" onClick={() => navigate('/hr/employees')}>
              العودة للقائمة
            </Button>
          </div>
        </OpsDashPanel>
      </ModuleOpsPageShell>
    );
  }

  const levelLabel = JOB_LEVEL_LABELS[(employee.level as JobLevel) ?? 1] ?? String(employee.level);

  const shellHeaderActions = can('employees.edit') ? (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        onClick={() => navigate('/hr/employees', { state: { editId: employee.id } })}
      >
        تعديل
      </Button>
      <Button
        variant="outline"
        onClick={handleToggleStatus}
        disabled={toggling}
      >
        {employee.isActive ? 'إلغاء التفعيل' : 'تفعيل'}
      </Button>
    </div>
  ) : undefined;

  return (
    <ModuleOpsPageShell
      className="w-full min-w-0"
      eyebrow="ملف الموظف"
      rangeLabel={employee.name}
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          {shellBackAction}
          {shellHeaderActions}
        </div>
      )}
    >
      <OpsDashPanel title={employee.name} accent="hr">
        <div className="flex flex-wrap items-center gap-3">
          {employee.code && (
            <span className="font-mono text-sm bg-[var(--color-surface-hover)] text-[var(--color-text-muted)] px-2.5 py-1 rounded-[var(--border-radius-base)] border border-[var(--color-border)]">
              {employee.code}
            </span>
          )}
          <Badge variant="neutral">{getDepartmentName(employee.departmentId)}</Badge>
          <Badge variant="info">{getJobPositionTitle(employee.jobPositionId)}</Badge>
          <Badge variant={employee.isActive ? 'success' : 'danger'}>
            {employee.isActive ? 'نشط' : 'غير نشط'}
          </Badge>
          <Badge variant="warning">{levelLabel}</Badge>
        </div>
      </OpsDashPanel>

      {/* Net Salary Preview */}
      {salaryPreview && (
        <div className="bg-gradient-to-br from-[rgb(var(--color-primary))] to-[rgb(var(--color-primary))] rounded-[var(--border-radius-xl)] p-6 text-white shadow-blue-600/20 mb-6">
          <div className="flex items-center gap-3 mb-5">
            <span className="material-icons-round text-2xl opacity-90">calculate</span>
            <div>
              <h3 className="text-lg font-bold">صافي الراتب التقديري — {currentMonth}</h3>
              <p className="text-[rgb(var(--color-primary))] text-xs">معاينة مباشرة (لا تُحفظ في قاعدة البيانات)</p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
            <div className="bg-[var(--color-card)]/10 rounded-[var(--border-radius-lg)] p-3 backdrop-blur-sm">
              <p className="text-[rgb(var(--color-primary))] text-xs font-medium mb-1">الراتب الأساسي</p>
              <p className="text-xl font-black">{formatNumber(salaryPreview.baseSalary)}</p>
            </div>
            <div className="bg-[var(--color-card)]/10 rounded-[var(--border-radius-lg)] p-3 backdrop-blur-sm">
              <p className="text-[rgb(var(--color-primary))] text-xs font-medium mb-1">+ البدلات</p>
              <p className="text-xl font-bold text-[rgb(var(--color-success))]">+{formatNumber(salaryPreview.totalAllowances)}</p>
            </div>
            <div className="bg-[var(--color-card)]/10 rounded-[var(--border-radius-lg)] p-3 backdrop-blur-sm">
              <p className="text-[rgb(var(--color-primary))] text-xs font-medium mb-1">– الخصومات</p>
              <p className="text-xl font-bold text-[rgb(var(--color-danger))]">–{formatNumber(salaryPreview.totalDeductions)}</p>
            </div>
            <div className="bg-[var(--color-card)]/20 rounded-[var(--border-radius-lg)] p-3 backdrop-blur-sm border border-[var(--color-card)]/20">
              <p className="text-[rgb(var(--color-primary))] text-xs font-medium mb-1">صافي تقديري</p>
              <p className="text-2xl font-black">{formatNumber(salaryPreview.estimatedNet)}</p>
            </div>
          </div>
          <div className="text-xs text-[rgb(var(--color-primary))] space-y-1">
            <p>الإجمالي = {formatNumber(salaryPreview.baseSalary + salaryPreview.totalAllowances)} | الخصومات = خصومات مخصصة ({formatNumber(salaryPreview.totalCustomDeductions)}) + أقساط سلف ({formatNumber(salaryPreview.totalLoanInstallments)})</p>
            <p className="opacity-70">* لا تشمل: خصم الغياب، التأخير، التأمين، الضريبة — تُحسب في كشف الرواتب الفعلي</p>
          </div>
        </div>
      )}

      {/* Tab bar */}
      <div className="flex flex-wrap gap-1 mb-6">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-[var(--border-radius-base)] font-bold text-sm transition-all ${
              activeTab === tab.id
                ? 'bg-primary text-white shadow-primary/20'
                : 'bg-[var(--color-card)] border border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-bg)]'
            }`}
          >
            <span className="material-icons-round text-lg">{tab.icon}</span>
            {tab.label}
          </button>
        ))}
      </div>

      {tabLoading && (
        <div className="flex items-center gap-2 text-[var(--color-text-muted)] mb-4">
          <span className="material-icons-round animate-spin">progress_activity</span>
          جاري التحميل...
        </div>
      )}

      {/* Tab content */}
      {activeTab === 'overview' && (
        <OpsDashPanel title="نظرة عامة" accent="hr">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {[
              { label: 'القسم', value: getDepartmentName(employee.departmentId) },
              { label: 'المنصب', value: getJobPositionTitle(employee.jobPositionId) },
              { label: 'المستوى', value: levelLabel },
              { label: 'نوع التوظيف', value: EMPLOYMENT_TYPE_LABELS[employee.employmentType] },
              { label: 'الراتب الأساسي', value: formatNumber(employee.baseSalary) + ' ج.م' },
              { label: 'الأجر بالساعة', value: formatNumber(employee.hourlyRate) + ' ج.م' },
              { label: 'الوردية', value: employee.shiftId ? getShiftName(employee.shiftId) : '—' },
              { label: 'المركبة', value: employee.vehicleId ? getVehicleName(employee.vehicleId) : '—' },
              { label: 'المدير', value: managerName },
              { label: 'الدخول للنظام', value: employee.hasSystemAccess ? 'نعم' : 'لا' },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-[var(--border-radius-base)] border border-[var(--color-border)] bg-[var(--color-card)] p-4"
              >
                <p className="text-[var(--color-text-muted)] text-xs font-medium mb-1">{item.label}</p>
                <p className="font-bold">{item.value}</p>
              </div>
            ))}
          </div>
        </OpsDashPanel>
      )}

      {activeTab === 'hierarchy' && (
        <OpsDashPanel title="التسلسل الوظيفي" accent="hr">
          <div className="space-y-0">
            {[...managerChain].reverse().map((m) => (
              <div key={m.id} className="flex items-center gap-3 py-2 border-r-2 border-[var(--color-border)] pr-4 ml-4">
                <span className="material-icons-round text-[var(--color-text-muted)]">person</span>
                <span className="cursor-pointer text-primary hover:underline" onClick={() => navigate(`/hr/employees/${m.id}`)}>{m.name}</span>
                <Badge variant="neutral">{getDepartmentName(m.departmentId)}</Badge>
              </div>
            ))}
            <div className="flex items-center gap-3 py-3 pr-4 ml-4 border-r-2 border-primary bg-primary/5 rounded-[var(--border-radius-base)] my-2">
              <span className="material-icons-round text-primary">person</span>
              <span className="font-bold">{employee.name}</span>
              <Badge variant="info">الموظف الحالي</Badge>
            </div>
            {directReports.map((r) => (
              <div key={r.id} className="flex items-center gap-3 py-2 border-r-2 border-[var(--color-border)] pr-4 ml-4">
                <span className="material-icons-round text-[var(--color-text-muted)]">person</span>
                <span className="cursor-pointer text-primary hover:underline" onClick={() => navigate(`/hr/employees/${r.id}`)}>{r.name}</span>
                <Badge variant="neutral">{getDepartmentName(r.departmentId)}</Badge>
              </div>
            ))}
            {directReports.length === 0 && (
              <p className="text-[var(--color-text-muted)] text-sm py-2 pr-4 ml-4">لا يوجد مرؤوسون مباشرون</p>
            )}
          </div>
        </OpsDashPanel>
      )}

      {activeTab === 'attendance' && (
        <div className="space-y-6">
          <OpsDashPanel title="ملخص الحضور" accent="hr">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
              <div>
                <p className="text-[var(--color-text-muted)] text-sm">إجمالي الأيام</p>
                <p className="text-xl font-bold">{formatNumber(attendanceSummary.totalDays)}</p>
              </div>
              <div>
                <p className="text-[var(--color-text-muted)] text-sm">حاضر</p>
                <p className="text-xl font-bold text-[rgb(var(--color-success))]">{formatNumber(attendanceSummary.present)}</p>
              </div>
              <div>
                <p className="text-[var(--color-text-muted)] text-sm">غائب</p>
                <p className="text-xl font-bold text-[rgb(var(--color-danger))]">{formatNumber(attendanceSummary.absent)}</p>
              </div>
              <div>
                <p className="text-[var(--color-text-muted)] text-sm">متأخر</p>
                <p className="text-xl font-bold text-[rgb(var(--color-warning))]">{formatNumber(attendanceSummary.late)}</p>
              </div>
              <div>
                <p className="text-[var(--color-text-muted)] text-sm">إجمالي الساعات</p>
                <p className="text-xl font-bold">{attendanceSummary.totalHours.toFixed(1)}</p>
              </div>
            </div>
          </OpsDashPanel>
          <OpsDashPanel title="سجلات الحضور" accent="hr">
            <div className="overflow-x-auto rounded-[var(--border-radius-base)] border border-[var(--color-border)]">
              <table className="erp-table w-full text-sm text-right">
                <thead className="erp-thead">
                  <tr>
                    <th className="erp-th">التاريخ</th>
                    <th className="erp-th">دخول</th>
                    <th className="erp-th">خروج</th>
                    <th className="erp-th">الساعات</th>
                    <th className="erp-th">تأخر (د)</th>
                    <th className="erp-th">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {attendanceLogs.map((log) => {
                    const status = log.status === 'absent' ? 'غائب' : log.lateMinutes > 0 ? 'متأخر' : 'حاضر';
                    return (
                      <tr key={log.id} className="border-t border-[var(--color-border)]">
                        <td className="p-3">{formatDateAr(log.date)}</td>
                        <td className="p-3">{formatTime(log.checkIn)}</td>
                        <td className="p-3">{formatTime(log.checkOut)}</td>
                        <td className="p-3">{(((log.workedMinutes || 0) / 60)).toFixed(1)}</td>
                        <td className="p-3">{log.lateMinutes ?? 0}</td>
                        <td className="p-3">
                          <Badge variant={log.status === 'absent' ? 'danger' : log.lateMinutes ? 'warning' : 'success'}>
                            {status}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                  {attendanceLogs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[var(--color-text-muted)]">
                        لا توجد سجلات حضور
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </OpsDashPanel>
        </div>
      )}

      {activeTab === 'financials' && (
        <FinancialsTab
          employee={employee}
          empAllowances={empAllowances}
          empDeductions={empDeductions}
          allowanceTypes={allowanceTypes}
          loans={loans}
          canEdit={can('employees.edit')}
          showAllowanceModal={showAllowanceModal}
          setShowAllowanceModal={setShowAllowanceModal}
          showDeductionModal={showDeductionModal}
          setShowDeductionModal={setShowDeductionModal}
          financialSaving={financialSaving}
          onRefresh={async () => {
            if (!id) return;
            const [a, d] = await Promise.all([
              employeeAllowanceService.getByEmployee(id),
              employeeDeductionService.getByEmployee(id),
            ]);
            setEmpAllowances(a);
            setEmpDeductions(d);
          }}
          setFinancialSaving={setFinancialSaving}
        />
      )}

      {activeTab === 'payroll' && (
        <OpsDashPanel title="الرواتب" accent="hr">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <div>
              <p className="text-[var(--color-text-muted)] text-sm">الراتب الأساسي</p>
              <p className="text-xl font-bold">{formatNumber(employee.baseSalary)} ج.م</p>
            </div>
            <div>
              <p className="text-[var(--color-text-muted)] text-sm">نوع التوظيف</p>
              <p className="text-xl font-bold">{EMPLOYMENT_TYPE_LABELS[employee.employmentType]}</p>
            </div>
            <div>
              <p className="text-[var(--color-text-muted)] text-sm">الأجر بالساعة</p>
              <p className="text-xl font-bold">{formatNumber(employee.hourlyRate)} ج.م</p>
            </div>
          </div>
          <p className="text-[var(--color-text-muted)] mb-2">
            يمكنك مراجعة كشف الرواتب التفصيلي من صفحة الرواتب.
          </p>
          <Button variant="outline" onClick={() => navigate('/hr/payroll')}>
            صفحة الرواتب
          </Button>
        </OpsDashPanel>
      )}

      {activeTab === 'leaves' && (
        <div className="space-y-6">
          <OpsDashPanel title="ملخص رصيد الإجازات (المستخدم والمتاح)" accent="hr">
            <div className="overflow-x-auto rounded-[var(--border-radius-base)] border border-[var(--color-border)]">
              <table className="erp-table w-full text-sm text-right">
                <thead className="erp-thead">
                  <tr>
                    <th className="erp-th">نوع الإجازة</th>
                    <th className="erp-th">الرصيد الأساسي</th>
                    <th className="erp-th">المستخدم</th>
                    <th className="erp-th">المتاح</th>
                    <th className="erp-th">آخر استخدام</th>
                  </tr>
                </thead>
                <tbody>
                  {(leaveUsageSummary?.perType ?? []).map((row) => (
                    <tr key={row.leaveType} className="border-t border-[var(--color-border)]">
                      <td className="p-3 font-bold">{row.label}</td>
                      <td className="p-3">{row.defaultDays == null ? 'غير محدود' : `${formatNumber(row.defaultDays)} يوم`}</td>
                      <td className="p-3 text-[rgb(var(--color-warning))] font-bold">{formatNumber(row.usedDays)} يوم</td>
                      <td className="p-3 text-[rgb(var(--color-success))] font-bold">
                        {row.leaveType === 'unpaid' ? 'غير محدود' : `${formatNumber(row.availableDays)} يوم`}
                      </td>
                      <td className="p-3">{row.lastUsedDate ? formatDateAr(row.lastUsedDate) : '—'}</td>
                    </tr>
                  ))}
                  {(leaveUsageSummary?.perType ?? []).length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-[var(--color-text-muted)]">
                        لا توجد بيانات إجازات
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="mt-4 text-sm text-[var(--color-text-muted)]">
              آخر استخدام إجازة:{' '}
              {leaveUsageSummary?.lastUsedLeave
                ? `${LEAVE_TYPE_LABELS[leaveUsageSummary.lastUsedLeave.leaveType]} - ${formatDateAr(leaveUsageSummary.lastUsedLeave.date)} (${formatNumber(leaveUsageSummary.lastUsedLeave.totalDays)} يوم)`
                : 'لا يوجد استخدام معتمد حتى الآن'}
            </div>
          </OpsDashPanel>
          <OpsDashPanel title="طلبات الإجازة" accent="hr">
            <div className="overflow-x-auto rounded-[var(--border-radius-base)] border border-[var(--color-border)]">
              <table className="erp-table w-full text-sm text-right">
                <thead className="erp-thead">
                  <tr>
                    <th className="erp-th">النوع</th>
                    <th className="erp-th">من</th>
                    <th className="erp-th">إلى</th>
                    <th className="erp-th">الأيام</th>
                    <th className="erp-th">الحالة</th>
                    <th className="erp-th">السبب</th>
                  </tr>
                </thead>
                <tbody>
                  {leaveRequests.map((req) => (
                    <tr key={req.id} className="border-t border-[var(--color-border)]">
                      <td className="p-3">{LEAVE_TYPE_LABELS[req.leaveType]}</td>
                      <td className="p-3">{formatDateAr(req.startDate)}</td>
                      <td className="p-3">{formatDateAr(req.endDate)}</td>
                      <td className="p-3">{formatNumber(req.totalDays)}</td>
                      <td className="p-3">
                        <Badge variant={req.finalStatus === 'approved' ? 'success' : req.finalStatus === 'rejected' ? 'danger' : 'warning'}>
                          {APPROVAL_STATUS_LABELS[req.finalStatus] ?? req.finalStatus}
                        </Badge>
                      </td>
                      <td className="p-3 max-w-[200px] truncate">{req.reason || '—'}</td>
                    </tr>
                  ))}
                  {leaveRequests.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[var(--color-text-muted)]">
                        لا توجد طلبات إجازة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </OpsDashPanel>
        </div>
      )}

      {activeTab === 'loans' && (
        <div className="space-y-6">
          {activeLoans.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              <div className="bg-[var(--color-card)] p-4 rounded-[var(--border-radius-lg)] border border-[var(--color-border)] text-center">
                <span className="material-icons-round text-[rgb(var(--color-primary))] text-2xl mb-1 block">receipt_long</span>
                <p className="text-xs text-[var(--color-text-muted)] font-bold mb-1">إجمالي السلف</p>
                <p className="text-xl font-black">{loans.length}</p>
              </div>
              <div className="bg-[var(--color-card)] p-4 rounded-[var(--border-radius-lg)] border border-[var(--color-border)] text-center">
                <span className="material-icons-round text-[rgb(var(--color-success))] text-2xl mb-1 block">trending_up</span>
                <p className="text-xs text-[var(--color-text-muted)] font-bold mb-1">نشط</p>
                <p className="text-xl font-bold text-[rgb(var(--color-success))]">{activeLoans.length}</p>
              </div>
              <div className="bg-[var(--color-card)] p-4 rounded-[var(--border-radius-lg)] border border-[var(--color-border)] text-center">
                <span className="material-icons-round text-[rgb(var(--color-warning))] text-2xl mb-1 block">account_balance</span>
                <p className="text-xs text-[var(--color-text-muted)] font-bold mb-1">المتبقي</p>
                <p className="text-xl font-bold text-[rgb(var(--color-warning))]">
                  {formatNumber(activeLoans.reduce((s, l) => s + l.installmentAmount * l.remainingInstallments, 0))} ج.م
                </p>
              </div>
            </div>
          )}
          <OpsDashPanel title="السُلف" accent="hr">
            <div className="overflow-x-auto rounded-[var(--border-radius-base)] border border-[var(--color-border)]">
              <table className="erp-table w-full text-sm text-right">
                <thead className="erp-thead">
                  <tr>
                    <th className="erp-th">النوع</th>
                    <th className="erp-th">المبلغ</th>
                    <th className="erp-th">القسط</th>
                    <th className="erp-th">الأقساط</th>
                    <th className="erp-th">الشهر</th>
                    <th className="erp-th">الحالة</th>
                    <th className="erp-th">الصرف</th>
                  </tr>
                </thead>
                <tbody>
                  {loans.map((loan) => (
                    <tr key={loan.id} className={`border-t border-[var(--color-border)] ${loan.disbursed ? 'bg-[rgb(var(--color-success)/0.1)]/30 dark:bg-[rgb(var(--color-success))]/5' : ''}`}>
                      <td className="p-3">
                        <span className="inline-flex items-center gap-1 text-xs font-bold">
                          <span className="material-icons-round text-sm text-primary">
                            {(loan.loanType || 'installment') === 'monthly_advance' ? 'today' : 'calendar_month'}
                          </span>
                          {(loan.loanType || 'installment') === 'monthly_advance' ? 'شهرية' : 'مقسطة'}
                        </span>
                      </td>
                      <td className="erp-th">{formatNumber(loan.loanAmount)} ج.م</td>
                      <td className="p-3">{formatNumber(loan.installmentAmount)} ج.م</td>
                      <td className="p-3">
                        {loan.remainingInstallments} / {loan.totalInstallments}
                      </td>
                      <td className="p-3 font-mono text-xs" dir="ltr">{loan.month || loan.startMonth}</td>
                      <td className="p-3">
                        <Badge variant={loan.status === 'active' ? 'success' : loan.status === 'pending' ? 'warning' : 'neutral'}>
                          {LOAN_STATUS_LABELS[loan.status] ?? loan.status}
                        </Badge>
                      </td>
                      <td className="p-3">
                        {loan.disbursed ? (
                          <Badge variant="success">تم الصرف</Badge>
                        ) : (
                          <Badge variant="warning">لم يُصرف</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                  {loans.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-[var(--color-text-muted)]">
                        لا توجد سُلف
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </OpsDashPanel>
        </div>
      )}

      {activeTab === 'production' && id && (
        <EmployeeProductionTab employeeId={id} />
      )}
    </ModuleOpsPageShell>
  );
};




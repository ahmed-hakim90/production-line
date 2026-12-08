import { useState } from 'react';
import { toast } from 'sonner';
import { Check, Pencil, Plus, Power, Trash2, X } from 'lucide-react';
import type { QualityNamedReason } from '../model';
import { qualityUserMessage } from '../services/qualityGateway';

export function QualityNameCatalog({
  title,
  placeholder,
  names,
  canManage,
  emptyLabel = 'لا توجد أسباب محفوظة بعد.',
  maxLength = 120,
  onCreate,
  onRename,
  onRemove,
  onSetActive,
  onRemoveMany,
  showTitle = true,
  className,
}: {
  title: string;
  placeholder: string;
  names: QualityNamedReason[];
  canManage: boolean;
  emptyLabel?: string;
  maxLength?: number;
  onCreate: (name: string) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onSetActive?: (id: string, isActive: boolean) => Promise<void>;
  onRemoveMany?: (ids: string[]) => Promise<void>;
  showTitle?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editingName, setEditingName] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error: unknown) {
      toast.error(qualityUserMessage(error, 'تعذر حفظ القائمة'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={['qms-card qms-name-catalog', className].filter(Boolean).join(' ')}>
      {showTitle ? <h2 className="qms-name-catalog-title">{title}</h2> : null}
      <div className="qms-row qms-name-catalog-form">
        <input className="qms-input" maxLength={maxLength} value={draft} placeholder={placeholder} onChange={(event) => setDraft(event.target.value)} disabled={!canManage} />
        <button
          type="button"
          className="qms-btn qms-btn-ghost"
          disabled={busy || !canManage}
          onClick={() => void run(async () => {
            await onCreate(draft);
            setDraft('');
            toast.success('تمت الإضافة');
          })}
        ><Plus size={16} aria-hidden="true" />إضافة</button>
      </div>
      {canManage && onRemoveMany && selectedIds.length > 0 ? (
        <div className="qms-row qms-name-catalog-selection">
          <span className="qms-muted">تم تحديد {selectedIds.length}</span>
          <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger" disabled={busy} onClick={() => {
            if (!window.confirm(`حذف ${selectedIds.length} عنصرًا محددًا؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
            void run(async () => {
              await onRemoveMany(selectedIds);
              setSelectedIds([]);
              toast.success(`تم حذف ${selectedIds.length} عنصرًا`);
            });
          }}><Trash2 size={16} aria-hidden="true" />حذف المحدد ({selectedIds.length})</button>
        </div>
      ) : null}
      <ul className="qms-name-catalog-list">
        {names.map((reason) => (
          <li key={reason.id} className={['qms-name-catalog-item', onRemoveMany ? 'qms-name-catalog-item--selectable' : ''].filter(Boolean).join(' ')}>
            {onRemoveMany ? (
              <input
                type="checkbox"
                aria-label={`تحديد ${reason.name}`}
                checked={selectedIds.includes(reason.id)}
                disabled={busy || !canManage}
                onChange={() => setSelectedIds((current) =>
                  current.includes(reason.id)
                    ? current.filter((id) => id !== reason.id)
                    : [...current, reason.id],
                )}
              />
            ) : null}
            {editingId === reason.id ? (
              <input className="qms-input qms-name-catalog-edit" maxLength={maxLength} value={editingName} onChange={(event) => setEditingName(event.target.value)} />
            ) : <span className="qms-name-catalog-name">{reason.name}{reason.isActive === false ? ' (موقوف)' : ''}</span>}
            <div className="qms-name-catalog-actions">
              {canManage && editingId === reason.id ? (
                <button type="button" className="qms-btn qms-btn-primary qms-name-catalog-action" disabled={busy} onClick={() => void run(async () => {
                  await onRename(reason.id, editingName);
                  setEditingId('');
                  toast.success('تم التعديل');
                })}><Check size={16} aria-hidden="true" />حفظ</button>
              ) : null}
              {canManage && editingId === reason.id ? (
                <button type="button" className="qms-btn qms-btn-ghost qms-name-catalog-action" disabled={busy} onClick={() => setEditingId('')}>
                  <X size={16} aria-hidden="true" />إلغاء
                </button>
              ) : canManage ? (
                <button type="button" className="qms-btn qms-btn-ghost qms-name-catalog-action" disabled={busy} aria-label={`تعديل ${reason.name}`} onClick={() => {
                  setEditingId(reason.id);
                  setEditingName(reason.name);
                }}><Pencil size={16} aria-hidden="true" />تعديل</button>
              ) : null}
              {canManage && onSetActive ? (
                <button type="button" className="qms-btn qms-btn-ghost qms-name-catalog-action" aria-label={`${reason.isActive === false ? 'تفعيل' : 'إيقاف'} ${reason.name}`} title={reason.isActive === false ? 'تفعيل' : 'إيقاف'} disabled={busy} onClick={() => void run(async () => {
                  await onSetActive(reason.id, reason.isActive === false);
                  toast.success(reason.isActive === false ? 'تم التفعيل' : 'تم الإيقاف');
                })}><Power size={16} aria-hidden="true" />{reason.isActive === false ? 'تفعيل' : 'إيقاف'}</button>
              ) : null}
              {canManage ? (
                <button type="button" className="qms-btn qms-btn-ghost qms-btn-danger qms-name-catalog-action" disabled={busy} aria-label={`حذف ${reason.name}`} onClick={() => void run(async () => {
                  if (!window.confirm(`حذف «${reason.name}» من القائمة؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
                  await onRemove(reason.id);
                  setSelectedIds((current) => current.filter((id) => id !== reason.id));
                  toast.success('تم الحذف من القائمة');
                })}><Trash2 size={16} aria-hidden="true" />حذف</button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {names.length === 0 ? <p>{emptyLabel}</p> : null}
    </section>
  );
}

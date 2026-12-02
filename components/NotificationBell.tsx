import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { withTenantPath } from '@/lib/tenantPaths';
import {
  Bell,
  BellOff,
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  Megaphone,
  PencilLine,
  ShieldAlert,
  ShieldCheck,
  Circle,
  type LucideIcon,
} from 'lucide-react';
import { useAppStore, useShallowStore } from '../store/useAppStore';
import type { AppNotification } from '../types';
import { Button } from '@/components/ui/button';

const TYPE_ICONS: Record<string, string> = {
  production_report: 'description',
  work_order_assigned: 'assignment',
  work_order_updated: 'edit_note',
  work_order_completed: 'check_circle',
  production_plan_assigned: 'assignment',
  quality_report_created: 'verified',
  quality_report_updated: 'rule',
  manual_broadcast: 'campaign',
  daily_report_missing: 'warning_amber',
};

const TYPE_COLORS: Record<string, string> = {
  production_report: 'text-[rgb(var(--color-primary))]',
  work_order_assigned: 'text-[rgb(var(--color-primary))]',
  work_order_updated: 'text-[rgb(var(--color-warning))]',
  work_order_completed: 'text-[rgb(var(--color-success))]',
  production_plan_assigned: 'text-[rgb(var(--color-primary))]',
  quality_report_created: 'text-[rgb(var(--color-secondary))]',
  quality_report_updated: 'text-[rgb(var(--color-secondary))]',
  manual_broadcast: 'text-[rgb(var(--color-primary))]',
  daily_report_missing: 'text-[rgb(var(--color-danger))]',
};

const NOTIFICATION_ICON_MAP: Record<string, LucideIcon> = {
  assignment: Briefcase,
  campaign: Megaphone,
  check_circle: CheckCircle2,
  edit_note: PencilLine,
  description: ClipboardCheck,
  notifications: Bell,
  notifications_none: BellOff,
  rule: ShieldAlert,
  verified: ShieldCheck,
  warning_amber: ClipboardCheck,
};

function renderNotificationIcon(name?: string, className?: string, size = 18) {
  if (!name) return null;
  const Lucide = NOTIFICATION_ICON_MAP[name];
  if (Lucide) return <Lucide size={size} className={className} />;
  return <Circle size={size} className={className} />;
}

function timeAgo(createdAt: any, t: (key: string, options?: Record<string, unknown>) => string): string {
  if (!createdAt) return '';
  const date = createdAt?.toDate ? createdAt.toDate() : new Date(createdAt);
  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return t('notifications.timeAgo.now');
  if (minutes < 60) return t('notifications.timeAgo.minutesAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('notifications.timeAgo.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  return t('notifications.timeAgo.daysAgo', { count: days });
}

export const NotificationBell: React.FC = () => {
  const { t } = useTranslation();
  const {
    notifications,
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    subscribeToNotifications,
  } = useShallowStore((s) => ({
    notifications: s.notifications,
    fetchNotifications: s.fetchNotifications,
    markNotificationRead: s.markNotificationRead,
    markAllNotificationsRead: s.markAllNotificationsRead,
    subscribeToNotifications: s.subscribeToNotifications,
  }));

  const currentEmployeeId = useAppStore((s) => s.currentEmployee?.id);
  const { tenantSlug } = useParams<{ tenantSlug?: string }>();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!currentEmployeeId) return;
    fetchNotifications();
    const unsub = subscribeToNotifications();
    return unsub;
  }, [currentEmployeeId]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleMarkAll = useCallback(() => {
    markAllNotificationsRead();
  }, [markAllNotificationsRead]);

  const handleClick = useCallback((n: AppNotification) => {
    if (!n.isRead) markNotificationRead(n.id!);
    if (n.type === 'production_report') {
      setOpen(false);
      navigate(withTenantPath(tenantSlug, '/reports'));
      return;
    }
    if (n.type === 'production_plan_assigned') {
      setOpen(false);
      navigate(withTenantPath(tenantSlug, '/production-plans'));
      return;
    }
    if (n.referenceId && n.type.startsWith('work_order')) {
      setOpen(false);
      navigate(withTenantPath(tenantSlug, `/work-orders?highlight=${n.referenceId}`));
      return;
    }
    if (n.type === 'quality_report_created' || n.type === 'quality_report_updated') {
      setOpen(false);
      navigate(withTenantPath(tenantSlug, '/quality/line-samples'));
      return;
    }
    if (n.type.startsWith('quality_report')) {
      setOpen(false);
      navigate(withTenantPath(tenantSlug, '/quality/reports'));
    }
  }, [markNotificationRead, navigate, tenantSlug]);

  return (
    <div className="relative z-[60]" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="relative z-[60] p-2 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] rounded-full transition-colors group"
        aria-label={t('notifications.title')}
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="pointer-events-none absolute -top-0.5 -left-0.5 z-[70] min-w-[18px] h-[18px] flex items-center justify-center bg-[rgb(var(--color-danger))] text-white text-[10px] font-bold rounded-full border-2 border-[var(--color-card)] px-1 shadow-sm">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-2 w-80 sm:w-96 z-[80] erp-notif-panel">
          <div className="erp-notif-head">
            <div className="flex items-center gap-2">
              <Bell size={18} className="text-[var(--color-text-muted)]" />
              <span className="text-[13px] font-bold text-[var(--color-text)]">{t('notifications.title')}</span>
              {unreadCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-[rgb(var(--color-danger))] text-white text-[10px] font-bold">
                  {unreadCount}
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleMarkAll}
                iconName="done_all"
                tone="approve"
                solid={false}
                className="!h-auto !px-1.5 !py-0.5 text-[11px] font-semibold text-primary hover:underline"
              >
                {t('notifications.markAllRead')}
              </Button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="text-center py-10">
                <BellOff size={40} className="text-[var(--color-text-muted)] mb-2 block mx-auto" style={{ opacity: 0.35 }} />
                <p className="text-xs text-[var(--color-text-muted)]">{t('notifications.empty')}</p>
              </div>
            ) : (
              notifications.slice(0, 30).map((n) => (
                <button
                  key={n.id}
                  onClick={() => handleClick(n)}
                  className={`erp-notif-item${!n.isRead ? ' unread' : ''}`}
                >
                  <span className={`mt-0.5 shrink-0 ${TYPE_COLORS[n.type] || 'text-[var(--color-text-muted)]'}`}>
                    {renderNotificationIcon(TYPE_ICONS[n.type] || 'notifications', undefined, 20)}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--color-text)] truncate">{n.title}</p>
                    <p className="text-[12px] text-[var(--color-text-muted)] mt-0.5 line-clamp-2">{n.message}</p>
                    <p className="text-[11px] text-[var(--color-text-muted)] mt-1">{timeAgo(n.createdAt, t)}</p>
                  </div>
                  {!n.isRead && <span className="erp-notif-dot shrink-0"></span>}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

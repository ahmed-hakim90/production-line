import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAppStore } from '@/store/useAppStore';
import { isReservedShortcut, normalizeShortcutChord } from './buttonShortcutUtils';
import './ButtonShortcutManager.css';

type ButtonShortcutBinding = {
  id: string;
  path: string;
  label: string;
  chord: string;
};

type ShortcutTarget = Pick<ButtonShortcutBinding, 'id' | 'path' | 'label'>;

type IdentifiedButton = {
  button: HTMLButtonElement;
  id: string;
  label: string;
};

type ContextMenuState = {
  target: ShortcutTarget;
  x: number;
  y: number;
};

const STORAGE_PREFIX = 'production-line.button-shortcuts.v1';

function isButtonShortcutBinding(value: unknown): value is ButtonShortcutBinding {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === 'string'
    && typeof record.path === 'string'
    && typeof record.label === 'string'
    && typeof record.chord === 'string';
}

function storageKey(uid: string): string {
  return `${STORAGE_PREFIX}.${uid}`;
}

function loadBindings(uid: string): ButtonShortcutBinding[] {
  const stored = window.localStorage.getItem(storageKey(uid));
  if (!stored) return [];
  const parsed: unknown = JSON.parse(stored);
  if (!Array.isArray(parsed) || !parsed.every(isButtonShortcutBinding)) {
    throw new Error('إعدادات اختصارات الأزرار المحفوظة غير صالحة.');
  }
  return parsed;
}

function getButtonLabel(button: HTMLButtonElement): string {
  const raw = button.getAttribute('aria-label')
    || button.title
    || button.innerText
    || button.textContent
    || '';
  return raw.replace(/\s+/gu, ' ').trim().slice(0, 120);
}

function getButtonContext(button: HTMLButtonElement): string {
  const container = button.closest('[role="dialog"], form, section, article, [role="region"]');
  if (!container) return '';
  const labeled = container.getAttribute('aria-label');
  if (labeled?.trim()) return labeled.trim().slice(0, 120);
  return container.querySelector('h1, h2, h3, [data-shortcut-context]')
    ?.textContent?.replace(/\s+/gu, ' ').trim().slice(0, 120) || '';
}

function isVisibleButton(button: HTMLButtonElement): boolean {
  if (!button.isConnected || button.closest('[hidden], [aria-hidden="true"]')) return false;
  const rect = button.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && getComputedStyle(button).visibility !== 'hidden';
}

function identifyButtons(path: string): IdentifiedButton[] {
  const occurrences = new Map<string, number>();
  const identified: IdentifiedButton[] = [];

  document.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
    if (button.closest('[data-app-shortcuts-ui]') || !isVisibleButton(button)) return;
    const label = getButtonLabel(button);
    if (!label) return;
    const context = getButtonContext(button);
    const explicitId = button.getAttribute('data-shortcut-id')?.trim();
    const identity = explicitId ? `id:${explicitId}` : label;
    const baseId = JSON.stringify([path, context, identity]);
    const occurrence = (occurrences.get(baseId) || 0) + 1;
    occurrences.set(baseId, occurrence);
    identified.push({
      button,
      id: `${baseId}:${occurrence}`,
      label,
    });
  });

  return identified;
}

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.isContentEditable
      || Boolean(target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"]')));
}

export function ButtonShortcutManager() {
  const uid = useAppStore((state) => state.uid);
  const location = useLocation();
  const navigate = useNavigate();
  const [bindings, setBindings] = useState<ButtonShortcutBinding[]>([]);
  const [ready, setReady] = useState(false);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [captureTarget, setCaptureTarget] = useState<ShortcutTarget | null>(null);
  const [captureHint, setCaptureHint] = useState('اضغط مجموعة المفاتيح التي تريد استخدامها.');
  const [captureError, setCaptureError] = useState('');
  const [pendingToken, setPendingToken] = useState(0);
  const pendingActivation = useRef<ButtonShortcutBinding | null>(null);
  const menuActionRef = useRef<HTMLButtonElement>(null);
  const captureDialogRef = useRef<HTMLElement>(null);

  const bindingById = useMemo(
    () => new Map(bindings.map((binding) => [binding.id, binding])),
    [bindings],
  );

  useEffect(() => {
    setMenu(null);
    setCaptureTarget(null);
    setBindings([]);
    if (!uid) {
      setReady(false);
      return;
    }

    setReady(false);
    try {
      setBindings(loadBindings(uid));
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تحميل اختصارات الأزرار.');
    } finally {
      setReady(true);
    }
  }, [uid]);

  const persistBindings = useCallback((next: ButtonShortcutBinding[]) => {
    if (!uid) {
      toast.error('تعذر حفظ الاختصار لأن المستخدم غير محدد.');
      return false;
    }
    try {
      window.localStorage.setItem(storageKey(uid), JSON.stringify(next));
      setBindings(next);
      return true;
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر حفظ اختصار الزر.');
      return false;
    }
  }, [uid]);

  useEffect(() => {
    if (!ready || !uid) return;
    let frame = 0;
    const applyBindings = () => {
      const buttons = identifyButtons(location.pathname);
      buttons.forEach(({ button, id }) => {
        const binding = bindingById.get(id);
        if (binding) button.setAttribute('data-app-shortcut', binding.chord);
        else button.removeAttribute('data-app-shortcut');
      });
    };
    const scheduleApply = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(applyBindings);
    };
    const observer = new MutationObserver(scheduleApply);
    applyBindings();
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label', 'aria-hidden', 'disabled', 'hidden', 'title'],
    });
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [bindingById, location.pathname, ready, uid]);

  useEffect(() => {
    if (!menu) return;
    menuActionRef.current?.focus();
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && !target.closest('[data-app-shortcuts-ui]')) setMenu(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenu(null);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick, true);
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick, true);
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, [menu]);

  useEffect(() => {
    if (!captureTarget) return;
    captureDialogRef.current?.focus();
    const captureKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setCaptureTarget(null);
        return;
      }
      if (event.getModifierState('AltGraph')) {
        setCaptureError('استخدم Ctrl أو Alt أو Shift أو مفتاح الوظائف بدل AltGr.');
        return;
      }

      const chord = normalizeShortcutChord(event);
      if (!chord) {
        const modifiers = [
          event.ctrlKey ? 'Ctrl' : '',
          event.altKey ? 'Alt' : '',
          event.shiftKey ? 'Shift' : '',
          event.metaKey ? 'Meta' : '',
        ].filter(Boolean);
        setCaptureHint(modifiers.length ? `${modifiers.join('+')} + …` : 'اضغط مفتاحًا مع Ctrl أو Alt أو Shift، أو استخدم F2–F4 أو F8–F9.');
        setCaptureError('');
        return;
      }
      if (isReservedShortcut(chord)) {
        setCaptureError('هذا الاختصار محجوز للمتصفح أو للنظام. اختر اختصارًا آخر.');
        return;
      }
      const conflict = bindings.find((binding) => binding.chord === chord && binding.id !== captureTarget.id);
      if (conflict) {
        setCaptureError(`الاختصار مستخدم بالفعل مع «${conflict.label}». اختر اختصارًا آخر.`);
        return;
      }

      const next = bindings.filter((binding) => binding.id !== captureTarget.id);
      next.push({ ...captureTarget, chord });
      if (persistBindings(next)) {
        toast.success(`تم تعيين ${chord} لزر «${captureTarget.label}».`);
        setCaptureTarget(null);
      }
    };
    document.addEventListener('keydown', captureKey, true);
    return () => document.removeEventListener('keydown', captureKey, true);
  }, [bindings, captureTarget, persistBindings]);

  useEffect(() => {
    if (!captureTarget) return;
    captureDialogRef.current?.focus();
  }, [captureTarget]);

  useEffect(() => {
    if (!pendingToken) return;
    const binding = pendingActivation.current;
    if (!binding || binding.path !== location.pathname) return;

    let finished = false;
    let frame = 0;
    let observer: MutationObserver;
    let timeout = 0;
    const finish = () => {
      if (finished) return;
      finished = true;
      observer.disconnect();
      window.clearTimeout(timeout);
      pendingActivation.current = null;
    };
    function attemptActivation() {
      if (finished) return;
      const target = identifyButtons(location.pathname).find((item) => item.id === binding.id);
      if (!target) return;
      if (target.button.disabled) {
        toast.error(`الزر «${binding.label}» غير متاح حاليًا.`);
        finish();
        return;
      }
      finish();
      target.button.click();
    }
    const scheduleAttempt = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(attemptActivation);
    };
    observer = new MutationObserver(scheduleAttempt);
    timeout = window.setTimeout(() => {
      if (finished) return;
      toast.error(`لم أتمكن من الوصول إلى زر «${binding.label}» بعد فتح الصفحة.`);
      finish();
    }, 10_000);

    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    attemptActivation();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [location.pathname, pendingToken]);

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      if (!ready || !uid || !(event.target instanceof Element)) return;
      const button = event.target.closest('button');
      if (!(button instanceof HTMLButtonElement)
        || button.disabled
        || button.closest('[data-app-shortcuts-ui]')) return;
      const target = identifyButtons(location.pathname).find((item) => item.button === button);
      if (!target) return;

      event.preventDefault();
      setCaptureTarget(null);
      setMenu({
        target: { id: target.id, path: location.pathname, label: target.label },
        x: Math.max(8, Math.min(event.clientX, window.innerWidth - 244)),
        y: Math.max(8, Math.min(event.clientY, window.innerHeight - 108)),
      });
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!ready || !uid || captureTarget || event.repeat || event.isComposing || event.getModifierState('AltGraph')) return;
      if (isEditableTarget(event.target)) return;
      const target = event.target;
      if (target instanceof Element && target.closest('[data-app-shortcuts-ui]')) return;
      const chord = normalizeShortcutChord(event);
      if (!chord) return;
      const binding = bindings.find((item) => item.chord === chord);
      if (!binding) return;

      event.preventDefault();
      event.stopPropagation();
      if (binding.path !== location.pathname) {
        pendingActivation.current = binding;
        setPendingToken((token) => token + 1);
        navigate(binding.path);
        return;
      }

      const targetButton = identifyButtons(location.pathname).find((item) => item.id === binding.id)?.button;
      if (!targetButton) {
        toast.error(`لم أتمكن من العثور على زر «${binding.label}» في الصفحة الحالية.`);
        return;
      }
      if (targetButton.disabled) {
        toast.error(`الزر «${binding.label}» غير متاح حاليًا.`);
        return;
      }
      targetButton.click();
    };

    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [bindings, captureTarget, location.pathname, navigate, ready, uid]);

  const openCapture = () => {
    if (!menu) return;
    setCaptureTarget(menu.target);
    setCaptureHint('اضغط مجموعة المفاتيح التي تريد استخدامها.');
    setCaptureError('');
    setMenu(null);
  };

  const removeShortcut = () => {
    if (!menu) return;
    const next = bindings.filter((binding) => binding.id !== menu.target.id);
    if (persistBindings(next)) {
      toast.success(`تم حذف اختصار زر «${menu.target.label}».`);
      setMenu(null);
    }
  };

  if (!uid || (!menu && !captureTarget)) return null;

  const existingBinding = menu ? bindingById.get(menu.target.id) : undefined;
  return createPortal(
    <>
      {menu ? (
        <div
          className="app-button-shortcut-menu"
          data-app-shortcuts-ui
          role="menu"
          aria-label={`اختصارات زر ${menu.target.label}`}
          style={{ left: menu.x, top: menu.y }}
        >
          <button type="button" role="menuitem" ref={menuActionRef} onClick={openCapture}>
            <span>{existingBinding ? 'تغيير الاختصار' : 'تعيين اختصار'}</span>
            {existingBinding ? <kbd dir="ltr">{existingBinding.chord}</kbd> : null}
          </button>
          {existingBinding ? (
            <button type="button" role="menuitem" onClick={removeShortcut}>
              إزالة الاختصار
            </button>
          ) : null}
        </div>
      ) : null}
      {captureTarget ? (
        <div className="app-button-shortcut-backdrop" data-app-shortcuts-ui>
          <section
            className="app-button-shortcut-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="app-button-shortcut-title"
            tabIndex={-1}
            ref={captureDialogRef}
          >
            <h2 id="app-button-shortcut-title">تعيين اختصار للزر</h2>
            <p className="app-button-shortcut-target">{captureTarget.label}</p>
            <p className="app-button-shortcut-hint" aria-live="polite">{captureHint}</p>
            {captureError ? <p className="app-button-shortcut-error" role="alert">{captureError}</p> : null}
            <p className="app-button-shortcut-help">اضغط Esc للإلغاء. الاختصارات المحجوزة للمتصفح والنظام غير متاحة.</p>
            <button type="button" className="app-button-shortcut-cancel" onClick={() => setCaptureTarget(null)}>إلغاء</button>
          </section>
        </div>
      ) : null}
    </>,
    document.body,
  );
}

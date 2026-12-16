export interface ShortcutKeyEvent {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const RESERVED_SHORTCUTS = new Set([
  'Ctrl+K',
  'Ctrl+P',
  'Ctrl+S',
  'Ctrl+W',
  'Ctrl+T',
  'Ctrl+N',
  'Ctrl+R',
  'Ctrl+L',
  'Ctrl+F',
  'Ctrl+G',
  'Ctrl+H',
  'Ctrl+J',
  'Ctrl+U',
  'Ctrl+Tab',
  'Ctrl+Shift+I',
  'Ctrl+Shift+J',
  'Ctrl+Shift+C',
  'Ctrl+Shift+N',
  'Ctrl+Shift+T',
  'Ctrl+Shift+P',
  'Meta+K',
  'Meta+P',
  'Meta+S',
  'Meta+W',
  'Meta+T',
  'Meta+N',
  'Meta+R',
  'Meta+L',
  'Meta+F',
  'Meta+Tab',
  'Alt+F4',
  'Alt+Tab',
  'Alt+Space',
  'F1',
  'F5',
  'F6',
  'F7',
  'F10',
  'F11',
  'F12',
]);

export function normalizeShortcutChord(event: ShortcutKeyEvent): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return null;
  const key = event.key === ' ' ? 'Space' : event.key.toUpperCase();
  const modifiers = [
    event.ctrlKey ? 'Ctrl' : '',
    event.altKey ? 'Alt' : '',
    event.shiftKey ? 'Shift' : '',
    event.metaKey ? 'Meta' : '',
  ].filter(Boolean);
  if (modifiers.length === 0 && !/^F([2-4]|8|9)$/.test(key)) return null;
  return [...modifiers, key].join('+');
}

export function isReservedShortcut(chord: string): boolean {
  return RESERVED_SHORTCUTS.has(chord);
}

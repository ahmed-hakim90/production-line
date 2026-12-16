import assert from 'node:assert/strict';
import { isReservedShortcut, normalizeShortcutChord } from '../components/buttonShortcutUtils.ts';

assert.equal(normalizeShortcutChord({
  key: 'k',
  ctrlKey: true,
  altKey: true,
  shiftKey: false,
  metaKey: false,
}), 'Ctrl+Alt+K');
assert.equal(normalizeShortcutChord({
  key: 'Control',
  ctrlKey: true,
  altKey: false,
  shiftKey: false,
  metaKey: false,
}), null);
assert.equal(normalizeShortcutChord({
  key: 'a',
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
}), null);
assert.equal(normalizeShortcutChord({
  key: 'F2',
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
}), 'F2');
assert.equal(isReservedShortcut('Ctrl+K'), true);
assert.equal(isReservedShortcut('Ctrl+Alt+K'), false);

console.log('button shortcut utilities passed');

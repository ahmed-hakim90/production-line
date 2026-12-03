import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(tmpdir(), 'pl-quality-security-emu');
const firestorePort = 8096;
const storagePort = 9198;
mkdirSync(dir, { recursive: true });

const firebase = JSON.parse(readFileSync(resolve(root, 'firebase.json'), 'utf8'));
firebase.emulators.singleProjectMode = true;
firebase.emulators.firestore.port = firestorePort;
firebase.emulators.storage = { port: storagePort };
writeFileSync(resolve(dir, 'firebase.json'), JSON.stringify(firebase, null, 2));
for (const file of ['firestore.rules', 'firestore.indexes.json', 'storage.rules', '.firebaserc']) {
  cpSync(resolve(root, file), resolve(dir, file));
}

console.log(`[quality-security] Firestore emulator port ${firestorePort}; Storage emulator port ${storagePort}`);
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const testCommand = `node ${resolve(root, 'tests/quality-security.rules.test.mjs')}`;
try {
  execSync(`${npx} --yes firebase-tools emulators:exec --only firestore,storage "${testCommand}"`, {
    cwd: dir,
    stdio: 'inherit',
  });
} catch (error) {
  console.error(`[quality-security] Emulator test failed: ${error instanceof Error ? error.message : String(error)}`);
  const status = error && typeof error === 'object' && 'status' in error
    ? Number(error.status)
    : 1;
  process.exit(status || 1);
}

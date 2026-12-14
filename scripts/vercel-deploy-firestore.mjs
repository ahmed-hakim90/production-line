// Deploys Firestore rules + composite indexes as part of the Vercel production
// build, so the live rules/indexes always ship together with the frontend that
// needs them. Runs before `vite build`: if the deploy fails, the build fails and
// the previous frontend stays live.
//
// Setup (Vercel → Project → Settings → Environment Variables, Production only):
//   FIREBASE_SERVICE_ACCOUNT = service account JSON (raw or base64) with roles
//   "Firebase Rules Admin" + "Cloud Datastore Index Admin".
//
// Skipped on preview/development builds and when the variable is not set.
// Index deploys are additive: live indexes missing from the file are never
// deleted (no --force). Unchanged rules are not re-released by firebase-tools.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIREBASE_TOOLS = 'firebase-tools@15';

function run(cmd, args, env = process.env) {
  const result = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', env });
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} exited with ${result.status}`);
  }
}

function parseServiceAccount(raw) {
  const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  const parsed = JSON.parse(text);
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not a service account key (missing client_email/private_key)');
  }
  return text;
}

const vercelEnv = process.env.VERCEL_ENV;
if (vercelEnv !== 'production' && !process.argv.includes('--force')) {
  console.log(`[firestore-deploy] skipped (VERCEL_ENV=${vercelEnv || 'unset'}; only production deploys rules/indexes)`);
  process.exit(0);
}

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) {
  console.warn('[firestore-deploy] WARNING: FIREBASE_SERVICE_ACCOUNT is not set; Firestore rules/indexes were NOT deployed.');
  process.exit(0);
}

const projectId = process.env.FIREBASE_PROJECT_ID
  || JSON.parse(readFileSync(join(ROOT, '.firebaserc'), 'utf8')).projects.default;

const dir = mkdtempSync(join(tmpdir(), 'fsdeploy-'));
const keyPath = join(dir, 'sa.json');
try {
  writeFileSync(keyPath, parseServiceAccount(raw), { mode: 0o600 });
  run('node', ['scripts/compose-firestore-rules.mjs']);
  console.log(`[firestore-deploy] deploying rules + indexes to ${projectId}`);
  run('npx', [
    '--yes', FIREBASE_TOOLS, 'deploy',
    '--only', 'firestore:rules,firestore:indexes',
    '--project', projectId,
    '--non-interactive',
  ], { ...process.env, GOOGLE_APPLICATION_CREDENTIALS: keyPath });
  console.log('[firestore-deploy] done');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// Deploys Firestore rules + composite indexes, and Storage rules, as part of the
// Vercel production build, so the live rules/indexes always ship together with the frontend that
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
//
// Storage rules go through the Admin SDK because `firebase deploy --only storage`
// needs extra IAM roles just to look up the default bucket. The bucket is shared
// with the Maghrabi Lista app: see storageRulesDeploy.mjs for the overwrite guard.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deployStorageRules } from './lib/storageRulesDeploy.mjs';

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

// Reuse whichever service-account variable the Vercel project already has.
const JSON_VARS = [
  'FIREBASE_SERVICE_ACCOUNT',
  'FIREBASE_SERVICE_ACCOUNT_KEY',
  'FIREBASE_ADMIN_SERVICE_ACCOUNT',
  'FIREBASE_ADMIN_CREDENTIALS',
  'GOOGLE_APPLICATION_CREDENTIALS_JSON',
  'GOOGLE_SERVICE_ACCOUNT_KEY',
  'GOOGLE_CREDENTIALS',
  'SERVICE_ACCOUNT_KEY',
];

function findServiceAccount() {
  for (const name of JSON_VARS) {
    if (process.env[name]) return { name, raw: process.env[name] };
  }
  // Split-form admin credentials (FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY).
  const pairs = [
    ['FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY'],
    ['FIREBASE_ADMIN_CLIENT_EMAIL', 'FIREBASE_ADMIN_PRIVATE_KEY'],
  ];
  for (const [emailVar, keyVar] of pairs) {
    const email = process.env[emailVar];
    const key = process.env[keyVar];
    if (email && key) {
      return {
        name: `${emailVar}+${keyVar}`,
        raw: JSON.stringify({
          type: 'service_account',
          project_id: process.env.FIREBASE_PROJECT_ID || process.env.FIREBASE_ADMIN_PROJECT_ID || undefined,
          client_email: email,
          private_key: key.replace(/\\n/g, '\n'),
        }),
      };
    }
  }
  return null;
}

const found = findServiceAccount();
if (!found) {
  console.warn(`[firestore-deploy] WARNING: no service account variable found (looked for ${JSON_VARS.join(', ')}, FIREBASE_CLIENT_EMAIL+FIREBASE_PRIVATE_KEY); Firestore rules/indexes were NOT deployed.`);
  process.exit(0);
}
const raw = found.raw;
console.log(`[firestore-deploy] using credentials from ${found.name}`);

const projectId = process.env.FIREBASE_PROJECT_ID
  || JSON.parse(readFileSync(join(ROOT, '.firebaserc'), 'utf8')).projects.default;

const dir = mkdtempSync(join(tmpdir(), 'fsdeploy-'));
const keyPath = join(dir, 'sa.json');
try {
  const serviceAccountJson = parseServiceAccount(raw);
  writeFileSync(keyPath, serviceAccountJson, { mode: 0o600 });
  run('node', ['scripts/compose-firestore-rules.mjs']);
  console.log(`[firestore-deploy] deploying rules + indexes to ${projectId}`);
  run('npx', [
    '--yes', FIREBASE_TOOLS, 'deploy',
    '--only', 'firestore:rules,firestore:indexes',
    '--project', projectId,
    '--non-interactive',
  ], { ...process.env, GOOGLE_APPLICATION_CREDENTIALS: keyPath });
  await deployStorageRules({
    serviceAccount: JSON.parse(serviceAccountJson),
    projectId,
    bucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
    source: readFileSync(join(ROOT, 'storage.rules'), 'utf8'),
  });
  console.log('[firestore-deploy] done');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

import { cert, deleteApp, initializeApp } from 'firebase-admin/app';
import { getSecurityRules } from 'firebase-admin/security-rules';

/** `match` paths in a rules source, ignoring comments and whitespace. */
export function matchPaths(source) {
  const code = source.replace(/\/\/.*$/gm, '');
  return [...new Set([...code.matchAll(/\bmatch\s+(\/.*?)\s*\{\s*$/gm)].map((m) => m[1]))];
}

/** Match paths that are live but absent from the file, i.e. what a deploy would delete. */
export function pathsLostByDeploy(liveSource, nextSource) {
  const next = new Set(matchPaths(nextSource));
  return matchPaths(liveSource).filter((path) => !next.has(path));
}

/**
 * Publishes storage rules to one bucket. A release replaces the whole ruleset and
 * the bucket is shared with another app, so it never drops a live match path.
 * Returns 'released' | 'unchanged' | 'skipped'.
 */
export async function publishStorageRules({ rules, bucket, source, log = console }) {
  if (!bucket) {
    log.warn('[storage-deploy] WARNING: VITE_FIREBASE_STORAGE_BUCKET is not set; storage rules were NOT deployed.');
    return 'skipped';
  }
  const live = await rules.getStorageRuleset(bucket);
  const liveSource = live.source.map((file) => file.content).join('\n');
  if (liveSource === source) {
    log.log('[storage-deploy] live storage rules already up to date');
    return 'unchanged';
  }
  const lost = pathsLostByDeploy(liveSource, source);
  if (lost.length) {
    log.warn(`[storage-deploy] WARNING: storage rules were NOT deployed. These live paths are missing from storage.rules and would be deleted: ${lost.join(', ')}. Add them to storage.rules and redeploy.`);
    return 'skipped';
  }
  const released = await rules.releaseStorageRulesetFromSource(source, bucket);
  log.log(`[storage-deploy] released ${released.name} to ${bucket} (previous: ${live.name})`);
  return 'released';
}

export async function deployStorageRules({ serviceAccount, projectId, bucket, source }) {
  const app = initializeApp({ credential: cert(serviceAccount), projectId }, 'storage-rules-deploy');
  try {
    return await publishStorageRules({ rules: getSecurityRules(app), bucket, source });
  } finally {
    await deleteApp(app);
  }
}

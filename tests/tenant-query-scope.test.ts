import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/**
 * ERP rules reject lists that do not constrain tenantId, so an unscoped query is a runtime
 * permission error. Every list read in the app must carry the tenant filter in its own call.
 */
const root = fileURLToPath(new URL('..', import.meta.url));
const SCOPED = /where\(\s*['"]tenantId['"]|eqTenant\(|tenantScoped\(|tenantQuery\(/;
const LIST_READS = new Set(['getDocs', 'getDocsFromServer', 'onSnapshot', 'getCountFromServer', 'getAggregateFromServer']);

/** Reads that are limited in another way. Key: file + start of the call. */
const REVIEWED: Record<string, string[]> = {
  'modules/hr/employeeService.ts': ['query(employeesRef(), ...constraints)'], // constraints start with eqTenant()
  'modules/system/services/roleService.ts': ['getDocs(rolesCollectionQuery())', 'onSnapshot(rolesCollectionQuery()'], // tenantQuery inside
  'services/tenantService.ts': ['getDocs(collection(db, TENANTS))', 'query(collection(db, PENDING)'], // super admin screens
  'services/pushService.ts': ["query(collection(db, DEVICE_COLLECTION), where('userId'"], // own devices
  'services/backupService.ts': [
    'getDocs(collection(db, name))', 'getDocs(collectionGroup(db, name))', // whole-database backup, super admin
    "getDocs(collection(db, 'dashboardStats', tenantId", // tenant is part of the path
    "query(collection(db, 'user_devices'), where('userId'", // own devices
    "getDocs( collection(db, 'dashboardStats', tenantId", "getDocs( collection(db, 'users', u.id",
  ],
};

const files = ['modules', 'components', 'config', 'services', 'store', 'hooks', 'shared', 'core', 'lib', 'utils'].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(dir, name).replaceAll('\\', '/')));

let checked = 0;
const unscoped: string[] = [];
for (const file of [...files, 'App.tsx']) {
  const source = readFileSync(join(root, file), 'utf8');
  if (!/firebase\/firestore|tenantFirestore|collections/.test(source)) continue;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const calleeOf = (node: ts.Node | undefined) =>
    node && ts.isCallExpression(node) ? node.expression.getText(tree) : '';
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = calleeOf(node);
      const inner = calleeOf(node.arguments[0]);
      // getDocs(query(...)) is checked at the inner query(...); doc listeners are not lists.
      const isList = (callee === 'query' && node.arguments.length > 0 && inner !== 'query')
        || (LIST_READS.has(callee) && inner !== '' && !['query', 'doc'].includes(inner));
      if (isList) {
        checked += 1;
        const text = node.getText(tree).replace(/\s+/g, ' ');
        if (!SCOPED.test(text) && !REVIEWED[file]?.some((start) => text.startsWith(start))) {
          unscoped.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1} ${text.slice(0, 120)}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
}
assert.ok(checked > 150, `expected to find the app's list reads, found ${checked}`);
assert.deepEqual(unscoped, [], 'use tenantQuery(...) or tenantScoped(...) from lib/tenantFirestore');

const { indexes } = JSON.parse(readFileSync(join(root, 'firestore.indexes.json'), 'utf8')) as {
  indexes: Array<{ collectionGroup: string; fields: Array<{ fieldPath: string; order?: string }> }>;
};
const available = new Set(indexes.map((index) => `${index.collectionGroup}: ${index.fields
  .map((f) => f.fieldPath + (f.order === 'ASCENDING' ? '+' : f.order === 'DESCENDING' ? '-' : '[]')).join(' ')}`));
for (const needed of ['service_events: tenantId+ at-', 'supervisorAssignmentLog: tenantId+ lineId+ assignedAt-']) {
  assert.ok(available.has(needed), `missing composite index ${needed}`);
}

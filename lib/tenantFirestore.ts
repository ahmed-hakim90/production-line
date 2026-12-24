import {
  collection,
  query,
  where,
  type CollectionReference,
  type Firestore,
  type Query,
  type QueryConstraint,
} from 'firebase/firestore';
import { getCurrentTenantId } from './currentTenant';

/** Firestore query scoped to the current tenant (prepends `where('tenantId', '==', …)`). */
export function tenantQuery(
  db: Firestore,
  collectionPath: string,
  ...constraints: QueryConstraint[]
) {
  return query(
    collection(db, collectionPath),
    where('tenantId', '==', getCurrentTenantId()),
    ...constraints,
  );
}

/**
 * Scopes a collection reference to the current tenant, for `query(...)` / `getDocs(...)`.
 * HR rules reject list reads that do not constrain `tenantId`.
 */
export function tenantScoped<T>(ref: CollectionReference<T>): Query<T> {
  return query(ref, where('tenantId', '==', getCurrentTenantId()));
}

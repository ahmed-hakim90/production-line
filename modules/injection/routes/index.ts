import type { AppRouteDef } from '../../shared/routes';
import { lazyNamed } from '../../shared/routes/lazyNamed';

const InjectionProduction = lazyNamed(() => import('../pages/InjectionProduction'), 'InjectionProduction');
const InjectionSettings = lazyNamed(() => import('../pages/InjectionSettings'), 'InjectionSettings');

export const INJECTION_ROUTES: AppRouteDef[] = [
  { path: '/injection', permission: 'injection.view', component: InjectionProduction },
  { path: '/injection/settings', permission: 'injection.view', component: InjectionSettings },
];

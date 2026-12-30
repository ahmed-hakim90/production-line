import type { AppRouteDef } from '../../shared/routes';
import { lazyNamed } from '../../shared/routes/lazyNamed';

const QualityHome = lazyNamed(() => import('../pages/QualityHome'), 'QualityHome');
const QualityLineSamples = lazyNamed(() => import('../pages/QualityLineSamples'), 'QualityLineSamples');
const QualitySummaries = lazyNamed(() => import('../pages/QualitySummaries'), 'QualitySummaries');
const QualityScrap = lazyNamed(() => import('../pages/QualityScrap'), 'QualityScrap');
const QualitySecondSort = lazyNamed(() => import('../pages/QualitySecondSort'), 'QualitySecondSort');
const QualitySecondSortReturn = lazyNamed(() => import('../pages/QualitySecondSortReturn'), 'QualitySecondSortReturn');
const QualityReports = lazyNamed(() => import('../pages/QualityReports'), 'QualityReports');
const QualityPalletAcceptanceReports = lazyNamed(() => import('../pages/QualityPalletAcceptanceReports'), 'QualityPalletAcceptanceReports');
const QualityDashboard = lazyNamed(() => import('../pages/QualityDashboard'), 'QualityDashboard');
const QualityCartons = lazyNamed(() => import('../pages/QualityCartons'), 'QualityCartons');
const QualityPlastic = lazyNamed(() => import('../pages/QualityPlastic'), 'QualityPlastic');
const QualityInjection = lazyNamed(() => import('../pages/QualityInjection'), 'QualityInjection');
const QualitySettings = lazyNamed(() => import('../pages/QualitySettings'), 'QualitySettings');
const ProductionQualityLink = lazyNamed(() => import('../pages/ProductionQualityLink'), 'ProductionQualityLink');
const QualityPlanReceiving = lazyNamed(() => import('../pages/QualityPlanReceiving'), 'QualityPlanReceiving');
const QualityPlanReceivingReport = lazyNamed(() => import('../pages/QualityPlanReceivingReport'), 'QualityPlanReceivingReport');

const view: AppRouteDef['permission'] = 'quality.view';

export const QUALITY_ROUTES: AppRouteDef[] = [
  { path: '/quality', permission: view, component: QualityHome },
  { path: '/quality/dashboard', permission: 'quality.reports.view', component: QualityDashboard },
  { path: '/quality/line-samples', permission: 'quality.samples.view', component: QualityLineSamples },
  { path: '/quality/summaries', permission: 'quality.reports.view', component: QualitySummaries },
  { path: '/quality/hourly-evaluation', permission: 'quality.reports.view', component: QualityLineSamples },
  { path: '/quality/scrap', permission: 'quality.scrap.view', component: QualityScrap },
  { path: '/quality/second-sort', permission: 'quality.secondSort.view', component: QualitySecondSort },
  { path: '/quality/second-sort-returns', permission: 'quality.secondSort.view', component: QualitySecondSortReturn },
  { path: '/quality/reports', permission: 'quality.reports.view', component: QualityReports },
  { path: '/quality/pallet-acceptance-reports', permission: 'quality.reports.view', component: QualityPalletAcceptanceReports },
  { path: '/quality/production-link', permission: 'quality.reports.view', component: ProductionQualityLink },
  { path: '/quality/incoming/cartons', permission: 'quality.incoming.view', component: QualityCartons },
  { path: '/quality/incoming/plastic', permission: 'quality.incoming.view', component: QualityPlastic },
  { path: '/quality/injection', permission: 'quality.incoming.view', component: QualityInjection },
  { path: '/plan-receiving/products', permission: 'quality.incoming.view', component: QualityPlanReceiving },
  { path: '/plan-receiving/report', permission: 'quality.incoming.view', component: QualityPlanReceivingReport },
  { path: '/quality/plan-receiving', redirectTo: '/plan-receiving/products' },
  { path: '/quality/settings', permission: 'quality.settings.view', component: QualitySettings },
  { path: '/quality/line-analytics', redirectTo: '/quality' },
  { path: '/quality/pallets', redirectTo: '/quality' },
  { path: '/quality/hourly-samples', redirectTo: '/quality' },
  { path: '/quality/flowchart', redirectTo: '/quality' },
  { path: '/quality/staff', redirectTo: '/quality/settings' },
  { path: '/quality/workers', redirectTo: '/quality/settings' },
  { path: '/quality/final-inspection', redirectTo: '/quality' },
  { path: '/quality/ipqc', redirectTo: '/quality/line-samples' },
  { path: '/quality/rework', redirectTo: '/quality/scrap' },
  { path: '/quality/capa', redirectTo: '/quality/second-sort' },
];

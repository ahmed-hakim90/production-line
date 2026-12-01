import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { Boxes, ChevronLeft, Factory, Recycle } from 'lucide-react';
import { MENU_CONFIG, canAccessMenuItem } from '@/config/menu.config';
import { withTenantPath } from '@/lib/tenantPaths';
import { usePermission } from '@/utils/permissions';
import { QmsPage } from '../qms/QmsChrome';

const sections = [
  {
    title: 'جودة الخطوط',
    description: 'سحب العينات ومراجعة نتائج الفحص وتقارير الخطوط.',
    icon: Factory,
  },
  {
    title: 'جودة الهالك',
    description: 'متابعة الهالك والفرز الثاني وحالات الإرجاع.',
    icon: Recycle,
  },
  {
    title: 'جودة الوارد',
    description: 'فحص الوارد ومتابعة جودة الكراتين والبلاستيك والحقن.',
    icon: Boxes,
  },
];

export const QualityHome: React.FC = () => {
  const { tenantSlug } = useParams<{ tenantSlug?: string }>();
  const { can } = usePermission();
  const qualityMenu = MENU_CONFIG.find((group) => group.key === 'quality');
  const visibleSections = sections
    .map((section) => ({
      ...section,
      links: (qualityMenu?.children || []).filter(
        (item) => item.sectionLabel === section.title && canAccessMenuItem(can, item),
      ),
    }))
    .filter((section) => section.links.length > 0);

  return (
    <QmsPage title="الجودة" subtitle="اختر مجال الجودة للوصول إلى أدوات المتابعة والتقارير المرتبطة به.">
      <div className="qms-home-sections">
        {visibleSections.map((section) => {
          const Icon = section.icon;
          return (
            <section className="qms-home-section" key={section.title} aria-labelledby={`quality-section-${section.title}`}>
              <header className="qms-home-section-heading">
                <span className="qms-home-section-icon" aria-hidden="true"><Icon size={20} /></span>
                <div>
                  <h2 id={`quality-section-${section.title}`}>{section.title}</h2>
                  <p>{section.description}</p>
                </div>
              </header>
              <div className="qms-home-links">
                {section.links.map((item) => (
                  <Link key={item.path} to={withTenantPath(tenantSlug, item.path)} className="qms-home-link">
                    <span>{item.label}</span>
                    <ChevronLeft size={16} aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
        {visibleSections.length === 0 ? (
          <p className="qms-card qms-muted" role="status">لا توجد أقسام جودة متاحة حسب صلاحيات حسابك.</p>
        ) : null}
      </div>
    </QmsPage>
  );
};

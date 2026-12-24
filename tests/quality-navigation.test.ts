import assert from 'node:assert/strict';
import test from 'node:test';
import { MENU_CONFIG } from '../config/menu.config';
import { QUALITY_ROUTES } from '../modules/quality/routes';

const retiredPaths = [
  '/quality/line-analytics',
  '/quality/pallets',
  '/quality/hourly-samples',
  '/quality/flowchart',
];

test('quality navigation is grouped into the three requested sections', () => {
  const qualityMenu = MENU_CONFIG.find((group) => group.key === 'quality');
  assert.ok(qualityMenu);

  const sections = [...new Set(qualityMenu.children.map((item) => item.sectionLabel))];
  assert.deepEqual(sections, ['جودة الخطوط', 'جودة الهالك', 'جودة الوارد']);
  assert.equal(qualityMenu.children.find((item) => item.key === 'quality-injection')?.label, 'وارد قسم الحقن');
  assert.equal(qualityMenu.children.some((item) => item.path === '/quality/scrap'), false);

  const scrapMenu = MENU_CONFIG.find((group) => group.key === 'scrap');
  assert.equal(scrapMenu?.label, 'الهالك');
  assert.equal(scrapMenu?.children[0]?.path, '/quality/scrap');

  for (const path of retiredPaths) {
    assert.equal(qualityMenu.children.some((item) => item.path === path), false);
  }
});

test('retired quality URLs redirect to the quality landing page', () => {
  for (const path of retiredPaths) {
    const route = QUALITY_ROUTES.find((item) => item.path === path);
    assert.equal(route?.redirectTo, '/quality', `${path} should preserve old links`);
    assert.equal(route?.component, undefined, `${path} must not render a retired page`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('F-03: until working Mappls credentials exist, UI and layer switcher make zero Mappls claims', () => {
  const uiFiles = [
    'src/components/Map/MapCockpit.tsx',
    'src/components/Sidebar/RouteComparisonCard.tsx'
  ];

  for (const file of uiFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/Mappls|MapmyIndia/i.test(content),
      `${file} must not display Mappls/MapmyIndia branding while credentials are inactive`
    );
  }
});

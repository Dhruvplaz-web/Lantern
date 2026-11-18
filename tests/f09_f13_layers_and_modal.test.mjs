import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('F-09/F-13: MapCockpit tile switcher label handles nasa_night explicitly and AISettingsModal is not unmounted dead code', () => {
  const cockpit = fs.readFileSync('src/components/Map/MapCockpit.tsx', 'utf8');

  // 1. No Mappls tile branch serving Google tiles
  assert.ok(!/mapStyle === 'mappls'/.test(cockpit), 'MapCockpit must not have a mislabeled mappls layer serving Google tiles');

  // 2. Toolbar button label must handle nasa_night explicitly (not fall through to OpenStreetMap)
  assert.ok(
    /mapStyle === 'nasa_night'\s*\?/.test(cockpit),
    'MapCockpit layer switcher button must explicitly display a label for nasa_night instead of falling through to OpenStreetMap'
  );

  // 3. AISettingsModal must either be deleted OR actually imported and rendered in src/
  const modalPath = 'src/components/Common/AISettingsModal.tsx';
  if (fs.existsSync(modalPath)) {
    const appCode = fs.readFileSync('src/App.tsx', 'utf8');
    assert.ok(
      appCode.includes('AISettingsModal'),
      'AISettingsModal.tsx exists on disk but is unmounted dead code (not imported in App.tsx)'
    );
  }
});

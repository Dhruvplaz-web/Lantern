import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createSemanticSegments } from '../src/engine/routing/routeHelpers';

const ROOT = path.resolve(__dirname, '..');

describe('P8: No unbacked safety claims or invented segment names', () => {
  it('createSemanticSegments uses honest numbered sections and computed score basis instead of invented street claims', () => {
    const segs = createSemanticSegments(
      'route_test',
      'Balanced Route',
      [
        [18.52, 73.85],
        [18.525, 73.855],
        [18.53, 73.86],
      ],
      1800,
      {
        lighting: 0.85,
        activity: 0.5,
        transit: 0.4,
        emergency: 0.7,
        incidentPenalty: 0,
        compositeScore: 76,
      },
      'primary'
    );

    expect(segs.length).toBeGreaterThan(0);
    for (const seg of segs) {
      expect(seg.name).not.toMatch(/Arterial Feeder|Transit Corridor|Main Road Carriageway/i);
      expect(seg.illuminationSource).not.toBe('Direct OSM Tag');
      for (const note of seg.keySafetyNotes) {
        expect(note).not.toMatch(/Continuous asphalt road alignment verified|High continuous street lighting/i);
      }
    }
  });

  it('removes unbacked marketing/audit phrases across active UI, engine, data, and backend modules', () => {
    const filesToCheck = [
      'src/engine/routing/routeHelpers.ts',
      'src/components/Sidebar/SegmentInspector.tsx',
      'src/components/Sidebar/QuickSafeHavenButton.tsx',
      'src/components/Sidebar/SafeSheltersModal.tsx',
      'src/components/Map/MapCockpit.tsx',
      'src/data/necessitiesData.ts',
      'src/engine/safetyScorer.ts',
      'api/main.py',
    ];

    const forbidden = [
      /verified high-mast/i,
      /100% Lit Arterials/i,
      /Zero Unlit Cuts/i,
      /Direct OSM Tag/i,
      /Ask for Angela/i,
      /Continuous street lighting verified/i,
      /Continuous high-mast lights/i,
      /Inspect SafetiPin ground photos/i,
      /% TRUST/i,
      /% Trust/i,
    ];

    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf-8');
      for (const pat of forbidden) {
        expect(content, `${rel} still matches forbidden unbacked claim ${pat}`).not.toMatch(pat);
      }
    }
  });
});

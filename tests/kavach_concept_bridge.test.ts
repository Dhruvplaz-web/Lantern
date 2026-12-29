import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LanternHardwareCockpit } from '../src/components/Hardware/LanternHardwareCockpit';
import { JugnuExplorerPage } from '../src/pages/JugnuExplorerPage';

describe('Lantern Kavach <-> 3D Concept Explorer bridge', () => {
  it('links from LanternHardwareCockpit to /kavach with honest countdown copy', () => {
    const html = renderToStaticMarkup(
      React.createElement(LanternHardwareCockpit, {
        isOpen: true,
        onClose: () => {},
        onTriggerSos: () => {},
      })
    );
    expect(html).toContain('href="/kavach"');
    expect(html).toContain('kavach-3d-explorer-link');
    expect(html).toContain('cancellable 5-second SOS countdown');
    expect(html).not.toContain('unskippable countdown');
  });

  it('renders a clearly labeled simulated panic button inside the 3D Concept Explorer', () => {
    const html = renderToStaticMarkup(React.createElement(JugnuExplorerPage));
    expect(html).toContain('kavach-concept-simulate-panic');
    expect(html).toContain('Concept model, not a built device');
    expect(html).toContain('Demo: 2s Panic');
  });
});

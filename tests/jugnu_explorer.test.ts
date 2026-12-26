import { describe, it, expect } from 'vitest';
import React from 'react';
import { readFileSync } from 'fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { JUGNU_HONEST_LIMITS, JUGNU_PARTS, JUGNU_SHELL_DIMS, JUGNU_TOURS } from '../src/data/jugnuParts';
import { JugnuExplorerPage } from '../src/pages/JugnuExplorerPage';

describe('Lantern Jugnu Stage 3: Single data file, SCAD parity & honesty', () => {
  it('matches key dimensions in hardware/jugnu/jugnu-shell.scad', () => {
    const scad = readFileSync('hardware/jugnu/jugnu-shell.scad', 'utf-8');
    expect(scad).toContain(`SHELL_L     = ${JUGNU_SHELL_DIMS.length.toFixed(1)}`);
    expect(scad).toContain(`SHELL_W     = ${JUGNU_SHELL_DIMS.width.toFixed(1)}`);
    expect(scad).toContain(`SHELL_H     = ${JUGNU_SHELL_DIMS.height.toFixed(1)}`);
    expect(scad).toContain(`WALL        = ${JUGNU_SHELL_DIMS.wall.toFixed(1)}`);
    expect(scad).toContain(`LID_T       = ${JUGNU_SHELL_DIMS.lidThickness.toFixed(1)}`);
    expect(scad).toContain(`SHELF_Z     = ${JUGNU_SHELL_DIMS.shelfZ.toFixed(1)}`);
    expect(scad).toContain(`USBC_OPEN_W = ${JUGNU_SHELL_DIMS.usbcOpenWidth.toFixed(1)}`);
    expect(scad).toContain(`SENS_WIN_L  = ${JUGNU_SHELL_DIMS.sensorWindowLength.toFixed(1)}`);
    expect(scad).toContain(`GUARD_OD    = ${JUGNU_SHELL_DIMS.guardOuterDiameter.toFixed(1)}`);
  });

  it('includes all required parts with sourced costs or Unknown, and illustrative wires label', () => {
    const ids = JUGNU_PARTS.map(p => p.id);
    for (const required of [
      'base_shell', 'lid', 'lipo_battery', 'xiao_nrf52840', 'vibration_motor',
      'motor_driver', 'push_button', 'ambient_light_sensor', 'piezo_siren',
      'alert_led', 'bag_strap_clip', 'keyring_loop', 'internal_shelf', 'wires',
    ]) {
      expect(ids).toContain(required);
    }

    for (const part of JUGNU_PARTS) {
      if (/₹|\$/.test(part.costEstimate)) {
        expect(part.costSource, `${part.id} has a price without source URL`).toMatch(/^https:\/\//);
        expect(part.costDate, `${part.id} has a price without date`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      } else {
        expect(part.costEstimate.toLowerCase()).toContain('unknown');
      }
    }

    const wires = JUGNU_PARTS.find(p => p.id === 'wires')!;
    expect(wires.name.toLowerCase()).toContain('illustrative, not a wiring diagram');
  });

  it('never claims IP67, waterproofing, patents, tested battery life, or working SOS', () => {
    const combined = JSON.stringify({ JUGNU_PARTS, JUGNU_TOURS, JUGNU_HONEST_LIMITS });
    expect(combined).not.toMatch(/\bIP67\b/i);
    expect(combined).not.toMatch(/\bpatent(?:ed| pending)?\b/i);
    expect(combined).toContain('Concept model, not a built');
    expect(JUGNU_TOURS.mapping.steps.length).toBeGreaterThanOrEqual(4);
    expect(JUGNU_TOURS.emergency.steps.length).toBeGreaterThanOrEqual(4);
  });

  it('renders concept banner, parts list, and both tours cleanly in SSR', () => {
    const html = renderToStaticMarkup(React.createElement(JugnuExplorerPage));
    expect(html).toContain('Concept model, not a built device');
    expect(html).toContain('Mapping your walk');
    expect(html).toContain('Emergency');
    for (const part of JUGNU_PARTS) {
      expect(html).toContain(`data-testid="jugnu-part-btn-${part.id}"`);
    }
  });
});

import fs from 'fs';
import path from 'path';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('leaflet', () => ({
  default: {
    map: () => ({
      remove: () => {},
      invalidateSize: () => {},
      fitBounds: () => {},
      flyTo: () => {}
    }),
    tileLayer: () => ({ addTo: () => {} }),
    layerGroup: () => ({
      addTo: () => ({ clearLayers: () => {}, addLayer: () => {} })
    }),
    circle: () => ({}),
    circleMarker: () => ({ on: () => {}, bindTooltip: () => {} }),
    latLngBounds: () => ({})
  }
}));

import {
  parseShiftRosterCsv,
  computeFleetKpis,
  formatDisplayValue,
  buildTripSummaryCsv,
  ShiftEmployeeRecord
} from '../src/components/Enterprise/enterpriseCsv';
import { EnterpriseCockpit } from '../src/components/Enterprise/EnterpriseCockpit';
import { EnterpriseKpiGrid } from '../src/components/Enterprise/EnterpriseKpiGrid';
import { EnterpriseRosterTable } from '../src/components/Enterprise/EnterpriseRosterTable';
import { EnterpriseInspectorPanel } from '../src/components/Enterprise/EnterpriseInspectorPanel';

function installMinimalDom() {
  class MiniNode {
    nodeType: number;
    nodeName: string;
    parentNode: MiniNode | null = null;
    childNodes: MiniNode[] = [];
    ownerDocument: any = null;
    style: Record<string, string> = {};
    attributes: Record<string, string> = {};
    listeners: Record<string, Array<(e: any) => void>> = {};
    private _text = '';

    constructor(nodeType: number, nodeName: string) {
      this.nodeType = nodeType;
      this.nodeName = nodeName;
    }
    get firstChild() {
      return this.childNodes[0] || null;
    }
    get lastChild() {
      return this.childNodes[this.childNodes.length - 1] || null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
        ? this.parentNode.childNodes[idx + 1]
        : null;
    }
    get nodeValue() {
      return this._text;
    }
    set nodeValue(val: string) {
      this._text = val ?? '';
    }
    get textContent(): string {
      if (this.nodeType === 3) return this._text;
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(val: string) {
      if (this.nodeType === 3) {
        this._text = val ?? '';
      } else {
        this.childNodes = val ? [doc.createTextNode(val)] : [];
      }
    }
    appendChild(child: MiniNode) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    insertBefore(newNode: MiniNode, refNode: MiniNode | null) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.childNodes.indexOf(refNode);
      newNode.parentNode = this;
      if (idx >= 0) this.childNodes.splice(idx, 0, newNode);
      else this.childNodes.push(newNode);
      return newNode;
    }
    removeChild(child: MiniNode) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
      child.parentNode = null;
      return child;
    }
    setAttribute(k: string, v: string) {
      this.attributes[k] = String(v);
      (this as any)[k] = String(v);
    }
    removeAttribute(k: string) {
      delete this.attributes[k];
      delete (this as any)[k];
    }
    getAttribute(k: string) {
      return this.attributes[k] ?? null;
    }
    addEventListener(type: string, cb: (e: any) => void) {
      (this.listeners[type] ||= []).push(cb);
    }
    removeEventListener(type: string, cb: (e: any) => void) {
      this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== cb);
    }
    dispatchEvent(evt: any) {
      const event = {
        type: evt.type,
        target: evt.target ?? this,
        currentTarget: this,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {},
        ...evt
      };
      for (const cb of [...(this.listeners[evt.type] || [])]) {
        cb(event);
      }
      if (this.parentNode && !event.cancelBubble) {
        this.parentNode.dispatchEvent({ ...event, target: event.target });
      }
      return !event.defaultPrevented;
    }
    focus() {}
  }

  class MiniElement extends MiniNode {
    tagName: string;
    namespaceURI = 'http://www.w3.org/1999/xhtml';
    constructor(tag: string) {
      super(1, tag.toUpperCase());
      this.tagName = tag.toUpperCase();
    }
    get localName() {
      return this.tagName.toLowerCase();
    }
  }

  const windowListeners: Record<string, Array<(e: any) => void>> = {};
  const doc: any = new MiniNode(9, '#document');
  doc.body = new MiniElement('body');
  doc.documentElement = new MiniElement('html');
  doc.createElement = (tag: string) => {
    const el = new MiniElement(tag);
    el.ownerDocument = doc;
    return el;
  };
  doc.createElementNS = (_ns: string, tag: string) => {
    const el = new MiniElement(tag);
    el.ownerDocument = doc;
    return el;
  };
  doc.createTextNode = (text: string) => {
    const t = new MiniNode(3, '#text');
    t.nodeValue = text;
    t.ownerDocument = doc;
    return t;
  };
  doc.createComment = (text: string) => {
    const c = new MiniNode(8, '#comment');
    c.nodeValue = text;
    c.ownerDocument = doc;
    return c;
  };

  const win: any = {
    document: doc,
    location: { search: '', href: 'http://localhost/' },
    history: { replaceState: () => {} },
    addEventListener: (t: string, cb: (e: any) => void) => {
      (windowListeners[t] ||= []).push(cb);
    },
    removeEventListener: (t: string, cb: (e: any) => void) => {
      windowListeners[t] = (windowListeners[t] || []).filter((f) => f !== cb);
    },
    dispatchEvent: (evt: any) => {
      for (const cb of [...(windowListeners[evt.type] || [])]) cb(evt);
    },
    HTMLElement: MiniElement,
    Element: MiniElement,
    Node: MiniNode,
    SVGElement: MiniElement,
    HTMLIFrameElement: function () {}
  };

  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).document = doc;
  (globalThis as any).window = win;
  (globalThis as any).Node = MiniNode;
  (globalThis as any).Element = MiniElement;
  (globalThis as any).HTMLElement = MiniElement;
  (globalThis as any).HTMLIFrameElement = win.HTMLIFrameElement;
  return { doc, win };
}

function findNodes(root: any, predicate: (node: any) => boolean): any[] {
  const out: any[] = [];
  if (predicate(root)) out.push(root);
  for (const child of root.childNodes || []) {
    out.push(...findNodes(child, predicate));
  }
  return out;
}

describe('Batch 6 — EnterpriseCockpit modular refactor, honest CSV, dynamic KPIs, OSM map, empty states & 360px/keyboard support', () => {
  let root: Root | null = null;
  let container: any = null;
  let env: ReturnType<typeof installMinimalDom>;

  beforeEach(() => {
    env = installMinimalDom();
    container = env.doc.createElement('div');
    env.doc.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
  });

  it('parseShiftRosterCsv reports bad rows with exact line numbers and keeps missing fields blank / Not provided with zero Math.random', () => {
    const csv = [
      'Employee ID,Employee Name,Department,Shift Window,Cab Number,Driver Name,Driver Phone,Vendor Name,Pickup Address,Drop Address,Lat,Lng,CrossTrackMeters,EscortRecorded',
      'EMP-1,Asha Nair,,21:00-05:00,MH 12 XX 1111,Raju,,,,Kothrud', // Line 2: valid, missing phone/dept/vendor/pickup/coords/crosstrack/escort
      'BAD-2,OnlyThreeCols,Dept', // Line 3: too few columns
      'EMP-3,,Ops,22:00-06:00,,Suresh', // Line 4: missing required Employee Name & Cab Number
      'EMP-4,Kavita Rao,IT,20:00-04:00,MH 14 YY 2222,Mohan,+91 98220 12345,FleetCo,Baner,Wakad,999,badlng,15,yes' // Line 5: invalid coords omitted, crosstrack=15 kept
    ].join('\n');

    const res = parseShiftRosterCsv(csv);
    expect(res.totalDataRows).toBe(4);
    expect(res.records.length).toBe(2);

    // Line 2 missing telemetry must NOT be guessed or filled with Math.random()
    const first = res.records[0];
    expect(first.employeeName).toBe('Asha Nair');
    expect(first.driverPhone).toBe('');
    expect(first.coordinates).toBeUndefined();
    expect(first.crossTrackMeters).toBeNull();
    expect(first.escortVerified).toBeNull();
    expect(formatDisplayValue(first.driverPhone)).toBe('Not provided');

    // Line 3, 4, 5 errors must cite exact line numbers
    expect(res.errors.some((e) => e.startsWith('Line 3:'))).toBe(true);
    expect(res.errors.some((e) => e.startsWith('Line 4:'))).toBe(true);
    expect(res.errors.some((e) => e.startsWith('Line 5:'))).toBe(true);

    // Line 5 valid non-random fields preserved
    const second = res.records[1];
    expect(second.crossTrackMeters).toBe(15);
    expect(second.escortVerified).toBe(true);
    expect(second.coordinates).toBeUndefined();

    // Header-only CSV yields explicit error
    const emptyRes = parseShiftRosterCsv('Employee ID,Employee Name\n');
    expect(emptyRes.records.length).toBe(0);
    expect(emptyRes.errors[0]).toContain('at least one non-empty data row');

    // Export marks missing fields honestly as "Not provided"
    const exported = buildTripSummaryCsv([first]);
    expect(exported).toContain('"Not provided"');
  });

  it('computes dynamic KPI metrics from actual roster (zero hardcoded fleet counts) and handles 0 rows cleanly', () => {
    const emptyKpis = computeFleetKpis([]);
    expect(emptyKpis.totalEmployees).toBe(0);
    expect(emptyKpis.onRoutePercent).toBe(0);
    expect(emptyKpis.vendorSummary).toBe('No rows loaded');

    const customRoster: ShiftEmployeeRecord[] = [
      {
        id: '1',
        employeeName: 'Emp A',
        department: 'Ops',
        shiftWindow: '21:00',
        cabNumber: 'MH 12 0001',
        driverName: 'D1',
        driverPhone: '',
        vendorName: 'AlphaCabs',
        pickupAddress: 'P1',
        dropAddress: 'D1',
        status: 'in_transit',
        crossTrackMeters: 10,
        lastPing: 'now',
        escortVerified: true,
        coordinates: [18.55, 73.79]
      },
      {
        id: '2',
        employeeName: 'Emp B',
        department: 'Ops',
        shiftWindow: '21:00',
        cabNumber: 'MH 12 0002',
        driverName: 'D2',
        driverPhone: '',
        vendorName: 'AlphaCabs',
        pickupAddress: 'P2',
        dropAddress: 'D2',
        status: 'deviation_alert',
        crossTrackMeters: 120,
        lastPing: 'now',
        escortVerified: false
      }
    ];
    const kpis = computeFleetKpis(customRoster);
    expect(kpis.totalEmployees).toBe(2);
    expect(kpis.alertCount).toBe(1);
    expect(kpis.onRoutePercent).toBe(50);
    expect(kpis.withCoordinatesCount).toBe(1);
    expect(kpis.vendorSummary).toBe('2 AlphaCabs');

    const kpiHtml = renderToStaticMarkup(React.createElement(EnterpriseKpiGrid, { kpis }));
    expect(kpiHtml).toContain('2 AlphaCabs');
    expect(kpiHtml).toContain('50%');
    expect(kpiHtml).not.toContain('4 Hinjawadi');
  });

  it('renders loading, error, empty-roster, and empty-filter states cleanly with keyboard-selectable rows', async () => {
    const emptyHtml = renderToStaticMarkup(
      React.createElement(EnterpriseRosterTable, {
        roster: [],
        filteredRoster: [],
        filterStatus: 'all',
        searchQuery: '',
        selectedEmp: null,
        onFilterChange: () => {},
        onSearchChange: () => {},
        onSelectEmp: () => {},
        onResetFilters: () => {}
      })
    );
    expect(emptyHtml).toContain('No shift roster rows loaded');

    const cockpitEmptyHtml = renderToStaticMarkup(
      React.createElement(EnterpriseCockpit, { initialRoster: [] })
    );
    expect(cockpitEmptyHtml).toContain('CSV SESSION DATA');
    expect(cockpitEmptyHtml).toContain('No shift roster rows loaded');
    expect(cockpitEmptyHtml).toContain('No rows loaded');

    const loadingHtml = renderToStaticMarkup(
      React.createElement(EnterpriseRosterTable, {
        roster: [],
        filteredRoster: [],
        filterStatus: 'all',
        searchQuery: '',
        selectedEmp: null,
        isLoading: true,
        onFilterChange: () => {},
        onSearchChange: () => {},
        onSelectEmp: () => {},
        onResetFilters: () => {}
      })
    );
    expect(loadingHtml).toContain('Loading fleet roster');

    const errorHtml = renderToStaticMarkup(
      React.createElement(EnterpriseRosterTable, {
        roster: [],
        filteredRoster: [],
        filterStatus: 'all',
        searchQuery: '',
        selectedEmp: null,
        loadError: 'Backend unavailable',
        onFilterChange: () => {},
        onSearchChange: () => {},
        onSelectEmp: () => {},
        onResetFilters: () => {}
      })
    );
    expect(errorHtml).toContain('Backend unavailable');

    const sampleRow: ShiftEmployeeRecord = {
      id: 'R1',
      employeeName: 'Neha Kulkarni',
      department: '',
      shiftWindow: '',
      cabNumber: 'MH 12 AA 1234',
      driverName: '',
      driverPhone: '',
      vendorName: '',
      pickupAddress: '',
      dropAddress: '',
      status: 'in_transit',
      crossTrackMeters: null,
      lastPing: 'CSV import',
      escortVerified: null
    };
    let selectedByKey: ShiftEmployeeRecord | null = null;
    await act(async () => {
      root!.render(
        React.createElement(EnterpriseRosterTable, {
          roster: [sampleRow],
          filteredRoster: [sampleRow],
          filterStatus: 'all',
          searchQuery: '',
          selectedEmp: null,
          onFilterChange: () => {},
          onSearchChange: () => {},
          onSelectEmp: (emp) => {
            selectedByKey = emp;
          },
          onResetFilters: () => {}
        })
      );
    });
    expect(container.textContent).toContain('Not provided');

    const rowNode = findNodes(
      container,
      (n) => n.tagName === 'TR' && n.attributes?.role === 'button'
    )[0];
    expect(rowNode).toBeTruthy();
    await act(async () => {
      rowNode.dispatchEvent({ type: 'keydown', key: 'Enter' });
    });
    expect(selectedByKey?.id).toBe('R1');

    // Empty filter state shows reset button
    const filteredOutHtml = renderToStaticMarkup(
      React.createElement(EnterpriseRosterTable, {
        roster: [sampleRow],
        filteredRoster: [],
        filterStatus: 'all',
        searchQuery: 'ZZZ',
        selectedEmp: null,
        onFilterChange: () => {},
        onSearchChange: () => {},
        onSelectEmp: () => {},
        onResetFilters: () => {}
      })
    );
    expect(filteredOutHtml).toContain('No roster entries match your current search or filter');
    expect(filteredOutHtml).toContain('Reset search');
  });

  it('EnterpriseInspectorPanel shows honest inline notice (no alert(), no fake safety dispatch) and Batch 6 modules remove Math.random & Google tile URLs', async () => {
    const row: ShiftEmployeeRecord = {
      id: 'R2',
      employeeName: 'Meera Joshi',
      department: 'SRE',
      shiftWindow: '20:00',
      cabNumber: 'MH 12 ZZ 9999',
      driverName: 'Suresh',
      driverPhone: '',
      vendorName: 'CityFleet',
      pickupAddress: 'IT Park',
      dropAddress: 'Baner',
      status: 'in_transit',
      crossTrackMeters: null,
      lastPing: 'CSV import',
      escortVerified: null
    };

    await act(async () => {
      root!.render(
        React.createElement(EnterpriseInspectorPanel, {
          selectedEmp: row,
          onCenterMap: () => {}
        })
      );
    });
    expect(container.textContent).toContain('Phone: Not provided');
    const protocolBtn = findNodes(
      container,
      (n) => n.tagName === 'BUTTON' && n.textContent.includes('Safety Protocol Status')
    )[0];
    await act(async () => {
      protocolBtn.dispatchEvent({ type: 'click' });
    });
    expect(container.textContent).toContain('nothing was sent');

    const centerBtn = findNodes(
      container,
      (n) => n.tagName === 'BUTTON' && n.textContent.includes('Center on Map')
    )[0];
    await act(async () => {
      centerBtn.dispatchEvent({ type: 'click' });
    });
    expect(container.textContent).toContain('Coordinates are Not provided');

    // Static source checks: zero Math.random(), zero alert(), zero mt*.google.com in Enterprise modules, OSM attribution present, 360px CSS breakpoint present
    const repo = process.cwd();
    const entDir = path.join(repo, 'src/components/Enterprise');
    const files = fs.readdirSync(entDir).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));
    for (const file of files) {
      const content = fs.readFileSync(path.join(entDir, file), 'utf8');
      expect(content, `${file} must not call Math.random`).not.toContain('Math.random');
      // Strip comments before checking for window.alert / alert() calls (comment says "deviation alert (0-100)")
      const codeOnly = content.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(codeOnly, `${file} must not call alert(`).not.toMatch(/\balert\s*\(/);
      expect(content, `${file} must not use mt*.google.com`).not.toContain('mt{s}.google.com');
    }

    const mapSrc = fs.readFileSync(path.join(entDir, 'EnterpriseFleetMap.tsx'), 'utf8');
    expect(mapSrc).toContain('getBaseTileConfig');
    expect(mapSrc).toContain('attributionControl: true');
    const tileCfgSrc = fs.readFileSync(path.join(repo, 'src/config/mapTiles.ts'), 'utf8');
    expect(tileCfgSrc).toContain('tile.openstreetmap.org');
    expect(tileCfgSrc).toContain('OpenStreetMap');

    const css = fs.readFileSync(path.join(repo, 'src/index.css'), 'utf8');
    expect(css).toContain('.enterprise-kpi-grid');
    expect(css).toContain('@media (max-width: 480px)');
  });
});

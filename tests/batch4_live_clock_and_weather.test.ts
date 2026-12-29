import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LiveDeviceClock, formatDeviceClockTime } from '../src/components/Common/LiveDeviceClock';
import { NocturnalWeatherCard } from '../src/components/Commuter/NocturnalWeatherCard';
import { NearestPoliceCard } from '../src/components/Sidebar/NearestPoliceCard';
import {
  fetchLiveIndiaWeather,
  resetWeatherCacheForTests,
  WEATHER_REFRESH_INTERVAL_MS
} from '../src/services/weatherService';
import { watchUserLiveLocation } from '../src/services/geocodingService';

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
  doc.visibilityState = 'visible';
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
    dispatchWindowEvent: (t: string) => {
      for (const cb of [...(windowListeners[t] || [])]) {
        cb({ type: t });
      }
    },
    getListenerCount: (t: string) => (windowListeners[t] || []).length,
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

function makeOpenMeteoResponse(tempC: number, visM = 12400) {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({
      current: {
        temperature_2m: tempC,
        apparent_temperature: tempC - 1,
        relative_humidity_2m: 62,
        precipitation: 0,
        weather_code: 1,
        wind_speed_10m: 9
      },
      hourly: { visibility: [visM] },
      daily: { moon_phase: [0.25] }
    })
  } as any;
}

describe('Batch 4 — Ticking clock, 10m/>500m/foreground weather, offline honesty & cleanup', () => {
  let root: Root | null = null;
  let container: any = null;
  let env: ReturnType<typeof installMinimalDom>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-29T22:15:00+05:30'));
    resetWeatherCacheForTests();
    env = installMinimalDom();
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear()
    };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: true, geolocation: undefined }
    });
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
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('LiveDeviceClock ticks every second using device time and cleans up interval on unmount', async () => {
    const clearSpy = vi.spyOn(globalThis, 'clearInterval');

    await act(async () => {
      root!.render(React.createElement(LiveDeviceClock, { compact: true }));
    });
    const t0 = formatDeviceClockTime(new Date());
    expect(container.textContent).toContain(t0);

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    const t3 = formatDeviceClockTime(new Date());
    expect(t3).not.toBe(t0);
    expect(container.textContent).toContain(t3);

    await act(async () => {
      root!.unmount();
      root = null;
    });
    expect(clearSpy).toHaveBeenCalled();
  });

  it('Weather service prevents overlapping requests, handles HTTP 429 Retry-After backoff, and never fabricates numbers offline', async () => {
    let resolveFirst!: (val: any) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise((res) => {
          resolveFirst = res;
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    // Concurrent calls for same location coalesce into 1 network request
    const p1 = fetchLiveIndiaWeather([18.559, 73.7868]);
    const p2 = fetchLiveIndiaWeather([18.559, 73.7868]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFirst({
      ok: false,
      status: 429,
      headers: new Headers({ 'Retry-After': '120' })
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.isStale).toBe(true);
    expect(r1.isLive).toBe(false);
    expect(r2.isLive).toBe(false);

    // Respects Retry-After backoff: immediate retry does NOT hit fetch
    const blockedRetry = await fetchLiveIndiaWeather([18.559, 73.7868], { force: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(blockedRetry.errorReason).toContain('Rate limited');

    // After cooldown + online success, returns real values; subsequent failure marks cached real values as old
    vi.advanceTimersByTime(125_000);
    vi.stubGlobal('fetch', vi.fn(async () => makeOpenMeteoResponse(26, 11000)));
    const okRes = await fetchLiveIndiaWeather([18.559, 73.7868]);
    expect(okRes.tempCelsius).toBe(26);
    expect(okRes.visibilityKm).toBe(11);
    expect(okRes.isLive).toBe(true);
    expect(okRes.isStale).toBe(false);
    expect(okRes.lastUpdated).toBeTruthy();

    // Subsequent failure after 10 minutes keeps cached 26°C marked OLD (isStale=true), never fabricates 21/24/8.5
    vi.advanceTimersByTime(WEATHER_REFRESH_INTERVAL_MS + 1000);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, headers: new Headers() } as any)));
    const oldRes = await fetchLiveIndiaWeather([18.559, 73.7868]);
    expect(oldRes.tempCelsius).toBe(26);
    expect(oldRes.isLive).toBe(false);
    expect(oldRes.isStale).toBe(true);
    expect(oldRes.lastUpdated).toBe(okRes.lastUpdated);
  });

  it('NocturnalWeatherCard refreshes every 10 minutes, after >500m movement, and on foreground return, marks offline/stale honestly, and cleans up timers/listeners', async () => {
    let callCount = 0;
    const fetchMock = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) return makeOpenMeteoResponse(24, 9000);
      if (callCount === 2) return makeOpenMeteoResponse(25, 10000);
      if (callCount === 3) return makeOpenMeteoResponse(27, 12000);
      if (callCount === 4) return { ok: false, status: 500, headers: new Headers() } as any;
      return makeOpenMeteoResponse(23, 8000);
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1. Initial mount fetch
    await act(async () => {
      root!.render(
        React.createElement(NocturnalWeatherCard, {
          compact: false,
          currentCoordinates: [18.559, 73.7868]
        })
      );
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('24°C');
    // Expand the card to verify "Last updated" label renders
    const findFirstBtn = (node: any): any => {
      if (node.tagName === 'BUTTON') return node;
      for (const ch of node.childNodes || []) {
        const found = findFirstBtn(ch);
        if (found) return found;
      }
      return null;
    };
    const triggerBtn = findFirstBtn(container);
    expect(triggerBtn).toBeTruthy();
    await act(async () => {
      triggerBtn.dispatchEvent({ type: 'click' });
    });
    expect(container.textContent).toContain('Last updated');

    // 2. Movement <= 500m (~150m north) -> NO extra fetch
    await act(async () => {
      root!.render(
        React.createElement(NocturnalWeatherCard, {
          compact: false,
          currentCoordinates: [18.5603, 73.7868]
        })
      );
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 3. Movement > 500m (~1.1km north) -> refreshes weather
    await act(async () => {
      root!.render(
        React.createElement(NocturnalWeatherCard, {
          compact: false,
          currentCoordinates: [18.569, 73.7868]
        })
      );
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('25°C');

    // 4. Advance 10 minutes -> periodic refresh fires
    await act(async () => {
      vi.advanceTimersByTime(WEATHER_REFRESH_INTERVAL_MS);
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(container.textContent).toContain('27°C');

    // 5. Return to foreground (visibilitychange -> visible) after gap -> refreshes, and on HTTP 500 marks 27°C as Old data
    vi.advanceTimersByTime(2000);
    await act(async () => {
      env.doc.visibilityState = 'visible';
      env.doc.dispatchEvent({ type: 'visibilitychange' });
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(container.textContent).toContain('27°C');
    expect(container.textContent).toContain('Old data');

    // 6. Unmount cleans up all window/document listeners and timers
    expect(env.win.getListenerCount('focus')).toBeGreaterThan(0);
    expect(env.win.getListenerCount('online')).toBeGreaterThan(0);
    expect(env.win.getListenerCount('offline')).toBeGreaterThan(0);

    await act(async () => {
      root!.unmount();
      root = null;
    });
    expect(env.win.getListenerCount('focus')).toBe(0);
    expect(env.win.getListenerCount('online')).toBe(0);
    expect(env.win.getListenerCount('offline')).toBe(0);
    expect((env.doc.listeners['visibilitychange'] || []).length).toBe(0);
  });

  it('Recomputes nearest police, hospitals & shelters only after moving > 500m and cleans up GPS watchers', async () => {
    const backendUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        backendUrls.push(url);
        if (url.includes('/api/safe-havens')) {
          return { ok: true, status: 200, json: async () => ({ havens: [] }) } as any;
        }
        return { ok: true, status: 200, json: async () => ({ elements: [] }) } as any;
      })
    );

    await act(async () => {
      root!.render(
        React.createElement(NearestPoliceCard, {
          currentCoordinates: [18.559, 73.7868],
          onRerouteToPolice: () => {},
          isGpsDenied: false
        })
      );
      await Promise.resolve();
    });
    const afterInitialCount = backendUrls.length;
    expect(afterInitialCount).toBeGreaterThanOrEqual(1);

    // Move ~200m (<= 500m) -> does NOT trigger new shelter fetch / nearest recompute
    await act(async () => {
      root!.render(
        React.createElement(NearestPoliceCard, {
          currentCoordinates: [18.5608, 73.7868],
          onRerouteToPolice: () => {},
          isGpsDenied: false
        })
      );
      await Promise.resolve();
    });
    expect(backendUrls.length).toBe(afterInitialCount);

    // Move > 500m (~3.5 km to Shivajinagar) -> DOES trigger recompute & refresh at new position
    await act(async () => {
      root!.render(
        React.createElement(NearestPoliceCard, {
          currentCoordinates: [18.5308, 73.8475],
          onRerouteToPolice: () => {},
          isGpsDenied: false
        })
      );
      await Promise.resolve();
    });
    expect(backendUrls.length).toBeGreaterThan(afterInitialCount);
    expect(container.textContent).toContain('Shivajinagar Police Station');

    // Verify watchUserLiveLocation cleans up clearWatch cleanly and ignores late callbacks after dispose
    const clearWatchSpy = vi.fn();
    let capturedErrorCb: ((err: any) => void) | null = null;
    const watchPositionSpy = vi.fn((_succ: any, errCb: any) => {
      capturedErrorCb = errCb;
      return 42;
    });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        onLine: true,
        geolocation: { watchPosition: watchPositionSpy, clearWatch: clearWatchSpy }
      }
    });

    const stopGps = watchUserLiveLocation(() => {});
    expect(watchPositionSpy).toHaveBeenCalledTimes(1);
    stopGps();
    expect(clearWatchSpy).toHaveBeenCalledWith(42);
    // Late timeout callback after stop must NOT restart watchPosition
    capturedErrorCb?.({ code: 3, message: 'timeout' });
    expect(watchPositionSpy).toHaveBeenCalledTimes(1);
  });
});

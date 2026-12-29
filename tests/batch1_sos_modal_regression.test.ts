import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EmergencySosModal } from '../src/components/Emergency/EmergencySosModal';
import { ErrorBoundary } from '../src/components/Common/ErrorBoundary';
import { AuthProvider } from '../src/context/AuthContext';
import { sirenService } from '../src/services/sirenService';
import { strobeService } from '../src/services/strobeService';

/**
 * Minimal DOM shim so React 19 createRoot + act() executes real hook lifecycles,
 * event handlers, ErrorBoundary catches, and re-renders without external jsdom.
 */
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

  const memStorage = new Map<string, string>();
  const localStorageMock = {
    getItem: (k: string) => (memStorage.has(k) ? memStorage.get(k)! : null),
    setItem: (k: string, v: string) => memStorage.set(k, String(v)),
    removeItem: (k: string) => memStorage.delete(k),
    clear: () => memStorage.clear()
  };

  const win: any = {
    document: doc,
    location: { href: 'http://localhost:5175/', pathname: '/', search: '' },
    navigator: (globalThis as any).navigator,
    localStorage: localStorageMock,
    addEventListener: (type: string, cb: (e: any) => void) => {
      (windowListeners[type] ||= []).push(cb);
    },
    removeEventListener: (type: string, cb: (e: any) => void) => {
      windowListeners[type] = (windowListeners[type] || []).filter((f) => f !== cb);
    },
    dispatchEvent: (evt: any) => {
      for (const cb of [...(windowListeners[evt.type] || [])]) cb(evt);
    },
    HTMLIFrameElement: function () {}
  };

  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).window = win;
  (globalThis as any).document = doc;
  (globalThis as any).localStorage = localStorageMock;
  (globalThis as any).Node = MiniNode;
  (globalThis as any).Element = MiniElement;
  (globalThis as any).HTMLElement = MiniElement;

  return { doc, win };
}

function findNodes(root: any, predicate: (node: any) => boolean): any[] {
  const matches: any[] = [];
  if (predicate(root)) matches.push(root);
  for (const child of root.childNodes || []) {
    matches.push(...findNodes(child, predicate));
  }
  return matches;
}

describe('Batch 1 — EmergencySosModal Hooks, ErrorBoundary & Controls Regression', () => {
  let root: Root | null = null;
  let container: any = null;
  const origWindow = (globalThis as any).window;
  const origDocument = (globalThis as any).document;
  const origLocalStorage = (globalThis as any).localStorage;
  const origNavigator = (globalThis as any).navigator;

  beforeEach(() => {
    const { doc } = installMinimalDom();
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).document = origDocument;
    (globalThis as any).localStorage = origLocalStorage;
    Object.defineProperty(globalThis, 'navigator', { value: origNavigator, configurable: true });
  });

  function setGeolocationMock(impl: (ok: (pos: any) => void, err: (e: any) => void) => void) {
    const nav = {
      userAgent: 'Vitest',
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
      geolocation: { getCurrentPosition: vi.fn(impl) }
    };
    Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
    (globalThis as any).window.navigator = nav;
    return nav;
  }

  function renderSosTree(isOpen: boolean, onClose: () => void) {
    return React.createElement(
      AuthProvider,
      null,
      React.createElement(
        ErrorBoundary,
        { fallbackTitle: 'Emergency SOS Error', emergencyFallback: true, onClose },
        React.createElement(EmergencySosModal, { isOpen, onClose })
      )
    );
  }

  it('opens, closes, and reopens without Rules of Hooks errors across GPS allowed and denied', async () => {
    let allowGps = true;
    const nav = setGeolocationMock((ok, err) => {
      if (allowGps) {
        ok({
          coords: { latitude: 18.56001, longitude: 73.79002, accuracy: 12 },
          timestamp: 1735400000000
        });
      } else {
        err({ code: 1, message: 'User denied Geolocation' });
      }
    });

    const onClose = vi.fn();

    // 1. Render initially closed
    await act(async () => {
      root!.render(renderSosTree(false, onClose));
    });
    expect(container.textContent).toBe('');

    // 2. Open with GPS allowed (previously threw "Rendered more hooks than during the previous render")
    await act(async () => {
      root!.render(renderSosTree(true, onClose));
    });
    expect(container.textContent).toContain('EMERGENCY SOS COCKPIT');
    expect(container.textContent).toContain('18.56001, 73.79002');
    expect(container.textContent).toContain('±12m');
    expect(nav.geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);

    // 3. Close
    await act(async () => {
      root!.render(renderSosTree(false, onClose));
    });
    expect(container.textContent).toBe('');

    // 4. Reopen with GPS denied — must show location unavailable, never stale GPS
    allowGps = false;
    await act(async () => {
      root!.render(renderSosTree(true, onClose));
    });
    expect(container.textContent).toContain('EMERGENCY SOS COCKPIT');
    expect(container.textContent).toContain('location unavailable');
    expect(container.textContent).not.toContain('18.56001, 73.79002');
    expect(nav.geolocation.getCurrentPosition).toHaveBeenCalledTimes(2);
  });

  it('toggles siren, strobe, and dialing, and stops deterrents when closed', async () => {
    setGeolocationMock((_ok, err) => err({ code: 1, message: 'Denied' }));
    const startSirenSpy = vi.spyOn(sirenService, 'startSiren').mockImplementation(() => {});
    const stopSirenSpy = vi.spyOn(sirenService, 'stopSiren').mockImplementation(() => {});
    const startStrobeSpy = vi.spyOn(strobeService, 'startStrobe').mockResolvedValue(false);
    const stopStrobeSpy = vi.spyOn(strobeService, 'stopStrobe').mockImplementation(() => {});

    let isOpen = true;
    const closeModal = () => {
      isOpen = false;
    };

    await act(async () => {
      root!.render(renderSosTree(isOpen, closeModal));
    });

    // Activate Siren
    const sirenBtn = findNodes(container, (n) => n.tagName === 'BUTTON' && n.textContent.includes('Acoustic Siren'))[0];
    expect(sirenBtn).toBeTruthy();
    await act(async () => {
      sirenBtn.dispatchEvent({ type: 'click' });
    });
    expect(startSirenSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Stop Siren');

    // Activate Strobe
    const strobeBtn = findNodes(container, (n) => n.tagName === 'BUTTON' && n.textContent.includes('Strobe Beacon') && !n.textContent.includes('Max Deterrent'))[0];
    expect(strobeBtn).toBeTruthy();
    await act(async () => {
      strobeBtn.dispatchEvent({ type: 'click' });
    });
    expect(startStrobeSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Stop Strobe');

    // Dial 112 Police (verify native banner tel:112 link AND click the interactive dial handler link)
    const all112Links = findNodes(container, (n) => n.tagName === 'A' && n.getAttribute('href') === 'tel:112');
    expect(all112Links.length).toBeGreaterThanOrEqual(2);
    const dial112Link = all112Links.find((n) => n.textContent.includes('Call Guardian') || n.textContent.includes('Police (112)')) || all112Links[1];
    expect(dial112Link).toBeTruthy();
    await act(async () => {
      dial112Link.dispatchEvent({ type: 'click' });
    });
    expect((globalThis as any).window.location.href).toBe('tel:112');
    expect(container.textContent).toContain('Dialing');

    // Close modal via Close button — stops siren and strobe
    const closeBtn = findNodes(container, (n) => n.tagName === 'BUTTON' && n.getAttribute('title') === 'Close')[0];
    expect(closeBtn).toBeTruthy();
    await act(async () => {
      closeBtn.dispatchEvent({ type: 'click' });
    });
    expect(isOpen).toBe(false);
    expect(stopSirenSpy).toHaveBeenCalled();
    expect(stopStrobeSpy).toHaveBeenCalled();
  });

  it('ErrorBoundary shows a working tel:112 fallback link if SOS modal throws', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onClose = vi.fn();

    const BrokenSos: React.FC = () => {
      throw new Error('Simulated SOS render crash');
    };

    await act(async () => {
      root!.render(
        React.createElement(
          ErrorBoundary,
          {
            fallback: React.createElement(
              'div',
              null,
              React.createElement('span', null, 'Emergency SOS Error'),
              React.createElement('a', { href: 'tel:112' }, 'Call 112 (Emergency)'),
              React.createElement('button', { type: 'button', onClick: onClose }, 'Close')
            )
          },
          React.createElement(BrokenSos)
        )
      );
    });

    expect(consoleSpy).toHaveBeenCalled();
    expect(container.textContent).toContain('Emergency SOS Error');
    const telLinks = findNodes(container, (n) => n.tagName === 'A' && n.getAttribute('href') === 'tel:112');
    expect(telLinks.length).toBeGreaterThanOrEqual(1);

    const closeBtn = findNodes(container, (n) => n.tagName === 'BUTTON' && n.textContent.trim() === 'Close')[0];
    expect(closeBtn).toBeTruthy();
    await act(async () => {
      closeBtn.dispatchEvent({ type: 'click' });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

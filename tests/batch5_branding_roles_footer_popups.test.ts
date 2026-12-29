import fs from 'fs';
import path from 'path';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Footer } from '../src/components/Common/Footer';
import { Header } from '../src/components/Common/Header';
import { PrivacyPolicyModal } from '../src/components/Legal/PrivacyPolicyModal';
import { ComplianceCertificateModal } from '../src/components/Enterprise/ComplianceCertificateModal';
import { AuthProvider } from '../src/context/AuthContext';
import { getTranslation } from '../src/services/localizationService';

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
    contains(target: any): boolean {
      if (target === this) return true;
      for (const c of this.childNodes) {
        if ((c as any).contains?.(target)) return true;
      }
      return false;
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
      for (const cb of [...(windowListeners[evt.type] || [])]) {
        cb(evt);
      }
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

describe('Batch 5 — SurakshitPath branding, Civic Admin label, and DPDPA/SDG popups', () => {
  let root: Root | null = null;
  let container: any = null;
  let env: ReturnType<typeof installMinimalDom>;

  beforeEach(() => {
    env = installMinimalDom();
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear()
    };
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

  it('uses SurakshitPath brand in metadata, Android app name, Header and localization while keeping appId/package unchanged', () => {
    const repo = process.cwd();
    const indexHtml = fs.readFileSync(path.join(repo, 'index.html'), 'utf8');
    expect(indexHtml).toContain('<title>SurakshitPath');
    expect(indexHtml).not.toContain('content="Lantern');

    const capConfig = fs.readFileSync(path.join(repo, 'capacitor.config.ts'), 'utf8');
    expect(capConfig).toContain("appName: 'SurakshitPath'");
    expect(capConfig).toContain("appId: 'in.lantern.app'");

    const stringsXml = fs.readFileSync(
      path.join(repo, 'android/app/src/main/res/values/strings.xml'),
      'utf8'
    );
    expect(stringsXml).toContain('<string name="app_name">SurakshitPath</string>');
    expect(stringsXml).toContain('<string name="package_name">in.lantern.app</string>');

    const bgJava = fs.readFileSync(
      path.join(repo, 'android/app/src/main/java/in/lantern/app/BackgroundWatchdogService.java'),
      'utf8'
    );
    expect(bgJava).toContain('package in.lantern.app;');
    expect(bgJava).toContain('SurakshitPath Active Shield');

    expect(getTranslation('en').appName).toBe('SurakshitPath');
    expect(getTranslation('mr').appName).toContain('SurakshitPath');
    expect(getTranslation('hi').appName).toContain('SurakshitPath');
    expect(getTranslation('en').roleAdmin).toBe('Civic Admin');
    expect(getTranslation('mr').roleAdmin).toContain('Civic Admin');
    expect(getTranslation('hi').roleAdmin).toContain('Civic Admin');
  });

  it('Header renders SurakshitPath brand name instead of Lantern', async () => {
    await act(async () => {
      root!.render(
        React.createElement(
          AuthProvider,
          null,
          React.createElement(Header, {
            currentLanguage: 'en',
            onSelectLanguage: () => {},
            theme: 'dark',
            onToggleTheme: () => {}
          })
        )
      );
    });
    expect(container.textContent).toContain('SurakshitPath');
    expect(container.textContent).not.toContain('Lantern');
  });

  it('Footer DPDPA 2023 and SDG 5 & 11 popups open cleanly, describe real behavior honestly, and close on button, Escape, and outside click', async () => {
    const noop = () => {};
    await act(async () => {
      root!.render(
        React.createElement(Footer, {
          onOpenPrivacy: noop,
          onOpenTerms: noop,
          onOpenCookies: noop,
          onOpenA11y: noop,
          onOpenAbout: noop,
          onOpenContact: noop,
          originName: 'Baner',
          destinationName: 'Shivajinagar'
        })
      );
    });

    const dpdpaBtn = findNodes(
      container,
      (n) => n.tagName === 'BUTTON' && n.textContent.includes('DPDPA 2023')
    )[0];
    const sdgBtn = findNodes(
      container,
      (n) => n.tagName === 'BUTTON' && n.textContent.includes('SDG 5')
    )[0];
    expect(dpdpaBtn).toBeTruthy();
    expect(sdgBtn).toBeTruthy();

    // 1. Open DPDPA 2023 popup and verify factual copy + no certification claim -> close via Escape
    await act(async () => {
      dpdpaBtn.dispatchEvent({ type: 'click' });
    });
    expect(findNodes(container, (n) => n.attributes?.role === 'dialog').length).toBe(1);
    expect(container.textContent).toContain('has not undergone a formal DPDPA compliance audit or certification');
    expect(container.textContent).toContain('navigator.geolocation');
    expect(container.textContent).toContain('surakshit_last_gps');

    await act(async () => {
      env.win.dispatchEvent({ type: 'keydown', key: 'Escape' });
    });
    expect(findNodes(container, (n) => n.attributes?.role === 'dialog').length).toBe(0);

    // 2. Open SDG 5 & 11 popup -> close via outside mousedown
    await act(async () => {
      sdgBtn.dispatchEvent({ type: 'click' });
    });
    expect(findNodes(container, (n) => n.attributes?.role === 'dialog').length).toBe(1);
    expect(container.textContent).toContain('SDG 5');
    expect(container.textContent).toContain('SDG 11');
    expect(container.textContent).toContain('not third-party UN endorsement or certification');

    await act(async () => {
      env.doc.dispatchEvent({ type: 'mousedown', target: env.doc.body });
    });
    expect(findNodes(container, (n) => n.attributes?.role === 'dialog').length).toBe(0);

    // 3. Open again -> close via Close button
    await act(async () => {
      dpdpaBtn.dispatchEvent({ type: 'click' });
    });
    const closeBtn = findNodes(
      container,
      (n) => n.tagName === 'BUTTON' && n.attributes?.['aria-label'] === 'Close popup'
    )[0];
    expect(closeBtn).toBeTruthy();
    await act(async () => {
      closeBtn.dispatchEvent({ type: 'click' });
    });
    expect(findNodes(container, (n) => n.attributes?.role === 'dialog').length).toBe(0);
  });

  it('Batch 5b: PrivacyPolicyModal, ComplianceCertificateModal, EnterpriseCockpit, and README omit forbidden compliance/ntfy/Angela claims', () => {
    const repo = process.cwd();
    const readme = fs.readFileSync(path.join(repo, 'README.md'), 'utf8');
    expect(readme).toContain('# SurakshitPath');
    expect(readme).toContain('surakshit_local.db');
    expect(readme).toContain('in.lantern.app');
    expect(readme).not.toMatch(/ntfy|Ask for Angela/i);

    const enterpriseSrc = fs.readFileSync(
      path.join(repo, 'src/components/Enterprise/EnterpriseCockpit.tsx'),
      'utf8'
    );
    expect(enterpriseSrc).not.toMatch(/\b(Statutory|COMPLIANT|VERIFIED|LEGAL CERTIFICATE)\b/);
    expect(enterpriseSrc).toContain('Trip Summary');
    expect(enterpriseSrc).toContain('DEMO DATA');
  });

  it('Batch 5b: renders factual PrivacyPolicyModal and Trip Summary modal without Compliant/Verified/Statutory labels', async () => {
    await act(async () => {
      root!.render(React.createElement(PrivacyPolicyModal, { isOpen: true, onClose: () => {} }));
    });
    expect(container.textContent).not.toContain('Compliant');
    expect(container.textContent).not.toContain('Zero Track Retention');
    expect(container.textContent).not.toContain('@surakshitpath.org');
    expect(container.textContent).not.toContain('Data Protection Officer');
    expect(container.textContent).not.toContain('Pune Civic Innovation Cell');
    expect(container.textContent).toContain('navigator.geolocation');
    expect(container.textContent).toContain('No contact email is set up yet');

    const repo = process.cwd();
    for (const rel of [
      'src/components/Legal/PrivacyPolicyModal.tsx',
      'src/components/Pages/ContactUsModal.tsx',
      'src/components/Legal/AccessibilityStatementModal.tsx'
    ]) {
      const txt = fs.readFileSync(path.join(repo, rel), 'utf8');
      expect(txt, `${rel} must not contain @surakshitpath.org`).not.toContain('@surakshitpath.org');
    }

    await act(async () => {
      root!.render(
        React.createElement(ComplianceCertificateModal, {
          isOpen: true,
          onClose: () => {},
          totalEmployees: 4,
          complianceRate: 75,
          inTransitCount: 2,
          alertCount: 1,
          isDemoData: true
        })
      );
    });
    expect(container.textContent).toContain('NIGHT SHIFT FLEET TRIP SUMMARY');
    expect(container.textContent).toContain('not a legal or official compliance certificate');
    expect(container.textContent).toContain('DEMO DATA');
    expect(container.textContent).not.toMatch(/\b(Statutory|STATUTORY|COMPLIANT|VERIFIED)\b/);
  });
});

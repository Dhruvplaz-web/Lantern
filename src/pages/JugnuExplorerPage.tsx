import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AlertTriangle,
  Box,
  Eye,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  JUGNU_HONEST_LIMITS,
  JUGNU_PARTS,
  JUGNU_SHELL_DIMS,
  JUGNU_TOURS,
  type JugnuPartId,
} from '../data/jugnuParts';
import { JugnuSceneController } from '../components/Jugnu/JugnuScene';
import { KavachSosOverlay } from '../components/Emergency/KavachSosOverlay';
import { kavachSosController } from '../services/kavachSosController';
import '../components/Jugnu/jugnu.css';

interface HoverInfo {
  id: JugnuPartId;
  x: number;
  y: number;
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function canUseWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
  } catch {
    return false;
  }
}

export const JugnuExplorerPage: React.FC = () => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<JugnuSceneController | null>(null);

  const [webglFailed, setWebglFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(detectReducedMotion);
  const [isOpen, setIsOpen] = useState(false);
  const [explode, setExplode] = useState(0);
  const [xray, setXray] = useState(false);
  const [selectedId, setSelectedId] = useState<JugnuPartId | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [activeTour, setActiveTour] = useState<'mapping' | 'emergency' | null>(null);
  const [tourStepIdx, setTourStepIdx] = useState(0);

  const selectedPart = useMemo(
    () => JUGNU_PARTS.find(p => p.id === selectedId) ?? null,
    [selectedId]
  );

  const currentTourStep = activeTour ? JUGNU_TOURS[activeTour].steps[tourStepIdx] : null;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const host = viewportRef.current;
    if (!host) return;
    if (!canUseWebGL()) {
      setWebglFailed(true);
      return;
    }
    try {
      const ctrl = new JugnuSceneController(
        host,
        {
          onHoverPart: (id, clientX, clientY) => {
            if (!id || !viewportRef.current) {
              setHoverInfo(null);
              return;
            }
            const rect = viewportRef.current.getBoundingClientRect();
            setHoverInfo({ id, x: clientX - rect.left + 12, y: clientY - rect.top - 28 });
          },
          onSelectPart: (id) => {
            setSelectedId(id);
          },
        },
        reducedMotion
      );
      sceneRef.current = ctrl;
      return () => {
        ctrl.dispose();
        sceneRef.current = null;
      };
    } catch {
      setWebglFailed(true);
    }
  }, [reducedMotion]);

  useEffect(() => {
    sceneRef.current?.setState({
      isOpen,
      explode,
      xray,
      selectedId,
      flashAlertLed: Boolean(currentTourStep?.flashAlertLed),
      highlightSensor: Boolean(currentTourStep?.highlightSensor),
      pulseMotor: Boolean(currentTourStep?.pulseMotor),
      pulseSiren: Boolean(currentTourStep?.pulseSiren),
    });
  }, [isOpen, explode, xray, selectedId, currentTourStep]);

  const handleSelectPart = (id: JugnuPartId) => {
    setSelectedId(id);
    sceneRef.current?.focusPart(id);
  };

  const handleStartTour = (tour: 'mapping' | 'emergency') => {
    setActiveTour(tour);
    setTourStepIdx(0);
    setIsOpen(true);
    setExplode(0.35);
    const first = JUGNU_TOURS[tour].steps[0];
    setSelectedId(first.partId);
    sceneRef.current?.focusPart(first.partId);
  };

  const handleTourStep = (delta: number) => {
    if (!activeTour) return;
    const steps = JUGNU_TOURS[activeTour].steps;
    const nextIdx = (tourStepIdx + delta + steps.length) % steps.length;
    setTourStepIdx(nextIdx);
    const step = steps[nextIdx];
    setSelectedId(step.partId);
    sceneRef.current?.focusPart(step.partId);
  };

  const handleReset = () => {
    setIsOpen(false);
    setExplode(0);
    setXray(false);
    setSelectedId(null);
    setActiveTour(null);
    sceneRef.current?.resetView();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedId(null);
        setActiveTour(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const hoverName = hoverInfo ? JUGNU_PARTS.find(p => p.id === hoverInfo.id)?.name : null;

  return (
    <div className="jugnu-page" data-testid="jugnu-explorer-page">
      <header className="jugnu-header">
        <div className="jugnu-header-left">
          <a href="/" className="jugnu-back-link">
            <ArrowLeft size={16} aria-hidden="true" />
            Surakshit Path
          </a>
          <div style={{ minWidth: 0 }}>
            <h1 className="jugnu-title">Lantern Kavach / Jugnu — 3D Concept Explorer</h1>
            <p className="jugnu-subtitle">
              Option A shell: {JUGNU_SHELL_DIMS.length} × {JUGNU_SHELL_DIMS.width} × {JUGNU_SHELL_DIMS.height} mm ·{' '}
              {JUGNU_SHELL_DIMS.wall} mm walls (estimate)
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="jugnu-btn"
            data-testid="kavach-concept-simulate-panic"
            onClick={() => kavachSosController.triggerPanic('Simulated Kavach 2s panic hold (3D concept demo)')}
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.16)',
              borderColor: 'rgba(239, 68, 68, 0.5)',
              color: '#fecaca',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <ShieldAlert size={14} aria-hidden="true" />
            Demo: 2s Panic → 5s SOS
          </button>
          <span className="jugnu-concept-badge" data-testid="jugnu-concept-banner">
            <AlertTriangle size={14} aria-hidden="true" />
            Concept model, not a built device
          </span>
        </div>
      </header>

      <div className="jugnu-layout">
        <main className="jugnu-stage-col">
          {webglFailed ? (
            <div className="jugnu-fallback" data-testid="jugnu-webgl-fallback">
              <div className="jugnu-fallback-note">
                <strong>3D preview unavailable (WebGL failed or disabled).</strong> You can still explore every part, size, connection, and estimated cost using the accessible parts list below.
              </div>
              {selectedPart && (
                <section className="jugnu-card" style={{ position: 'static', maxWidth: 'none' }} aria-label="Selected part details">
                  <div className="jugnu-card-head">
                    <h2>{selectedPart.name}</h2>
                    <button type="button" className="jugnu-btn" onClick={() => setSelectedId(null)} aria-label="Close part details">
                      <X size={14} />
                    </button>
                  </div>
                  <p style={{ margin: 0, fontSize: 13 }}>{selectedPart.role}</p>
                  <dl>
                    <dt>Size</dt><dd>{selectedPart.sizeText}</dd>
                    <dt>Connects</dt><dd>{selectedPart.connection}</dd>
                    <dt>Est. cost</dt>
                    <dd>
                      {selectedPart.costEstimate}
                      {selectedPart.costSource && (
                        <>
                          {' · '}
                          <a className="jugnu-cost-link" href={selectedPart.costSource} target="_blank" rel="noreferrer">
                            Source ({selectedPart.costDate})
                          </a>
                        </>
                      )}
                    </dd>
                    <dt>Status</dt><dd>{selectedPart.status}</dd>
                  </dl>
                </section>
              )}
            </div>
          ) : (
            <div className="jugnu-stage-frame">
              <div className="jugnu-viewport" ref={viewportRef}>
                <div className="jugnu-overlay-note">
                  Drag to rotate · Scroll/pinch to zoom · Wires are illustrative, not a wiring diagram
                </div>

                {hoverName && hoverInfo && (
                  <div
                    className="jugnu-hover-pill"
                    style={{ left: Math.max(8, hoverInfo.x), top: Math.max(8, hoverInfo.y) }}
                    data-testid="jugnu-hover-label"
                  >
                    {hoverName}
                  </div>
                )}
              </div>

              {selectedPart && (
                <section className="jugnu-card" data-testid="jugnu-part-card" aria-label="Selected part details">
                  <div className="jugnu-card-head">
                    <h2>{selectedPart.name}</h2>
                    <button type="button" className="jugnu-btn" onClick={() => setSelectedId(null)} aria-label="Close part details">
                      <X size={14} />
                    </button>
                  </div>
                  <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45, color: '#e4e4e7' }}>{selectedPart.role}</p>
                  <dl>
                    <dt>Size</dt><dd>{selectedPart.sizeText}</dd>
                    <dt>Connects</dt><dd>{selectedPart.connection}</dd>
                    <dt>Est. cost</dt>
                    <dd>
                      {selectedPart.costEstimate}
                      {selectedPart.costSource && (
                        <>
                          {' · '}
                          <a className="jugnu-cost-link" href={selectedPart.costSource} target="_blank" rel="noreferrer">
                            Source ({selectedPart.costDate})
                          </a>
                        </>
                      )}
                    </dd>
                    <dt>Status</dt><dd>{selectedPart.status}</dd>
                  </dl>
                </section>
              )}
            </div>
          )}

          <div className="jugnu-controls" aria-label="3D view controls">
            <button
              type="button"
              className={`jugnu-btn ${isOpen ? 'jugnu-btn-active' : ''}`}
              onClick={() => setIsOpen(o => !o)}
              data-testid="jugnu-btn-open"
              aria-pressed={isOpen}
            >
              <Box size={14} aria-hidden="true" />
              {isOpen ? 'Close shell' : 'Open shell'}
            </button>

            <label className="jugnu-control-group">
              <span>Explode</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={explode}
                onChange={e => setExplode(Number(e.target.value))}
                className="jugnu-slider"
                data-testid="jugnu-explode-slider"
                aria-label="Exploded view slider"
              />
            </label>

            <button
              type="button"
              className={`jugnu-btn ${xray ? 'jugnu-btn-active' : ''}`}
              onClick={() => setXray(x => !x)}
              data-testid="jugnu-btn-xray"
              aria-pressed={xray}
            >
              <Eye size={14} aria-hidden="true" />
              See-through shell
            </button>

            <button type="button" className="jugnu-btn" onClick={handleReset} data-testid="jugnu-btn-reset">
              <RotateCcw size={14} aria-hidden="true" />
              Reset view
            </button>
          </div>

          <div className="jugnu-tour-bar" aria-label="Concept tours">
            <div className="jugnu-tour-buttons">
              <span style={{ fontSize: 12, fontWeight: 700, color: '#a1a1aa' }}>Concept tours (no sound, ≤3 Hz flash):</span>
              <button
                type="button"
                className={`jugnu-btn ${activeTour === 'mapping' ? 'jugnu-btn-active' : ''}`}
                onClick={() => handleStartTour('mapping')}
                data-testid="jugnu-tour-mapping"
              >
                <Sparkles size={14} aria-hidden="true" />
                Mapping your walk
              </button>
              <button
                type="button"
                className={`jugnu-btn ${activeTour === 'emergency' ? 'jugnu-btn-active' : ''}`}
                onClick={() => handleStartTour('emergency')}
                data-testid="jugnu-tour-emergency"
              >
                <ShieldAlert size={14} aria-hidden="true" />
                Emergency
              </button>
              {activeTour && (
                <button type="button" className="jugnu-btn" onClick={() => setActiveTour(null)}>
                  Stop tour
                </button>
              )}
            </div>

            {currentTourStep && activeTour && (
              <div className="jugnu-tour-step" data-testid="jugnu-tour-panel" role="status" aria-live="polite">
                <strong>{currentTourStep.title}</strong>
                <p>{currentTourStep.body}</p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="jugnu-btn" onClick={() => handleTourStep(-1)}>
                    Previous
                  </button>
                  <button type="button" className="jugnu-btn jugnu-btn-active" onClick={() => handleTourStep(1)}>
                    <Play size={12} aria-hidden="true" />
                    Next ({tourStepIdx + 1}/{JUGNU_TOURS[activeTour].steps.length})
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>

        <aside className="jugnu-sidebar" aria-label="Jugnu parts and limits">
          <section>
            <h2 className="jugnu-section-title">Parts ({JUGNU_PARTS.length})</h2>
            <div className="jugnu-parts-list" role="list">
              {JUGNU_PARTS.map(part => (
                <button
                  key={part.id}
                  type="button"
                  role="listitem"
                  className={`jugnu-part-btn ${selectedId === part.id ? 'selected' : ''}`}
                  data-testid={`jugnu-part-btn-${part.id}`}
                  aria-pressed={selectedId === part.id}
                  onClick={() => handleSelectPart(part.id)}
                >
                  <span className="jugnu-swatch" style={{ backgroundColor: part.color }} aria-hidden="true" />
                  <span className="jugnu-part-meta">
                    <span className="jugnu-part-name">{part.shortLabel}</span>
                    <span className="jugnu-part-cost">{part.costEstimate}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="jugnu-limits" aria-label="Known limits">
            <strong style={{ color: '#fde68a' }}>Limits &amp; honesty notes</strong>
            <ul>
              {JUGNU_HONEST_LIMITS.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
      <KavachSosOverlay onStartSharing={() => { window.location.href = '/'; }} />
    </div>
  );
};

export default JugnuExplorerPage;

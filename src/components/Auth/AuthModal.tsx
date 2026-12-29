import React, { useState, useEffect } from 'react';
import {
  X,
  ShieldCheck,
  Sparkles,
  Lock,
  Loader2,
  HeartHandshake,
  Zap,
  Building,
  Building2,
  Users,
  User,
  BadgeCheck,
  Radio,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  DEMO_CIVIC_ADMIN_USER,
  DEMO_SURAKSHA_SAHAYAK_USER,
  DEMO_COMMUTER_USER,
  DEMO_ENTERPRISE_USER,
  isDevDemoMode,
} from '../../services/firebaseAuthService';
import { isFirebaseConfigured } from '../../config/firebase';
import { apiUrl } from '../../config/apiBase';
import { UserRole } from '../../types/routing';

interface RoleMeta {
  id: UserRole;
  tabLabel: string;
  badge: string;
  title: string;
  description: string;
  featuresTitle: string;
  features: string;
  accent: string;
  bg: string;
  border: string;
}

const ROLE_META: Record<'commuter' | 'admin' | 'volunteer' | 'enterprise', RoleMeta> = {
  commuter: {
    id: 'commuter',
    tabLabel: 'Commuter',
    badge: 'Commuter & Guardian Portal',
    title: 'Commuter & Guardian Login',
    description:
      'Plan routes using mapped help points, road lighting data where available, and emergency calling/sharing tools.',
    featuresTitle: 'Commuter Features',
    features:
      'Route comparison (Walk / Two-Wheeler / Four-Wheeler), live clock sync, nearby mapped help points, NDMA alerts, one-tap 112 call, and manual WhatsApp/SMS guardian links.',
    accent: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.14)',
    border: 'rgba(245, 158, 11, 0.35)',
  },
  admin: {
    id: 'admin',
    tabLabel: 'Civic Admin',
    badge: 'Civic Administration Gateway',
    title: 'Civic Municipal Admin Login',
    description:
      'Review citizen hazard reports inside your municipality service area and keep an audit trail of status updates.',
    featuresTitle: 'Civic Admin Features',
    features:
      'Report queue filtering by status and date range, status transitions (Pending → Acknowledged → In Progress → Fixed/Closed), internal & public notes, audit history, and CSV export. (Requires backend org setup for real accounts.)',
    accent: '#60a5fa',
    bg: 'rgba(37, 99, 235, 0.2)',
    border: 'rgba(59, 130, 246, 0.38)',
  },
  volunteer: {
    id: 'volunteer',
    tabLabel: 'Sahayak',
    badge: 'Responder & NGO Workspace',
    title: 'Suraksha Sahayak Login',
    description:
      'Track incoming distress drills and coordinate nearby response status in a local browser workspace.',
    featuresTitle: 'Sahayak Features',
    features:
      'On-duty toggle, alert filtering (Active / Responding / Resolved), acknowledge & resolve workflow, drill alert logging, OpenStreetMap coordinate links, and quick-dial 112 / 1091. (Local demo storage — not connected to live police dispatch.)',
    accent: '#f472b6',
    bg: 'rgba(236, 72, 153, 0.2)',
    border: 'rgba(236, 72, 153, 0.38)',
  },
  enterprise: {
    id: 'enterprise',
    tabLabel: 'Enterprise',
    badge: 'Fleet & Campus Transport Desk',
    title: 'Enterprise Fleet Login',
    description:
      'Manage night-shift cab rosters, review escort flags, and export commute summaries saved locally in this browser.',
    featuresTitle: 'Enterprise Features',
    features:
      'CSV template download, roster import & export, add/remove trips, mark Safe Arrival / Deviation / Escort Verified, interactive Leaflet pin map, and commute summary modal. (Local demo storage — no live GPS telematics connected.)',
    accent: '#93c5fd',
    bg: 'rgba(59, 130, 246, 0.2)',
    border: 'rgba(96, 165, 250, 0.38)',
  },
};

export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    closeAuthModal,
    signInGoogle,
    signInGuest,
    signInRole,
    isLoading,
    authError,
    clearAuthError,
    openGuardianModal,
    user,
  } = useAuth();

  const showDemoRoles = isDevDemoMode();

  const [selectedRole, setSelectedRole] = useState<'commuter' | 'admin' | 'volunteer' | 'enterprise'>(
    showDemoRoles && user?.role && user.role !== 'guardian' ? user.role : 'commuter'
  );
  const [adminCustomEmail, setAdminCustomEmail] = useState('');
  const [sahayakCustomEmail, setSahayakCustomEmail] = useState('');
  const [enterpriseCustomEmail, setEnterpriseCustomEmail] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [serverAuthConfigured, setServerAuthConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    if (isAuthModalOpen) {
      if (showDemoRoles && user?.role && user.role !== 'guardian') {
        setSelectedRole(user.role);
      } else {
        setSelectedRole('commuter');
      }
      setErrorMsg(authError || null);
    }
  }, [isAuthModalOpen, user?.role, showDemoRoles, authError]);

  // Check whether the backend has Firebase Admin configured (with cancellation).
  useEffect(() => {
    if (!isAuthModalOpen) return;
    const statusUrl = apiUrl('/api/accounts/status');
    if (!statusUrl) {
      setServerAuthConfigured(false);
      return;
    }
    const controller = new AbortController();
    fetch(statusUrl, { signal: controller.signal, headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.configured === 'boolean') {
          setServerAuthConfigured(data.configured);
        }
      })
      .catch(() => {
        // Leave null on network/abort so transient outages don't show a false misconfig notice.
      });
    return () => controller.abort();
  }, [isAuthModalOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isAuthModalOpen) {
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAuthModalOpen, closeAuthModal]);

  if (!isAuthModalOpen) return null;

  const meta = ROLE_META[selectedRole];
  const visibleRoles: Array<'commuter' | 'admin' | 'volunteer' | 'enterprise'> = showDemoRoles
    ? ['commuter', 'admin', 'volunteer', 'enterprise']
    : ['commuter'];

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    clearAuthError();
    try {
      await signInGoogle();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google Sign-In failed. Please try Guest Access.');
    }
  };

  const handleQuickRoleLogin = async (role: UserRole, customEmail?: string) => {
    setErrorMsg(null);
    try {
      await signInRole(role, customEmail?.trim() || undefined);
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to authorize ${role} session.`);
    }
  };

  const handleGuestAccess = async () => {
    setErrorMsg(null);
    try {
      await signInGuest();
    } catch {
      closeAuthModal();
    }
  };

  const getRoleIcon = (role: 'commuter' | 'admin' | 'volunteer' | 'enterprise', active: boolean) => {
    const color = active ? ROLE_META[role].accent : '#64748b';
    switch (role) {
      case 'commuter':
        return <User size={13} color={color} aria-hidden="true" />;
      case 'admin':
        return <Building size={13} color={color} aria-hidden="true" />;
      case 'volunteer':
        return <Users size={13} color={color} aria-hidden="true" />;
      case 'enterprise':
        return <Building2 size={13} color={color} aria-hidden="true" />;
    }
  };

  const badgeGradient =
    selectedRole === 'admin'
      ? 'linear-gradient(135deg, rgba(37, 99, 235, 0.14) 0%, rgba(15, 23, 42, 0.96) 100%)'
      : selectedRole === 'volunteer'
      ? 'linear-gradient(135deg, rgba(236, 72, 153, 0.14) 0%, rgba(15, 23, 42, 0.96) 100%)'
      : selectedRole === 'enterprise'
      ? 'linear-gradient(135deg, rgba(59, 130, 246, 0.16) 0%, rgba(15, 23, 42, 0.96) 100%)'
      : 'linear-gradient(135deg, rgba(16, 185, 129, 0.12) 0%, rgba(15, 23, 42, 0.96) 100%)';

  const inputStyle: React.CSSProperties = {
    flex: 1,
    minWidth: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    borderRadius: '8px',
    padding: '8px 12px',
    fontSize: '12px',
    color: '#f8fafc',
  };

  const featuresBox = (
    <div
      style={{
        fontSize: '11px',
        color: 'var(--text-muted, #94a3b8)',
        backgroundColor: 'rgba(255, 255, 255, 0.03)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: '8px',
        padding: '10px 12px',
        lineHeight: 1.5,
      }}
    >
      <strong style={{ color: 'var(--text-primary, #f8fafc)' }}>{meta.featuresTitle}:</strong> {meta.features}
    </div>
  );

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(8, 12, 20, 0.85)',
        backdropFilter: 'blur(8px)',
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeAuthModal();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        style={{
          width: '100%',
          maxWidth: '500px',
          maxHeight: '92vh',
          overflowY: 'auto',
          backgroundColor: 'var(--surface-elevated, #12151e)',
          border: '1px solid var(--border-subtle, #2a2f3e)',
          borderRadius: '16px',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65)',
          position: 'relative',
          color: 'var(--text-primary, #f8fafc)',
        }}
      >
        {/* Top Modal Header */}
        <div
          style={{
            padding: '20px 24px 16px',
            borderBottom: '1px solid var(--border-subtle, #2a2f3e)',
            background: badgeGradient,
            position: 'relative',
          }}
        >
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Close login modal"
            style={{
              position: 'absolute',
              top: '16px',
              right: '16px',
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              color: 'var(--text-muted, #94a3b8)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px', paddingRight: '36px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                backgroundColor: '#1e293b',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              <img src="/logo.png" alt="Surakshit Path" style={{ width: '36px', height: '36px', objectFit: 'contain' }} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  backgroundColor: meta.bg,
                  border: `1px solid ${meta.border}`,
                }}
              >
                {selectedRole === 'commuter' ? (
                  <ShieldCheck size={12} color="#10b981" aria-hidden="true" />
                ) : (
                  getRoleIcon(selectedRole, true)
                )}
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    color: selectedRole === 'commuter' ? '#10b981' : meta.accent,
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                  }}
                >
                  {meta.badge}
                </span>
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted, #94a3b8)', marginTop: '4px' }}>
                Surakshit Path · Night-Safety Route Planner (India)
              </div>
            </div>
          </div>

          <h2
            id="auth-modal-title"
            style={{
              fontSize: '19px',
              fontWeight: 800,
              color: 'var(--text-primary, #f8fafc)',
              margin: '0 0 6px 0',
              letterSpacing: '-0.02em',
            }}
          >
            {meta.title}
          </h2>
          <p
            style={{
              fontSize: '12px',
              color: 'var(--text-muted, #94a3b8)',
              margin: 0,
              lineHeight: 1.45,
            }}
          >
            {meta.description}
          </p>

          {/* Dynamic Role Selector (4 equal tabs in dev mode, clean single badge in prod without demo flags) */}
          {visibleRoles.length > 1 && (
            <div
              role="group"
              aria-label="Account portal role"
              data-testid="auth-role-tabs"
              style={{
                marginTop: '16px',
                display: 'grid',
                gridTemplateColumns: `repeat(${visibleRoles.length}, minmax(0, 1fr))`,
                gap: '4px',
                backgroundColor: 'rgba(0, 0, 0, 0.35)',
                padding: '4px',
                borderRadius: '10px',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              {visibleRoles.map((roleKey) => {
                const isActive = selectedRole === roleKey;
                const rMeta = ROLE_META[roleKey];
                return (
                  <button
                    key={roleKey}
                    type="button"
                    data-testid={`auth-role-tab-${roleKey}`}
                    aria-pressed={isActive}
                    onClick={() => {
                      setSelectedRole(roleKey);
                      setErrorMsg(null);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                      minWidth: 0,
                      width: '100%',
                      padding: '8px 4px',
                      borderRadius: '8px',
                      border: isActive ? `1px solid ${rMeta.border}` : '1px solid transparent',
                      cursor: 'pointer',
                      backgroundColor: isActive ? rMeta.bg : 'transparent',
                      color: isActive ? rMeta.accent : 'var(--text-muted, #94a3b8)',
                      boxShadow: isActive ? '0 2px 6px rgba(0, 0, 0, 0.35)' : 'none',
                      fontWeight: isActive ? 700 : 600,
                      fontSize: '11px',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                    }}
                  >
                    {getRoleIcon(roleKey, isActive)}
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {rMeta.tabLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Body */}
        <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {errorMsg && (
            <div
              role="alert"
              style={{
                backgroundColor: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid var(--danger-crimson, #ef4444)',
                borderRadius: '8px',
                padding: '10px 14px',
                fontSize: '12px',
                color: '#fca5a5',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Lock size={14} color="#ef4444" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* VIEW A: CIVIC ADMIN */}
          {showDemoRoles && selectedRole === 'admin' && (
            <>
              <div
                style={{
                  backgroundColor: 'rgba(37, 99, 235, 0.08)',
                  border: '1px solid rgba(59, 130, 246, 0.3)',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '10px',
                      fontWeight: 800,
                      color: '#60a5fa',
                      backgroundColor: 'rgba(37, 99, 235, 0.2)',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      letterSpacing: '0.04em',
                    }}
                  >
                    <BadgeCheck size={12} aria-hidden="true" />
                    <span>DEMO DEV SESSION</span>
                  </span>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted, #94a3b8)', fontFamily: 'monospace' }}>
                    {DEMO_CIVIC_ADMIN_USER.officerId}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(37, 99, 235, 0.25)',
                      border: '1px solid rgba(59, 130, 246, 0.4)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#93c5fd',
                      fontWeight: 800,
                      fontSize: '15px',
                      flexShrink: 0,
                    }}
                  >
                    DO
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc' }}>
                      {DEMO_CIVIC_ADMIN_USER.displayName}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted, #94a3b8)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {DEMO_CIVIC_ADMIN_USER.email}
                    </div>
                    <div style={{ fontSize: '10px', color: '#93c5fd', marginTop: '2px' }}>
                      {DEMO_CIVIC_ADMIN_USER.department}
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                data-testid="civic-demo-login-btn"
                onClick={() => handleQuickRoleLogin('admin', adminCustomEmail || undefined)}
                disabled={isLoading}
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  backgroundColor: '#2563eb',
                  border: '1px solid #3b82f6',
                  borderRadius: '10px',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  cursor: isLoading ? 'not-allowed' : 'pointer',
                }}
              >
                {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Building size={16} />}
                <span>Log in with Demo ID</span>
              </button>

              <div>
                <label htmlFor="admin-email-input" style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted, #94a3b8)', display: 'block', marginBottom: '6px' }}>
                  Or enter a demo email (local preview only):
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    id="admin-email-input"
                    type="email"
                    placeholder="demo@example.com"
                    value={adminCustomEmail}
                    onChange={(e) => setAdminCustomEmail(e.target.value)}
                    style={inputStyle}
                  />
                  <button
                    type="button"
                    onClick={() => handleQuickRoleLogin('admin', adminCustomEmail)}
                    disabled={!adminCustomEmail.trim() || isLoading}
                    style={{
                      padding: '8px 14px',
                      backgroundColor: adminCustomEmail.trim() ? 'rgba(37, 99, 235, 0.25)' : 'rgba(255, 255, 255, 0.04)',
                      color: adminCustomEmail.trim() ? '#93c5fd' : 'var(--text-muted, #64748b)',
                      border: '1px solid rgba(59, 130, 246, 0.3)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: adminCustomEmail.trim() ? 'pointer' : 'not-allowed',
                    }}
                  >
                    Enter
                  </button>
                </div>
              </div>

              {featuresBox}
            </>
          )}

          {/* VIEW B: SURAKSHA SAHAYAK */}
          {showDemoRoles && selectedRole === 'volunteer' && (
            <>
              <div
                style={{
                  backgroundColor: 'rgba(236, 72, 153, 0.08)',
                  border: '1px solid rgba(236, 72, 153, 0.3)',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '10px',
                      fontWeight: 800,
                      color: '#f472b6',
                      backgroundColor: 'rgba(236, 72, 153, 0.2)',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      letterSpacing: '0.04em',
                    }}
                  >
                    <Radio size={12} aria-hidden="true" />
                    <span>LOCAL WORKSPACE DEMO</span>
                  </span>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted, #94a3b8)', fontFamily: 'monospace' }}>
                    {DEMO_SURAKSHA_SAHAYAK_USER.officerId}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(236, 72, 153, 0.25)',
                      border: '1px solid rgba(236, 72, 153, 0.4)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#fbcfe8',
                      fontWeight: 800,
                      fontSize: '15px',
                      flexShrink: 0,
                    }}
                  >
                    SM
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc' }}>
                      {DEMO_SURAKSHA_SAHAYAK_USER.displayName}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted, #94a3b8)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {DEMO_SURAKSHA_SAHAYAK_USER.email}
                    </div>
                    <div style={{ fontSize: '10px', color: '#fbcfe8', marginTop: '2px' }}>
                      {DEMO_SURAKSHA_SAHAYAK_USER.department}
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleQuickRoleLogin('volunteer', sahayakCustomEmail || undefined)}
                disabled={isLoading}
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  backgroundColor: '#db2777',
                  border: '1px solid #ec4899',
                  borderRadius: '10px',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  cursor: isLoading ? 'not-allowed' : 'pointer',
                }}
              >
                {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Users size={16} />}
                <span>Open Suraksha Sahayak Workspace</span>
              </button>

              <div>
                <label htmlFor="sahayak-email-input" style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted, #94a3b8)', display: 'block', marginBottom: '6px' }}>
                  Or enter responder email (dev preview):
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    id="sahayak-email-input"
                    type="email"
                    placeholder="responder@ngo.org"
                    value={sahayakCustomEmail}
                    onChange={(e) => setSahayakCustomEmail(e.target.value)}
                    style={inputStyle}
                  />
                  <button
                    type="button"
                    onClick={() => handleQuickRoleLogin('volunteer', sahayakCustomEmail)}
                    disabled={!sahayakCustomEmail.trim() || isLoading}
                    style={{
                      padding: '8px 14px',
                      backgroundColor: sahayakCustomEmail.trim() ? 'rgba(236, 72, 153, 0.25)' : 'rgba(255, 255, 255, 0.04)',
                      color: sahayakCustomEmail.trim() ? '#fbcfe8' : 'var(--text-muted, #64748b)',
                      border: '1px solid rgba(236, 72, 153, 0.3)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: sahayakCustomEmail.trim() ? 'pointer' : 'not-allowed',
                    }}
                  >
                    Enter
                  </button>
                </div>
              </div>

              {featuresBox}
            </>
          )}

          {/* VIEW C: ENTERPRISE */}
          {showDemoRoles && selectedRole === 'enterprise' && (
            <>
              <div
                style={{
                  backgroundColor: 'rgba(59, 130, 246, 0.08)',
                  borderRadius: '12px',
                  border: '1px solid rgba(59, 130, 246, 0.3)',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '10px',
                      fontWeight: 800,
                      color: '#93c5fd',
                      backgroundColor: 'rgba(59, 130, 246, 0.2)',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      letterSpacing: '0.04em',
                    }}
                  >
                    <Building2 size={12} aria-hidden="true" />
                    <span>LOCAL WORKSPACE DEMO</span>
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(59, 130, 246, 0.25)',
                      border: '1px solid rgba(59, 130, 246, 0.4)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#bfdbfe',
                      fontWeight: 800,
                      fontSize: '15px',
                      flexShrink: 0,
                    }}
                  >
                    EF
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc' }}>
                      {DEMO_ENTERPRISE_USER.displayName}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted, #94a3b8)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {DEMO_ENTERPRISE_USER.email}
                    </div>
                    <div style={{ fontSize: '10px', color: '#93c5fd', marginTop: '2px' }}>
                      {DEMO_ENTERPRISE_USER.department}
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleQuickRoleLogin('enterprise', enterpriseCustomEmail || undefined)}
                disabled={isLoading}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '12px 16px',
                  borderRadius: '10px',
                  border: '1px solid #3b82f6',
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: isLoading ? 'not-allowed' : 'pointer',
                }}
              >
                {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Building2 size={16} />}
                <span>Open Enterprise Transport Desk</span>
              </button>

              <div>
                <label htmlFor="enterprise-email-input" style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted, #94a3b8)', display: 'block', marginBottom: '6px' }}>
                  Or enter company transport email (dev preview):
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    id="enterprise-email-input"
                    type="email"
                    placeholder="transport@company.com"
                    value={enterpriseCustomEmail}
                    onChange={(e) => setEnterpriseCustomEmail(e.target.value)}
                    style={inputStyle}
                  />
                  <button
                    type="button"
                    onClick={() => handleQuickRoleLogin('enterprise', enterpriseCustomEmail)}
                    disabled={!enterpriseCustomEmail.trim() || isLoading}
                    style={{
                      padding: '8px 14px',
                      backgroundColor: enterpriseCustomEmail.trim() ? 'rgba(59, 130, 246, 0.25)' : 'rgba(255, 255, 255, 0.04)',
                      color: enterpriseCustomEmail.trim() ? '#93c5fd' : 'var(--text-muted, #64748b)',
                      border: '1px solid rgba(59, 130, 246, 0.3)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: enterpriseCustomEmail.trim() ? 'pointer' : 'not-allowed',
                    }}
                  >
                    Enter
                  </button>
                </div>
              </div>

              {featuresBox}
            </>
          )}

          {/* VIEW D: COMMUTER & GUARDIAN */}
          {selectedRole === 'commuter' && (
            <>
              {serverAuthConfigured === false && (
                <div
                  role="status"
                  style={{
                    padding: '8px 12px',
                    backgroundColor: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    borderRadius: '8px',
                    fontSize: '11px',
                    color: '#fde68a',
                    lineHeight: 1.45,
                  }}
                >
                  Server account verification is not configured on this deployment yet. Google Sign-In still identifies you in this browser, but submitting hazard reports and Civic Admin require <code>FIREBASE_SERVICE_ACCOUNT_JSON</code> on the backend.
                </div>
              )}

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isLoading || !isFirebaseConfigured}
                style={{
                  width: '100%',
                  padding: '11px 16px',
                  backgroundColor: isFirebaseConfigured ? '#ffffff' : 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  color: isFirebaseConfigured ? '#1e293b' : '#94a3b8',
                  fontSize: '13px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                  cursor: isLoading || !isFirebaseConfigured ? 'not-allowed' : 'pointer',
                }}
              >
                {isLoading ? (
                  <Loader2 size={16} className="animate-spin" color="#1e293b" />
                ) : (
                  <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.35 24 12 24z" />
                    <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.14-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.35 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
                  </svg>
                )}
                <span>
                  {!isFirebaseConfigured
                    ? 'Google Sign-In unavailable (Firebase not configured)'
                    : isLoading
                    ? 'Verifying...'
                    : 'Continue with Google'}
                </span>
              </button>

              {showDemoRoles && (
                <button
                  type="button"
                  onClick={() => handleQuickRoleLogin('commuter')}
                  disabled={isLoading}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    backgroundColor: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    borderRadius: '10px',
                    color: 'var(--accent-amber, #f59e0b)',
                    fontSize: '12px',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    cursor: isLoading ? 'not-allowed' : 'pointer',
                  }}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  <span>DEMO: 1-Click Commuter Login ({DEMO_COMMUTER_USER.displayName})</span>
                </button>
              )}

              <div
                style={{
                  padding: '10px 12px',
                  backgroundColor: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  borderRadius: '10px',
                  fontSize: '11.5px',
                  color: 'var(--text-muted, #94a3b8)',
                  lineHeight: 1.45,
                }}
              >
                <strong style={{ color: 'var(--text-primary, #f8fafc)' }}>Phone OTP Sign-In is not available yet.</strong>{' '}
                Continue as Guest below (routing and SOS calling work without signing in) or use Google Sign-In {isFirebaseConfigured ? 'above.' : 'when Firebase is configured.'}
              </div>

              {featuresBox}

              <div
                style={{
                  padding: '10px 12px',
                  backgroundColor: 'rgba(16, 185, 129, 0.08)',
                  border: '1px solid rgba(16, 185, 129, 0.22)',
                  borderRadius: '10px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                  <HeartHandshake size={15} color="var(--safe-emerald, #10b981)" style={{ flexShrink: 0 }} aria-hidden="true" />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-primary, #f8fafc)' }}>
                      Trusted Guardians Setup
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted, #94a3b8)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      Configure up to 3 emergency contacts locally
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    closeAuthModal();
                    openGuardianModal();
                  }}
                  style={{
                    backgroundColor: 'rgba(16, 185, 129, 0.18)',
                    color: 'var(--safe-emerald, #10b981)',
                    border: '1px solid rgba(16, 185, 129, 0.35)',
                    borderRadius: '6px',
                    padding: '6px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  Setup →
                </button>
              </div>

              <div
                style={{
                  paddingTop: '12px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Zap size={13} color="#f59e0b" aria-hidden="true" />
                  <span style={{ fontSize: '11px', color: 'var(--text-muted, #94a3b8)' }}>In a rush right now?</span>
                </div>
                <button
                  type="button"
                  onClick={handleGuestAccess}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--accent-amber, #f59e0b)',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: '4px 6px',
                    borderRadius: '4px',
                  }}
                >
                  Continue as Guest →
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AuthModal;

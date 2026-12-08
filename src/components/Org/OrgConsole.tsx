import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Users, Plus, Copy, Check, Trash2, LogIn, AlertTriangle, Loader2 } from 'lucide-react';
import { accountApi, AccountApiError, inviteLink, Me, Member, Membership, OrgRole, OrgType, PendingInvite } from '../../services/accountApi';
import { useAuth } from '../../context/AuthContext';
import { auth, isFirebaseConfigured } from '../../config/firebase';

/**
 * Shared shell for organisation dashboards (Civic Admin now; Enterprise and Volunteer later).
 * Access is decided by the server (/api/me memberships), never by a role picked in the UI.
 */

const TYPE_LABEL: Record<OrgType, string> = { municipality: 'Municipality', employer: 'Employer', ngo: 'NGO' };

interface Props {
  orgType: OrgType;
  title: string;
  /** Renders the dashboard for the chosen organisation. */
  children: (org: Membership, me: Me) => React.ReactNode;
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'not_configured' }
  | { kind: 'signed_out' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; me: Me };

const box: React.CSSProperties = { padding: '16px', borderRadius: '12px', border: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-card)', fontSize: '13px', lineHeight: 1.5 };
const input: React.CSSProperties = { padding: '8px', borderRadius: '6px', border: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-elevated)', color: 'var(--text-primary)', fontSize: '12px' };

export const OrgConsole: React.FC<Props> = ({ orgType, title, children }) => {
  const { user, openAuthModal } = useAuth();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [orgId, setOrgId] = useState<string | null>(null);
  const [tab, setTab] = useState<'dashboard' | 'team' | 'settings'>('dashboard');

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      const status = await accountApi.status();
      if (!status.configured || !isFirebaseConfigured) return setState({ kind: 'not_configured' });
      if (!auth?.currentUser) return setState({ kind: 'signed_out' });
      const me = await accountApi.me();
      setState({ kind: 'ready', me });
      const mine = me.memberships.filter(m => m.type === orgType);
      setOrgId(prev => (prev && mine.some(m => m.id === prev) ? prev : mine[0]?.id ?? null));
    } catch (e) {
      if (e instanceof AccountApiError && e.status === 401) return setState({ kind: 'signed_out' });
      if (e instanceof AccountApiError && e.status === 503) return setState({ kind: 'not_configured' });
      setState({ kind: 'error', message: e instanceof Error ? e.message : 'Could not load your account.' });
    }
  }, [orgType]);

  useEffect(() => { load(); }, [load, user?.uid]);

  const wrap = (body: React.ReactNode) => (
    <section className="sidebar-section" data-testid={`org-console-${orgType}`} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 800 }}>
        <Building2 size={18} color="var(--accent-amber)" /> {title}
      </div>
      {body}
    </section>
  );

  if (state.kind === 'loading') return wrap(<div style={box}><Loader2 size={14} className="spin" /> Loading…</div>);
  if (state.kind === 'not_configured') {
    return wrap(
      <div style={box} data-testid="org-not-configured">
        Organisation accounts are not set up on this Lantern server yet. The site owner needs to add the Firebase
        settings (see <code>.env.example</code>) before {TYPE_LABEL[orgType].toLowerCase()} teams can sign in.
      </div>
    );
  }
  if (state.kind === 'signed_out') {
    return wrap(
      <div style={box}>
        Sign in with the email address your organisation invited.
        <div style={{ marginTop: '10px' }}>
          <button type="button" className="btn-civic btn-primary-amber" onClick={openAuthModal} style={{ padding: '8px 12px' }}>
            <LogIn size={14} /> Sign in
          </button>
        </div>
      </div>
    );
  }
  if (state.kind === 'error') {
    return wrap(<div style={box} role="alert"><AlertTriangle size={14} /> {state.message} <button className="btn-civic" onClick={load} style={{ marginLeft: 8 }}>Retry</button></div>);
  }

  const { me } = state;
  const mine = me.memberships.filter(m => m.type === orgType);
  const org = mine.find(m => m.id === orgId) || null;
  const canManage = org && (org.role === 'owner' || org.role === 'admin');

  return wrap(
    <>
      {me.platform_admin && <CreateOrgPanel onCreated={load} />}
      {mine.length === 0 ? (
        <div style={box} data-testid="org-no-access">
          You are signed in as <strong>{me.email}</strong>, but you are not a member of any {TYPE_LABEL[orgType].toLowerCase()} on Lantern.
          Ask your organisation&apos;s Lantern administrator for an invite link.
          {!me.email_verified && <div style={{ marginTop: 6, color: '#fde68a' }}>Your email address is not verified yet, so invites cannot be accepted.</div>}
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {mine.length > 1 ? (
              <select aria-label="Organisation" value={org?.id ?? ''} onChange={e => setOrgId(e.target.value)} style={input}>
                {mine.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            ) : (
              <strong style={{ fontSize: '13px' }}>{org?.name}</strong>
            )}
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Your role: {org?.role}</span>
          </div>
          <div role="tablist" style={{ display: 'flex', gap: '6px' }}>
            {(['dashboard', ...(canManage ? ['team', 'settings'] : [])] as const).map(t => (
              <button key={t} role="tab" aria-selected={tab === t} type="button" className="btn-civic" onClick={() => setTab(t as typeof tab)}
                style={{ padding: '6px 10px', fontSize: '12px', borderColor: tab === t ? 'var(--accent-amber)' : undefined }}>
                {t === 'dashboard' ? 'Dashboard' : t === 'team' ? 'Team' : 'Settings'}
              </button>
            ))}
          </div>
          {org && tab === 'dashboard' && children(org, me)}
          {org && tab === 'team' && canManage && <TeamPanel org={org} me={me} />}
          {org && tab === 'settings' && canManage && <SettingsPanel org={org} onSaved={load} />}
        </>
      )}
    </>
  );
};

const TeamPanel: React.FC<{ org: Membership; me: Me }> = ({ org, me }) => {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('member');
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await accountApi.members(org.id);
      setMembers(r.members);
      setInvites(r.pending_invites);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the team.');
    }
  }, [org.id]);
  useEffect(() => { refresh(); }, [refresh]);

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); await refresh(); } catch (e) { setError(e instanceof Error ? e.message : 'That did not work.'); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }} data-testid="org-team">
      <form style={{ ...box, display: 'flex', flexDirection: 'column', gap: '8px' }} onSubmit={async e => {
        e.preventDefault();
        setError(null);
        try {
          const inv = await accountApi.invite(org.id, email.trim(), role);
          setLink(inviteLink(inv.token));
          setEmail('');
          refresh();
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not create the invite.'); }
      }}>
        <strong style={{ fontSize: '12px' }}><Plus size={12} /> Invite someone</strong>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <input type="email" required placeholder="name@organisation.org" value={email} onChange={e => setEmail(e.target.value)} style={{ ...input, flex: 1, minWidth: 180 }} aria-label="Email to invite" />
          <select value={role} onChange={e => setRole(e.target.value as OrgRole)} style={input} aria-label="Role">
            <option value="member">Member</option>
            <option value="admin">Admin (manages team)</option>
            {org.role === 'owner' && <option value="owner">Owner</option>}
          </select>
          <button type="submit" className="btn-civic btn-primary-amber" style={{ padding: '8px 12px' }}>Create invite link</button>
        </div>
        {link && (
          <div data-testid="invite-link" style={{ fontSize: '11px' }}>
            Send this link to them yourself (it works once, for that email only, for 7 days):
            <div style={{ display: 'flex', gap: '6px', marginTop: 4 }}>
              <code style={{ ...input, flex: 1, wordBreak: 'break-all' }}>{link}</code>
              <button type="button" className="btn-civic" onClick={() => navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}>
                {copied ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </div>
          </div>
        )}
      </form>
      {error && <div role="alert" style={{ color: '#fecaca', fontSize: '12px' }}>{error}</div>}
      <div style={box}>
        <strong style={{ fontSize: '12px' }}><Users size={12} /> Members</strong>
        {members.map(m => (
          <div key={m.uid} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0', borderBottom: '1px solid var(--border-subtle)', fontSize: '12px' }}>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.display_name || m.email || m.uid}{m.uid === me.uid ? ' (you)' : ''}</span>
            <select value={m.role} aria-label={`Role for ${m.email ?? m.uid}`} style={input}
              disabled={m.uid === me.uid || (m.role === 'owner' && org.role !== 'owner')}
              onChange={e => act(() => accountApi.changeRole(org.id, m.uid, e.target.value as OrgRole))}>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
              <option value="owner" disabled={org.role !== 'owner'}>Owner</option>
            </select>
            {m.uid !== me.uid && (
              <button type="button" className="btn-civic" aria-label={`Remove ${m.email ?? m.uid}`} onClick={() => act(() => accountApi.removeMember(org.id, m.uid))}>
                <Trash2 size={12} />
              </button>
            )}
          </div>
        ))}
        {invites.length > 0 && (
          <>
            <strong style={{ fontSize: '12px', display: 'block', marginTop: 10 }}>Pending invites</strong>
            {invites.map(i => (
              <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 0', fontSize: '12px' }}>
                <span style={{ flex: 1 }}>{i.email} · {i.role} · expires {new Date(i.expires_at * 1000).toLocaleDateString()}</span>
                <button type="button" className="btn-civic" onClick={() => act(() => accountApi.revokeInvite(org.id, i.id))}>Revoke</button>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
};

const SettingsPanel: React.FC<{ org: Membership; onSaved: () => void }> = ({ org, onSaved }) => {
  const [name, setName] = useState(org.name);
  const [lat, setLat] = useState(org.area ? String(org.area.lat) : '');
  const [lon, setLon] = useState(org.area ? String(org.area.lon) : '');
  const [radius, setRadius] = useState(org.area ? String(org.area.radius_km) : '');
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form style={{ ...box, display: 'flex', flexDirection: 'column', gap: '8px' }} onSubmit={async e => {
      e.preventDefault();
      setMsg(null);
      const area = lat && lon && radius ? { lat: Number(lat), lon: Number(lon), radius_km: Number(radius) } : undefined;
      try {
        await accountApi.updateOrg(org.id, { name: name.trim(), ...(area ? { area } : {}) });
        setMsg('Saved.');
        onSaved();
      } catch (err) { setMsg(err instanceof Error ? err.message : 'Could not save.'); }
    }}>
      <label style={{ fontSize: '11px' }}>Organisation name<input value={name} onChange={e => setName(e.target.value)} style={{ ...input, display: 'block', width: '100%', boxSizing: 'border-box' }} /></label>
      {org.type === 'municipality' && (
        <>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Service area: reports inside this circle appear in your queue.</div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <input aria-label="Centre latitude" placeholder="Latitude" value={lat} onChange={e => setLat(e.target.value)} style={{ ...input, flex: 1 }} />
            <input aria-label="Centre longitude" placeholder="Longitude" value={lon} onChange={e => setLon(e.target.value)} style={{ ...input, flex: 1 }} />
            <input aria-label="Radius in km" placeholder="Radius km" value={radius} onChange={e => setRadius(e.target.value)} style={{ ...input, width: 90 }} />
          </div>
        </>
      )}
      <button type="submit" className="btn-civic btn-primary-amber" style={{ alignSelf: 'flex-start', padding: '8px 12px' }}>Save</button>
      {msg && <div role="status" style={{ fontSize: '12px' }}>{msg}</div>}
    </form>
  );
};

const CreateOrgPanel: React.FC<{ onCreated: () => void }> = ({ onCreated }) => {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<OrgType>('municipality');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [radius, setRadius] = useState('10');
  const [msg, setMsg] = useState<string | null>(null);
  if (!open) {
    return <button type="button" className="btn-civic" style={{ alignSelf: 'flex-start', padding: '6px 10px', fontSize: '12px' }} onClick={() => setOpen(true)}><Plus size={12} /> New organisation (platform admin)</button>;
  }
  return (
    <form style={{ ...box, display: 'flex', flexDirection: 'column', gap: '8px' }} onSubmit={async e => {
      e.preventDefault();
      setMsg(null);
      try {
        await accountApi.createOrg({ name: name.trim(), type, ...(type === 'municipality' ? { area: { lat: Number(lat), lon: Number(lon), radius_km: Number(radius) } } : {}) });
        setOpen(false);
        onCreated();
      } catch (err) { setMsg(err instanceof Error ? err.message : 'Could not create the organisation.'); }
    }}>
      <strong style={{ fontSize: '12px' }}>New organisation</strong>
      <div style={{ display: 'flex', gap: '6px' }}>
        <input required placeholder="Name" value={name} onChange={e => setName(e.target.value)} style={{ ...input, flex: 1 }} aria-label="Organisation name" />
        <select value={type} onChange={e => setType(e.target.value as OrgType)} style={input} aria-label="Organisation type">
          <option value="municipality">Municipality</option>
          <option value="employer">Employer</option>
          <option value="ngo">NGO</option>
        </select>
      </div>
      {type === 'municipality' && (
        <div style={{ display: 'flex', gap: '6px' }}>
          <input required aria-label="Centre latitude" placeholder="Centre latitude" value={lat} onChange={e => setLat(e.target.value)} style={{ ...input, flex: 1 }} />
          <input required aria-label="Centre longitude" placeholder="Centre longitude" value={lon} onChange={e => setLon(e.target.value)} style={{ ...input, flex: 1 }} />
          <input required aria-label="Radius in km" placeholder="km" value={radius} onChange={e => setRadius(e.target.value)} style={{ ...input, width: 70 }} />
        </div>
      )}
      <div style={{ display: 'flex', gap: '6px' }}>
        <button type="submit" className="btn-civic btn-primary-amber" style={{ padding: '8px 12px' }}>Create (you become owner)</button>
        <button type="button" className="btn-civic" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {msg && <div role="alert" style={{ fontSize: '12px', color: '#fecaca' }}>{msg}</div>}
    </form>
  );
};

export default OrgConsole;

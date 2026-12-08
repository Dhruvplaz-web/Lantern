import React, { useEffect, useState } from 'react';
import { accountApi, AccountApiError, Membership } from '../../services/accountApi';
import { auth, isFirebaseConfigured } from '../../config/firebase';
import { useAuth } from '../../context/AuthContext';

/**
 * Handles invite links (/?invite=<token>): asks the person to sign in with the invited email,
 * then accepts the invite on the server and offers to open the organisation's dashboard.
 */

interface Props {
  token: string;
  onAccepted: (m: Membership) => void;
  onDismiss: () => void;
}

export const InviteAcceptBanner: React.FC<Props> = ({ token, onAccepted, onDismiss }) => {
  const { user, openAuthModal } = useAuth();
  const [state, setState] = useState<{ kind: 'idle' | 'working' | 'done' | 'error'; text?: string }>({ kind: 'idle' });

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setState({ kind: 'error', text: 'Organisation accounts are not set up on this Lantern server yet, so this invite cannot be used.' });
      return;
    }
    if (!auth?.currentUser) {
      setState({ kind: 'idle' });
      return;
    }
    let alive = true;
    setState({ kind: 'working' });
    accountApi.acceptInvite(token)
      .then(m => {
        if (!alive) return;
        setState({ kind: 'done', text: `You joined ${m.name} as ${m.role}.` });
        onAccepted(m);
      })
      .catch(e => alive && setState({ kind: 'error', text: e instanceof AccountApiError ? e.message : 'Could not accept the invite.' }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user?.uid]);

  return (
    <div role="status" data-testid="invite-banner" style={{ margin: '8px', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--accent-amber)', backgroundColor: 'rgba(245,158,11,0.1)', fontSize: '12px', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
      <span style={{ flex: 1, minWidth: 200 }}>
        {state.kind === 'idle' && 'You have been invited to an organisation on Lantern. Sign in with the email address the invite was sent to.'}
        {state.kind === 'working' && 'Accepting your invite…'}
        {(state.kind === 'done' || state.kind === 'error') && state.text}
      </span>
      {state.kind === 'idle' && <button type="button" className="btn-civic btn-primary-amber" onClick={openAuthModal}>Sign in</button>}
      <button type="button" className="btn-civic" onClick={onDismiss}>Close</button>
    </div>
  );
};

export default InviteAcceptBanner;

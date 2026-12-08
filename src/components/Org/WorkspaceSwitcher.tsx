import React, { useEffect, useState } from 'react';
import { FEATURES } from '../../config/features';
import { Briefcase } from 'lucide-react';
import { accountApi, Membership } from '../../services/accountApi';
import { auth, isFirebaseConfigured } from '../../config/firebase';
import { UserRole } from '../../types/routing';

/**
 * Lets a signed-in user switch between the commuter view and dashboards of organisations they
 * belong to. Which options appear comes from the server (/api/me); the role in the URL only
 * chooses the view, and every dashboard call is checked on the server again.
 */

const VIEW_FOR_TYPE: Record<Membership['type'], UserRole> = { municipality: 'admin', employer: 'enterprise', ngo: 'volunteer' };
const LABEL: Record<UserRole, string> = { commuter: 'Commuter', admin: 'Civic Admin', enterprise: 'Employer', volunteer: 'Volunteer', guardian: 'Guardian' };

interface Props {
  userRole: UserRole;
  onChange: (role: UserRole) => void;
  /** Changes when the signed-in user changes or memberships may have changed (e.g. invite accepted). */
  refreshKey?: string | number;
}

export const WorkspaceSwitcher: React.FC<Props> = ({ userRole, onChange, refreshKey }) => {
  const [views, setViews] = useState<UserRole[]>([]);

  useEffect(() => {
    let alive = true;
    if (!isFirebaseConfigured || !auth?.currentUser) {
      setViews([]);
      return;
    }
    accountApi.me()
      .then(me => {
        if (!alive) return;
        const set = new Set<UserRole>();
        // Employer and NGO dashboards are still sample data: only offered when demos are on.
        me.memberships
          .filter(m => m.type === 'municipality' || FEATURES.demoDashboards)
          .forEach(m => set.add(VIEW_FOR_TYPE[m.type]));
        if (me.platform_admin) set.add('admin');
        setViews(Array.from(set));
      })
      .catch(() => alive && setViews([]));
    return () => { alive = false; };
  }, [refreshKey]);

  if (views.length === 0) return null;
  const options: UserRole[] = ['commuter', ...views];
  return (
    <div data-testid="workspace-switcher" role="group" aria-label="Workspace" style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', padding: '0 4px 8px' }}>
      <Briefcase size={13} color="var(--text-muted)" />
      {options.map(r => (
        <button key={r} type="button" className="btn-civic" aria-pressed={userRole === r} onClick={() => onChange(r)}
          style={{ padding: '5px 10px', fontSize: '11px', borderColor: userRole === r ? 'var(--accent-amber)' : undefined }}>
          {LABEL[r]}
        </button>
      ))}
    </div>
  );
};

export default WorkspaceSwitcher;

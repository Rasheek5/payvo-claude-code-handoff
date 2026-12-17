'use client';
import { useState } from 'react';
import type { Realm } from '@payvo/schemas';
import { api } from '../auth/api';
import { Menu } from '../components/Menu';
import type { PanelUser } from './nav';
import { SessionsDialog } from './SessionsDialog';

export function UserMenu({
  user,
  realm,
  placement,
  avatarTrigger,
}: {
  user: PanelUser;
  realm: Realm;
  placement: 'up' | 'down';
  avatarTrigger?: boolean;
}) {
  const [signingOut, setSigningOut] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await api('POST', `/auth/${realm}/logout`);
    window.location.assign('/login');
  }

  return (
    <>
    <Menu
      placement={placement}
      header={
        <>
          <div className="user-nm">{user.name}</div>
          <div className="user-rl">{user.email}</div>
        </>
      }
      trigger={(props) =>
        avatarTrigger ? (
          <button type="button" className="ava-btn" aria-label="Account menu" {...props}>
            {user.initials}
          </button>
        ) : (
          <button type="button" className="icon-btn" aria-label="Account menu" {...props}>
            ⋯
          </button>
        )
      }
    >
      {(close) => (
        <>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              close();
              setSessionsOpen(true);
            }}
          >
            Your sessions
          </button>
          <button type="button" role="menuitem" className="menu-item danger" disabled={signingOut} onClick={() => void signOut()}>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </>
      )}
    </Menu>
    {sessionsOpen && <SessionsDialog realm={realm} onClose={() => setSessionsOpen(false)} />}
    </>
  );
}

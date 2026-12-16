'use client';
import { useState } from 'react';
import { api } from '../auth/api';
import { Menu } from '../components/Menu';
import type { PanelUser } from './nav';

export function UserMenu({
  user,
  signOutPath,
  placement,
  avatarTrigger,
}: {
  user: PanelUser;
  /** API route that ends the session, e.g. /auth/admin/logout. */
  signOutPath: string;
  placement: 'up' | 'down';
  avatarTrigger?: boolean;
}) {
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await api('POST', signOutPath);
    window.location.assign('/login');
  }

  return (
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
      {() => (
        <button type="button" role="menuitem" className="menu-item danger" disabled={signingOut} onClick={() => void signOut()}>
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      )}
    </Menu>
  );
}

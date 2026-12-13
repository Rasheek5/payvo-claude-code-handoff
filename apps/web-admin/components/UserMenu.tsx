'use client';
import { useState } from 'react';
import { Menu } from '@payvo/ui';
import { api } from '@payvo/ui/auth';

export interface ShellUser {
  name: string;
  email: string;
  role: string;
  initials: string;
}

export function UserMenu({
  user,
  placement,
  avatarTrigger,
}: {
  user: ShellUser;
  placement: 'up' | 'down';
  avatarTrigger?: boolean;
}) {
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await api('POST', '/auth/admin/logout');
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
        <button
          type="button"
          role="menuitem"
          className="menu-item danger"
          disabled={signingOut}
          onClick={() => void signOut()}
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      )}
    </Menu>
  );
}

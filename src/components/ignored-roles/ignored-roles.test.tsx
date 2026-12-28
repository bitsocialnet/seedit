// @vitest-environment jsdom

import '../../lib/test-utils/jsdom-storage';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { communityPreferences } from '../../stores/community-preferences';
import useVisibleAccountCommunities from '../../hooks/use-visible-account-communities';
import { IgnoreRole, IgnoredRoles } from './ignored-roles';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const useTestAccount = create(() => ({ id: 'alice' }));
const roles: Record<string, { role: { role: string } }> = vi.hoisted(() => ({ 'assigned.bso': { role: { role: 'moderator' } } }));
vi.mock('../../lib/utils/starter-account-persistence', () => ({ accountAvailableForRecovery: async () => true }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => useTestAccount(),
  useAccountCommunities: () => ({ accountCommunities: roles }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, { address }: { address?: string } = {}) => (address ? key + ' ' + address : key) }) }));

const RoleList = () => {
  const { accountCommunities, ignoreRole } = useVisibleAccountCommunities();
  return (
    <>
      <IgnoredRoles />
      {Object.keys(accountCommunities).map((address) => (
        <IgnoreRole key={address} address={address} onIgnore={ignoreRole} />
      ))}
    </>
  );
};

afterEach(() => {
  delete roles['second.bso'];
  communityPreferences.setState(new Map(), true);
  vi.restoreAllMocks();
  localStorage.clear();
});

it('preserves independent changes made by another tab before ignoring or restoring a role', async () => {
  const key = 'seedit:ignored-roles:alice';
  const container = document.createElement('div');
  const root = createRoot(container);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    await act(async () => root.render(<RoleList />));
    localStorage.setItem(key, '["previous.bso"]');
    await act(async () => container.querySelector('button')!.click());
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(['previous.bso', 'assigned.bso']);
    localStorage.setItem(key, '["assigned.bso","another.bso"]');
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="unhide s/assigned.bso"]')!.click());
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(['another.bso']);
  } finally {
    await act(async () => root.unmount());
  }
});

it('refreshes an open list on a change from another tab', async () => {
  const key = 'seedit:ignored-roles:alice';
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<RoleList />));
    const retirement = 'seedit:retired:alice';
    localStorage.setItem(retirement, 'in-progress');
    localStorage.setItem(key, '["assigned.bso"]');
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key }));
    });
    expect(container.textContent).toBe('ignore_role');
    localStorage.removeItem(retirement);
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: retirement }));
    });
    expect(container.textContent).toContain('unhide');
    localStorage.removeItem(key);
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key }));
    });
    expect(container.textContent).toBe('ignore_role');
  } finally {
    await act(async () => root.unmount());
  }
});

it.each(['interrupted deletion', 'blocked writes'])('keeps both consecutive changes after %s', async (mode) => {
  const key = 'seedit:ignored-roles:alice';
  const container = document.createElement('div');
  const root = createRoot(container);
  roles['second.bso'] = roles['assigned.bso'];
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  if (mode === 'interrupted deletion') localStorage.setItem('seedit:retired:alice', 'interrupted');
  else
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('writes blocked');
    });
  try {
    await act(async () => root.render(<RoleList />));
    await act(async () => container.querySelectorAll('button').forEach((button) => button.click()));
    expect(container.querySelectorAll('[aria-label^="unhide "]')).toHaveLength(2);
    if (mode === 'interrupted deletion') expect(JSON.parse(localStorage.getItem(key)!)).toEqual(['assigned.bso', 'second.bso']);
  } finally {
    await act(async () => root.unmount());
  }
});

it('confirms, ignores and restores an assignment only for the current account, including its last assignment', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const render = async () => act(async () => root.render(<RoleList />));
  const click = async () => act(async () => container.querySelector('button')!.click());
  const confirmation = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    await render();
    await click();
    expect(confirmation).toHaveBeenCalledWith('ignore_role_confirm assigned.bso');
    expect(container.textContent).toBe('ignore_role');
    await click();
    expect(container.textContent).toContain('ignored_roles');
    expect(container.textContent).toContain('unhide');
    expect(localStorage.getItem('seedit:ignored-roles:alice')).toBe('["assigned.bso"]');
    expect(Object.keys(roles)).toEqual(['assigned.bso']);
    await act(async () => useTestAccount.setState({ id: 'bob' }));
    expect(container.textContent).toBe('ignore_role');
    await act(async () => useTestAccount.setState({ id: 'alice' }));
    await click();
    expect(container.textContent).toBe('ignore_role');
    expect(localStorage.getItem('seedit:ignored-roles:alice')).toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});

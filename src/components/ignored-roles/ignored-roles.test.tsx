// @vitest-environment jsdom

import '../../lib/test-utils/jsdom-storage';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import useVisibleAccountCommunities from '../../hooks/use-visible-account-communities';
import { IgnoreRole, IgnoredRoles } from './ignored-roles';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const useTestAccount = create(() => ({ id: 'alice' }));
const roles = vi.hoisted(() => ({ 'assigned.bso': { role: { role: 'moderator' } } }));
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
  vi.restoreAllMocks();
  localStorage.clear();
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

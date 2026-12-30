// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import useDmStore, { initialDmState } from '../../stores/use-dm-store';
import { resumeDm } from '../../stores/dm-runtime';
import DirectMessages from './direct-messages';

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', async () => {
  const { create } = await import('zustand');
  return { default: create(() => ({ accountIds: [] })) };
});
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../stores/dm-runtime', () => ({ enterDmInbox: vi.fn(), resumeDm: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each([true, false])('opens only the displayed account when the user confirms a paused inbox (modern=%s)', async (modern) => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const owner = { id: 'alice', author: 'selected-public-key' };
  vi.mocked(resumeDm).mockClear();
  useDmStore.setState({ owner, phase: 'paused' });
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <DirectMessages modern={modern} tab='requests' />
        </MemoryRouter>,
      ),
    );
    expect(host.querySelector('bdi')?.textContent).toBe(owner.author);
    expect(host.querySelector('input, textarea, form')).toBeNull();
    const button = host.querySelector('button')!;
    expect(button.textContent).toBe('dm_resume');
    expect(resumeDm).not.toHaveBeenCalled();
    await act(async () => button.click());
    expect(resumeDm).toHaveBeenCalledExactlyOnceWith(owner);
  } finally {
    await act(async () => root.unmount());
    useDmStore.setState(initialDmState(), true);
  }
});

it.each([true, false])('waits for the first account before suggesting a profile or node (modern=%s)', async (modern) => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const status = () => host.querySelector('[role=status]')?.textContent;
  accountsStore.setState({ accountIds: [] });
  useDmStore.setState({ phase: 'no-account' });
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <DirectMessages modern={modern} tab='messages' />
        </MemoryRouter>,
      ),
    );
    expect(status()).toBe('loading');
    expect(host.querySelector('input')).toBeNull();
    await act(async () => accountsStore.setState({ accountIds: ['guest'] }));
    expect(status()).toBe('dm_profile_required');
    expect(host.querySelector('input')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    useDmStore.setState(initialDmState(), true);
  }
});

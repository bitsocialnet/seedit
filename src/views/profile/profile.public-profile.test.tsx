// @vitest-environment jsdom

import { act } from 'react';
import type * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Profile from './profile';

const testState = vi.hoisted(() => ({
  forgeProfile: {
    canCreate: false,
    profile: undefined as { address: string } | undefined,
    state: { status: 'idle' } as { status: string; error?: string },
    create: vi.fn(),
  },
}));

vi.mock('react-i18next', () => ({ Trans: () => null, useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ author: { address: 'me', shortAddress: 'me' } }),
  useAccountComments: () => ({ accountComments: [] }),
  useAccountVotes: () => ({ accountVotes: [] }),
  useComment: () => undefined,
}));
vi.mock('../../hooks/use-forge-hosting', () => ({ useForgeProfile: () => testState.forgeProfile }));
vi.mock('../../hooks/use-window-width', () => ({ default: () => 1024 }));
vi.mock('../../hooks/use-sign-in', () => ({ useRequireSignIn: () => () => true, useSignIn: () => ({ available: false, signedIn: false }) }));
vi.mock('../../components/author-sidebar', () => ({ default: ({ links }: { links?: React.ReactNode }) => <aside>{links}</aside> }));

describe('Profile public profile', () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <Profile />
        </MemoryRouter>,
      ),
    );
  };

  beforeEach(() => {
    // past the first visits, so the account infobar stays closed
    localStorage.setItem('profileVisits', '4');
    testState.forgeProfile = { canCreate: false, profile: undefined, state: { status: 'idle' }, create: vi.fn() };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
  });

  it('shows nothing while the profile cannot be created on the community host', async () => {
    await render();
    expect(container.textContent).toBe('');
  });

  it('offers to create the profile, then links to it', async () => {
    testState.forgeProfile.canCreate = true;
    await render();
    expect(container.textContent).toContain('create_profile_notice');
    await act(async () => container.querySelector('button')!.click());
    expect(testState.forgeProfile.create).toHaveBeenCalledOnce();

    testState.forgeProfile = { ...testState.forgeProfile, canCreate: false, profile: { address: '12D3KooWOwner' } };
    // the mocked hook has no store subscription to re-render the memoized sidebar, so mount again
    await act(async () => root.unmount());
    root = createRoot(container);
    await render();
    expect(container.querySelector('a[href="/s/12D3KooWOwner"]')?.textContent).toBe('public_profile');
  });

  it('says why the profile could not be created', async () => {
    testState.forgeProfile = { ...testState.forgeProfile, canCreate: true, state: { status: 'failed', error: 'limit reached' } };
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('create_profile_failed');
  });
});

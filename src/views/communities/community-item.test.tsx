// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import type { Community } from '@bitsocial/bitsocial-react-hooks';
import CommunityItem from './community-item';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void) => void }).act as (cb: () => void) => void;

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => undefined, useCommunityStats: () => ({}) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../hooks/use-is-community-offline', () => ({ default: () => ({}) }));
vi.mock('../../hooks/use-is-mobile', () => ({ default: () => false }));
vi.mock('../../components/markdown', () => ({ default: () => null }));
vi.mock('../../components/subscribe-button', () => ({ default: () => null }));

it.each([
  ['12D3KooWR7nTdKZqZ1twGWMfVsXYDGp1XAKUrnYznKP651jFrizE', 's/R7nTdKZqZ1tw'],
  ['nominee.bso', 's/nominee.bso'],
])('names a community whose record has not loaded: %s', (address, name) => {
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() =>
    root.render(
      createElement(MemoryRouter, null, createElement(CommunityItem, { community: { address } as Community, index: 0 } as React.ComponentProps<typeof CommunityItem>)),
    ),
  );

  expect(Array.from(container.querySelectorAll('a')).some((link) => link.textContent === name)).toBe(true);
  act(() => root.unmount());
});

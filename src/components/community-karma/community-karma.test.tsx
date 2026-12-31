// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import type { AccountKarma } from '@bitsocial/bitsocial-react-hooks';
import CommunityKarma from './community-karma';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('renders local scores on demand, links exact addresses and clears the table when the account changes', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const render = (scores?: Record<string, AccountKarma>) =>
    act(async () =>
      root.render(
        <MemoryRouter>
          <CommunityKarma scores={scores} />
        </MemoryRouter>,
      ),
    );
  try {
    await render({});
    expect(container.innerHTML).toBe('');
    await render({ 'one.bso': { postScore: -2, replyScore: 0 } as AccountKarma });
    expect(container.querySelector('summary')?.textContent).toBe('local_community_karma');
    expect(container.querySelector('table')).toBeNull();
    const details = container.querySelector('details')!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
    });
    expect(container.querySelector('a')?.title).toBe('one.bso');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/s/one.bso');
    expect(Array.from(container.querySelectorAll('td'), (cell) => cell.textContent)).toEqual(['-2', '0']);
    await render({ 'two.bso': { postScore: 0, replyScore: 5 } as AccountKarma });
    expect(container.querySelector('a')?.title).toBe('two.bso');
    expect(Array.from(container.querySelectorAll('td'), (cell) => cell.textContent)).toEqual(['0', '5']);
    await render();
    expect(container.innerHTML).toBe('');
  } finally {
    act(() => root.unmount());
  }
});

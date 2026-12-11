// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useStartCrosspost from './use-start-crosspost';
import usePublishPostStore from '../stores/use-publish-post-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  createCrosspost: (comment: { cid: string }) => ({ cid: comment.cid, communityAddress: 'source.bso' }),
}));

let container: HTMLDivElement;
let root: Root;
let startCrosspost: ReturnType<typeof useStartCrosspost>;

const Probe = ({ comment }: { comment: Parameters<typeof useStartCrosspost>[0] }) => {
  startCrosspost = useStartCrosspost(comment);
  return null;
};

const render = (comment: Parameters<typeof useStartCrosspost>[0]) =>
  act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/'] },
        createElement(
          Routes,
          null,
          createElement(Route, { path: '/', element: createElement(Probe, { comment }) }),
          createElement(Route, { path: '/submit', element: createElement('p', null, 'submit page') }),
        ),
      ),
    );
  });

describe('useStartCrosspost', () => {
  beforeEach(() => {
    usePublishPostStore.getState().resetPublishPostStore();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('opens the submit form titled after the source, with the crosspost attached', async () => {
    usePublishPostStore.getState().setPublishPostStore({ content: 'a draft from before' });
    await render({ cid: 'Qm1', title: ' Source title ', communityAddress: 'source.bso', raw: { comment: {} } } as never);

    await act(async () => startCrosspost?.());

    const state = usePublishPostStore.getState();
    expect(state.title).toBe('Source title');
    expect(state.crosspost).toEqual({ cid: 'Qm1', communityAddress: 'source.bso' });
    expect(state.content).toBeFalsy();
    expect(container.textContent).toBe('submit page');
  });

  it('offers nothing for a comment that is not published or failed', async () => {
    await render({ title: 'pending', raw: undefined } as never);
    expect(startCrosspost).toBeUndefined();
    await render({ cid: 'Qm2', state: 'failed', raw: { comment: {} } } as never);
    expect(startCrosspost).toBeUndefined();
  });
});

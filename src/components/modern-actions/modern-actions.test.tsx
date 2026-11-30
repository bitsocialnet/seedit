// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { ModernVoteButtons } from './modern-actions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../hooks/use-upvote', () => ({ default: () => [false, vi.fn()] }));
vi.mock('../../hooks/use-downvote', () => ({ default: () => [false, vi.fn()] }));
vi.mock('../../hooks/use-failed-comment-actions', () => ({ default: () => ({}) }));
vi.mock('../modern-layout', () => ({ modernStyles: {} }));

let container: HTMLDivElement;
let root: Root;

const render = (comment: Partial<Comment>, disabled?: boolean) =>
  act(async () => root.render(createElement(ModernVoteButtons, { comment: comment as Comment, score: '1', disabled })));
const voteButtonsDisabled = () => Array.from(container.querySelectorAll('button')).map((button) => button.disabled);

describe('ModernVoteButtons', () => {
  beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('takes votes on a published post', async () => {
    await render({ cid: 'post' });
    expect(voteButtonsDisabled()).toEqual([false, false]);
  });

  it.each([
    ['pending', {}],
    ['locked', { cid: 'post', locked: true }],
    ['archived', { cid: 'post', archived: true }],
    ['removed', { cid: 'post', removed: true }],
  ])('takes no votes on a %s post without being told', async (_, comment) => {
    await render(comment);
    expect(voteButtonsDisabled()).toEqual([true, true]);
  });

  it('takes no votes in a thread the caller marks closed', async () => {
    await render({ cid: 'reply' }, true);
    expect(voteButtonsDisabled()).toEqual([true, true]);
  });
});

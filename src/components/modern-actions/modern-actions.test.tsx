// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { ModernVoteButtons, ModernFailedPublishNotice } from './modern-actions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../hooks/use-upvote', () => ({ default: () => [false, vi.fn()] }));
vi.mock('../../hooks/use-downvote', () => ({ default: () => [false, vi.fn()] }));
const saveAgain = vi.fn();
let hasSaveError = true;
const retry = vi.fn();
const abandon = vi.fn();
vi.mock('../../hooks/use-failed-comment-actions', () => ({
  default: ({ state }: Comment) => ({
    saveAgain: hasSaveError && state !== 'failed' ? saveAgain : undefined,
    canAbandon: state === 'unconfirmed' || state === 'failed',
    canRetry: state === 'failed',
    retry,
    abandon,
    notice: state === 'unconfirmed' ? 'publish_unconfirmed_notice' : undefined,
  }),
}));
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

it.each(['pending', 'unconfirmed'])('offers a local save without resending a %s post', async (state) => {
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    const comment = { state, publishingState: state === 'pending' ? 'cancellation-pending' : 'unconfirmed' };
    await act(() => root.render(<ModernFailedPublishNotice comment={comment} />));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('cancelled_draft_save_error');
    const button = (label: string) => Array.from(container.querySelectorAll('button')).find((element) => element.textContent === label);
    expect(button('retry_publish')).toBeUndefined();
    expect(Boolean(button('abandon_publish'))).toBe(state === 'unconfirmed');
    expect(container.textContent?.includes('publish_unconfirmed_notice')).toBe(state === 'unconfirmed');
    expect(container.textContent).not.toContain('failed_publish_notice');
    saveAgain.mockClear();
    await act(() => button('try_saving_again')?.click());
    expect(saveAgain).toHaveBeenCalledOnce();
  } finally {
    await act(() => root.unmount());
  }
});

it.each(['failed', 'unconfirmed'])('protects %s draft controls across a remount until 500 ms after a slow save', async (state) => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const draft = { accountId: 'owner', publishAttemptId: state };
  const write = Promise.withResolvers<void>();
  saveAgain.mockClear().mockReturnValueOnce(write.promise);
  retry.mockClear();
  abandon.mockClear();
  vi.useFakeTimers();
  const click = (button: HTMLButtonElement, detail: number, clientX = 90) =>
    act(() => {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail, clientX, clientY: 158 }));
    });
  try {
    const pending = state === 'failed' ? { state: 'pending', publishingState: 'cancellation-pending' } : { state, publishingState: state };
    await act(() => root.render(<ModernFailedPublishNotice comment={{ ...draft, ...pending }} />));
    await click(container.querySelector('button')!, 1);
    await act(() => root.render(null));
    await vi.advanceTimersByTimeAsync(1000);
    expect(saveAgain).toHaveBeenCalledOnce();
    hasSaveError = false;

    await act(() => root.render(<ModernFailedPublishNotice comment={{ ...draft, state, publishingState: state }} />));
    const buttons = container.querySelectorAll('button');
    const remove = buttons[buttons.length - 1];
    const target = buttons[0];
    await click(target, 1);
    await act(async () => write.resolve());
    await vi.advanceTimersByTimeAsync(499);
    await click(target, 2);
    // WebKit emits separate single clicks when the second tap lands on a new control.
    await click(target, 1);
    await click(remove, 1, 93);
    expect(retry).not.toHaveBeenCalled();
    expect(abandon).not.toHaveBeenCalled();

    await click(remove, 0);
    expect(abandon).toHaveBeenCalledOnce();
    await click(remove, 1, 220);
    expect(abandon).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await click(target, 1);
    expect(retry).toHaveBeenCalledTimes(state === 'failed' ? 1 : 0);
    expect(abandon).toHaveBeenCalledTimes(state === 'failed' ? 2 : 3);
  } finally {
    hasSaveError = true;
    write.resolve();
    await vi.runOnlyPendingTimersAsync();
    vi.useRealTimers();
    await act(() => root.unmount());
  }
});

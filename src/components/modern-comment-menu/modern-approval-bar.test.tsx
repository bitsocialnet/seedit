// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ModernApprovalBar from './modern-approval-bar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  roles: {} as Record<string, { role: string }>,
  publishedOptions: [] as Record<string, any>[],
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ author: { address: 'me' } }),
  useCommunity: () => ({ roles: testState.roles }),
  useEditedComment: () => ({ editedComment: undefined }),
  // like the hooks, publishCommentModeration publishes the options of the render that returned it
  usePublishCommentModeration: (options: Record<string, any>) => ({ publishCommentModeration: async () => testState.publishedOptions.push(options) }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../modern-layout', () => ({ modernStyles: {} }));

const pendingPost = { cid: 'pending-cid', communityAddress: 'example.bso', pendingApproval: true };

let container: HTMLDivElement;
let root: Root;

const render = (comment: Record<string, any>) => act(async () => root.render(createElement(ModernApprovalBar, { comment })));
const button = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((element) => element.textContent === label)!;
const click = (element: HTMLElement) => act(async () => element.click());
const radio = (label: string) =>
  Array.from(container.querySelectorAll('label'))
    .find((element) => element.textContent?.includes(label))!
    .querySelector<HTMLInputElement>('input[type="radio"]')!;
const typeReason = (value: string) =>
  act(async () => {
    const input = container.querySelector<HTMLInputElement>('dialog input[type="text"]')!;
    // React tracks the input's value, so set it through the native setter for onChange to fire
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const submitRejection = () => click(container.querySelector<HTMLButtonElement>('dialog button[type="submit"]')!);
const published = () => testState.publishedOptions.map((options) => options.commentModeration);

describe('ModernApprovalBar', () => {
  beforeEach(() => {
    testState.roles = { me: { role: 'moderator' } };
    testState.publishedOptions = [];
    // jsdom lacks modal dialogs; opening one only needs to mark it open.
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('shows nothing on a comment that is not held for approval, or to someone who does not moderate its community', async () => {
    await render({ ...pendingPost, pendingApproval: undefined });
    expect(container.innerHTML).toBe('');

    testState.roles = { me: { role: 'author' } as { role: string } };
    await render(pendingPost);
    expect(container.innerHTML).toBe('');
  });

  it('approves the comment in its community', async () => {
    await render(pendingPost);
    await click(button('approve'));

    expect(testState.publishedOptions[0]).toMatchObject({ commentCid: 'pending-cid', communityAddress: 'example.bso' });
    expect(published()).toEqual([{ approved: true }]);
  });

  it('rejects by telling the author by default, with the reason they typed', async () => {
    await render(pendingPost);
    await click(button('reject'));
    expect(container.querySelector('dialog')?.open).toBe(true);
    expect(radio('reject_tell_author').checked).toBe(true);

    await typeReason('duplicate');
    await submitRejection();

    expect(published()).toEqual([{ approved: false, removed: true, reason: 'duplicate' }]);
    expect(container.querySelector('dialog')).toBeNull();
  });

  it('rejects spam with approved false alone, which pkc-js purges without notifying the author', async () => {
    await render(pendingPost);
    await click(button('reject'));
    await click(radio('reject_as_spam'));
    await submitRejection();

    expect(published()).toEqual([{ approved: false }]);
  });

  it('publishes nothing when the moderator cancels the rejection', async () => {
    await render(pendingPost);
    await click(button('reject'));
    await click(button('cancel'));

    expect(testState.publishedOptions).toEqual([]);
    expect(container.querySelector('dialog')).toBeNull();
  });
});

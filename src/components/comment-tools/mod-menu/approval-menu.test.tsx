// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ApprovalMenu from './approval-menu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  editedComment: undefined as Record<string, any> | undefined,
  publishedOptions: [] as Record<string, any>[],
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useEditedComment: () => ({ editedComment: testState.editedComment }),
  // like the hooks, publishCommentModeration publishes the options of the render that returned it
  usePublishCommentModeration: (options: Record<string, any>) => ({ publishCommentModeration: async () => testState.publishedOptions.push(options) }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const comment = { cid: 'pending-cid', communityAddress: 'example.bso', pendingApproval: true };

let container: HTMLDivElement;
let root: Root;

const render = () => act(async () => root.render(createElement('ul', null, createElement(ApprovalMenu, { comment }))));
const button = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((element) => element.textContent === label)!;
const click = (element: HTMLElement) => act(async () => element.click());
const radio = (label: string) =>
  Array.from(container.querySelectorAll('label'))
    .find((element) => element.textContent?.includes(label))!
    .querySelector<HTMLInputElement>('input[type="radio"]')!;
const reasonInput = () => container.querySelector<HTMLInputElement>('input[type="text"]')!;
const typeReason = (value: string) =>
  act(async () => {
    // React tracks the input's value, so set it through the native setter for onChange to fire
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(reasonInput(), value);
    reasonInput().dispatchEvent(new Event('input', { bubbles: true }));
  });
const submitRejection = () =>
  click(Array.from(container.querySelectorAll<HTMLButtonElement>('button[type="submit"]')).find((element) => element.textContent === 'reject')!);
const published = () => testState.publishedOptions.map((options) => options.commentModeration);

describe('ApprovalMenu', () => {
  beforeEach(() => {
    testState.editedComment = undefined;
    testState.publishedOptions = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('approves the comment in its community', async () => {
    await render();
    await click(button('approve'));

    expect(testState.publishedOptions).toHaveLength(1);
    expect(testState.publishedOptions[0]).toMatchObject({ commentCid: 'pending-cid', communityAddress: 'example.bso' });
    expect(published()).toEqual([{ approved: true }]);
  });

  it('rejects by telling the author by default, so the comment is kept and its author notified even without a reason', async () => {
    await render();
    await click(button('reject'));
    expect(radio('reject_tell_author').checked).toBe(true);
    expect(radio('reject_as_spam').checked).toBe(false);

    await submitRejection();

    expect(published()).toEqual([{ approved: false, removed: true }]);
  });

  it('sends the reason to the author with the rejection, trimmed', async () => {
    await render();
    await click(button('reject'));
    await typeReason('  off topic  ');
    await submitRejection();

    expect(published()).toEqual([{ approved: false, removed: true, reason: 'off topic' }]);
  });

  it('rejects spam with approved false alone, which pkc-js purges without notifying the author', async () => {
    await render();
    await click(button('reject'));
    await typeReason('typed before choosing spam');
    await click(radio('reject_as_spam'));
    expect(reasonInput().disabled).toBe(true);

    await submitRejection();

    expect(published()).toEqual([{ approved: false }]);
  });

  it("shows the moderator's decision in place of the buttons once it is published", async () => {
    testState.editedComment = { ...comment, approved: false };
    await render();

    expect(container.textContent).toBe('rejected');
    expect(container.querySelector('button')).toBeNull();
  });
});

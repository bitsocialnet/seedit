// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReplyForm from './reply-form';
import ModernReplyForm from '../modern-reply-form';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  analyticsMock: vi.fn(),
  publishReply: vi.fn(),
  setLink: vi.fn(),
  publishReplyOptions: {} as { content?: string; link?: string; spoiler?: boolean; nsfw?: boolean },
}));

vi.mock('../../lib/analytics', () => ({ trackPostingEvent: (...args: unknown[]) => testState.analyticsMock(...args) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useCommunity: () => ({}) }));
vi.mock('../../hooks/use-is-community-offline', () => ({ default: () => ({ isOffline: false, offlineTitle: '' }) }));
vi.mock('../../hooks/use-community-identifier', () => ({ getCommunityIdentifier: (address: string) => address }));
vi.mock('../../hooks/use-publish-reply', () => ({
  default: () => ({
    publishReply: testState.publishReply,
    publishReplyOptions: testState.publishReplyOptions,
    replyIndex: undefined,
    resetPublishReplyOptions: vi.fn(),
    setPublishReplyOptions: { content: vi.fn(), link: testState.setLink, spoiler: vi.fn(), nsfw: vi.fn() },
  }),
}));
vi.mock('../markdown', () => ({ default: () => null }));
vi.mock('../modern-layout', () => ({ modernStyles: {} }));

let container: HTMLDivElement;
let root: Root;

const renderAndSave = async (publishReplyOptions: { content?: string; link?: string }) => {
  testState.publishReplyOptions = publishReplyOptions;
  await act(async () => {
    root.render(createElement(ReplyForm, { cid: 'parent-cid', communityAddress: 'example.bso', postCid: 'post-cid' }));
  });
  const saveButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'save');
  await act(async () => saveButton?.click());
};

describe('ReplyForm posting analytics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('alert', vi.fn());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('links to the Seedit Markdown guide above the examples and shows a closing spoiler tag', async () => {
    await act(async () => root.render(createElement(ReplyForm, { cid: 'parent-cid', communityAddress: 'example.bso', postCid: 'post-cid' })));
    const toggle = container.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
    expect(toggle?.textContent).toBe('formatting_help');
    expect(toggle.type).toBe('button');
    await act(async () => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const table = container.querySelector('table')!;
    const link = container.querySelector('a')!;
    expect(link?.getAttribute('href')).toBe('https://github.com/bitsocialnet/seedit/blob/master/docs/markdown.md');
    expect(link.textContent).toContain('Markdown');
    expect(link.textContent).toContain('formatting_help');
    expect(link.target).toBe('_blank');
    expect(link.relList.contains('noreferrer')).toBe(true);
    expect(link.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(table.textContent).toContain('<spoiler>Bitsocial</spoiler>');
    await act(async () => toggle.click());
    expect(container.querySelector('table')).toBeNull();
    expect(testState.publishReply).not.toHaveBeenCalled();
  });

  it.each([
    [{}, 'empty_comment_alert'],
    [{ content: 'Reply body', link: 'not a url' }, 'invalid_url_alert'],
  ])('counts a reply the form rejects, without publishing it (%o)', async (publishReplyOptions, alertKey) => {
    await renderAndSave(publishReplyOptions);
    expect(alert).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(alertKey);
    expect(container.querySelector('[aria-invalid="true"]')).not.toBeNull();
    expect(testState.publishReply).not.toHaveBeenCalled();
    expect(testState.analyticsMock.mock.calls).toEqual([['post_validation_failed', { kind: 'reply' }]]);
  });

  it('keeps the modern link field focused when clearing a broken link to replace it', async () => {
    testState.publishReplyOptions = { content: 'Reply body', link: 'not a url' };
    const render = async () =>
      act(async () => root.render(createElement(ModernReplyForm, { cid: 'parent-cid', communityAddress: 'example.bso', postCid: 'post-cid', submitLabel: 'reply' })));
    const input = () => container.querySelector<HTMLInputElement>('input[aria-label="media_url"]')!;
    const edit = async (value: string) => {
      testState.setLink.mockImplementationOnce((next: string) => {
        testState.publishReplyOptions = { ...testState.publishReplyOptions, link: next || undefined };
      });
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value);
        input().dispatchEvent(new Event('input', { bubbles: true }));
      });
      await render();
    };
    await render();
    await act(async () => input().focus());
    await edit('');
    expect(input()).toBe(document.activeElement);
    await edit('https://example.com/new.png');
    expect(input().value).toBe('https://example.com/new.png');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
  });

  it('lets a modern reply discard a malformed link carried from a classic draft', async () => {
    testState.publishReplyOptions = { content: 'Reply body', link: 'not a url' };
    await act(async () => root.render(createElement(ModernReplyForm, { cid: 'parent-cid', communityAddress: 'example.bso', postCid: 'post-cid', submitLabel: 'reply' })));
    const form = container.querySelector('form')!;
    expect(form.querySelector('[role="alert"]')?.textContent).toBe('invalid_url_alert');
    expect(form.querySelector<HTMLButtonElement>('[type="submit"]')?.disabled).toBe(true);
    await act(async () => form.requestSubmit());
    expect(testState.publishReply).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
    await act(async () => form.querySelector<HTMLButtonElement>('button[aria-label="remove"]')!.click());
    expect(testState.setLink).toHaveBeenCalledWith('');
  });

  it('publishes a valid reply with its own attempt and sends nothing for the submit', async () => {
    await renderAndSave({ content: 'Reply body' });
    expect(testState.publishReply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ finish: expect.any(Function), verify: expect.any(Function) }));
    expect(testState.analyticsMock).not.toHaveBeenCalled();

    testState.publishReply.mock.calls[0][0].finish('post_publish_failed');
    expect(testState.analyticsMock.mock.calls).toEqual([['post_publish_failed', { kind: 'reply' }]]);
  });

  it('shows the link, spoiler and nsfw kept in the reply draft each time the options are shown', async () => {
    testState.publishReplyOptions = { content: 'Reply body', link: 'https://example.com/image.png', spoiler: true, nsfw: true };
    await act(async () => {
      root.render(createElement(ReplyForm, { cid: 'parent-cid', communityAddress: 'example.bso', postCid: 'post-cid' }));
    });
    const toggleOptions = (text: string) =>
      act(async () => (Array.from(container.querySelectorAll('span')).find((span) => span.textContent === text) as HTMLElement).click());

    for (const [show, hide] of [
      ['options', 'hide_options'],
      ['options', 'hide_options'],
    ]) {
      await toggleOptions(show);
      const [link] = Array.from(container.querySelectorAll<HTMLInputElement>('input:not([type])'));
      const [spoiler, nsfw] = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
      expect(link.value).toBe('https://example.com/image.png');
      expect(spoiler.checked).toBe(true);
      expect(nsfw.checked).toBe(true);
      await toggleOptions(hide);
    }
  });
});

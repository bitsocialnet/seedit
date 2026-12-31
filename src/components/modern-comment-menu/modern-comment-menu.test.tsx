// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ModernCommentMenu, { BanDaysInput, ModernEditForm } from './modern-comment-menu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  roles: {} as Record<string, { role: string }>,
  useDeleteComment: vi.fn(),
  toggleDeleted: vi.fn(),
  saveModeration: vi.fn().mockResolvedValue(true),
  setFlag: vi.fn(),
  update: vi.fn(),
  saveEdit: vi.fn(),
  canSaveEdit: true,
  startCrosspost: vi.fn(),
  account: { author: { address: 'me' } } as Record<string, unknown>,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => testState.account,
  useCommunity: () => ({ roles: testState.roles }),
  useSaveComment: () => ({ saved: false, saveComment: vi.fn(), unsaveComment: vi.fn() }),
  useBlock: () => ({ blocked: false, block: vi.fn(), unblock: vi.fn() }),
}));
vi.mock('react-i18next', () => ({ Trans: () => null, useTranslation: () => ({ t: (key: string) => key }) }));
// The menu library's own behavior is not under test: every item renders, and selecting one calls onSelect.
vi.mock('@ui-sdk/react/menu', () => ({
  Menu: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  MenuTrigger: ({ children, ...props }: { children: React.ReactNode }) => createElement('button', props, children),
  MenuContent: ({ children }: { children: React.ReactNode }) => createElement('div', { role: 'menu' }, children),
  MenuItem: ({ children, onSelect }: { children: React.ReactNode; onSelect: () => void }) => createElement('button', { role: 'menuitem', onClick: onSelect }, children),
  MenuSeparator: () => createElement('hr'),
}));
vi.mock('../../hooks/use-delete-comment', () => ({ default: testState.useDeleteComment }));
vi.mock('../../hooks/use-comment-moderation', () => ({
  default: () => ({
    post: { parentCid: undefined },
    moderation: { removed: false },
    banDays: 1,
    setFlag: testState.setFlag,
    setBanned: vi.fn(),
    setBanDays: vi.fn(),
    setReason: vi.fn(),
    save: testState.saveModeration,
  }),
}));
vi.mock('../../hooks/use-comment-edit', () => ({
  default: () => ({ options: { content: 'old text' }, update: testState.update, save: testState.saveEdit, canSave: testState.canSaveEdit }),
}));
vi.mock('../../hooks/use-community-identifier', () => ({ getCommunityIdentifier: (address: string) => ({ name: address }) }));
vi.mock('../modern-layout', () => ({ modernStyles: {} }));
vi.mock('../../hooks/use-start-crosspost', () => ({
  default: (comment?: { cid?: string; raw?: { comment?: unknown } }) => (comment?.cid && comment.raw?.comment ? testState.startCrosspost : undefined),
}));

let container: HTMLDivElement;
let root: Root;

const items = () => Array.from(container.querySelectorAll('[role="menuitem"]')).map((item) => item.textContent);
const item = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find((element) => element.textContent?.startsWith(label))!;
const render = (element: React.ReactElement) => act(async () => root.render(element));

describe('ModernCommentMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.roles = {};
    testState.account = { author: { address: 'me' } };
    testState.useDeleteComment.mockReturnValue({ deleted: false, toggleDeleted: testState.toggleDeleted });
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

  it("offers another author's comment saving, hiding, and blocking only", async () => {
    await render(
      createElement(ModernCommentMenu, {
        comment: { cid: 'c', communityAddress: 'example.bso', author: { address: 'them', shortAddress: 'them' } },
        onEdit: vi.fn(),
        className: '',
      }),
    );
    expect(items()).toEqual(['save', 'hide', 'block u/them', 'block s/example.bso']);
    expect(testState.useDeleteComment).not.toHaveBeenCalled();
  });

  it('offers unblocking the directory that blocked the community, as unblocking the community alone would not last', async () => {
    testState.account = { author: { address: 'me' }, blockedAddresses: { 'example.bso': true }, seeditBlockedDirectories: { news: { addedAddresses: ['example.bso'] } } };
    await render(
      createElement(ModernCommentMenu, {
        comment: { cid: 'c', communityAddress: 'example.bso', author: { address: 'them', shortAddress: 'them' } },
        className: '',
      }),
    );
    expect(items()).toEqual(['save', 'hide', 'block u/them', 'unblock_directory']);
  });

  it("offers the author's own comment editing and a confirmed delete", async () => {
    const onEdit = vi.fn();
    await render(createElement(ModernCommentMenu, { comment: { cid: 'c', communityAddress: 'example.bso', author: { address: 'me' } }, onEdit, className: '' }));
    expect(items()).toEqual(['save', 'hide', 'block s/example.bso', 'edit', 'delete']);
    expect(testState.useDeleteComment).toHaveBeenCalledWith('c');

    await act(async () => item('edit').click());
    expect(onEdit).toHaveBeenCalledTimes(1);

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await act(async () => item('delete').click());
    expect(testState.toggleDeleted).not.toHaveBeenCalled();
    await act(async () => item('delete').click());
    expect(testState.toggleDeleted).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('offers undelete instead of edit and delete for a deleted comment by the author', async () => {
    testState.useDeleteComment.mockReturnValue({ deleted: true, toggleDeleted: testState.toggleDeleted });
    await render(createElement(ModernCommentMenu, { comment: { cid: 'c', author: { address: 'me' } }, onEdit: vi.fn(), className: '' }));
    expect(items()).toEqual(['save', 'hide', 'undelete']);
  });

  it('lets a moderator open the moderation dialog and publish it', async () => {
    testState.roles = { me: { role: 'moderator' } };
    await render(createElement(ModernCommentMenu, { comment: { cid: 'c', communityAddress: 'example.bso', author: { address: 'them' } }, className: '' }));
    expect(items()).toContain('moderation');
    expect(testState.useDeleteComment).not.toHaveBeenCalled();

    await act(async () => item('moderation').click());
    const dialog = container.querySelector('dialog')!;
    expect(dialog.open).toBe(true);

    const removed = Array.from(dialog.querySelectorAll('label'))
      .find((label) => label.textContent === 'removed')!
      .querySelector('input')!;
    await act(async () => removed.click());
    expect(testState.setFlag).toHaveBeenCalledWith('removed', true);

    await act(async () => dialog.querySelector('form')!.requestSubmit());
    expect(testState.saveModeration).toHaveBeenCalledTimes(1);
    expect(container.querySelector('dialog')).toBeNull();
  });

  it('offers a published post crossposting, and a reply none', async () => {
    const raw = { comment: {} };
    await render(createElement(ModernCommentMenu, { comment: { cid: 'p', raw, communityAddress: 'example.bso', author: { address: 'them' } }, className: '' }));
    expect(items().slice(0, 3)).toEqual(['save', 'hide', 'crosspost']);
    await act(async () => item('crosspost').click());
    expect(testState.startCrosspost).toHaveBeenCalledTimes(1);

    await render(
      createElement(ModernCommentMenu, { comment: { cid: 'r', parentCid: 'p', raw, communityAddress: 'example.bso', author: { address: 'them' } }, className: '' }),
    );
    expect(items()).not.toContain('crosspost');
  });

  it('leaves crosspost out for a post with a crosspost button, and hide too where it has an x', async () => {
    const comment = { cid: 'p', raw: { comment: {} }, communityAddress: 'example.bso', author: { address: 'them', shortAddress: 'them' } };
    await render(createElement(ModernCommentMenu, { comment, className: '', hasCrosspostButton: true }));
    expect(items()).toEqual(['save', 'hide', 'block u/them', 'block s/example.bso']);

    await render(createElement(ModernCommentMenu, { comment, className: '', hasCrosspostButton: true, hasHideButton: true }));
    expect(items()).toEqual(['save', 'block u/them', 'block s/example.bso']);
  });

  it('shows nothing for a comment still publishing', async () => {
    await render(createElement(ModernCommentMenu, { comment: { author: { address: 'me' } }, className: '' }));
    expect(container.innerHTML).toBe('');
    expect(testState.useDeleteComment).not.toHaveBeenCalled();
  });
});

describe('ModernEditForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.canSaveEdit = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('keeps an invalid edit open even when the form is submitted directly', async () => {
    testState.canSaveEdit = false;
    const onClose = vi.fn();
    await render(createElement(ModernEditForm, { cid: 'c', onClose }));
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.saveEdit).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    expect(container.textContent).toContain('empty_comment_alert');
  });

  it('saves the edit and closes, or closes without saving on cancel', async () => {
    const onClose = vi.fn();
    await render(createElement(ModernEditForm, { cid: 'c', onClose }));
    expect(container.querySelector('textarea')?.value).toBe('old text');

    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.saveEdit).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => container.querySelector<HTMLButtonElement>('button[type="button"]')!.click());
    expect(testState.saveEdit).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('BanDaysInput', () => {
  const onChange = vi.fn();
  // the ban's length lives in the moderation hook, so the harness holds it in state the same way
  const Harness = ({ initialDays }: { initialDays: number }) => {
    const [days, setDays] = React.useState(initialDays);
    return createElement(BanDaysInput, {
      days,
      label: 'ban user for days',
      onChange: (next: number) => {
        onChange(next);
        setDays(next);
      },
    });
  };
  const input = () => container.querySelector('input')!;
  const type = async (value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value);
      input().dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  beforeEach(() => {
    onChange.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('lets the field be cleared to type another length, without putting 1 back first', async () => {
    await render(createElement(Harness, { initialDays: 1 }));
    expect(input().value).toBe('1');

    await type('');
    expect(input().value).toBe('');
    expect(onChange).not.toHaveBeenCalled();

    await type('7');
    expect(input().value).toBe('7');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(7);
  });

  it('shows the length the ban kept once a field left empty loses focus', async () => {
    await render(createElement(Harness, { initialDays: 3 }));
    await type('');
    await act(async () => {
      input().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(input().value).toBe('3');
    expect(onChange).not.toHaveBeenCalled();
  });
});

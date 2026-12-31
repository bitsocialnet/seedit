// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GoldPurchaseClasses } from '../../components/gold-purchase';
import ModernGold from './modern-gold';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

vi.mock('../../components/gold-purchase', () => ({
  default: ({ classes }: { classes: GoldPurchaseClasses }) =>
    createElement('section', { 'data-gold-purchase': true }, createElement('button', { className: classes.payButton }, 'pay')),
}));
vi.mock('../../components/modern-layout', () => ({
  ModernColumns: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  modernStyles: { primaryButton: 'primaryButton', sentenceCase: 'sentenceCase' },
}));

let container: HTMLDivElement;
let root: Root;

const render = async () => {
  await act(async () => {
    root.render(createElement(HashRouter, null, createElement(ModernGold)));
    await vi.dynamicImportSettled();
  });
};

describe('ModernGold', () => {
  beforeEach(() => {
    vi.stubGlobal('scrollTo', vi.fn());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('shows the purchase box with the modern primary button above the questions, and says gold can be bought', async () => {
    await render();

    expect(container.querySelector('h1')?.textContent).toBe('Seedit Gold');
    const box = container.querySelector('[data-gold-purchase]');
    expect(box).not.toBeNull();
    expect(box!.querySelector('button')!.className.split(' ')).toContain('primaryButton');
    expect(container.textContent).not.toContain('not available yet');
    expect(container.textContent).toContain('Yes. You can buy or renew it on this page');
    // The box sits above the questions, under the notice.
    const toc = container.querySelector('ul')!;
    expect(box!.compareDocumentPosition(toc) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

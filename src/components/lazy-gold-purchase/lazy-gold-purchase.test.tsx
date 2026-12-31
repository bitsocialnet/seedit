// @vitest-environment jsdom

import * as React from 'react';
import { createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoldFaq } from '../../views/gold/gold';
import ModernGold from '../../views/modern-gold';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

vi.mock('../gold-purchase', () => {
  throw new Error('Failed to fetch dynamically imported module');
});
vi.mock('../modern-layout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../modern-layout')>()),
  ModernColumns: ({ children }: { children: React.ReactNode }) => createElement('main', null, children),
}));

let root: Root;
let container: HTMLDivElement;

const pages: [string, ComponentType][] = [
  ['the classic gold page', GoldFaq],
  ['the modern gold page', ModernGold],
];

describe('a purchase box that could not be downloaded', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it.each(pages)('leaves %s readable, says so and offers a retry', async (_name, Page) => {
    await act(async () => {
      root.render(createElement(HashRouter, null, createElement(Page)));
      await vi.dynamicImportSettled();
    });

    expect(container.textContent).toContain('support the continued development and operation of Seedit');
    const alert = container.querySelector('#buy')?.parentElement?.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('gold_buy_load_failed');
    expect(alert?.querySelector('button')?.textContent).toBe('retry');
  });
});

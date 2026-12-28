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

const testState = vi.hoisted(() => ({
  deploymentId: undefined as string | undefined,
  /** The deployment id that was configured each time the purchase code was loaded. */
  purchaseLoadedFor: [] as (string | undefined)[],
}));

// No deployment is configured unless a test sets one, whatever a developer's .env says.
vi.mock('../../lib/gold-deployment-id', () => ({
  get GOLD_DEPLOYMENT_ID() {
    return testState.deploymentId;
  },
}));
// The purchase box brings the wallet library with it, so the page must load it only when there is something to buy.
vi.mock('../../components/gold-purchase', () => {
  testState.purchaseLoadedFor.push(testState.deploymentId);
  return {
    default: ({ classes }: { classes: GoldPurchaseClasses }) =>
      createElement('section', { 'data-gold-purchase': true }, createElement('button', { className: classes.payButton }, 'pay')),
  };
});
vi.mock('../../components/modern-layout', () => ({
  ModernColumns: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  modernStyles: { primaryButton: 'primaryButton', sentenceCase: 'sentenceCase' },
}));

let container: HTMLDivElement;
let root: Root;

const render = async (deploymentId?: string) => {
  testState.deploymentId = deploymentId;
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

  it('says gold is not available yet, offers nothing to buy and does not load the purchase code while no gold contract is configured', async () => {
    await render();

    expect(container.querySelector('h1')?.textContent).toBe('Seedit Gold');
    expect(container.textContent).toContain('not available yet');
    expect(container.textContent).toContain('no purchase, activation, or renewal flow yet');
    expect(container.querySelector('[data-gold-purchase]')).toBeNull();
    // Whatever order the tests run in, the purchase code was only ever loaded with a deployment configured.
    expect(testState.purchaseLoadedFor.every(Boolean)).toBe(true);
  });

  it('shows the purchase box with the modern primary button once a gold contract is configured, and stops saying gold is unavailable', async () => {
    await render('31337:0x5FbDB2315678afecffa0e53a2eb9c2A0e5c1D3');

    const box = container.querySelector('[data-gold-purchase]');
    expect(box).not.toBeNull();
    expect(box!.querySelector('button')!.className.split(' ')).toContain('primaryButton');
    expect(testState.purchaseLoadedFor).toContain('31337:0x5FbDB2315678afecffa0e53a2eb9c2A0e5c1D3');
    expect(container.textContent).not.toContain('not available yet');
    expect(container.textContent).toContain('Yes. You can buy or renew it on this page');
    // The box sits above the questions, under the notice.
    const toc = container.querySelector('ul')!;
    expect(box!.compareDocumentPosition(toc) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

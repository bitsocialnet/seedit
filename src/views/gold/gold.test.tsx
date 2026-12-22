// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GoldPurchaseClasses } from '../../components/gold-purchase';
import { GoldFaq } from './gold';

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
    default: ({ classes }: { classes: GoldPurchaseClasses }) => createElement('section', { 'data-gold-purchase': true, className: classes.box }),
  };
});

let root: Root;
let container: HTMLDivElement;

const renderGoldFaq = () =>
  act(() => {
    root.render(createElement(HashRouter, null, createElement(GoldFaq)));
  });

const tocTargets = () => Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href*="#/gold#"]')).map((link) => link.getAttribute('href')!.split('#').pop());

describe('GoldFaq', () => {
  beforeEach(() => {
    testState.deploymentId = undefined;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('states that seedit gold is planned and not purchasable yet', () => {
    renderGoldFaq();

    expect(container.textContent).toContain('not available yet');
    expect(container.textContent).toContain('no purchase, activation, or renewal flow yet');
  });

  it('documents the two benefits and the crypto-only yearly pricing', () => {
    renderGoldFaq();

    expect(container.textContent).toContain('publishing without solving a challenge');
    expect(container.textContent).toContain('$30 for 1 year, or $60 for 3 years');
    expect(container.textContent).toContain('crypto-only checkout');
  });

  it('states how net proceeds will support Seedit', () => {
    renderGoldFaq();

    expect(container.textContent).toContain('support the continued development and operation of Seedit');
    expect(container.textContent).toContain('compensating core contributors');
    expect(container.textContent).toContain('Any future allocation to buying or burning BSO will be disclosed separately');
    expect(container.textContent).toContain('public on-chain transactions');
    expect(container.textContent).not.toContain('automatically in the smart contract');
  });

  it('links directory vote eligibility to the default community list route', () => {
    renderGoldFaq();

    const directoryLinks = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).filter((link) => link.getAttribute('href') === '#/communities/directories');

    expect(directoryLinks.length).toBeGreaterThan(0);
  });

  it.each([undefined, '31337:0x5FbDB2315678afecffa0e53a2eb9c2A0e5c1D3'])(
    'says votes do not move the s/ routes or the default communities (deployment %s)',
    async (deploymentId) => {
      testState.deploymentId = deploymentId;
      await act(async () => {
        root.render(createElement(HashRouter, null, createElement(GoldFaq)));
        await vi.dynamicImportSettled();
      });

      expect(container.textContent).toContain('The s/ routes and the default community list do not follow votes');
      expect(container.textContent).not.toContain("decide Seedit's default community list");
      expect(container.textContent).not.toContain('voted toward being listed');
    },
  );

  it('gives every question in the table of contents a matching section anchor', () => {
    renderGoldFaq();

    expect(tocTargets().length).toBeGreaterThan(0);
    for (const target of tocTargets()) {
      expect(container.querySelector(`#${target}`)).not.toBeNull();
    }
  });

  it('offers nothing to buy, and does not load the purchase code, while no gold contract is configured', async () => {
    await act(async () => {
      root.render(createElement(HashRouter, null, createElement(GoldFaq)));
      await vi.dynamicImportSettled();
    });

    expect(container.querySelector('[data-gold-purchase]')).toBeNull();
    // Whatever order the tests run in, the purchase code was only ever loaded with a deployment configured.
    expect(testState.purchaseLoadedFor.every(Boolean)).toBe(true);
  });

  describe('once a gold contract is configured', () => {
    const renderOnSale = async () => {
      testState.deploymentId = '31337:0x5FbDB2315678afecffa0e53a2eb9c2A0e5c1D3';
      await act(async () => {
        root.render(createElement(HashRouter, null, createElement(GoldFaq)));
        await vi.dynamicImportSettled();
      });
    };

    it('shows the purchase box between the notice and the questions', async () => {
      await renderOnSale();

      const box = container.querySelector('[data-gold-purchase]');
      expect(box).not.toBeNull();
      expect(box!.className).not.toBe('');
      expect(testState.purchaseLoadedFor).toContain(testState.deploymentId);
      const toc = container.querySelector('ul')!;
      expect(box!.compareDocumentPosition(toc) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('stops saying gold is planned or unavailable', async () => {
      await renderOnSale();

      for (const stale of [
        'not available yet',
        'nothing to buy',
        'no purchase, activation, or renewal flow yet',
        'planned',
        // The contract also sells longer terms than a year.
        'yearly',
        'upcoming',
        'When it launches',
        'When gold launches',
        'will be sold',
        'Pricing is not final',
        'Purchases will',
      ]) {
        expect(container.textContent).not.toContain(stale);
      }
      expect(container.textContent).toContain('Yes. You can buy or renew it on this page');
      expect(container.textContent).toContain('crypto-only checkout');
      expect(container.querySelector('a[href="#/gold#buy"]')).not.toBeNull();
    });

    it('describes the gold the contract issues: for the account, non-transferable, with an expiry date', async () => {
      await renderOnSale();

      // The planned copy says gold follows the paying address and that only NFTs minted in the last year count.
      expect(container.textContent).not.toContain('the address you buy it with');
      expect(container.textContent).not.toContain('minted within the last year');
      expect(container.textContent).toContain("attached to your account's address, not to the wallet that pays for it");
      expect(container.textContent).toContain('non-transferable NFT');
      expect(container.textContent).toContain('counts only until its expiry date');
      // Prices come from the contract, so the page does not repeat figures that could differ from it.
      expect(container.textContent).not.toContain('$30 for 1 year');
    });

    it('promises neither benefit where it does not exist yet: a community must accept gold, and a directory must have opened voting with it', async () => {
      await renderOnSale();

      const notice = container.querySelector('[data-gold-purchase]')!.previousElementSibling!;
      expect(notice.textContent).toContain('where voting with gold is open; each directory page says whether it is');
      expect(container.textContent).toContain('No community accepts gold by default');
      expect(container.textContent).toContain('Where voting with gold is open, an account that holds gold');
      expect(container.textContent).not.toContain('makes an account eligible');
    });

    it('warns that an account on the older built-in wallet cannot buy it', async () => {
      await renderOnSale();

      expect(container.querySelector('#available + p')!.textContent).toContain('older built-in wallet cannot buy it yet');
    });

    it('keeps what does not depend on the sale: the benefits, the proceeds and every question anchor', async () => {
      await renderOnSale();

      expect(container.textContent).toContain('publishing without solving a challenge');
      expect(container.textContent).toContain('support the continued development and operation of Seedit');
      expect(container.textContent).toContain('You can browse, subscribe, vote, and post without gold');
      expect(tocTargets().length).toBeGreaterThan(0);
      for (const target of tocTargets()) {
        // The purchase box owns #buy; here it is a stand-in without it.
        if (target !== 'buy') expect(container.querySelector(`#${target}`)).not.toBeNull();
      }
    });
  });
});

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

vi.mock('../../components/gold-purchase', () => ({
  default: ({ classes }: { classes: GoldPurchaseClasses }) => createElement('section', { 'data-gold-purchase': true, className: classes.box }),
}));

let root: Root;
let container: HTMLDivElement;

const renderGoldFaq = () =>
  act(async () => {
    root.render(createElement(HashRouter, null, createElement(GoldFaq)));
    await vi.dynamicImportSettled();
  });

const tocTargets = () => Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href*="#/gold#"]')).map((link) => link.getAttribute('href')!.split('#').pop());

describe('GoldFaq', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('states how net proceeds will support Seedit', async () => {
    await renderGoldFaq();

    expect(container.textContent).toContain('support the continued development and operation of Seedit');
    expect(container.textContent).toContain('compensating core contributors');
    expect(container.textContent).toContain('Any future allocation to buying or burning BSO will be disclosed separately');
    expect(container.textContent).toContain('public on-chain transactions');
    expect(container.textContent).not.toContain('automatically in the smart contract');
  });

  it('names the wallet the proceeds go to and who controls it', async () => {
    await renderGoldFaq();

    const safe = '0x442A54b2AFEe1db441Df5aA825059d663c96AA6E';
    expect(container.querySelector(`a[href="https://etherscan.io/address/${safe}"]`)?.textContent).toBe(safe);
    expect(container.textContent).toContain("controlled by Bitsocial's core developers, not by Bitsocial Forge");
  });

  it('links directory vote eligibility to the default community list route', async () => {
    await renderGoldFaq();

    const directoryLinks = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).filter((link) => link.getAttribute('href') === '#/communities/directories');

    expect(directoryLinks.length).toBeGreaterThan(0);
  });

  it('says that votes decide what the s/ routes open, but not the default communities', async () => {
    await renderGoldFaq();

    expect(container.textContent).toContain('the s/ route opens the community with the most votes');
    expect(container.textContent).toContain('The default community list does not follow votes');
    expect(container.textContent).not.toContain('not a final override');
    expect(container.textContent).not.toContain("decide Seedit's default community list");
    expect(container.textContent).not.toContain('voted toward being listed');
  });

  it('shows the purchase box between the notice and the questions', async () => {
    await renderGoldFaq();

    const box = container.querySelector('[data-gold-purchase]');
    expect(box).not.toBeNull();
    expect(box!.className).not.toBe('');
    const toc = container.querySelector('ul')!;
    expect(box!.compareDocumentPosition(toc) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('does not say gold is planned or unavailable', async () => {
    await renderGoldFaq();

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
    await renderGoldFaq();

    expect(container.textContent).not.toContain('the address you buy it with');
    expect(container.textContent).not.toContain('minted within the last year');
    expect(container.textContent).toContain("attached to your account's address, not to the wallet that pays for it");
    expect(container.textContent).toContain('non-transferable NFT');
    expect(container.textContent).toContain('counts only until its expiry date');
    // Prices come from the contract, so the page does not repeat figures that could differ from it.
    expect(container.textContent).not.toContain('$30 for 1 year');
  });

  it('promises neither benefit where it does not exist yet: a community must accept gold, and a directory must have opened voting with it', async () => {
    await renderGoldFaq();

    const notice = container.querySelector('[data-gold-purchase]')!.previousElementSibling!;
    expect(notice.textContent).toContain('where voting with gold is open; each directory page says whether it is');
    expect(container.textContent).toContain('No community accepts gold by default');
    expect(container.textContent).toContain('Where voting with gold is open, an account that holds gold');
    expect(container.textContent).not.toContain('makes an account eligible');
  });

  it('warns that an account on the older built-in wallet cannot buy it', async () => {
    await renderGoldFaq();

    expect(container.querySelector('#available + p')!.textContent).toContain('older built-in wallet cannot buy it yet');
  });

  it('states the benefits and the proceeds, and gives every question in the table of contents a matching section anchor', async () => {
    await renderGoldFaq();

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

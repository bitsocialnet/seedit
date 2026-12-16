// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ModernSearch from './modern-search';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  navigate: vi.fn(),
  subscriptions: ['funny-posting.bso', 'music.bso'],
  // the directory each address wins by the current list
  currentWinners: { 'funny-posting.bso': 'funny' } as Record<string, string | undefined>,
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => testState.navigate }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ subscriptions: testState.subscriptions }),
  useComment: () => undefined,
  useCommunity: () => undefined,
}));
vi.mock('../../hooks/use-community-display-name', () => ({
  // funny-posting.bso is the funny directory's bundled winner
  useCommunityName: () => (address: string) => (address === 'funny-posting.bso' ? 'funny' : address),
  getCurrentDirectoryCode: (address: string) => testState.currentWinners[address],
}));
vi.mock('../../hooks/use-default-subscriptions', () => ({ useFilteredDefaultSubscriptions: () => [] }));
vi.mock('../../stores/use-recent-communities-store', () => ({ default: (select: (state: { addresses: string[] }) => unknown) => select({ addresses: [] }) }));
vi.mock('../modern-community-avatar', () => ({ default: () => null }));

const CID = 'QmUFu8fzuT1th3jJYgR4oRgGpw3sgRALr4nbenA4pyoCav';
const PEER_ID = '12D3KooWNMYPSuNadceoKsJ6oUQcxGcfiAsHNpVTt1RQ1zSrKKpo';

let container: HTMLDivElement;
let root: Root;

const input = () => container.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const options = () => [...container.querySelectorAll('[role="option"]')].map((option) => option.textContent);

const type = async (value: string) => {
  await act(async () => {
    input().focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const pressEnter = async () => {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};

describe('ModernSearch', () => {
  beforeEach(async () => {
    testState.navigate.mockReset();
    testState.currentWinners = { 'funny-posting.bso': 'funny' };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(ModernSearch)));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('offers a typed community address first, and Enter opens it', async () => {
    await type('business-and-finance.bso');
    expect(options()[0]).toBe('s/business-and-finance.bso');
    expect(options()[1]).toBe('business-and-finance.bso');
    await pressEnter();
    expect(testState.navigate).toHaveBeenCalledWith('/s/business-and-finance.bso');
  });

  it('offers a typed peer ID first, and Enter opens it', async () => {
    await type(PEER_ID);
    expect(options()[0]).toBe('s/NMYPSuNadceo');
    await pressEnter();
    expect(testState.navigate).toHaveBeenCalledWith(`/s/${PEER_ID}`);
  });

  it("opens a typed directory winner by its address, not by the directory's route", async () => {
    await type('funny-posting.bso');
    expect(options()[0]).toBe('s/funny-posting.bso');
    await pressEnter();
    expect(testState.navigate).toHaveBeenCalledWith('/s/funny-posting.bso');
  });

  it('offers a typed address once, even when it is a suggestion already', async () => {
    await type('music.bso');
    expect(options().filter((option) => option === 's/music.bso')).toHaveLength(1);
  });

  it('offers a typed comment CID first, and Enter opens the post by its CID', async () => {
    await type(CID);
    expect(options()[0]).toBe(`go_to_post${CID}`);
    await pressEnter();
    expect(testState.navigate).toHaveBeenCalledWith(`/comments/${CID}`);
  });

  it('searches for words on Enter', async () => {
    await type('cats');
    expect(options()[0]).toBe('cats');
    await pressEnter();
    expect(testState.navigate).toHaveBeenCalledWith('/search?q=cats');
  });

  const chooseFunny = async () => {
    await type('funny');
    const funny = [...container.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => option.textContent === 's/funny')!;
    await act(async () => funny.click());
  };

  it("opens a suggested directory winner by its directory's route", async () => {
    await chooseFunny();
    expect(testState.navigate).toHaveBeenCalledWith('/s/funny');
  });

  it('opens a suggested former winner by its address once the current list picks another', async () => {
    testState.currentWinners = {};
    await chooseFunny();
    expect(testState.navigate).toHaveBeenCalledWith('/s/funny-posting.bso');
  });
});

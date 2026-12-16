// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SearchBar from './search-bar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/' }),
  useNavigate: () => testState.navigate,
  useParams: () => ({}),
  useSearchParams: () => [new URLSearchParams()],
}));
vi.mock('../../hooks/use-community-display-name', () => ({ default: () => (address: string) => `s/${address}` }));
vi.mock('../../hooks/use-resolved-community-route', () => ({ default: () => ({}) }));
vi.mock('./advanced-search-help', () => ({ default: () => null }));

const CID = 'QmUFu8fzuT1th3jJYgR4oRgGpw3sgRALr4nbenA4pyoCav';

let container: HTMLDivElement;
let root: Root;

const submit = async (value: string) => {
  const input = container.querySelector<HTMLInputElement>('input[type="text"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  return input;
};

describe('SearchBar', () => {
  beforeEach(async () => {
    testState.navigate.mockReset();
    container = document.createElement('div');
    root = createRoot(container);
    await act(async () => root.render(createElement(SearchBar)));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('opens a typed community address, and clears the bar', async () => {
    const input = await submit('business-and-finance.bso');
    expect(testState.navigate).toHaveBeenCalledWith('/s/business-and-finance.bso');
    expect(input.value).toBe('');
  });

  it('opens a typed comment CID by its CID', async () => {
    await submit(CID);
    expect(testState.navigate).toHaveBeenCalledWith(`/comments/${CID}`);
  });

  it('searches for anything else', async () => {
    await submit('cats');
    expect(testState.navigate).toHaveBeenCalledWith('/search?q=cats');
  });
});

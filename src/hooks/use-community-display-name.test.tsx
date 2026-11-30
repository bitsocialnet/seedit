// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCommunityDisplayName, useCommunityName } from './use-community-display-name';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({ route: {} as { communityAddress?: string; directoryCode?: string } }));
vi.mock('./use-resolved-community-route', () => ({ default: () => testState.route }));

let names: { name: (address: string | undefined) => string; displayName: (address: string | undefined) => string };
const Harness = () => {
  names = { name: useCommunityName(), displayName: useCommunityDisplayName() };
  return null;
};

let root: Root;

describe('useCommunityName', () => {
  beforeEach(async () => {
    testState.route = {};
    root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Harness)));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it("names a directory's winner by its directory, and any other community by its address", () => {
    expect(names.name('funny-posting.bso')).toBe('funny');
    expect(names.name('Funny-Posting.bso')).toBe('funny');
    expect(names.name('someone-else.bso')).toBe('someone-else.bso');
    expect(names.name(undefined)).toBe('');
    expect(names.displayName('funny-posting.bso')).toBe('s/funny');
    expect(names.displayName(undefined)).toBe('');
  });

  it('names the community the current directory route resolves to by that directory, as the live list picked it', async () => {
    testState.route = { communityAddress: 'new-funny.bso', directoryCode: 'funny' };
    await act(async () => root.render(createElement(Harness)));
    expect(names.name('new-funny.bso')).toBe('funny');
  });
});
